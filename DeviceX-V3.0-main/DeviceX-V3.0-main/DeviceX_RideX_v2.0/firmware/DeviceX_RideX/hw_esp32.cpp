// ESP32 side of dx_hal.h
#include <Arduino.h>
#include <Preferences.h>
#include <BluetoothSerial.h>
#include <atomic>
#include "driver/gpio.h"
#include "esp_timer.h"
#include "esp_ota_ops.h"
#include "esp_mac.h"
#include "esp_efuse.h"
#include "esp_efuse_table.h"
#include "esp_random.h"
#include "mbedtls/pk.h"
#include "freertos/stream_buffer.h"
#include "freertos/message_buffer.h"
#include "config.h"
#include "dx_ids.h"
#include "dx_frame.h"
#include "dx_hal.h"
#include "dx_pubkey.h"
#include "hw_esp32.h"
#include "hw_imu.h"

#pragma GCC diagnostic ignored "-Wdeprecated-declarations"
static BluetoothSerial bt;
static Preferences nvs;
static bool nvsOk = false;
static StreamBufferHandle_t rxBuf;
static MessageBufferHandle_t txBuf;
static std::atomic<uint32_t> client{0}, opens{0}, closes{0}, overflow{0};
static esp_timer_handle_t stopTimer[RLY_COUNT];
extern MpuDriver mpu;

// ---------- relays: active LOW, HIGH = OFF ----------
void hwRelaysOffEarly() {
  for (uint8_t pin : DX_RELAY_PINS) {
    gpio_set_level((gpio_num_t)pin, 1);            // set the level first, then switch the pin to output
    gpio_config_t c = {}; c.pin_bit_mask = 1ULL << pin; c.mode = GPIO_MODE_OUTPUT; c.pull_up_en = GPIO_PULLUP_ENABLE; gpio_config(&c);
  }
}
__attribute__((constructor)) static void relaysOffAtLoad() { hwRelaysOffEarly(); }   // runs before the Arduino code starts
extern "C" bool verifyRollbackLater() { return true; }                               // we confirm a new firmware ourselves, after login

static void stopCb(void *arg) { gpio_set_level((gpio_num_t)DX_RELAY_PINS[(int)(intptr_t)arg], 1); }
void hwBegin() {
  hwRelaysOffEarly();
  nvsOk = nvs.begin("devicex", false);
  rxBuf = xStreamBufferCreate(12288, 1); txBuf = xMessageBufferCreate(6144);
  for (int r : {RLY_IGN, RLY_HORN_GND, RLY_HORN_POS}) {
    esp_timer_create_args_t a = {}; a.callback = stopCb; a.arg = (void *)(intptr_t)r; a.name = "stop"; esp_timer_create(&a, &stopTimer[r]);
  }
}

// ---------- Bluetooth ----------
static void sppEvent(esp_spp_cb_event_t e, esp_spp_cb_param_t *p) {
  if (e == ESP_SPP_SRV_OPEN_EVT && p->srv_open.status == ESP_SPP_SUCCESS) { if (!client) { client = p->srv_open.handle; opens++; } }
  else if (e == ESP_SPP_CLOSE_EVT) { if (client && client == p->close.handle) { client = 0; closes++; } }
  else if (e == ESP_SPP_DATA_IND_EVT && client == p->data_ind.handle) {
    size_t n = xStreamBufferSend(rxBuf, p->data_ind.data, p->data_ind.len, 0);
    if (n != p->data_ind.len) overflow++;          // the frame check drops the damaged frame and the app repeats it
  }
}
static void txTask(void *) {
  static uint8_t b[DX_MAX_FRAME];
  for (;;) { size_t n = xMessageBufferReceive(txBuf, b, sizeof b, portMAX_DELAY); if (n && client) bt.write(b, n); }
}
void hwBluetoothBegin(const char *name) {
  bt.register_callback(sppEvent); bt.onData([](const uint8_t *, size_t) {});
  bt.enableSSP(false, false);
  if (!bt.begin(name, false, true)) { Serial.println("Bluetooth start failed, restarting"); delay(500); ESP.restart(); }
  xTaskCreatePinnedToCore(txTask, "dx_tx", 4096, nullptr, 5, nullptr, 0);
}
LinkEvents hwLinkEvents() {
  static uint32_t so = 0, sc = 0; LinkEvents e = {false, false}; uint32_t o = opens, c = closes;
  if (c != sc) { sc = c; e.closed = true; } if (o != so) { so = o; e.opened = client != 0; }
  return e;
}
size_t hwReceive(uint8_t *d, size_t max, uint32_t w) { return xStreamBufferReceive(rxBuf, d, max, pdMS_TO_TICKS(w)); }

namespace hal {
uint32_t ms() { return millis(); }
void relayWrite(uint8_t r, bool on) { if (r < RLY_COUNT) gpio_set_level((gpio_num_t)DX_RELAY_PINS[r], on ? 0 : 1); }
void hardStop(uint8_t r, uint32_t after) { if (r >= RLY_COUNT || !stopTimer[r]) return; esp_timer_stop(stopTimer[r]); if (after) esp_timer_start_once(stopTimer[r], after * 1000ULL); }
bool send(const uint8_t *d, size_t n, bool canDrop) {
  size_t room = xMessageBufferSpacesAvailable(txBuf);
  if (canDrop && room < 3072) return false;        // telemetry never fills the space needed for replies
  return xMessageBufferSend(txBuf, d, n, 0) == n;
}
void dropLink() { uint32_t h = client; if (h) esp_spp_disconnect(h); }
bool load(const char *k, void *d, size_t n) { return nvsOk && nvs.getBytesLength(k) == n && nvs.getBytes(k, d, n) == n; }
bool save(const char *k, const void *d, size_t n) { return nvsOk && nvs.putBytes(k, d, n) == n; }
void random(void *d, size_t n) { esp_fill_random(d, n); }
void uid(uint8_t out[6]) { esp_efuse_mac_get_default(out); }
bool verifySignature(const uint8_t hash[32], const uint8_t *sig, size_t len) {
  mbedtls_pk_context pk; mbedtls_pk_init(&pk);
  bool ok = mbedtls_pk_parse_public_key(&pk, DX_PUBKEY, sizeof DX_PUBKEY) == 0 && mbedtls_pk_verify(&pk, MBEDTLS_MD_SHA256, hash, 32, sig, len) == 0;
  mbedtls_pk_free(&pk); return ok;
}
static esp_ota_handle_t ota; static const esp_partition_t *part; static bool otaOpen = false;
bool otaBegin(uint32_t size) {
  part = esp_ota_get_next_update_partition(nullptr); if (!part || size > part->size || size < 1024) return false;
  return otaOpen = esp_ota_begin(part, OTA_WITH_SEQUENTIAL_WRITES, &ota) == ESP_OK;
}
bool otaWrite(const uint8_t *d, size_t n) { return otaOpen && esp_ota_write(ota, d, n) == ESP_OK; }
bool otaFinish() { if (!otaOpen) return false; otaOpen = false; return esp_ota_end(ota) == ESP_OK && esp_ota_set_boot_partition(part) == ESP_OK; }
void otaAbort() { if (otaOpen) { esp_ota_abort(ota); otaOpen = false; } }
bool otaPending() {
  static int cached = -1; if (cached == 0) return false;
  esp_ota_img_states_t s; cached = esp_ota_get_state_partition(esp_ota_get_running_partition(), &s) == ESP_OK && s == ESP_OTA_IMG_PENDING_VERIFY; return cached;
}
void otaConfirm() { esp_ota_mark_app_valid_cancel_rollback(); }
void otaRollback() { esp_ota_mark_app_invalid_rollback_and_reboot(); }
void reboot() { hwRelaysOffEarly(); esp_restart(); }
uint8_t resetReason() { return esp_reset_reason(); }
uint32_t freeHeap() { return esp_get_free_heap_size(); }
uint32_t rxOverflows() { return overflow; }
uint8_t i2cStatus() { return !mpu.ready ? 0 : mpu.mux ? 2 : 1; }
uint8_t imuAddress() { return mpu.address; }
uint8_t imuWhoAmI() { return mpu.who; }
uint8_t boardFlags() {   // bit0: flash voltage is fixed at 3.3 V, so a HIGH level on D12 at power-up is harmless
  return esp_efuse_read_field_bit(ESP_EFUSE_XPD_SDIO_FORCE) && esp_efuse_read_field_bit(ESP_EFUSE_XPD_SDIO_REG) && esp_efuse_read_field_bit(ESP_EFUSE_XPD_SDIO_TIEH);
}
}
