// Everything the control logic needs from the hardware. hw_esp32.cpp implements it on the ESP32,
// sim/main_sim.cpp implements it on a PC, so the same logic runs in both.
#pragma once
#include <stdint.h>
#include <stddef.h>
namespace hal {
uint32_t ms();
void relayWrite(uint8_t relay, bool on);              // must turn the active-LOW logic around
void hardStop(uint8_t relay, uint32_t afterMs);       // independent timer: force OFF later (0 = cancel)
bool send(const uint8_t *d, size_t n, bool canDrop);  // never blocks
void dropLink();
bool load(const char *key, void *d, size_t n);
bool save(const char *key, const void *d, size_t n);
void random(void *d, size_t n);
void uid(uint8_t out[6]);
bool verifySignature(const uint8_t hash[32], const uint8_t *sig, size_t len);
bool otaBegin(uint32_t size);
bool otaWrite(const uint8_t *d, size_t n);
bool otaFinish();                                     // validates image and selects it for next boot
void otaAbort();
bool otaPending();                                    // running a new image that is not confirmed yet
void otaConfirm();
void otaRollback();
void reboot();
uint8_t resetReason();
uint32_t freeHeap();
uint32_t rxOverflows();
uint8_t i2cStatus();                                  // 0 none, 1 direct, 2 behind multiplexer
uint8_t imuAddress();
uint8_t imuWhoAmI();
uint8_t boardFlags();                                 // bit0: D12 boot fuse is set
}
