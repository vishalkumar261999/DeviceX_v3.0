"use strict";
/*
 * Browser shim for Android's DXNative JavascriptInterface.
 * Faithfully ports SimEngine.java, CanAnalyzer.java, and in-memory/localStorage
 * CAN session recording & replay so the untouched DeviceX RideX v2.0 cockpit
 * runs natively in a web browser.
 */
(() => {
  const C = (typeof IDS !== "undefined" && IDS.C) || {};
  if (typeof Bike3D !== "undefined" && !window.Bike3D) window.Bike3D = Bike3D;
  const PREF_PREFIX = "dx_pref_";
  const SESSIONS_KEY = "dx_can_sessions_v2";
  const MAX_FRAMES_PER_SESSION = 5000;
  const BITRATES = [125000, 250000, 500000, 1000000];
  const CMD_NAMES = Object.fromEntries(Object.entries(C).map(([k, v]) => [v, k]));

  function emit(t, d) {
    if (window.DX && typeof window.DX.on === "function") {
      window.DX.on({ t, d });
    }
  }

  function hexByte(v) {
    return (v & 0xff).toString(16).toUpperCase().padStart(2, "0");
  }

  function hexId(id, ext) {
    return "0x" + (id >>> 0).toString(16).toUpperCase().padStart(ext ? 8 : 3, "0");
  }

  function formatBytes(arr, dlc) {
    const out = [];
    for (let i = 0; i < Math.min(8, dlc); i++) out.push(hexByte(arr[i] || 0));
    return out.join(" ");
  }

  function parseHexBytes(hex) {
    const out = new Array(8).fill(0);
    if (!hex) return out;
    const parts = String(hex).trim().split(/\s+/);
    for (let i = 0; i < Math.min(8, parts.length); i++) {
      const n = parseInt(parts[i], 16);
      if (!Number.isNaN(n)) out[i] = n & 0xff;
    }
    return out;
  }

  function countBits(n) {
    let x = n | 0;
    let c = 0;
    while (x) { c += x & 1; x >>>= 1; }
    return c;
  }

  function downloadFile(filename, content, mime) {
    try {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch (_e) {
      return false;
    }
  }

  // ---------- CanAnalyzer (port of CanAnalyzer.java) ----------
  const analyzer = {
    map: new Map(),
    clear() { this.map.clear(); },
    feed(tsMs, canId, ext, dlc, data) {
      const key = `${ext ? 1 : 0}:${canId}`;
      let st = this.map.get(key);
      if (!st) {
        const lastData = new Array(8).fill(0);
        const minByte = new Array(8).fill(0);
        const maxByte = new Array(8).fill(0);
        for (let i = 0; i < 8; i++) {
          const v = i < data.length ? (data[i] & 0xff) : 0;
          lastData[i] = v;
          minByte[i] = v;
          maxByte[i] = v;
        }
        this.map.set(key, {
          canId,
          extended: !!ext,
          firstSeenMs: tsMs,
          lastSeenMs: tsMs,
          count: 1,
          minIntMs: Infinity,
          maxIntMs: 0,
          avgIntMs: 0,
          dlcMask: 1 << Math.min(8, dlc),
          lastDlc: dlc,
          lastData,
          changedBits: new Array(8).fill(0),
          minByte,
          maxByte,
          changedBytesMask: 0,
          possibleCounter: false,
          counterByte: -1,
          counterHits: 0
        });
        return;
      }
      const dt = tsMs - st.lastSeenMs;
      if (dt >= 0 && st.count > 0) {
        if (dt < st.minIntMs) st.minIntMs = dt;
        if (dt > st.maxIntMs) st.maxIntMs = dt;
        st.avgIntMs = ((st.avgIntMs * (st.count - 1)) + dt) / st.count;
      }
      st.lastSeenMs = tsMs;
      st.count++;
      st.lastDlc = dlc;
      st.dlcMask |= 1 << Math.min(8, dlc);
      for (let i = 0; i < 8; i++) {
        const oldV = st.lastData[i] & 0xff;
        const newV = i < data.length ? (data[i] & 0xff) : 0;
        const diff = oldV ^ newV;
        if (diff !== 0) {
          st.changedBytesMask |= 1 << i;
          st.changedBits[i] |= diff;
          if (((oldV + 1) & 0xff) === newV || ((oldV + 1) & 0x0f) === (newV & 0x0f)) {
            st.counterHits++;
            if (st.counterHits > 5) {
              st.possibleCounter = true;
              st.counterByte = i;
            }
          }
        }
        if (newV < st.minByte[i]) st.minByte[i] = newV;
        if (newV > st.maxByte[i]) st.maxByte[i] = newV;
        st.lastData[i] = newV;
      }
    },
    summaryList() {
      const list = Array.from(this.map.values()).sort((a, b) => a.canId - b.canId);
      return list.map(st => {
        const fps = st.avgIntMs > 0.1 ? Math.round((1000 / st.avgIntMs) * 10) / 10 : 0;
        return {
          id: st.canId,
          hexId: hexId(st.canId, st.extended),
          ext: st.extended,
          count: st.count,
          first: st.firstSeenMs,
          last: st.lastSeenMs,
          fps,
          minInt: st.minIntMs === Infinity ? 0 : Math.round(st.minIntMs),
          maxInt: Math.round(st.maxIntMs),
          avgInt: Math.round(st.avgIntMs),
          dlc: st.lastDlc,
          dlcVar: countBits(st.dlcMask) > 1,
          chgBytes: st.changedBytesMask,
          counterByte: st.possibleCounter ? st.counterByte : -1,
          hex: formatBytes(st.lastData, st.lastDlc),
          chgBits: st.changedBits.slice(),
          minB: st.minByte.slice(),
          maxB: st.maxByte.slice()
        };
      });
    }
  };

  // ---------- CAN Recorder (in-memory + localStorage persistence) ----------
  const recorder = {
    sessions: loadSessions(),
    activeId: 0,
    paused: false,
    startedAt: 0,
    dropped: 0,
    nextId: 1,
    init() {
      let maxId = 0;
      for (const s of this.sessions) if (s.id > maxId) maxId = s.id;
      this.nextId = maxId + 1;
    },
    persist() {
      try {
        // Persist session metadata + compact frame tail so localStorage stays healthy.
        const compact = this.sessions.map(s => ({
          id: s.id,
          name: s.name,
          condition: s.condition,
          notes: s.notes,
          bitrate: s.bitrate,
          sourceMode: s.sourceMode,
          createdAt: s.createdAt,
          frameCount: s.frames.length,
          frames: s.frames.slice(-400)
        }));
        localStorage.setItem(SESSIONS_KEY, JSON.stringify(compact));
      } catch (_e) { /* storage quota fallback: keep in memory */ }
    },
    active() {
      return this.activeId ? this.sessions.find(s => s.id === this.activeId) : null;
    },
    start(name, condition, notes, bitrate, sourceMode) {
      this.stop();
      const id = this.nextId++;
      const s = {
        id,
        name: name || "NS400Z Capture",
        condition: condition || "Ignition ON",
        notes: notes || "",
        bitrate: bitrate || 500000,
        sourceMode: sourceMode || "SIMULATED",
        createdAt: Date.now(),
        frames: []
      };
      this.sessions.unshift(s);
      this.activeId = id;
      this.paused = false;
      this.startedAt = Date.now();
      this.dropped = 0;
      this.persist();
      return id;
    },
    pause(p) { this.paused = !!p; },
    stop() {
      if (!this.activeId) return;
      this.activeId = 0;
      this.paused = false;
      this.persist();
    },
    enqueue(ts, id, ext, dlc, data, mode) {
      const s = this.active();
      if (!s || this.paused) return;
      if (s.frames.length >= MAX_FRAMES_PER_SESSION) {
        this.dropped++;
        return;
      }
      s.frames.push({ ts, id, flags: ext ? 1 : 0, dlc, hex: formatBytes(data, dlc), mode });
    },
    stats() {
      const s = this.active();
      let dbBytes = 0;
      try { dbBytes = (localStorage.getItem(SESSIONS_KEY) || "").length; } catch (_e) {}
      if (!s) {
        for (const sess of this.sessions) dbBytes += sess.frames.length * 40;
      }
      return {
        recording: !!s,
        paused: this.paused,
        sourceMode: s ? s.sourceMode : "",
        frameCount: s ? s.frames.length : 0,
        droppedFrames: this.dropped,
        durationMs: s ? Math.max(0, Date.now() - this.startedAt) : 0,
        dbBytes,
        freeBytes: 5 * 1024 * 1024 - Math.min(dbBytes, 5 * 1024 * 1024)
      };
    },
    list() {
      return this.sessions.map(s => ({
        id: s.id,
        name: s.name,
        condition: s.condition,
        notes: s.notes,
        bitrate: s.bitrate,
        sourceMode: s.sourceMode,
        createdAt: s.createdAt,
        frameCount: s.frames.length
      }));
    },
    delete(id) {
      if (this.activeId === id) this.stop();
      this.sessions = this.sessions.filter(s => s.id !== id);
      this.persist();
    },
    export(id, fmt) {
      const s = this.sessions.find(x => x.id === id);
      if (!s) return "";
      const safeName = (s.name || "capture").replace(/[^a-zA-Z0-9_-]+/g, "_");
      if (fmt === "csv") {
        const lines = ["timestamp_ms,can_id,extended,dlc,data_hex,source_mode"];
        for (const f of s.frames) {
          lines.push(`${f.ts},${hexId(f.id, (f.flags & 1) !== 0)},${(f.flags & 1) !== 0},${f.dlc},"${f.hex}",${f.mode || s.sourceMode}`);
        }
        const csv = lines.join("\n");
        downloadFile(`${safeName}_${id}.csv`, csv, "text/csv");
        return csv;
      }
      if (fmt === "bin") {
        const buf = new ArrayBuffer(s.frames.length * 20);
        const dv = new DataView(buf);
        s.frames.forEach((f, idx) => {
          const off = idx * 20;
          dv.setFloat64(off, f.ts, true);
          dv.setUint32(off + 8, f.id >>> 0, true);
          dv.setUint8(off + 12, f.flags & 0xff);
          dv.setUint8(off + 13, f.dlc & 0xff);
          const bytes = parseHexBytes(f.hex);
          for (let i = 0; i < 6; i++) dv.setUint8(off + 14 + i, bytes[i]);
        });
        downloadFile(`${safeName}_${id}.bin`, buf, "application/octet-stream");
        return `Binary exported: ${safeName}_${id}.bin (${buf.byteLength} bytes)`;
      }
      const json = JSON.stringify({ session: { id: s.id, name: s.name, condition: s.condition, notes: s.notes, bitrate: s.bitrate, sourceMode: s.sourceMode }, frames: s.frames }, null, 2);
      downloadFile(`${safeName}_${id}.json`, json, "application/json");
      return json;
    }
  };

  function loadSessions() {
    try {
      const raw = localStorage.getItem(SESSIONS_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.map(s => ({ ...s, frames: Array.isArray(s.frames) ? s.frames : [] })) : [];
    } catch (_e) {
      return [];
    }
  }
  recorder.init();

  // ---------- Replay ----------
  let replayTimer = null;
  let replaying = false;

  function stopReplay(sessionId) {
    if (replayTimer) { clearInterval(replayTimer); replayTimer = null; }
    const was = replaying;
    replaying = false;
    if (was) emit("replayState", { active: false, sessionId: sessionId || 0 });
  }

  function startReplay(sessionId) {
    stopReplay(sessionId);
    const s = recorder.sessions.find(x => x.id === sessionId);
    if (!s || !s.frames.length) {
      emit("toast", { text: "No frames in selected session", bad: true });
      return;
    }
    replaying = true;
    analyzer.clear();
    emit("replayState", { active: true, sessionId });
    let offset = 0;
    replayTimer = setInterval(() => {
      if (!replaying || offset >= s.frames.length) {
        stopReplay(sessionId);
        return;
      }
      const slice = s.frames.slice(offset, offset + 25);
      offset += slice.length;
      const ui = slice.map(row => {
        const ext = (row.flags & 1) !== 0;
        const b = parseHexBytes(row.hex);
        analyzer.feed(row.ts, row.id, ext, row.dlc, b);
        return {
          ts: row.ts,
          id: row.id,
          hexId: hexId(row.id, ext),
          ext,
          dlc: row.dlc,
          hex: row.hex,
          mode: "REPLAY",
          b
        };
      });
      emit("canFrames", { mode: "REPLAY", frames: ui });
    }, 150);
  }

  // ---------- SimEngine (port of SimEngine.java) ----------
  const bootTime = Date.now();
  const sim = {
    running: false,
    canRunning: true,
    bitrate: 500000,
    locked: false,
    hazard: false,
    armed: false,
    armEndsAt: 0,
    refRoll: 0,
    refPitch: 0,
    roll: 0,
    pitch: 0,
    imuOk: true,
    relayMask: 0,
    alarmState: 0,
    alarmCount: 0,
    rxCount: 0,
    tickPhase: 0,
    timer: null,
    patTimer: null,
    patActive: false,
    patMask: 0,
    secCfg: {
      tiltDeg: 5.0,
      debounceMs: 400,
      pulseMs: 300,
      cooldownMs: 10000,
      maxRepeats: 3,
      hornVerified: false
    },
    cal: { saved: false, mask: 0, progress: 0, quality: 0, error: "" },
    rxPkts: 0,
    txPkts: 0,
    lastCmd: "--",

    start() {
      if (this.running) { this.emitState(); return; }
      this.running = true;
      this.emitState();
      this.emitEvent(1, "[SIM] Connected to simulated ESP32 RideX v2.0");
      this.emitSecConfig();
      this.emitDiag();
      this.emitCal();
      this.timer = setInterval(() => this.tick(), 100);
    },

    stop() {
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      this.stopPattern();
      this.running = false;
      this.armed = false;
      emit("state", {
        st: "DISCONNECTED",
        note: "Simulation stopped",
        name: "DeviceX RideX v2.0",
        addr: "",
        uid: "",
        fw: "",
        slot: 1,
        auth: false,
        want: false,
        retry: 0,
        sim: false
      });
    },

    stopPattern() {
      if (this.patTimer) { clearInterval(this.patTimer); this.patTimer = null; }
      this.patActive = false;
    },

    startPattern(hz, dur, delay, mask) {
      this.stopPattern();
      const safeHz = Math.max(1, Math.min(5, hz || 4));
      const period = Math.max(100, Math.round(1000 / (safeHz * 2)));
      const patRelayBits = [7, 8, 9, 10, 5, 6]; // L_DRL, R_DRL, L_IND, R_IND, FOG, HB
      let bits = 0;
      for (let i = 0; i < patRelayBits.length; i++) {
        if (mask & (1 << i)) bits |= 1 << patRelayBits[i];
      }
      this.patActive = true;
      this.patMask = mask;
      let on = false;
      this.patTimer = setInterval(() => {
        if (!this.running || !this.patActive) { this.stopPattern(); return; }
        on = !on;
        if (on) this.relayMask |= bits;
        else this.relayMask &= ~bits;
        this.emitRelay();
      }, period);
      this.emitEvent(21, `[SIM] Pattern started (${safeHz} Hz)`);
      this.emitRelay();
    },

    emitEvent(id, text) {
      emit("event", { id, ms: Date.now() - bootTime, text, old: false });
    },

    emitAck(id, ok, text) {
      emit("cmd", { id, name: CMD_NAMES[id] || `CMD_${id}`, ok, text: text || "" });
    },

    emitState() {
      emit("state", {
        st: "CONNECTED",
        note: "SIMULATED MODE",
        name: "DeviceX-RideX-SIM",
        addr: "SIM:00:00:00",
        uid: "SIM001",
        fw: "2.0.0-SIM",
        slot: 1,
        auth: true,
        want: false,
        retry: 0,
        sim: true
      });
      this.emitRelay();
      this.emitSec();
      this.emitCanStats();
    },

    emitRelay() {
      const armLeft = this.armed ? Math.max(0, Math.ceil((this.armEndsAt - Date.now()) / 1000)) : 0;
      if (this.armed && armLeft === 0) this.armed = false;
      emit("relay", {
        mask: this.relayMask,
        armed: this.armed,
        locked: this.locked,
        pat: this.patActive,
        ota: false,
        mustChange: false,
        hazard: this.hazard,
        patMask: this.patMask,
        armLeft,
        sim: true
      });
    },

    emitSec() {
      const rel = this.locked ? Math.hypot(this.roll - this.refRoll, this.pitch - this.refPitch) : 0;
      const prot = !this.locked ? 0 : (this.imuOk ? 1 : 2);
      emit("sec", {
        locked: this.locked,
        prot,
        alarm: this.alarmState,
        refValid: this.locked,
        hornVerified: this.secCfg.hornVerified,
        refRoll: this.refRoll,
        refPitch: this.refPitch,
        relAngle: Math.round(rel * 100) / 100,
        alarmCount: this.alarmCount,
        sim: true
      });
    },

    emitSecConfig() {
      emit("secConfig", { ...this.secCfg });
    },

    emitCanStats() {
      emit("canStats", {
        state: this.canRunning ? 1 : 0,
        bitrate: this.bitrate,
        listenOnly: true,
        autoDetect: -1,
        rxFrames: this.rxCount,
        rxExt: 0,
        rxErr: 0,
        txErr: 0,
        busErr: 0,
        arbLost: 0,
        dropped: 0,
        sim: true
      });
    },

    emitDiag() {
      emit("diag", {
        fw: this.running ? "2.0.0-SIM" : "Offline",
        up: Date.now() - bootTime,
        heap: 214016,
        boots: 1,
        i2c: this.running && this.imuOk,
        addr: this.running ? 0x68 : 0,
        who: this.running && this.imuOk ? 0x70 : 0,
        lastCmd: this.lastCmd
      });
      emit("link", {
        rx: this.rxPkts,
        tx: this.txPkts,
        crc: 0,
        rtt: this.running ? 14 : -1,
        lastCmd: this.lastCmd
      });
    },

    emitCal() {
      emit("cal", { ...this.cal });
    },

    command(id) {
      if (!this.running) return;
      this.txPkts++;
      this.rxPkts++;
      this.lastCmd = CMD_NAMES[id] || `CMD_${id}`;

      if (id >= C.MAIN_ON && id <= C.R_IND_OFF) {
        const r = Math.floor((id - 1) / 2);
        const on = (id & 1) === 1;
        if (on) this.relayMask |= 1 << r;
        else this.relayMask &= ~(1 << r);
      } else if (id === C.QUICK_START) {
        this.relayMask |= (1 << 0) | (1 << 1);
      } else if (id === C.ALL_OFF) {
        this.relayMask = 0;
        this.hazard = false;
        this.armed = false;
        this.stopPattern();
      } else if (id === C.HAZARD_ON) {
        this.hazard = true;
        this.relayMask |= (1 << 9) | (1 << 10);
      } else if (id === C.HAZARD_OFF) {
        this.hazard = false;
        this.relayMask &= ~((1 << 9) | (1 << 10));
      } else if (id === C.ARM_START) {
        this.armed = true;
        this.armEndsAt = Date.now() + 10000;
        this.emitEvent(22, "[SIM] Starter armed for 10 s");
      } else if (id === C.IGN_ON) {
        if (!this.armed) { this.emitAck(id, false, "Starter is not armed"); return; }
        this.relayMask |= 1 << 2;
      } else if (id === C.IGN_OFF) {
        this.relayMask &= ~(1 << 2);
      } else if (id === C.HORN_PRESS) {
        this.relayMask |= (1 << 3) | (1 << 4);
      } else if (id === C.HORN_RELEASE) {
        this.relayMask &= ~((1 << 3) | (1 << 4));
      } else if (id === C.LOCK) {
        if (!this.imuOk) {
          emit("toast", { text: "SIMULATED: Lock failed - IMU unavailable", bad: true });
          this.emitAck(id, false, "Motion sensor not available");
          return;
        }
        this.relayMask = 0;
        this.hazard = false;
        this.armed = false;
        this.stopPattern();
        this.locked = true;
        this.refRoll = this.roll;
        this.refPitch = this.pitch;
        this.alarmState = 0;
        this.emitEvent(22, "[SIM] Locked (ref saved)");
      } else if (id === C.UNLOCK) {
        this.locked = false;
        this.alarmState = 0;
        this.emitEvent(23, "[SIM] Unlocked");
      } else if (id === C.SEC_ALARM_ACK) {
        this.alarmState = 0;
        this.emitEvent(23, "[SIM] Security alarm acknowledged");
      } else if (id === C.CAN_START) {
        this.canRunning = true;
        this.emitEvent(31, "[SIM] CAN listen-only started");
      } else if (id === C.CAN_STOP) {
        this.canRunning = false;
        this.emitEvent(32, "[SIM] CAN stopped");
      } else if (id === C.CUSTOM_STOP) {
        this.stopPattern();
        this.emitEvent(21, "[SIM] Pattern stopped");
      } else if (id >= C.MODE_12A && id <= C.MODE_FJ_CUSTOM) {
        this.relayMask = (this.relayMask & 0x1f) | (1 << 7) | (1 << 8);
        this.relayMask &= ~((1 << 5) | (1 << 6) | (1 << 9) | (1 << 10));
        this.hazard = false;
        if (id === C.MODE_12B || id === C.MODE_34 || id === C.MODE_SYNC) this.relayMask |= 1 << 5;
        if (id === C.MODE_SYNC || id === C.MODE_ALTER) this.relayMask |= 1 << 6;
        if (id === C.MODE_5) { this.hazard = true; this.relayMask |= (1 << 9) | (1 << 10); }
      }
      this.emitAck(id, true, "");
      this.emitRelay();
      this.emitSec();
      this.emitCanStats();
    },

    tick() {
      if (!this.running) return;
      this.tickPhase++;
      const now = Date.now();
      this.rxPkts++;

      if (this.armed && now >= this.armEndsAt) {
        this.armed = false;
        this.relayMask &= ~(1 << 2);
        this.emitRelay();
      }

      const rel = Math.hypot(this.roll - this.refRoll, this.pitch - this.refPitch);
      if (this.locked && this.imuOk && rel >= this.secCfg.tiltDeg && this.alarmState === 0) {
        this.alarmState = 1;
        this.alarmCount++;
        this.emitEvent(28, `[SIM] Tilt alarm triggered (${rel.toFixed(1)}°)`);
      }

      if (this.tickPhase % 2 === 0) {
        const vib = 0.03 + 0.01 * Math.sin(this.tickPhase * 0.4);
        // app.js expects event type "telem" (note SimEngine.java emits "telemetry")
        emit("telem", {
          seq: this.tickPhase,
          ms: now - bootTime,
          valid: this.imuOk ? 0 : 4,
          flags: 0,
          roll: this.roll,
          pitch: this.pitch,
          total: Math.hypot(this.roll, this.pitch),
          ax: 0.01,
          ay: 0,
          az: 1,
          gx: 0.1,
          gy: -0.1,
          gz: 0,
          lon: 0.02 * Math.sin(this.tickPhase * 0.12),
          lat: 0.01 * Math.cos(this.tickPhase * 0.1),
          vib,
          temp: 32.5 + 0.3 * Math.sin(this.tickPhase * 0.05),
          peak: 1.05,
          sim: true
        });
      }

      if (this.tickPhase % 5 === 0) {
        this.emitSec();
        this.emitCanStats();
        if (this.armed) this.emitRelay();
      }

      if (this.canRunning && !replaying) {
        // FICTIONAL / TEST CAN DATASET ONLY - NOT REAL NS400Z DATA
        const rpm = Math.round(1450 + 350 * Math.sin(this.tickPhase * 0.15));
        const spd = Math.round(Math.max(0, 38 + 18 * Math.sin(this.tickPhase * 0.08)));
        const ctr = this.tickPhase & 0x0f;
        const frames = [
          makeSimFrame(now - bootTime, 0x110, [(rpm >> 8) & 0xff, rpm & 0xff, (this.tickPhase * 3) & 0x7f, ctr, 0, 0, 0, (ctr ^ 0xa5) & 0xff]),
          makeSimFrame(now - bootTime, 0x220, [spd, 0, 0, 0, this.relayMask & 0xff, (this.relayMask >> 8) & 0xff, ctr, 0])
        ];
        if (this.tickPhase % 5 === 0) {
          frames.push(makeSimFrame(now - bootTime, 0x330, [78 + (this.tickPhase % 5), 65, 128, 0, 0, 0, 0, 0]));
        }
        this.rxCount += frames.length;
        for (const f of frames) {
          analyzer.feed(f.ts, f.id, f.ext, f.dlc, f.b);
          recorder.enqueue(f.ts, f.id, f.ext, f.dlc, f.b, "SIMULATED");
        }
        emit("canFrames", { mode: "SIMULATED", frames });
      }
    }
  };

  function makeSimFrame(ts, id, b) {
    return {
      ts,
      id,
      hexId: hexId(id, false),
      ext: false,
      dlc: 8,
      hex: formatBytes(b, 8),
      mode: "SIMULATED",
      b
    };
  }

  function handleCal(op) {
    if (op === 0) {
      sim.cal = { saved: false, mask: 0, progress: 10, quality: 0, error: "Hold bike upright and tap Upright." };
    } else if (op >= 1 && op <= 5) {
      const mask = sim.cal.mask | (1 << op);
      const done = countBits(mask & 0x3e);
      sim.cal = { saved: false, mask, progress: done * 20, quality: done === 5 ? 96 : done * 18, error: "" };
    } else if (op === 6) {
      const done = countBits(sim.cal.mask & 0x3e);
      sim.cal.error = done < 5 ? "Capture all 5 positions before calculating." : "Calibration matrix ready (96% quality).";
      sim.cal.progress = done * 20;
      sim.cal.quality = done === 5 ? 96 : done * 18;
    } else if (op === 7) {
      sim.cal.saved = true;
      sim.cal.error = "Calibration saved (SIMULATED).";
      sim.emitEvent(16, "[SIM] Calibration saved");
    } else if (op === 8) {
      sim.cal = { saved: false, mask: 0, progress: 0, quality: 0, error: "Calibration reset." };
    }
    sim.emitCal();
  }

  function pickFirmwareFile() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".bin";
    input.onchange = () => {
      const f = input.files && input.files[0];
      if (!f) return;
      emit("otaFile", { version: f.name, size: f.size });
      emit("ota", { phase: "ready", pct: 0, text: `Selected ${f.name} (${f.size} B). Real flashing requires the Android app + Bluetooth SPP.` });
    };
    input.click();
  }

  // ---------- DXNative public interface ----------
  window.DXNative = {
    call(method, jsonStr) {
      let a = {};
      try { a = jsonStr ? JSON.parse(jsonStr) : {}; } catch (_e) {}

      switch (method) {
        case "get": {
          try { return localStorage.getItem(PREF_PREFIX + a.k) || ""; } catch (_e) { return ""; }
        }
        case "set": {
          try { localStorage.setItem(PREF_PREFIX + a.k, String(a.v ?? "")); } catch (_e) {}
          return "";
        }
        case "info":
          return "2.0.0";
        case "simStart":
          sim.start();
          return "";
        case "simStop":
          sim.stop();
          return "";
        case "simTilt":
          sim.roll = Number(a.roll) || 0;
          sim.pitch = Number(a.pitch) || 0;
          sim.emitSec();
          return "";
        case "simImu":
          sim.imuOk = !!a.ok;
          sim.emitSec();
          sim.emitDiag();
          return "";
        case "cmd":
          if (sim.running) sim.command(Number(a.id));
          else emit("toast", { text: "Connect or start Simulation Mode first", bad: true });
          return "";
        case "hold":
          if (sim.running) sim.command(Number(a.id));
          return "";
        case "pattern":
          if (sim.running) sim.startPattern(Number(a.hz), Number(a.dur), Number(a.delay), Number(a.mask));
          else emit("toast", { text: "Connect or start Simulation Mode first", bad: true });
          return "";
        case "secConfig":
          sim.secCfg = {
            tiltDeg: Number(a.tiltDeg) || 5.0,
            debounceMs: Number(a.debounceMs) || 400,
            pulseMs: Number(a.pulseMs) || 300,
            cooldownMs: Number(a.cooldownMs) || 10000,
            maxRepeats: Number(a.maxRepeats) || 3,
            hornVerified: !!a.hornVerified
          };
          sim.emitSecConfig();
          sim.emitSec();
          return "";
        case "canStart":
          if (typeof a.br === "number" && BITRATES[a.br]) sim.bitrate = BITRATES[a.br];
          sim.command(C.CAN_START);
          return "";
        case "canStop":
          sim.command(C.CAN_STOP);
          return "";
        case "canBitrate":
          if (typeof a.br === "number" && BITRATES[a.br]) sim.bitrate = BITRATES[a.br];
          sim.emitCanStats();
          return "";
        case "canAutoDetect":
          sim.emitEvent(31, `[SIM] Auto-detected ${sim.bitrate / 1000} kbps (listen-only)`);
          sim.emitCanStats();
          return "";
        case "canClearStats":
          analyzer.clear();
          sim.rxCount = 0;
          sim.emitCanStats();
          return "ok";
        case "canSummary":
          return JSON.stringify({ ids: analyzer.summaryList() });
        case "recStart": {
          const mode = sim.running ? "SIMULATED" : "LIVE";
          const sid = recorder.start(a.name, a.condition, a.notes, a.bitrate || sim.bitrate, mode);
          return JSON.stringify({ sessionId: sid });
        }
        case "recPause":
          recorder.pause(!!a.paused);
          return "";
        case "recStop":
          recorder.stop();
          return "";
        case "recStats":
          return JSON.stringify(recorder.stats());
        case "recSessions":
          return JSON.stringify({ sessions: recorder.list() });
        case "recDelete":
          recorder.delete(Number(a.sessionId));
          return "";
        case "recExport":
          recorder.export(Number(a.sessionId), String(a.format || "json"));
          return "";
        case "replayStart":
          startReplay(Number(a.sessionId));
          return "";
        case "replayStop":
          stopReplay();
          return "";
        case "diag":
          sim.emitDiag();
          return "";
        case "cal":
          handleCal(Number(a.op));
          return "";
        case "bt":
          // Expose the built-in simulator in the Bluetooth Devices picker for web preview.
          emit("found", { addr: "SIM:00:00:00", name: "DeviceX-RideX-SIM (Web Simulator)", paired: true, rssi: -35 });
          emit("toast", { text: "Browser preview has no Bluetooth SPP — select the simulator", bad: false });
          return "";
        case "connect":
          if (a.addr === "SIM:00:00:00") sim.start();
          else emit("toast", { text: "Direct Bluetooth SPP requires the Android APK", bad: true });
          return "";
        case "disconnect":
        case "logout":
          sim.stop();
          return "";
        case "setName":
          emit("toast", { text: "Device rename requires a live Bluetooth controller", bad: true });
          return "";
        case "setPassword":
          emit("toast", { text: "Password change requires a live Bluetooth controller", bad: true });
          return "";
        case "otaPick":
          pickFirmwareFile();
          return "";
        case "otaStart":
          emit("ota", { phase: "failed", pct: 0, text: "OTA flashing requires a live Bluetooth SPP connection to the ESP32." });
          return "";
        case "share": {
          const text = String(a.text || "");
          const title = String(a.title || "devicex-export").replace(/[^a-zA-Z0-9_-]+/g, "_");
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
          }
          downloadFile(`${title}.txt`, text, "text/plain");
          emit("toast", { text: "Exported file and copied to clipboard", bad: false });
          return "";
        }
        default:
          return "";
      }
    }
  };

  setTimeout(() => {
    sim.emitSecConfig();
    sim.emitDiag();
    sim.emitCal();
  }, 0);
})();
