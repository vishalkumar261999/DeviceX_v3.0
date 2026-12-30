#include "dx_security.h"
#include "dx_hal.h"
#include "dx_ids.h"
#include "dx_frame.h"
#include "config.h"
#include <math.h>
#include <string.h>

static uint32_t secCrc(const SecurityStore &s) {
  return dxCrc16((const uint8_t *)&s, sizeof(s) - 4);
}

float SecurityManager::wrapDeg(float d) {
  while (d > 180.0f) d -= 360.0f;
  while (d < -180.0f) d += 360.0f;
  return d;
}

void SecurityManager::begin() {
  SecurityConfig sc;
  if (hal::load("seccfg", &sc, sizeof(sc))) {
    if (sc.tiltDeg >= 2.0f && sc.tiltDeg <= 45.0f && sc.debounceMs >= 100 && sc.debounceMs <= 5000 &&
        sc.pulseMs >= 100 && sc.pulseMs <= 2000 && sc.cooldownMs >= 2000 && sc.maxRepeats <= 10) {
      cfg = sc;
    }
  }
  SecurityStore st = {};
  if (hal::load("sec", &st, sizeof(st)) && st.magic == MAGIC && st.crc == secCrc(st)) {
    locked = st.locked == 1;
    refValid = st.refValid == 1;
    refRoll = st.refRoll;
    refPitch = st.refPitch;
    if (locked) {
      recoveredBoot = true;
      bootChecked = false;
    }
  } else {
    // Fallback compatibility with v1.01 lock byte
    uint8_t l = 0;
    if (hal::load("lock", &l, 1) && l == 1) {
      locked = true;
      refValid = false; // v1.01 did not store reference angle -> degraded until re-locked
      degraded = true;
      recoveredBoot = true;
    }
  }
}

bool SecurityManager::saveState() {
  SecurityStore st = {};
  st.magic = MAGIC;
  st.locked = locked ? 1 : 0;
  st.refValid = refValid ? 1 : 0;
  st.refRoll = refRoll;
  st.refPitch = refPitch;
  st.crc = secCrc(st);
  uint8_t l = locked ? 1 : 0;
  hal::save("lock", &l, 1);
  return hal::save("sec", &st, sizeof(st));
}

uint8_t SecurityManager::lock(const Imu &imu, uint32_t nowMs) {
  uint8_t v = imu.validity(nowMs);
  if (v == VALID_NONE || v == VALID_FAIL || v == VALID_STALE) {
    return DXE_SENSOR; // Never claim tilt protection when IMU is unavailable
  }
  refRoll = imu.roll;
  refPitch = imu.pitch;
  refValid = true;
  locked = true;
  degraded = false;
  recoveredBoot = false;
  tiltSince = 0;
  alarmState = SEC_ALM_IDLE;
  alarmRepeats = 0;
  hornRequested = false;
  relAngle = 0.0f;
  if (!saveState()) return DXE_STORAGE;
  return 0;
}

uint8_t SecurityManager::unlock() {
  locked = false;
  degraded = false;
  recoveredBoot = false;
  tiltSince = 0;
  alarmState = SEC_ALM_IDLE;
  alarmRepeats = 0;
  hornRequested = false;
  relAngle = 0.0f;
  if (!saveState()) return DXE_STORAGE;
  return 0;
}

void SecurityManager::ackAlarm() {
  alarmState = SEC_ALM_IDLE;
  alarmRepeats = 0;
  hornRequested = false;
  tiltSince = 0;
}

uint8_t SecurityManager::setConfig(const SecurityConfig &nc) {
  if (nc.tiltDeg < 2.0f || nc.tiltDeg > 45.0f || nc.debounceMs < 100 || nc.debounceMs > 5000 ||
      nc.pulseMs < 100 || nc.pulseMs > 2000 || nc.cooldownMs < 2000 || nc.maxRepeats > 10) {
    return DXE_BAD_PAYLOAD;
  }
  if (!hal::save("seccfg", &nc, sizeof(nc))) return DXE_STORAGE;
  cfg = nc;
  return 0;
}

SecProtectionState SecurityManager::protectionState(const Imu &imu, uint32_t nowMs) const {
  if (!locked) return SEC_PROT_UNLOCKED;
  uint8_t v = imu.validity(nowMs);
  if (!refValid || v == VALID_NONE || v == VALID_FAIL || v == VALID_STALE) return SEC_PROT_DEGRADED;
  return SEC_PROT_ACTIVE;
}

void SecurityManager::tick(const Imu &imu, uint32_t nowMs) {
  if (!locked) {
    hornRequested = false;
    alarmState = SEC_ALM_IDLE;
    return;
  }

  uint8_t v = imu.validity(nowMs);
  bool imuHealthy = (v == VALID_OK || v == VALID_CAL);

  if (recoveredBoot && !bootChecked && nowMs > 1500) {
    bootChecked = true;
    if (refValid && imuHealthy) {
      degraded = false;
      eventPendingRecovered = true;
    } else {
      degraded = true;
      eventPendingDegraded = true;
    }
  }

  if (!refValid || !imuHealthy) {
    if (!degraded && nowMs > 1500) {
      degraded = true;
      eventPendingDegraded = true;
    }
    hornRequested = false;
    tiltSince = 0;
    return;
  }
  degraded = false;

  float dr = wrapDeg(imu.roll - refRoll);
  float dp = wrapDeg(imu.pitch - refPitch);
  relAngle = sqrtf(dr * dr + dp * dp);

  // Vibration rejection: require sustained angular change, not just high-frequency vibration
  bool overThreshold = (relAngle >= cfg.tiltDeg);
  if (overThreshold) {
    if (tiltSince == 0) tiltSince = nowMs ? nowMs : 1;
  } else {
    tiltSince = 0;
  }

  if (alarmState == SEC_ALM_IDLE) {
    hornRequested = false;
    if (tiltSince != 0 && (nowMs - tiltSince) >= cfg.debounceMs) {
      alarmCount++;
      lastAlarmMs = nowMs;
      eventPendingTrigger = true;
      if (cfg.hornVerified && cfg.maxRepeats > 0) {
        alarmState = SEC_ALM_PULSING;
        alarmRepeats = 1;
        stateAt = nowMs;
        hornRequested = true;
      } else {
        // Horn not verified or repeats=0: enter cooldown without activating horn
        alarmState = SEC_ALM_COOLDOWN;
        alarmRepeats = cfg.maxRepeats;
        stateAt = nowMs;
        hornRequested = false;
      }
    }
  } else if (alarmState == SEC_ALM_PULSING) {
    if (!cfg.hornVerified || (nowMs - stateAt) >= cfg.pulseMs) {
      hornRequested = false;
      alarmState = SEC_ALM_COOLDOWN;
      stateAt = nowMs;
    } else {
      hornRequested = true;
    }
  } else if (alarmState == SEC_ALM_COOLDOWN) {
    hornRequested = false;
    if ((nowMs - stateAt) >= cfg.cooldownMs) {
      if (overThreshold && cfg.hornVerified && alarmRepeats < cfg.maxRepeats) {
        alarmRepeats++;
        alarmState = SEC_ALM_PULSING;
        stateAt = nowMs;
        hornRequested = true;
      } else {
        alarmState = SEC_ALM_IDLE;
        alarmRepeats = 0;
        tiltSince = 0;
      }
    }
  }
}
