// Orientation, motion events and five-position calibration
#pragma once
#include <stdint.h>
struct V3 { float x = 0, y = 0, z = 0; };
struct ImuSample { V3 a, g; float temp; bool ok; };   // a in g, g in deg/s, sensor axes
struct ImuThresholds { float fallDeg = 60, impactG = 4, brakeG = 0.45f, vibG = 0.6f, tiltDeg = 45; };
struct CalData { uint32_t magic; float R[3][3]; float gyroOff[3]; float quality; uint32_t crc; };
enum { VALID_OK = 0, VALID_NONE = 1, VALID_STALE = 2, VALID_CAL = 3, VALID_FAIL = 4 };
enum { MF_BRAKE = 1, MF_IMPACT = 2, MF_FALL = 4, MF_STILL = 8, MF_VIB = 16, MF_TILT = 32 };
enum { CAL_START, CAL_UPRIGHT, CAL_FORWARD, CAL_BACKWARD, CAL_LEFT, CAL_RIGHT, CAL_CALC, CAL_SAVE, CAL_RESET, CAL_STATUS, CAL_CANCEL };
class Imu {
 public:
  ImuThresholds th;
  float roll = 0, pitch = 0, total = 0, lon = 0, lat = 0, vib = 0, temp = 0, peak = 0;
  V3 acc, gyr; uint16_t flags = 0;
  void begin();
  void feed(const ImuSample &s, uint32_t now);
  void tick(uint32_t now);
  uint8_t validity(uint32_t now) const;
  bool calibrated() const { return cal.magic == MAGIC; }
  bool failed() const { return !everOk || fails > 5; }
  uint16_t takeNewEvents() { uint16_t e = newEvents; newEvents = 0; return e; }
  // calibration
  uint8_t calOp(uint8_t op, uint32_t now);   // returns DXE_ code, 0 = ok
  bool calActive = false, calReady = false; uint8_t calMask = 0, calCapturing = 0, calError = 0, calProgress = 0; float calQuality = 0;
  bool calChanged = false;
 private:
  static const uint32_t MAGIC = 0x44584331;
  CalData cal = {}, pending = {};
  V3 up; bool upValid = false, everOk = false; uint32_t last = 0, lastMs = 0; int fails = 0;
  float accLp = 1, vib2 = 0, act = 1; uint32_t brakeSince = 0, fallSince = 0, stillSince = 0, tiltSince = 0, impactAt = 0; bool impactSeen = false;
  uint16_t newEvents = 0;
  V3 pose[6], gyroMean, sumA, sumG, minA, maxA, maxG; int samples = 0; uint32_t calAt = 0;
  void identity(); V3 rot(const V3 &v) const; uint8_t calculate(); void setFlag(uint16_t f, bool on);
};
