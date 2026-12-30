// DeviceX RideX v2.0 - Bajaj Pulsar NS400Z Edition
// Board: ESP32 DevKit V1 (30-pin). Relay pins are fixed in dx_ids.h (generated from protocol/protocol.json).
#pragma once

#define FW_MAJOR 2
#define FW_MINOR 0
#define FW_PATCH 0
#define FW_VERSION_STR "2.0.0"
#define HW_ID 1         // ESP32 DevKit V1, 11 active-LOW relays + MPU6050 + SN65HVD230 TWAI

// MPU6050 / compatible IMU I2C pins
#define PIN_SDA 21
#define PIN_SCL 22
#define I2C_HZ 100000

// SN65HVD230 CAN Transceiver (ESP32 built-in TWAI controller)
// Note: GPIO34 is input-only, ideal for CAN RX. GPIO18 is CAN TX.
#define PIN_CAN_TX 18
#define PIN_CAN_RX 34

// Reserved / unused strapping pins: D2, D12 (moved IGN to D25), D15

#define DEFAULT_PASSWORD "DeviceX@101"   // must be changed at first login
#define PBKDF2_ROUNDS 4096

// Safety limits (authoritative firmware-side)
#define HOLD_LEASE_MS 500        // IGN/HORN release if the app stops repeating the press
#define LINK_LOSS_MS 3500        // no valid frame for this long = link lost
#define ARM_WINDOW_MS 30000      // starter arm is valid for this long
#define IGN_COOLDOWN_MS 1000
#define RELAY_MIN_REST_MS 80     // no re-close sooner than this after opening
#define PATTERN_MAX_HZ 5
#define PATTERN_MAX_RUN_MS 600000UL  // patterns stop after 10 min to save relay life
#define CMD_BURST 30             // command rate limit: burst and per-second refill
#define OTA_CONFIRM_MS 300000UL  // new firmware rolls back if no login in this time
#define OTA_IDLE_MS 15000        // update is cancelled if data stops

// Security Centre defaults
#define SEC_DEFAULT_TILT_DEG 5.0f
#define SEC_DEFAULT_DEBOUNCE_MS 400
#define SEC_DEFAULT_PULSE_MS 300
#define SEC_DEFAULT_COOLDOWN_MS 10000
#define SEC_DEFAULT_MAX_REPEATS 3
#define HAZARD_PERIOD_MS 450

// CAN Explorer defaults
#define CAN_RX_QUEUE_LEN 64
#define CAN_BATCH_MAX 12
