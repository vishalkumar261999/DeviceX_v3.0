/* DeviceX RideX v2.0 - Bajaj Pulsar NS400Z Edition
   Board: ESP32 DevKit V1 (30-pin). Arduino ESP32 core 3.x. No extra libraries needed.
   Modules:
   - hw_esp32: active-LOW relays (GPIO25 IGN), Bluetooth Classic SPP, NVS, OTA
   - hw_imu: MPU6050 / compatible (0x68, 0x70, etc.) I2C driver
   - hw_can: ESP32 TWAI listen-only CAN driver (SN65HVD230 on GPIO18 TX, GPIO34 RX)
   - dx_core: auth, commands, safety, patterns, hazard, telemetry, CAN batching
   - dx_security: independent NVS-persisted tilt alarm & power-loss recovery
   - dx_imu: 5-position calibration, complementary filter, motion events
   - dx_frame, dx_crypto, dx_ids (generated from protocol/protocol.json)
*/
#include "esp_task_wdt.h"
#include "config.h"
#include "dx_core.h"
#include "hw_esp32.h"
#include "hw_imu.h"
#include "hw_can.h"

static DxCore core;
MpuDriver mpu;
static QueueHandle_t imuQueue;
static QueueHandle_t canQueue;
static volatile bool askReset = false, askStatus = false;

// High-priority control task: relays, Bluetooth commands, security, telemetry. Watched by WDT.
static void controlTask(void *) {
  esp_task_wdt_add(nullptr);
  static uint8_t buf[1024];
  uint32_t nextTick = millis();
  for (;;) {
    esp_task_wdt_reset();
    LinkEvents e = hwLinkEvents();
    if (e.closed) core.onDisconnect();
    if (e.opened) core.onConnect();
    size_t n = hwReceive(buf, sizeof buf, 2);
    if (n) core.onBytes(buf, n);
    ImuSample s;
    while (xQueueReceive(imuQueue, &s, 0) == pdTRUE) core.onImu(s);
    CanFrame cf;
    int canBurst = 0;
    while (canBurst < 16 && xQueueReceive(canQueue, &cf, 0) == pdTRUE) {
      core.onCanFrame(cf);
      canBurst++;
    }
    if ((int32_t)(millis() - nextTick) >= 0) {
      nextTick = millis() + 10;
      core.tick();
    }
    if (askReset) {
      askReset = false;
      core.resetPassword();
      Serial.println("Password is back to default: " DEFAULT_PASSWORD);
    }
    if (askStatus) {
      askStatus = false;
      CanStats cs = core.can.getStats();
      Serial.printf("DeviceX RideX %s  uptime %lus  login %d  locked %d  relays 0x%03X  sensor %d addr 0x%02X id 0x%02X  can %d (%lubps rx=%lu)  heap %lu\n",
        FW_VERSION_STR, millis() / 1000, core.authenticated(), core.sec.locked, core.relays.mask,
        mpu.ready, mpu.address, mpu.who, cs.state, (unsigned long)CanDriver::bitrateBps(core.can.currentBitrate()),
        (unsigned long)cs.rxFrames, (unsigned long)hal::freeHeap());
    }
  }
}

// Lower-priority IMU task: a faulty I2C sensor can never block relay control.
static void imuTask(void *) {
  uint32_t bad = 0;
  TickType_t t = xTaskGetTickCount();
  ImuSample s;
  bool ok = mpu.find();
  for (;;) {
    ok = mpu.read(s);
    if (!ok) s.ok = false;
    xQueueSend(imuQueue, &s, 0);
    if (ok) bad = 0;
    else if (++bad % 20 == 0) {
      mpu.find();
      vTaskDelay(pdMS_TO_TICKS(bad > 200 ? 5000 : 500));
      t = xTaskGetTickCount();
    }
    vTaskDelayUntil(&t, pdMS_TO_TICKS(10));
  }
}

// Isolated CAN receive task: drains TWAI RX queue into bounded FreeRTOS queue without blocking relays.
static void canTask(void *) {
  CanFrame cf;
  for (;;) {
    if (core.can.isRunning()) {
      int n = 0;
      while (n < 16 && core.can.readFrame(cf)) {
        xQueueSend(canQueue, &cf, 0);
        n++;
      }
      vTaskDelay(pdMS_TO_TICKS(n > 0 ? 2 : 5));
    } else {
      vTaskDelay(pdMS_TO_TICKS(50));
    }
  }
}

void initVariant() { hwRelaysOffEarly(); }

void setup() {
  hwBegin();                       // relays OFF first (active-LOW -> HIGH)
  Serial.begin(115200);
  Serial.println("\nDeviceX RideX v" FW_VERSION_STR " (NS400Z) starting. Serial commands: STATUS, RESET PASSWORD");
  imuQueue = xQueueCreate(16, sizeof(ImuSample));
  canQueue = xQueueCreate(CAN_RX_QUEUE_LEN, sizeof(CanFrame));
  esp_task_wdt_config_t w = {.timeout_ms = 4000, .idle_core_mask = 1, .trigger_panic = true};
  esp_task_wdt_reconfigure(&w);
  core.begin();
  uint8_t u[6]; char name[21]; hal::uid(u);
  if (!hal::load("name", name, sizeof name) || !name[0]) snprintf(name, sizeof name, "DeviceX-RideX-%02X%02X", u[4], u[5]);
#ifndef DX_EMULATOR
  hwBluetoothBegin(name);
#endif
  xTaskCreatePinnedToCore(controlTask, "dx_control", 12288, nullptr, 12, nullptr, 1);
  xTaskCreatePinnedToCore(imuTask, "dx_imu", 4096, nullptr, 3, nullptr, 1);
  xTaskCreatePinnedToCore(canTask, "dx_can", 4096, nullptr, 4, nullptr, 0);
}

void loop() {
  static char l[24]; static uint8_t n = 0;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      l[n] = 0;
      if (!strcmp(l, "RESET PASSWORD")) askReset = true;
      else if (!strcmp(l, "STATUS")) askStatus = true;
      n = 0;
    } else if (n < sizeof l - 1) {
      l[n++] = toupper(c);
    }
  }
  delay(20);
}
