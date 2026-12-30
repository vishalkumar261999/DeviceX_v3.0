// Control logic: login, commands, relays, safety, patterns, telemetry, CAN Explorer, Security, OTA.
// Runs in ONE control task so Bluetooth commands, relays, security and update steps never race.
#pragma once
#include "config.h"
#include "dx_frame.h"
#include "dx_hal.h"
#include "dx_imu.h"
#include "dx_security.h"
#include "hw_can.h"

struct Config {
  uint8_t telemHz = 4; uint16_t ignMaxMs = 3000, hornMaxMs = 8000; uint8_t hornGapMs = 20;
  uint8_t linkPolicy = 0;                 // 0 = keep lights on link loss, 1 = turn lights off
  uint8_t fallDeg = 60, impactX10 = 40, brakeX100 = 45, vibX100 = 60, tiltDeg = 45;
  uint8_t patHz = 4; uint16_t patDurMs = 1000, patDelayMs = 3000; uint8_t patMask = 0x03;  // bits: L_DRL R_DRL L_IND R_IND FOG HB
  uint8_t devIndex = 1;
};
void configWrite(const Config &c, Writer &w);
bool configRead(Config &c, Reader &r);

class RelayManager {
 public:
  uint16_t mask = 0; uint32_t cycles[RLY_COUNT] = {0};
  void begin();
  uint8_t set(uint8_t r, bool on, uint32_t now);   // DXE_ code, 0 = ok
  bool isOn(uint8_t r) const { return mask >> r & 1; }
 private:
  uint32_t offAt[RLY_COUNT] = {0};
};

struct Hold {
  bool on = false, hasEnded = false; uint8_t id = 0, endedId = 0; uint32_t start = 0, last = 0, endAt = 0;
  void end(uint32_t now) { if (on) { on = false; hasEnded = true; endedId = id; endAt = now; } }
};

struct LogItem { uint8_t id; uint8_t pad; uint16_t boot; uint32_t ms; uint16_t arg; uint16_t pad2; };

class DxCore {
 public:
  Imu imu;
  RelayManager relays;
  Config cfg;
  SecurityManager sec;
  CanDriver can;

  void begin();
  void onConnect();
  void onDisconnect();
  void onBytes(const uint8_t *d, size_t n);
  void onImu(const ImuSample &s) { imu.feed(s, hal::ms()); }
  void onCanFrame(const CanFrame &cf);
  void tick();                              // every 10 ms
  void resetPassword();                     // only from the USB serial port
  bool authenticated() const { return authed; }
  bool otaActive() const { return ota; }
  void logEvent(uint8_t id, uint16_t arg = 0);

 private:
  enum { H_IGN, H_HGND, H_HPOS, H_HORN, H_COUNT };
  FrameParser parser; bool linked = false, authed = false, mustChange = true;
  uint32_t linkAt = 0, lastRx = 0, telemAt = 0, armedAt = 0; bool armed = false;
  uint8_t key[32], sess[32], nc[16], ns[16], uid[6]; char name[21]; bool helloDone = false;
  uint8_t authFails = 0; uint32_t authBlockAt = 0; bool authBlocked = false;
  uint16_t txSeq = 0, telemSeq = 0, canBatchSeq = 0;
  struct Seen { uint16_t seq; uint8_t type, resp, code; bool used; } seen[16]; uint8_t seenAt = 0;
  uint16_t relaySeq[RLY_COUNT]; bool relaySeqOk[RLY_COUNT];
  float tokens = CMD_BURST; uint32_t tokenAt = 0;
  Hold hold[H_COUNT]; uint32_t hornPosAt = 0, hornGndOffAt = 0; bool hornPosWait = false, hornGndWait = false;
  bool pat = false, patLit = false; uint32_t patStart = 0; Config patCfg;
  bool hazard = false; uint32_t hazardAt = 0; bool hazardLit = false;
  uint8_t activeMode = 0;
  bool ota = false; uint32_t otaSize = 0, otaPos = 0, otaLast = 0, rebootAt = 0, confirmAt = 0; uint8_t otaHash[32];
  uint16_t lastMask = 0xFFFF; uint8_t lastFlags = 0xFF; uint32_t stateAt = 0, secAt = 0, canStatsAt = 0;
  uint32_t txDropped = 0, dupes = 0, nacks = 0, conns = 0; uint8_t lastCmd = 0, lastErr = 0; uint32_t boots = 0;
  LogItem log[32]; uint8_t logN = 0, logHead = 0; bool logDirty = false; uint32_t logSaved = 0; bool lastSensorBad = true;

  // Bounded CAN batch buffer for Bluetooth transport
  CanFrame canBuf[CAN_BATCH_MAX];
  uint8_t canBufN = 0;
  uint32_t canBatchAt = 0;
  uint32_t canBtDropped = 0;

  void frame(const Frame &f);
  void send(uint8_t type, const Writer &w, bool canDrop = false);
  void reply(const Frame &f, uint8_t err, uint8_t extra = 0);
  uint8_t command(uint8_t id, Reader &r, uint16_t seq);
  uint8_t press(uint8_t h, uint8_t holdId, uint32_t now);
  void applyHolds(uint32_t now); void releaseHolds(uint32_t now);
  void patternStop(uint8_t why); void patternTick(uint32_t now);
  void hazardTick(uint32_t now); void applyLightMode(uint8_t modeId, uint32_t now);
  void allOff(uint32_t now);
  void flushCanBatch(uint32_t now, bool force);
  void sendCanStats(); void sendSecStatus(); void sendSecConfig();
  void sendTelemetry(uint32_t now); void sendState(bool force); void sendDiag(); void sendCal(); void sendLog(); void sendConfig();
  void sendEvent(const LogItem &e, bool old);
  void otaBegin(const Frame &f); void otaData(const Frame &f); void otaEnd(const Frame &f); void otaFail(uint8_t err); void otaAck(uint8_t st, uint8_t err);
  void applyThresholds(); void saveLog(); void mac(const char *tag, uint8_t out[32]); void loginDone();
  uint8_t stateFlags() const;
};
