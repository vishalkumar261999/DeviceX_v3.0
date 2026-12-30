#include <Arduino.h>
#include <Wire.h>
#include "config.h"
#include "hw_imu.h"
// WHO_AM_I answers: 0x68 = MPU6050. 0x70/0x71/0x73/0x98 = MPU6500/9250/clone chips that are often sold as "MPU6050"
// and use the same registers. So a module that reports "0x70" is usually an MPU6500 at address 0x68.
static bool knownId(uint8_t w) { return w == 0x68 || w == 0x70 || w == 0x71 || w == 0x73 || w == 0x98; }

void MpuDriver::recoverBus() {
  Wire.end();
  pinMode(PIN_SDA, INPUT_PULLUP); pinMode(PIN_SCL, OUTPUT_OPEN_DRAIN); digitalWrite(PIN_SCL, HIGH); delayMicroseconds(10);
  for (int i = 0; i < 9 && digitalRead(PIN_SDA) == LOW; i++) { digitalWrite(PIN_SCL, LOW); delayMicroseconds(10); digitalWrite(PIN_SCL, HIGH); delayMicroseconds(10); }
  Wire.begin(PIN_SDA, PIN_SCL, I2C_HZ); Wire.setTimeOut(20);
}
bool MpuDriver::ping(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }
bool MpuDriver::rd(uint8_t reg, uint8_t *d, uint8_t n) {
  Wire.beginTransmission(address); Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(address, n) != n) return false;
  for (int i = 0; i < n; i++) d[i] = Wire.read();
  return true;
}
bool MpuDriver::wr(uint8_t reg, uint8_t v) { Wire.beginTransmission(address); Wire.write(reg); Wire.write(v); return Wire.endTransmission() == 0; }
bool MpuDriver::selectMux() { Wire.beginTransmission(mux); Wire.write(1 << muxCh); return Wire.endTransmission() == 0; }
bool MpuDriver::check(uint8_t a) { address = a; uint8_t w = 0; if (!ping(a) || !rd(0x75, &w, 1) || !knownId(w)) { address = 0; return false; } who = w; return true; }
bool MpuDriver::start() {
  if (!wr(0x6B, 0x80)) return false;            // reset
  vTaskDelay(pdMS_TO_TICKS(100));
  return wr(0x6B, 0x01) && wr(0x6A, 0x00) && wr(0x19, 9) && wr(0x1A, 3)   // wake, 100 Hz, 44 Hz filter
      && wr(0x1B, 0x10) && wr(0x1C, 0x10) && wr(0x1D, 3);                 // +-1000 deg/s, +-8 g
}
bool MpuDriver::find() {
  ready = false; mux = 0; address = 0; who = 0; recoverBus();
  bool ok = check(0x68) || check(0x69);
  for (uint8_t a = 0x07; a <= 0x77 && !ok; a++) {               // any other address that answers, 0x07 and 0x70 included
    ok = check(a);
    if (!ok && a >= 0x70 && ping(a)) {                          // maybe a TCA9548A multiplexer: try its 8 channels
      mux = a;
      for (muxCh = 0; muxCh < 8 && !ok; ) { if (selectMux()) ok = check(0x68) || check(0x69); if (!ok) muxCh++; }
      if (!ok) mux = 0;
    }
  }
  return ready = ok && start();
}
bool MpuDriver::read(ImuSample &s) {
  uint8_t b[14]; s.ok = false;
  if (!ready || !rd(0x3B, b, 14)) return false;
  auto v = [&](int i) { return (float)(int16_t)(b[i] << 8 | b[i + 1]); };
  bool dead = true; for (uint8_t x : b) if (x != 0 && x != 0xFF) dead = false;
  if (dead) return false;                                        // power lost or sensor reset
  s.a.x = v(0) / 4096; s.a.y = v(2) / 4096; s.a.z = v(4) / 4096;
  s.temp = who == 0x68 ? v(6) / 340 + 36.53f : v(6) / 333.87f + 21;
  s.g.x = v(8) / 32.8f; s.g.y = v(10) / 32.8f; s.g.z = v(12) / 32.8f;
  return s.ok = true;
}
