#include "dx_core.h"
#include "dx_crypto.h"
#include <math.h>
#include <stdio.h>

static const uint8_t PAT_RELAY[6] = {RLY_L_DRL, RLY_R_DRL, RLY_L_IND, RLY_R_IND, RLY_FOG, RLY_HB};
static Sha256 otaSha;
static int16_t s16(float v) { return v > 32767 ? 32767 : v < -32768 ? -32768 : (int16_t)lroundf(v); }

// ---------- settings ----------
void configWrite(const Config &c, Writer &w) {
  w.u8(c.telemHz).u16(c.ignMaxMs).u16(c.hornMaxMs).u8(c.hornGapMs).u8(c.linkPolicy).u8(c.fallDeg).u8(c.impactX10).u8(c.brakeX100)
   .u8(c.vibX100).u8(c.tiltDeg).u8(c.patHz).u16(c.patDurMs).u16(c.patDelayMs).u8(c.patMask).u8(c.devIndex);
}
bool configRead(Config &c, Reader &r) {
  c.telemHz = r.u8(); c.ignMaxMs = r.u16(); c.hornMaxMs = r.u16(); c.hornGapMs = r.u8(); c.linkPolicy = r.u8(); c.fallDeg = r.u8();
  c.impactX10 = r.u8(); c.brakeX100 = r.u8(); c.vibX100 = r.u8(); c.tiltDeg = r.u8(); c.patHz = r.u8(); c.patDurMs = r.u16();
  c.patDelayMs = r.u16(); c.patMask = r.u8(); c.devIndex = r.u8();
  auto in = [](int v, int a, int b) { return v >= a && v <= b; };
  return r.ok && in(c.telemHz, 1, 20) && in(c.ignMaxMs, 300, 5000) && in(c.hornMaxMs, 500, 15000) && in(c.hornGapMs, 0, 100) && c.linkPolicy <= 1 &&
    in(c.fallDeg, 30, 90) && in(c.impactX10, 20, 75) && in(c.brakeX100, 15, 150) && in(c.vibX100, 5, 250) && in(c.tiltDeg, 15, 85) &&
    in(c.patHz, 1, PATTERN_MAX_HZ) && in(c.patDurMs, 100, 10000) && in(c.patDelayMs, 0, 20000) && c.patMask < 64 && in(c.devIndex, 1, 11);
}

// ---------- relays ----------
void RelayManager::begin() { for (int i = 0; i < RLY_COUNT; i++) hal::relayWrite(i, false); mask = 0; }
uint8_t RelayManager::set(uint8_t r, bool on, uint32_t now) {
  if (r >= RLY_COUNT) return DXE_BAD_PAYLOAD;
  if (on == isOn(r)) { hal::relayWrite(r, on); return 0; }
  if (on && offAt[r] && now - offAt[r] < RELAY_MIN_REST_MS) return DXE_RATE_LIMIT;
  hal::relayWrite(r, on);
  if (on) { mask |= 1 << r; cycles[r]++; } else { mask &= ~(1 << r); offAt[r] = now ? now : 1; }
  return 0;
}

// ---------- start ----------
struct AuthStore { uint32_t magic; uint8_t key[32]; uint8_t mustChange; uint8_t pad[3]; };
void DxCore::begin() {
  relays.begin();
  memset(seen, 0, sizeof seen); memset(relaySeqOk, 0, sizeof relaySeqOk);
  hal::uid(uid);
  AuthStore a;
  if (hal::load("auth", &a, sizeof a) && a.magic == 0x41555448) { memcpy(key, a.key, 32); mustChange = a.mustChange; }
  else resetPassword();
  uint8_t cb[64] = {0};
  if (hal::load("cfg", cb, sizeof cb)) { Config c; Reader r(cb, sizeof cb); if (configRead(c, r)) cfg = c; }
  if (!hal::load("name", name, sizeof name) || !name[0]) snprintf(name, sizeof name, "DeviceX-%02X%02X", uid[4], uid[5]);
  name[20] = 0;
  hal::load("boots", &boots, sizeof boots); boots++; hal::save("boots", &boots, sizeof boots);
  struct { uint8_t n, head; LogItem it[32]; } lg;
  if (hal::load("log", &lg, sizeof lg) && lg.n <= 32 && lg.head < 32) { logN = lg.n; logHead = lg.head; memcpy(log, lg.it, sizeof log); }
  imu.begin();
  applyThresholds();
  sec.begin();
  logEvent(DXV_BOOT, hal::resetReason());
}

void DxCore::resetPassword() {
  pbkdf2(DEFAULT_PASSWORD, uid, 6, PBKDF2_ROUNDS, key); mustChange = true;
  AuthStore a = {}; a.magic = 0x41555448; memcpy(a.key, key, 32); a.mustChange = 1;
  if (!hal::save("auth", &a, sizeof a)) logEvent(DXV_STORAGE_ERR);
}

void DxCore::applyThresholds() {
  imu.th.fallDeg = cfg.fallDeg; imu.th.impactG = cfg.impactX10 / 10.0f; imu.th.brakeG = cfg.brakeX100 / 100.0f;
  imu.th.vibG = cfg.vibX100 / 100.0f; imu.th.tiltDeg = cfg.tiltDeg;
}

// ---------- event log ----------
void DxCore::logEvent(uint8_t id, uint16_t arg) {
  LogItem e = {id, 0, (uint16_t)boots, hal::ms(), arg, 0};
  log[logHead] = e; logHead = (logHead + 1) % 32; if (logN < 32) logN++;
  if (id == DXV_FALL || id == DXV_IMPACT || id == DXV_SENSOR_FAIL || id == DXV_OTA_FAIL ||
      id == DXV_ROLLBACK || id == DXV_AUTH_FAIL || id == DXV_BOOT || id == DXV_SEC_ALARM ||
      id == DXV_SEC_DEGRADED || id == DXV_SEC_RECOVERED) {
    logDirty = true;
  }
  if (authed) sendEvent(e, false);
}
void DxCore::saveLog() {
  struct { uint8_t n, head; LogItem it[32]; } lg; lg.n = logN; lg.head = logHead; memcpy(lg.it, log, sizeof log);
  hal::save("log", &lg, sizeof lg); logDirty = false; logSaved = hal::ms();
}
void DxCore::sendEvent(const LogItem &e, bool old) { Writer w; w.u8(old).u8(e.id).u16(e.boot).u32(e.ms).u16(e.arg); send(DXT_EVENT, w); }
void DxCore::sendLog() { for (int i = 0; i < logN; i++) sendEvent(log[(logHead + 32 - logN + i) % 32], true); }

// ---------- link ----------
void DxCore::send(uint8_t type, const Writer &w, bool canDrop) {
  if (!linked) return;
  uint8_t b[DX_MAX_FRAME]; size_t n = dxBuild(b, type, txSeq++, w.b, w.n);
  if (!hal::send(b, n, canDrop)) {
    txDropped++;
    if (type == DXT_CAN_BATCH) canBtDropped++;
  }
}
void DxCore::reply(const Frame &f, uint8_t err, uint8_t extra) {
  uint8_t t = err ? DXT_NACK : DXT_ACK, c = err ? err : extra;
  seen[seenAt] = {f.seq, f.type, t, c, true}; seenAt = (seenAt + 1) % 16;
  if (err) { nacks++; lastErr = err; }
  Writer w; w.u16(f.seq).u8(f.type).u8(c); send(t, w);
}
void DxCore::onConnect() {
  linked = true; authed = helloDone = false; conns++; linkAt = lastRx = hal::ms(); parser.reset();
  memset(seen, 0, sizeof seen); memset(relaySeqOk, 0, sizeof relaySeqOk);
  canBufN = 0;
  logEvent(DXV_CONNECT);
}
void DxCore::onDisconnect() {
  if (!linked) return;
  uint32_t now = hal::ms(); bool was = authed; linked = authed = helloDone = false; armed = false; confirmAt = 0;
  memset(sess, 0, 32); releaseHolds(now); if (pat) patternStop(1); if (ota && !rebootAt) otaFail(DXE_OTA_WRITE);
  if (imu.calActive) imu.calOp(CAL_CANCEL, now);
  if (was && cfg.linkPolicy == 1) {
    hazard = false;
    for (int i = 0; i < 6; i++) relays.set(PAT_RELAY[i], false, now);
  }
  canBufN = 0;
  logEvent(DXV_DISCONNECT);
}
void DxCore::onBytes(const uint8_t *d, size_t n) { if (linked) parser.feed(d, n, [this](const Frame &f) { if (linked) frame(f); }); }

void DxCore::onCanFrame(const CanFrame &cf) {
  if (!authed || ota) return;
  if (canBufN < CAN_BATCH_MAX) {
    canBuf[canBufN++] = cf;
  } else {
    canBtDropped++;
  }
  if (canBufN >= CAN_BATCH_MAX) {
    flushCanBatch(hal::ms(), true);
  }
}

void DxCore::flushCanBatch(uint32_t now, bool force) {
  if (!authed || canBufN == 0) return;
  if (!force && (now - canBatchAt) < 40) return;
  canBatchAt = now;
  Writer w;
  w.u16(canBatchSeq++).u8(canBufN);
  for (uint8_t i = 0; i < canBufN; i++) {
    const CanFrame &cf = canBuf[i];
    w.u32(cf.tsMs).u32(cf.id).u8(cf.flags).u8(cf.dlc);
    w.raw(cf.data, 8);
  }
  canBufN = 0;
  send(DXT_CAN_BATCH, w, true);
}

void DxCore::mac(const char *tag, uint8_t out[32]) { Hmac m(key, 32); m.add(tag, 3); m.add(nc, 16); m.add(ns, 16); m.add(uid, 6); m.done(out); }
void DxCore::loginDone() {
  sendConfig();
  sendSecConfig();
  sendSecStatus();
  sendCanStats();
  sendState(true);
  if (hal::otaPending()) confirmAt = hal::ms() + 5000;
}

void DxCore::frame(const Frame &f) {
  uint32_t now = hal::ms(); lastRx = now; Reader r(f.data, f.len);
  if (f.type == DXT_HELLO) {
    uint8_t v = r.u8(); const uint8_t *n = r.raw(16);
    if (!r.ok || (v != DX_PROTO_VERSION && v != 1)) return reply(f, DXE_BAD_PAYLOAD);
    authed = false; memcpy(nc, n, 16); hal::random(ns, 16); helloDone = true;
    Writer w; w.u8(DX_PROTO_VERSION).raw(ns, 16).raw(uid, 6).u8(FW_MAJOR).u8(FW_MINOR).u8(FW_PATCH).u8(HW_ID).u8(cfg.devIndex)
      .u8((mustChange ? 1 : 0) | (sec.locked ? 2 : 0)).str(name);
    return send(DXT_HELLO_ACK, w);
  }
  if (f.type == DXT_AUTH) {
    uint8_t want[32]; const uint8_t *m = r.raw(32); Writer w;
    if (authBlocked && now - authBlockAt < 30000) { w.u8(0).u16((30000 - (now - authBlockAt)) / 1000 + 1); return send(DXT_AUTH_FAIL, w); }
    if (authBlocked) { authBlocked = false; authFails = 0; }
    if (!helloDone || !r.ok) return reply(f, DXE_NOT_AUTH);
    helloDone = false; mac("DXC", want);
    if (!ctEqual(m, want, 32)) {
      logEvent(DXV_AUTH_FAIL, ++authFails);
      if (authFails >= 5) { authBlocked = true; authBlockAt = now; }
      w.u8(5 - authFails).u16(authBlocked ? 30 : 0); return send(DXT_AUTH_FAIL, w);
    }
    authFails = 0; mac("DXK", sess); uint8_t s[32]; mac("DXS", s); authed = true;
    w.raw(s, 32).u8((mustChange ? 1 : 0) | (sec.locked ? 2 : 0)); send(DXT_AUTH_OK, w);
    logEvent(DXV_AUTH_OK); return loginDone();
  }
  if (!authed) return reply(f, DXE_NOT_AUTH);
  if (f.type == DXT_HEARTBEAT) { Writer w; w.u32(r.u32()).u32(now); return send(DXT_HEARTBEAT_ACK, w); }
  if (f.type == DXT_OTA_DATA) return otaData(f);
  for (const Seen &s : seen) if (s.used && s.seq == f.seq && s.type == f.type) {
    dupes++; Writer w; w.u16(f.seq).u8(f.type).u8(s.code); return send(s.resp, w);
  }
  if (ota && f.type != DXT_OTA_END && f.type != DXT_OTA_ABORT && f.type != DXT_GET_DIAG) return reply(f, DXE_OTA_ACTIVE);
  switch (f.type) {
    case DXT_CMD: {
      uint8_t id = r.u8(); if (!r.ok) return reply(f, DXE_BAD_PAYLOAD);
      lastCmd = id; uint8_t e = command(id, r, f.seq); reply(f, e, id); sendState(false); return;
    }
    case DXT_LOGOUT: reply(f, 0); releaseHolds(now); if (pat) patternStop(1); armed = authed = false; memset(sess, 0, 32); return;
    case DXT_SET_PASSWORD: {
      const uint8_t *enc = r.raw(32), *m = r.raw(32); if (!r.ok) return reply(f, DXE_BAD_PAYLOAD);
      uint8_t sq[2] = {(uint8_t)f.seq, (uint8_t)(f.seq >> 8)}, t[32];
      Hmac a(sess, 32); a.add("DXM", 3); a.add(sq, 2); a.add(enc, 32); a.done(t); if (!ctEqual(t, m, 32)) return reply(f, DXE_BAD_PAYLOAD);
      Hmac b(sess, 32); b.add("DXP", 3); b.add(sq, 2); b.done(t);
      AuthStore s = {}; s.magic = 0x41555448; for (int i = 0; i < 32; i++) s.key[i] = enc[i] ^ t[i];
      if (ctEqual(s.key, key, 32)) return reply(f, DXE_MUST_CHANGE_PW);
      if (!hal::save("auth", &s, sizeof s)) return reply(f, DXE_STORAGE);
      memcpy(key, s.key, 32); mustChange = false; reply(f, 0); logEvent(DXV_PW_CHANGED); return sendState(true);
    }
    case DXT_GET_DIAG: sendDiag(); sendCanStats(); sendSecStatus(); return;
    case DXT_GET_LOG: reply(f, 0); return sendLog();
    case DXT_GET_CONFIG: reply(f, 0); sendConfig(); sendSecConfig(); return;
    case DXT_SET_CONFIG: {
      Config c; if (!configRead(c, r)) return reply(f, DXE_BAD_PAYLOAD);
      Writer w; configWrite(c, w); uint8_t b[64] = {0}; memcpy(b, w.b, w.n);
      if (!hal::save("cfg", b, sizeof b)) return reply(f, DXE_STORAGE);
      cfg = c; applyThresholds(); reply(f, 0); return sendConfig();
    }
    case DXT_SET_NAME: {
      uint8_t n = r.u8(); const uint8_t *s = r.raw(n); if (!r.ok || n < 1 || n > 20) return reply(f, DXE_BAD_PAYLOAD);
      for (int i = 0; i < n; i++) if (s[i] < 32 || s[i] > 126) return reply(f, DXE_BAD_PAYLOAD);
      char t[21] = {0}; memcpy(t, s, n); if (!hal::save("name", t, sizeof t)) return reply(f, DXE_STORAGE);
      memcpy(name, t, 21); reply(f, 0); return sendConfig();
    }
    case DXT_CAL: { uint8_t op = r.u8(); uint8_t e = r.ok ? imu.calOp(op, now) : DXE_BAD_PAYLOAD; if (op == CAL_SAVE && !e) logEvent(DXV_CAL_SAVED); reply(f, e, op); return; }
    case DXT_OTA_BEGIN: return otaBegin(f);
    case DXT_OTA_END: return otaEnd(f);
    case DXT_OTA_ABORT: reply(f, 0); if (ota) otaFail(0); return;
    default: return reply(f, f.type >= DXT_CAN_STATUS && f.type <= DXT_CAN_FAULT_CODES ? DXE_CAN_ABSENT : DXE_UNKNOWN);
  }
}

// ---------- commands and safety ----------
uint8_t DxCore::press(uint8_t h, uint8_t id, uint32_t now) {
  Hold &o = hold[h];
  if (o.on) { if (id == o.id) { o.last = now; return 0; } return DXE_CONFLICT; }
  if (o.hasEnded && o.endedId == id) return DXE_HOLD_ENDED;
  if (h == H_IGN) {
    if (o.hasEnded && now - o.endAt < IGN_COOLDOWN_MS) return DXE_COOLDOWN;
    if (!armed) return DXE_NOT_ARMED;
    if ((imu.flags & MF_FALL) || (imu.validity(now) == VALID_OK && imu.total > 50)) return DXE_SAFETY;
  } else for (int i = H_HGND; i < H_COUNT; i++) if (i != h && hold[i].on && (h == H_HORN || i == H_HORN)) return DXE_CONFLICT;
  o.on = true; o.id = id; o.start = o.last = now;
  if (h == H_HORN) { hornPosWait = true; hornPosAt = now + cfg.hornGapMs; hornGndWait = false; }
  applyHolds(now); return 0;
}

void DxCore::applyHolds(uint32_t now) {
  // Horn: GND closes first, +12V second. Release in the opposite order.
  // Also coordinates autonomous security alarm horn pulse ONLY when sec.hornRequested && sec.cfg.hornVerified.
  bool secHorn = sec.locked && sec.hornRequested && sec.cfg.hornVerified;
  bool horn = hold[H_HORN].on || secHorn;
  if (hornPosWait && (int32_t)(now - hornPosAt) >= 0) hornPosWait = false;
  bool pos = (horn && !hornPosWait) || hold[H_HPOS].on;
  if (relays.isOn(RLY_HORN_POS) && !pos && !horn && !hold[H_HGND].on && !hornGndWait && relays.isOn(RLY_HORN_GND)) {
    hornGndWait = true; hornGndOffAt = now + cfg.hornGapMs;
  }
  if (hornGndWait && (int32_t)(now - hornGndOffAt) >= 0) hornGndWait = false;
  bool gnd = horn || hold[H_HGND].on || hornGndWait;
  const struct { uint8_t r; bool on; uint16_t lim; } o[3] = {
    {RLY_IGN, hold[H_IGN].on, cfg.ignMaxMs},
    {RLY_HORN_POS, pos, cfg.hornMaxMs},
    {RLY_HORN_GND, gnd, cfg.hornMaxMs}
  };
  for (auto &x : o) if (relays.isOn(x.r) != x.on) {
    if (relays.set(x.r, x.on, now) == 0) hal::hardStop(x.r, x.on ? x.lim + 300 : 0);
  }
}

void DxCore::releaseHolds(uint32_t now) { for (auto &h : hold) h.end(now); hornPosWait = false; applyHolds(now); }

void DxCore::allOff(uint32_t now) {
  releaseHolds(now);
  if (pat) patternStop(0);
  hazard = false; activeMode = 0;
  for (int i = 0; i < RLY_COUNT; i++) if (i != RLY_HORN_GND || !hornGndWait) relays.set(i, false, now);
  armed = false;
}

void DxCore::applyLightMode(uint8_t modeId, uint32_t now) {
  if (pat) patternStop(0);
  hazard = false;
  activeMode = modeId;
  bool ld = false, rd = false, fog = false, hb = false, li = false, ri = false;
  switch (modeId) {
    case DXC_MODE_12A:      ld = rd = true; break;                        // Day Mode
    case DXC_MODE_12B:      ld = rd = fog = true; break;                  // Night Mode
    case DXC_MODE_5:        ld = rd = true; hazard = true; hazardAt = now; break; // Parked Mode
    case DXC_MODE_34:       ld = rd = fog = true; break;                  // Rain Mode
    case DXC_MODE_SYNC:     ld = rd = fog = hb = true; break;             // Night-Rain Mode
    case DXC_MODE_ALTER:    ld = rd = hb = true; break;                   // Highway Mode
    case DXC_MODE_COMB:     ld = rd = fog = hb = true; break;
    case DXC_MODE_SOLO_DRL: ld = rd = true; break;
    case DXC_MODE_SOLO_IND: hazard = true; hazardAt = now; break;
    case DXC_MODE_FJ_CUSTOM: ld = rd = fog = true; break;
    default: break;
  }
  relays.set(RLY_L_DRL, ld, now);
  relays.set(RLY_R_DRL, rd, now);
  relays.set(RLY_FOG, fog, now);
  relays.set(RLY_HB, hb, now);
  relays.set(RLY_L_IND, li, now);
  relays.set(RLY_R_IND, ri, now);
}

void DxCore::hazardTick(uint32_t now) {
  if (!hazard) return;
  bool lit = ((now - hazardAt) / HAZARD_PERIOD_MS) % 2 == 0;
  if (lit != hazardLit) {
    hazardLit = lit;
    relays.set(RLY_L_IND, lit, now);
    relays.set(RLY_R_IND, lit, now);
  }
}

uint8_t DxCore::command(uint8_t id, Reader &r, uint16_t seq) {
  uint32_t now = hal::ms();
  bool plain = id >= DXC_MAIN_ON && id <= DXC_R_IND_OFF;
  uint8_t rl = (id - 1) / 2;
  bool on = plain && (id & 1);
  bool isOff = (plain && !on) || id == DXC_HORN_RELEASE || id == DXC_ALL_OFF || id == DXC_CUSTOM_STOP ||
               id == DXC_HAZARD_OFF || id == DXC_CAN_STOP || id == DXC_UNLOCK || id == DXC_SEC_ALARM_ACK;
  if (!isOff) {
    if (mustChange) return DXE_MUST_CHANGE_PW;
    if (sec.locked && id != DXC_UNLOCK && id != DXC_LOCK && id != DXC_SEC_ALARM_ACK &&
        id != DXC_CAN_START && id != DXC_CAN_STOP && id != DXC_CAN_SET_BITRATE && id != DXC_CAN_AUTODETECT) {
      return DXE_LOCKED;
    }
    tokens += (now - tokenAt) * CMD_BURST / 1000.0f; if (tokens > CMD_BURST) tokens = CMD_BURST;
    tokenAt = now;
    if (tokens < 1) return DXE_RATE_LIMIT;
    tokens -= 1;
  }
  if (plain) {
    if (relaySeqOk[rl] && (int16_t)(seq - relaySeq[rl]) < 0) return DXE_STALE;
    relaySeq[rl] = seq; relaySeqOk[rl] = true;
    int h = rl == RLY_IGN ? H_IGN : rl == RLY_HORN_GND ? H_HGND : rl == RLY_HORN_POS ? H_HPOS : -1;
    if (h >= 0) {
      if (on) { uint8_t hid = r.u8(); return r.ok ? press(h, hid, now) : DXE_BAD_PAYLOAD; }
      hold[h].end(now); if (h != H_IGN) hold[H_HORN].end(now); applyHolds(now); return 0;
    }
    for (int i = 0; pat && i < 6; i++) if (PAT_RELAY[i] == rl && (patCfg.patMask >> i & 1)) return DXE_CONFLICT;
    if (hazard && (rl == RLY_L_IND || rl == RLY_R_IND)) hazard = false;
    activeMode = 0;
    return relays.set(rl, on, now);
  }
  switch (id) {
    case DXC_HORN_PRESS: { uint8_t hid = r.u8(); return r.ok ? press(H_HORN, hid, now) : DXE_BAD_PAYLOAD; }
    case DXC_HORN_RELEASE: hold[H_HORN].end(now); hornPosWait = false; applyHolds(now); return 0;
    case DXC_ARM_START: armed = true; armedAt = now; return 0;
    case DXC_LOCK: {
      allOff(now);
      uint8_t e = sec.lock(imu, now);
      if (e) { sendSecStatus(); return e; }
      logEvent(DXV_LOCKED);
      sendSecStatus();
      return 0;
    }
    case DXC_UNLOCK: {
      bool wasLocked = sec.locked;
      uint8_t e = sec.unlock();
      if (e) return e;
      applyHolds(now);
      if (wasLocked) logEvent(DXV_UNLOCKED);
      sendSecStatus();
      return 0;
    }
    case DXC_SEC_ALARM_ACK: sec.ackAlarm(); applyHolds(now); sendSecStatus(); return 0;
    case DXC_SEC_SET_CONFIG: {
      SecurityConfig sc;
      uint16_t tX10 = r.u16(); sc.tiltDeg = tX10 / 10.0f;
      sc.debounceMs = r.u16();
      sc.pulseMs = r.u16();
      sc.cooldownMs = r.u16();
      sc.maxRepeats = r.u8();
      sc.hornVerified = r.u8() ? 1 : 0;
      if (!r.ok) return DXE_BAD_PAYLOAD;
      uint8_t e = sec.setConfig(sc);
      if (!e) { sendSecConfig(); sendSecStatus(); }
      return e;
    }
    case DXC_QUICK_START: {
      uint8_t e = relays.set(RLY_MAIN, true, now); return e ? e : relays.set(RLY_SW, true, now);
    }
    case DXC_ALL_OFF: allOff(now); return 0;
    case DXC_HAZARD_ON:
      if (pat) patternStop(0);
      hazard = true; hazardAt = now; hazardLit = false; hazardTick(now); return 0;
    case DXC_HAZARD_OFF:
      hazard = false; hazardLit = false;
      relays.set(RLY_L_IND, false, now); relays.set(RLY_R_IND, false, now); return 0;
    case DXC_CUSTOM_START: {
      Config c = cfg; c.patHz = r.u8(); c.patDurMs = r.u16(); c.patDelayMs = r.u16(); c.patMask = r.u8();
      Writer w; configWrite(c, w); Reader q(w.b, w.n); Config t;
      if (!r.ok || !configRead(t, q) || !c.patMask) return DXE_BAD_PAYLOAD;
      if (pat) patternStop(0);
      hazard = false;
      patCfg = c; pat = true; patLit = false; patStart = now; patternTick(now); return 0;
    }
    case DXC_CUSTOM_STOP: if (pat) patternStop(0); return 0;
    case DXC_CAN_START: {
      uint8_t br = r.n > 0 ? r.u8() : (uint8_t)can.currentBitrate();
      if (br >= CAN_BR_COUNT) return DXE_BAD_PAYLOAD;
      if (!can.begin((CanBitrate)br)) return DXE_CAN_ABSENT;
      logEvent(DXV_CAN_STARTED, br); sendCanStats(); return 0;
    }
    case DXC_CAN_STOP:
      can.stop(); logEvent(DXV_CAN_STOPPED); sendCanStats(); return 0;
    case DXC_CAN_SET_BITRATE: {
      uint8_t br = r.u8();
      if (!r.ok || br >= CAN_BR_COUNT) return DXE_BAD_PAYLOAD;
      if (!can.setBitrate((CanBitrate)br)) return DXE_CAN_ABSENT;
      sendCanStats(); return 0;
    }
    case DXC_CAN_AUTODETECT:
      can.startAutoDetect(); sendCanStats(); return 0;
    default:
      if (id >= DXC_MODE_12A && id <= DXC_MODE_FJ_CUSTOM) {
        applyLightMode(id, now);
        return 0;
      }
      return DXE_UNKNOWN;
  }
}

// ---------- custom pattern ----------
void DxCore::patternTick(uint32_t now) {
  if (!pat) return;
  uint32_t t = now - patStart; if (t > PATTERN_MAX_RUN_MS) return patternStop(2);
  t %= (uint32_t)patCfg.patDurMs + patCfg.patDelayMs;
  bool lit = t < patCfg.patDurMs && (t * patCfg.patHz * 2 / 1000) % 2 == 0;
  for (int i = 0; i < 6; i++) if (patCfg.patMask >> i & 1) relays.set(PAT_RELAY[i], lit, now);
  patLit = lit;
}
void DxCore::patternStop(uint8_t why) {
  pat = false; uint32_t now = hal::ms();
  for (int i = 0; i < 6; i++) if (patCfg.patMask >> i & 1) relays.set(PAT_RELAY[i], false, now);
  logEvent(DXV_PATTERN_STOP, why);
}

// ---------- firmware update ----------
void DxCore::otaAck(uint8_t st, uint8_t err) { Writer w; w.u8(st).u32(otaPos).u8(err); send(DXT_OTA_ACK, w); }
void DxCore::otaFail(uint8_t err) { hal::otaAbort(); ota = false; logEvent(DXV_OTA_FAIL, err); otaAck(2, err); }
void DxCore::otaBegin(const Frame &f) {
  Reader r(f.data, f.len); const uint8_t *head = f.data; uint32_t now = hal::ms();
  uint8_t a = r.u8(), b = r.u8(), c = r.u8(), hw = r.u8(); uint32_t size = r.u32(); const uint8_t *h = r.raw(32); uint8_t sl = r.u8(); const uint8_t *sig = r.raw(sl);
  if (!r.ok) return reply(f, DXE_BAD_PAYLOAD);
  if (mustChange) return reply(f, DXE_MUST_CHANGE_PW);
  uint32_t nv = a << 16 | b << 8 | c, cv = FW_MAJOR << 16 | FW_MINOR << 8 | FW_PATCH;
  if (hw != HW_ID || nv < cv) return reply(f, DXE_OTA_VERSION);
  if (relays.isOn(RLY_MAIN) || relays.isOn(RLY_SW)) return reply(f, DXE_RELAYS_ON);
  allOff(now);
  uint8_t d[32]; Sha256 s; s.add("DXFW1", 5); s.add(head, 40); s.done(d);
  if (!hal::verifySignature(d, sig, sl)) return reply(f, DXE_OTA_SIGNATURE);
  if (!hal::otaBegin(size)) return reply(f, DXE_OTA_SIZE);
  memcpy(otaHash, h, 32); otaSha.reset(); ota = true; otaSize = size; otaPos = 0; otaLast = hal::ms();
  reply(f, 0); logEvent(DXV_OTA_START); sendState(true);
}
void DxCore::otaData(const Frame &f) {
  if (!ota) return;
  Reader r(f.data, f.len); uint32_t off = r.u32(); if (!r.ok || !r.n) return;
  otaLast = hal::ms();
  if (off != otaPos) return otaAck(1, 0);
  if (otaPos + r.n > otaSize) return otaFail(DXE_OTA_SIZE);
  if (!hal::otaWrite(r.p, r.n)) return otaFail(DXE_OTA_WRITE);
  otaSha.add(r.p, r.n); otaPos += r.n; otaAck(0, 0);
}
void DxCore::otaEnd(const Frame &f) {
  if (!ota) return reply(f, DXE_OTA_WRITE);
  uint8_t d[32]; otaSha.done(d);
  if (otaPos != otaSize || !ctEqual(d, otaHash, 32) || !hal::otaFinish()) { reply(f, DXE_OTA_WRITE); return otaFail(DXE_OTA_WRITE); }
  reply(f, 0); logEvent(DXV_OTA_DONE); otaAck(3, 0); rebootAt = hal::ms() + 1000; if (!rebootAt) rebootAt = 1;
}

// ---------- outgoing data ----------
uint8_t DxCore::stateFlags() const {
  return (armed ? 1 : 0) | (sec.locked ? 2 : 0) | (pat ? 4 : 0) | (ota ? 8 : 0) |
         (mustChange ? 16 : 0) | (hazard ? 32 : 0);
}
void DxCore::sendState(bool force) {
  if (!authed) return;
  uint8_t fl = stateFlags(); uint32_t now = hal::ms();
  if (!force && relays.mask == lastMask && fl == lastFlags) return;
  lastMask = relays.mask; lastFlags = fl; stateAt = now;
  Writer w; w.u16(relays.mask).u8(fl).u8(pat ? patCfg.patMask : activeMode).u8(armed ? (ARM_WINDOW_MS - (now - armedAt)) / 1000 : 0);
  send(DXT_RELAY_STATE, w);
}
void DxCore::sendConfig() { Writer w; configWrite(cfg, w); w.str(name); send(DXT_CONFIG, w); }
void DxCore::sendCal() {
  Writer w; w.u8(imu.calActive).u8(imu.calMask).u8(imu.calCapturing).u8(imu.calProgress).u8(imu.calError).u8(imu.calReady).u8((uint8_t)imu.calQuality).u8(imu.calibrated());
  send(DXT_CAL_STATUS, w);
}
void DxCore::sendCanStats() {
  if (!authed) return;
  CanStats s = can.getStats();
  Writer w;
  w.u8(s.state).u8(s.bitrateIdx).u8(s.listenOnly).u8(s.autoDetectResult)
   .u32(s.rxFrames).u32(s.rxExtFrames).u32(s.rxErrors).u32(s.txErrors)
   .u32(s.busErrors).u32(s.arbLost).u32(s.droppedFrames + canBtDropped);
  send(DXT_CAN_STATS, w, true);
}
void DxCore::sendSecStatus() {
  if (!authed) return;
  uint32_t now = hal::ms();
  Writer w;
  w.u8(sec.locked ? 1 : 0)
   .u8((uint8_t)sec.protectionState(imu, now))
   .u8((uint8_t)sec.alarmState)
   .u8(sec.refValid ? 1 : 0)
   .u8(sec.cfg.hornVerified)
   .u16(s16(sec.refRoll * 100)).u16(s16(sec.refPitch * 100)).u16(s16(sec.relAngle * 100))
   .u32(sec.alarmCount).u32(sec.lastAlarmMs);
  send(DXT_SEC_STATUS, w, true);
}
void DxCore::sendSecConfig() {
  if (!authed) return;
  Writer w;
  w.u16((uint16_t)lroundf(sec.cfg.tiltDeg * 10.0f))
   .u16(sec.cfg.debounceMs)
   .u16(sec.cfg.pulseMs)
   .u16(sec.cfg.cooldownMs)
   .u8(sec.cfg.maxRepeats)
   .u8(sec.cfg.hornVerified);
  send(DXT_SEC_CONFIG, w);
}
void DxCore::sendTelemetry(uint32_t now) {
  const Imu &m = imu; Writer w; w.u8(1).u16(telemSeq++).u32(now).u8(m.validity(now)).u16(m.flags);
  w.u16(s16(m.roll * 100)).u16(s16(m.pitch * 100)).u16(s16(m.total * 100));
  w.u16(s16(m.acc.x * 1000)).u16(s16(-m.acc.y * 1000)).u16(s16(m.acc.z * 1000));
  w.u16(s16(m.gyr.x * 10)).u16(s16(-m.gyr.y * 10)).u16(s16(m.gyr.z * 10));
  w.u16(s16(m.lon * 1000)).u16(s16(m.lat * 1000)).u16(s16(m.vib * 1000)).u16(s16(m.temp * 100)).u16(s16(m.peak * 1000));
  w.u8(0);
  send(DXT_TELEMETRY, w, true);
}
void DxCore::sendDiag() {
  uint32_t now = hal::ms(); Writer w;
  w.u32(now).u8(FW_MAJOR).u8(FW_MINOR).u8(FW_PATCH).u8(hal::resetReason()).u32(parser.good).u32(parser.crcErrors).u32(hal::rxOverflows()).u32(txDropped)
   .u32(dupes).u32(nacks).u32(hal::freeHeap()).u32(conns).u32(boots).u8(hal::i2cStatus()).u8(hal::imuAddress()).u8(hal::imuWhoAmI()).u8(imu.validity(now))
   .u8(hal::boardFlags()).u8(lastCmd).u8(lastErr).u8(hal::otaPending());
  for (uint32_t c : relays.cycles) w.u32(c);
  send(DXT_DIAG, w);
}

// ---------- every 10 ms ----------
void DxCore::tick() {
  uint32_t now = hal::ms();
  for (int i = 0; i < H_COUNT; i++) if (hold[i].on) {
    bool lim = now - hold[i].start >= (i == H_IGN ? cfg.ignMaxMs : cfg.hornMaxMs);
    if (lim || now - hold[i].last > HOLD_LEASE_MS) { hold[i].end(now); logEvent(i == H_IGN ? DXV_IGN_TIMEOUT : DXV_HORN_TIMEOUT, lim ? 1 : 2); }
  }

  // Independent security monitoring (runs even when Bluetooth is disconnected)
  sec.tick(imu, now);
  if (sec.eventPendingTrigger) { sec.eventPendingTrigger = false; logEvent(DXV_SEC_ALARM, s16(sec.relAngle * 10)); }
  if (sec.eventPendingRecovered) { sec.eventPendingRecovered = false; logEvent(DXV_SEC_RECOVERED); }
  if (sec.eventPendingDegraded) { sec.eventPendingDegraded = false; logEvent(DXV_SEC_DEGRADED); }

  applyHolds(now);
  patternTick(now);
  hazardTick(now);
  imu.tick(now);
  can.tickAutoDetect(now);

  if (armed && now - armedAt > ARM_WINDOW_MS) armed = false;
  uint16_t e = imu.takeNewEvents();
  static const struct { uint16_t f; uint8_t id; } EV[] = {{MF_FALL, DXV_FALL}, {MF_IMPACT, DXV_IMPACT}, {MF_BRAKE, DXV_BRAKE}, {MF_VIB, DXV_VIBRATION}, {MF_TILT, DXV_TILT}};
  for (auto &x : EV) if (e & x.f) logEvent(x.id, x.id == DXV_IMPACT ? s16(imu.peak * 100) : s16(imu.total));
  bool bad = imu.failed(); if (bad != lastSensorBad) { lastSensorBad = bad; logEvent(bad ? DXV_SENSOR_FAIL : DXV_SENSOR_OK); }
  if (linked) {
    if (!authed && now - linkAt > 20000 && now - lastRx > 5000) hal::dropLink();
    else if (now - lastRx > LINK_LOSS_MS && authed && !ota) { logEvent(DXV_LINK_LOST); hal::dropLink(); onDisconnect(); }
  }
  if (ota && !rebootAt && now - otaLast > OTA_IDLE_MS) otaFail(DXE_OTA_WRITE);
  if (rebootAt && (int32_t)(now - rebootAt) >= 0) { if (logDirty) saveLog(); hal::reboot(); }
  if (authed) {
    if (!ota) {
      flushCanBatch(now, false);
      if (now - telemAt >= 1000u / cfg.telemHz) { telemAt = now; sendTelemetry(now); }
      if (now - secAt >= 1000) { secAt = now; sendSecStatus(); }
      if (now - canStatsAt >= 1000) { canStatsAt = now; sendCanStats(); }
    }
    if (imu.calChanged) { imu.calChanged = false; sendCal(); }
    sendState(now - stateAt > 2000);
    if (confirmAt && (int32_t)(now - confirmAt) >= 0) { confirmAt = 0; hal::otaConfirm(); logEvent(DXV_OTA_CONFIRMED); }
  }
  if (!authed && hal::otaPending() && now > OTA_CONFIRM_MS && !relays.mask) hal::otaRollback();
  if (logDirty && now - logSaved > 10000) saveLog();
}
