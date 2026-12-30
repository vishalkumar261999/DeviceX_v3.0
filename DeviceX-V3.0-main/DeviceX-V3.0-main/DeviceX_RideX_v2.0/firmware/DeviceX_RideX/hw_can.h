// ESP32 TWAI (CAN) Hardware Driver - STRICT LISTEN-ONLY MODE
// Uses SN65HVD230 transceiver on GPIO18 (TX) and GPIO34 (RX).
// Never transmits any CAN frames in v2.0 initial discovery mode.
#pragma once
#include <stdint.h>
#include <stdbool.h>

enum CanBitrate : uint8_t {
  CAN_BR_125K = 0,
  CAN_BR_250K = 1,
  CAN_BR_500K = 2,
  CAN_BR_1M   = 3,
  CAN_BR_COUNT = 4
};

enum CanCtrlState : uint8_t {
  CAN_ST_STOPPED = 0,
  CAN_ST_RUNNING = 1,
  CAN_ST_BUS_OFF = 2,
  CAN_ST_RECOVERING = 3,
  CAN_ST_AUTODETECT = 4
};

struct CanFrame {
  uint32_t tsMs;
  uint32_t id;
  uint8_t flags;   // bit0 = extended (29-bit), bit1 = RTR
  uint8_t dlc;
  uint8_t data[8];
};

struct CanStats {
  uint8_t state;        // CanCtrlState
  uint8_t bitrateIdx;   // CanBitrate
  uint8_t listenOnly;   // always 1 in listen-only mode
  uint8_t autoDetectResult; // 0xFF = none/in-progress, else CanBitrate
  uint32_t rxFrames;
  uint32_t rxExtFrames;
  uint32_t rxErrors;
  uint32_t txErrors;
  uint32_t busErrors;
  uint32_t arbLost;
  uint32_t droppedFrames;
};

class CanDriver {
 public:
  bool begin(CanBitrate br = CAN_BR_500K);
  void stop();
  bool setBitrate(CanBitrate br);
  void startAutoDetect();
  void tickAutoDetect(uint32_t nowMs);
  bool readFrame(CanFrame &out);
  CanStats getStats() const;
  bool isRunning() const { return running; }
  CanBitrate currentBitrate() const { return bitrate; }
  static uint32_t bitrateBps(CanBitrate br);

 private:
  bool running = false;
  bool autoDetecting = false;
  uint8_t autoIdx = 0;
  uint32_t autoAt = 0;
  uint32_t autoStartRx = 0;
  uint32_t autoStartErr = 0;
  uint8_t autoFound = 0xFF;
  CanBitrate bitrate = CAN_BR_500K;
  uint32_t rxCount = 0;
  uint32_t rxExtCount = 0;
  uint32_t dropped = 0;

  bool installAndStart(CanBitrate br);
  void uninstall();
};
