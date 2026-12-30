#include "hw_can.h"
#include "config.h"

#ifndef DX_EMULATOR
#include <Arduino.h>
#include "driver/twai.h"

uint32_t CanDriver::bitrateBps(CanBitrate br) {
  switch (br) {
    case CAN_BR_125K: return 125000;
    case CAN_BR_250K: return 250000;
    case CAN_BR_500K: return 500000;
    case CAN_BR_1M:   return 1000000;
    default:          return 500000;
  }
}

bool CanDriver::installAndStart(CanBitrate br) {
  uninstall();
  twai_general_config_t g_config = TWAI_GENERAL_CONFIG_DEFAULT(
      (gpio_num_t)PIN_CAN_TX, (gpio_num_t)PIN_CAN_RX, TWAI_MODE_LISTEN_ONLY);
  g_config.rx_queue_len = CAN_RX_QUEUE_LEN;
  g_config.tx_queue_len = 0; // Listen-only: no TX queue needed

  twai_timing_config_t t_config;
  switch (br) {
    case CAN_BR_125K: t_config = TWAI_TIMING_CONFIG_125KBITS(); break;
    case CAN_BR_250K: t_config = TWAI_TIMING_CONFIG_250KBITS(); break;
    case CAN_BR_1M:   t_config = TWAI_TIMING_CONFIG_1MBITS();   break;
    case CAN_BR_500K:
    default:          t_config = TWAI_TIMING_CONFIG_500KBITS(); break;
  }
  twai_filter_config_t f_config = TWAI_FILTER_CONFIG_ACCEPT_ALL();

  if (twai_driver_install(&g_config, &t_config, &f_config) != ESP_OK) return false;
  if (twai_start() != ESP_OK) {
    twai_driver_uninstall();
    return false;
  }
  bitrate = br;
  running = true;
  return true;
}

void CanDriver::uninstall() {
  if (running) {
    twai_stop();
    twai_driver_uninstall();
    running = false;
  }
}

bool CanDriver::begin(CanBitrate br) {
  autoDetecting = false;
  autoFound = 0xFF;
  return installAndStart(br);
}

void CanDriver::stop() {
  autoDetecting = false;
  uninstall();
}

bool CanDriver::setBitrate(CanBitrate br) {
  if (br >= CAN_BR_COUNT) return false;
  autoDetecting = false;
  return installAndStart(br);
}

void CanDriver::startAutoDetect() {
  // Diagnostic aid: cycles through 500k, 250k, 125k, 1M in listen-only mode.
  // Never claims a bitrate is confirmed merely from controller init; requires valid RX frames with 0 new bus errors.
  autoDetecting = true;
  autoIdx = 0;
  autoFound = 0xFF;
  static const CanBitrate order[CAN_BR_COUNT] = {CAN_BR_500K, CAN_BR_250K, CAN_BR_125K, CAN_BR_1M};
  installAndStart(order[0]);
  CanStats st = getStats();
  autoStartRx = st.rxFrames;
  autoStartErr = st.busErrors;
  autoAt = millis();
}

void CanDriver::tickAutoDetect(uint32_t nowMs) {
  if (!autoDetecting) return;
  static const CanBitrate order[CAN_BR_COUNT] = {CAN_BR_500K, CAN_BR_250K, CAN_BR_125K, CAN_BR_1M};
  if (nowMs - autoAt < 1500) return;

  CanStats st = getStats();
  uint32_t rxDelta = st.rxFrames - autoStartRx;
  uint32_t errDelta = st.busErrors - autoStartErr;

  if (rxDelta >= 3 && errDelta == 0) {
    autoFound = order[autoIdx];
    autoDetecting = false;
    return;
  }

  autoIdx++;
  if (autoIdx >= CAN_BR_COUNT) {
    autoDetecting = false;
    return;
  }
  installAndStart(order[autoIdx]);
  st = getStats();
  autoStartRx = st.rxFrames;
  autoStartErr = st.busErrors;
  autoAt = nowMs;
}

bool CanDriver::readFrame(CanFrame &out) {
  if (!running) return false;
  twai_message_t msg;
  if (twai_receive(&msg, 0) != ESP_OK) return false;
  out.tsMs = millis();
  out.id = msg.identifier;
  out.flags = (msg.extd ? 1 : 0) | (msg.rtr ? 2 : 0);
  out.dlc = msg.data_length_code > 8 ? 8 : msg.data_length_code;
  for (int i = 0; i < 8; i++) out.data[i] = (i < out.dlc) ? msg.data[i] : 0;
  rxCount++;
  if (msg.extd) rxExtCount++;
  return true;
}

CanStats CanDriver::getStats() const {
  CanStats s = {};
  s.bitrateIdx = (uint8_t)bitrate;
  s.listenOnly = 1;
  s.autoDetectResult = autoFound;
  s.rxFrames = rxCount;
  s.rxExtFrames = rxExtCount;
  s.droppedFrames = dropped;
  if (!running) {
    s.state = CAN_ST_STOPPED;
    return s;
  }
  twai_status_info_t info;
  if (twai_get_status_info(&info) == ESP_OK) {
    s.rxErrors = info.rx_error_counter;
    s.txErrors = info.tx_error_counter;
    s.busErrors = info.bus_error_count;
    s.arbLost = info.arb_lost_count;
    s.droppedFrames += info.rx_missed_count;
    if (autoDetecting) s.state = CAN_ST_AUTODETECT;
    else if (info.state == TWAI_STATE_BUS_OFF) s.state = CAN_ST_BUS_OFF;
    else if (info.state == TWAI_STATE_RECOVERING) s.state = CAN_ST_RECOVERING;
    else s.state = CAN_ST_RUNNING;
  } else {
    s.state = CAN_ST_STOPPED;
  }
  return s;
}
#else
// PC Simulator stub: simulator injects CAN frames directly into DxCore/CanDriver
uint32_t CanDriver::bitrateBps(CanBitrate br) {
  switch (br) {
    case CAN_BR_125K: return 125000;
    case CAN_BR_250K: return 250000;
    case CAN_BR_500K: return 500000;
    case CAN_BR_1M:   return 1000000;
    default:          return 500000;
  }
}
bool CanDriver::begin(CanBitrate br) { bitrate = br; running = true; autoDetecting = false; return true; }
void CanDriver::stop() { running = false; autoDetecting = false; }
bool CanDriver::setBitrate(CanBitrate br) { bitrate = br; running = true; return true; }
void CanDriver::startAutoDetect() { autoDetecting = true; autoFound = (uint8_t)CAN_BR_500K; autoDetecting = false; }
void CanDriver::tickAutoDetect(uint32_t) {}
bool CanDriver::readFrame(CanFrame &) { return false; }
CanStats CanDriver::getStats() const {
  CanStats s = {};
  s.state = running ? CAN_ST_RUNNING : CAN_ST_STOPPED;
  s.bitrateIdx = (uint8_t)bitrate;
  s.listenOnly = 1;
  s.autoDetectResult = autoFound;
  s.rxFrames = rxCount;
  s.rxExtFrames = rxExtCount;
  return s;
}
#endif
