# Motorcycle Security Centre Guide

## How It Works
- **Independent Operation:** `dx_security.cpp` runs inside the ESP32 `controlTask` every 10 ms, regardless of whether Bluetooth is connected.
- **Locking:** When you press **LOCK**, the ESP32 checks IMU health (`VALID_OK` or `VALID_CAL`). If the IMU is missing or failed, it refuses to claim tilt protection (`DXE_SENSOR`). Otherwise it captures the current `roll` and `pitch` as the parked reference and saves both to NVS (`"sec"`).
- **5° Relative Tilt Detection:** While locked, the ESP32 computes `relAngle = sqrt((roll - refRoll)^2 + (pitch - refPitch)^2)`. If `relAngle >= tiltDeg` (default `5.0°`) continuously for `debounceMs` (default `400 ms`), a tilt event is triggered.
- **Power Loss & Restart Recovery:** On reboot, `SecurityManager::begin()` restores `locked` and the saved parked reference from NVS without overwriting it. If the IMU is healthy, protection resumes as `ACTIVE`; if the IMU is unavailable, it reports `DEGRADED`.

## Safe Horn Alarm Testing
1. By default, `hornVerified = 0` (silent alarm: events & phone notifications only).
2. Connect a **12 V test lamp or resistive dummy load** in place of the motorcycle horn.
3. Test `HORN GND` and `HORN +12V` individually in **Diagnostics**.
4. Only after verifying polarity and current draw, enable `Horn Circuit Verified = YES` in **Security -> Save Security Config**.
5. Controlled pulsing (`pulseMs = 300 ms`, `cooldownMs = 10000 ms`, `maxRepeats = 3`) prevents battery drain.

## Limitations
A 5° relative tilt sensor detects lifting off the side stand, tipping, or rolling on uneven ground, but **does not** detect flat-bed lifting where the motorcycle remains at the exact same roll/pitch angle.
