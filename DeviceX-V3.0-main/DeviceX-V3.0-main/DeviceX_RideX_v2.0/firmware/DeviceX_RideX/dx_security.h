// Independent Motorcycle Security Centre
// Persists lock state and parked reference orientation in NVS.
// Operates autonomously even when Bluetooth is disconnected.
#pragma once
#include <stdint.h>
#include "dx_imu.h"

enum SecProtectionState : uint8_t {
  SEC_PROT_UNLOCKED = 0,
  SEC_PROT_ACTIVE   = 1,
  SEC_PROT_DEGRADED = 2   // locked, but IMU unavailable or reference invalid
};

enum SecAlarmState : uint8_t {
  SEC_ALM_IDLE     = 0,
  SEC_ALM_PULSING  = 1,
  SEC_ALM_COOLDOWN = 2
};

struct SecurityConfig {
  float tiltDeg = 5.0f;
  uint16_t debounceMs = 400;
  uint16_t pulseMs = 300;
  uint16_t cooldownMs = 10000;
  uint8_t maxRepeats = 3;
  uint8_t hornVerified = 0; // MUST remain 0 until horn circuit is bench-tested with dummy load
};

struct SecurityStore {
  uint32_t magic;
  uint8_t locked;
  uint8_t refValid;
  uint8_t pad[2];
  float refRoll;
  float refPitch;
  uint32_t crc;
};

class SecurityManager {
 public:
  SecurityConfig cfg;
  bool locked = false;
  bool refValid = false;
  bool degraded = false;
  bool recoveredBoot = false;
  float refRoll = 0.0f;
  float refPitch = 0.0f;
  float relAngle = 0.0f;
  SecAlarmState alarmState = SEC_ALM_IDLE;
  uint8_t alarmRepeats = 0;
  uint32_t alarmCount = 0;
  uint32_t lastAlarmMs = 0;
  bool hornRequested = false;
  bool eventPendingTrigger = false;
  bool eventPendingDegraded = false;
  bool eventPendingRecovered = false;

  void begin();
  uint8_t lock(const Imu &imu, uint32_t nowMs);
  uint8_t unlock();
  void ackAlarm();
  uint8_t setConfig(const SecurityConfig &nc);
  SecProtectionState protectionState(const Imu &imu, uint32_t nowMs) const;
  void tick(const Imu &imu, uint32_t nowMs);

 private:
  static const uint32_t MAGIC = 0x44585332; // "DXS2"
  uint32_t tiltSince = 0;
  uint32_t stateAt = 0;
  bool bootChecked = false;
  bool saveState();
  static float wrapDeg(float d);
};
