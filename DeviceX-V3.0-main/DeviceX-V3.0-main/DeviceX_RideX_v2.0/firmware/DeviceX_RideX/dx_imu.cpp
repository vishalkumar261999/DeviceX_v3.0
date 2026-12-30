#include "dx_imu.h"
#include "dx_hal.h"
#include "dx_ids.h"
#include "dx_frame.h"
#include <math.h>
static V3 operator+(V3 a, V3 b) { a.x += b.x; a.y += b.y; a.z += b.z; return a; }
static V3 operator-(V3 a, V3 b) { a.x -= b.x; a.y -= b.y; a.z -= b.z; return a; }
static V3 operator*(V3 a, float k) { a.x *= k; a.y *= k; a.z *= k; return a; }
static float dot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V3 cross(V3 a, V3 b) { V3 r; r.x = a.y*b.z - a.z*b.y; r.y = a.z*b.x - a.x*b.z; r.z = a.x*b.y - a.y*b.x; return r; }
static float len(V3 a) { return sqrtf(dot(a, a)); }
static V3 norm(V3 a) { float l = len(a); return l > 1e-6f ? a * (1 / l) : a; }
static const float DEG = 57.29578f;
static const int CAL_SAMPLES = 150;
static uint32_t calCrc(const CalData &c) { return dxCrc16((const uint8_t *)&c, sizeof c - 4); }

// Bike axes after rotation: x = forward, y = left, z = up.
void Imu::identity() { memset(&cal, 0, sizeof cal); for (int i = 0; i < 3; i++) cal.R[i][i] = 1; }
void Imu::begin() {
  CalData c;
  if (hal::load("cal", &c, sizeof c) && c.magic == MAGIC && c.crc == calCrc(c)) cal = c; else identity();
}
V3 Imu::rot(const V3 &v) const {
  V3 r; r.x = cal.R[0][0]*v.x + cal.R[0][1]*v.y + cal.R[0][2]*v.z;
  r.y = cal.R[1][0]*v.x + cal.R[1][1]*v.y + cal.R[1][2]*v.z; r.z = cal.R[2][0]*v.x + cal.R[2][1]*v.y + cal.R[2][2]*v.z; return r;
}
void Imu::setFlag(uint16_t f, bool on) { if (on && !(flags & f)) newEvents |= f; flags = on ? flags | f : flags & ~f; }
uint8_t Imu::validity(uint32_t now) const {
  if (!everOk) return VALID_NONE;
  if (fails > 5) return VALID_FAIL;
  if (now - lastMs > 500) return VALID_STALE;
  return calibrated() ? VALID_OK : VALID_CAL;
}
void Imu::feed(const ImuSample &s, uint32_t now) {
  if (!s.ok) { if (fails < 1000) fails++; if (fails > 5) { upValid = false; flags = 0; } return; }
  bool wasFailed = fails > 5; fails = 0; everOk = true; lastMs = now;
  float dt = last ? (now - last) * 0.001f : 0.01f; last = now;
  if (dt > 0.2f || wasFailed) { upValid = false; dt = 0.01f; }
  temp = s.temp;

  if (calCapturing) {   // collect raw sensor data for the current position
    if (!samples) { sumA = sumG = V3(); minA = maxA = s.a; maxG = V3(); }
    sumA = sumA + s.a; sumG = sumG + s.g; samples++;
    minA.x = fminf(minA.x, s.a.x); minA.y = fminf(minA.y, s.a.y); minA.z = fminf(minA.z, s.a.z);
    maxA.x = fmaxf(maxA.x, s.a.x); maxA.y = fmaxf(maxA.y, s.a.y); maxA.z = fmaxf(maxA.z, s.a.z);
    V3 dg = s.g - (sumG * (1.0f / samples)); if (len(dg) > len(maxG)) maxG = dg;
    uint8_t p = samples * 100 / CAL_SAMPLES;
    if (p / 10 != calProgress / 10) calChanged = true;
    calProgress = p;
    if (samples >= CAL_SAMPLES) {
      V3 m = sumA * (1.0f / samples); float g = len(m);
      if (len(maxA - minA) > 0.25f || len(maxG) > 6 || g < 0.85f || g > 1.15f) calError = DXE_CAL_UNSTABLE;
      else { pose[calCapturing] = norm(m); calMask |= 1 << calCapturing; calError = 0; if (calCapturing == CAL_UPRIGHT) gyroMean = sumG * (1.0f / samples); }
      calCapturing = 0; calChanged = true;
    }
  }

  V3 off; off.x = cal.gyroOff[0]; off.y = cal.gyroOff[1]; off.z = cal.gyroOff[2];
  acc = rot(s.a); gyr = rot(s.g - off);
  float mag = len(acc);
  if (!upValid) { up = norm(acc); upValid = mag > 0.5f; }
  // Rotate the "up" vector with the gyro, then pull it slowly towards the accelerometer.
  up = up - cross(gyr * (dt / DEG), up);
  float trust = fabsf(mag - 1) < 0.15f ? dt / (0.7f + dt) : fabsf(mag - 1) < 0.4f ? dt / (5 + dt) : 0;
  up = norm(up + (norm(acc) - up) * trust);
  roll = atan2f(up.y, up.z) * DEG;                                  // + = leaning right
  pitch = atan2f(up.x, sqrtf(up.y*up.y + up.z*up.z)) * DEG;         // + = nose up
  total = acosf(fmaxf(-1, fminf(1, up.z))) * DEG;
  V3 lin = acc - up; float k = dt / (0.1f + dt);
  lon += (lin.x - lon) * k; lat += (-lin.y - lat) * k;              // lat + = to the right
  accLp += (mag - accLp) * (dt / (0.25f + dt));
  float hp = mag - accLp; vib2 += (hp * hp - vib2) * (dt / (1 + dt)); vib = sqrtf(vib2);
  act += (len(gyr) * 0.05f + fabsf(hp) * 10 - act) * (dt / (0.5f + dt));
  if (mag > peak) peak = mag;

  auto held = [&](bool cond, uint32_t &t, uint32_t need) { if (!cond) { t = 0; return false; } if (!t) t = now ? now : 1; return now - t >= need; };
  bool c = calibrated();   // direction-based events need calibration first
  setFlag(MF_BRAKE, held(c && lon < -th.brakeG, brakeSince, 150));
  setFlag(MF_FALL, held(c && total > th.fallDeg, fallSince, 1000));
  setFlag(MF_TILT, held(c && total > th.tiltDeg, tiltSince, 500));
  setFlag(MF_STILL, held(act < 0.25f, stillSince, 2000)); newEvents &= ~MF_STILL;
  setFlag(MF_VIB, vib > th.vibG);
  if (mag > th.impactG) { impactAt = now; impactSeen = true; }
  setFlag(MF_IMPACT, impactSeen && now - impactAt < 2000);
}
void Imu::tick(uint32_t now) {
  if (calCapturing && now - calAt > 8000) { calCapturing = 0; calError = DXE_SENSOR; calChanged = true; }
  if (everOk && now - lastMs > 500) flags = 0;
}
uint8_t Imu::calOp(uint8_t op, uint32_t now) {
  calChanged = true;
  if (op == CAL_STATUS) return 0;
  if (op == CAL_CANCEL) { calActive = calReady = false; calMask = calCapturing = calError = 0; return 0; }
  if (op == CAL_RESET) {
    CalData z = {}; if (!hal::save("cal", &z, sizeof z)) return DXE_STORAGE;
    identity(); upValid = false; calActive = calReady = false; calMask = calCapturing = calError = 0; calQuality = 0; return 0;
  }
  if (validity(now) == VALID_NONE || validity(now) == VALID_FAIL || validity(now) == VALID_STALE) return DXE_SENSOR;
  if (op == CAL_START) { calActive = true; calReady = false; calMask = calCapturing = calError = calProgress = 0; return 0; }
  if (!calActive) return DXE_CAL_INCOMPLETE;
  if (op >= CAL_UPRIGHT && op <= CAL_RIGHT) {
    if (op != CAL_UPRIGHT && !(calMask & 1 << CAL_UPRIGHT)) return DXE_CAL_INCOMPLETE;
    calCapturing = op; samples = 0; calProgress = 0; calError = 0; calAt = now; calReady = false; calMask &= ~(1 << op); return 0;
  }
  if (op == CAL_CALC) return calError = calculate();
  if (op == CAL_SAVE) {
    if (!calReady) return DXE_CAL_INCOMPLETE;
    pending.magic = MAGIC; pending.quality = calQuality; pending.crc = calCrc(pending);
    if (!hal::save("cal", &pending, sizeof pending)) return DXE_STORAGE;
    cal = pending; upValid = false; calActive = calReady = false; return 0;
  }
  return DXE_BAD_PAYLOAD;
}
uint8_t Imu::calculate() {
  calReady = false; calQuality = 0;
  if (calCapturing || (calMask & 0x3E) != 0x3E) return DXE_CAL_INCOMPLETE;
  V3 U = pose[CAL_UPRIGHT];
  // At rest the accelerometer points "up". Nose down moves "up" to the rear, left lean moves it to the right.
  V3 f = pose[CAL_BACKWARD] - pose[CAL_FORWARD], l = pose[CAL_RIGHT] - pose[CAL_LEFT];
  f = f - U * dot(f, U); l = l - U * dot(l, U);
  float s = sinf(4 / DEG);
  float tF = dot(pose[CAL_FORWARD], norm(f)), tB = dot(pose[CAL_BACKWARD], norm(f)), tL = dot(pose[CAL_LEFT], norm(l)), tR = dot(pose[CAL_RIGHT], norm(l));
  if (-tF < s || tB < s || -tL < 2*s || tR < 2*s) return DXE_CAL_GEOMETRY;   // at least 4 deg front/back, 8 deg left/right
  V3 F = norm(f), L = norm(l), left = cross(U, F);
  float square = fabsf(dot(F, L)), hand = dot(left, L);
  if (hand < 0.85f || square > 0.45f) return DXE_CAL_GEOMETRY;               // wrong side, or not at right angles
  // Side lean is larger and more exact, so share the error between both axes.
  V3 L2 = norm(L * 2 + left); V3 F2 = norm(cross(L2, U)); L2 = cross(U, F2);
  memset(&pending, 0, sizeof pending);
  const V3 rows[3] = {F2, L2, U};
  for (int i = 0; i < 3; i++) { pending.R[i][0] = rows[i].x; pending.R[i][1] = rows[i].y; pending.R[i][2] = rows[i].z; }
  pending.gyroOff[0] = gyroMean.x; pending.gyroOff[1] = gyroMean.y; pending.gyroOff[2] = gyroMean.z;
  calQuality = fmaxf(0, fminf(100, 100 * (1 - square))); calReady = true; return 0;
}
