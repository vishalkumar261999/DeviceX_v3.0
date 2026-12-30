// MPU6050 driver: finds the sensor by itself, checks its identity, recovers from I2C faults
#pragma once
#include "dx_imu.h"
class MpuDriver {
 public:
  uint8_t address = 0, who = 0, mux = 0, muxCh = 0;
  bool ready = false;
  bool find();                 // full search: direct first, then behind an I2C multiplexer
  bool read(ImuSample &s);
  void recoverBus();
 private:
  bool check(uint8_t a); bool start(); bool rd(uint8_t reg, uint8_t *d, uint8_t n); bool wr(uint8_t reg, uint8_t v); bool ping(uint8_t a); bool selectMux();
};
