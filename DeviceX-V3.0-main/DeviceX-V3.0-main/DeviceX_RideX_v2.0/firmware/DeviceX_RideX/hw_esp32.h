#pragma once
#include <stdint.h>
#include <stddef.h>
void hwRelaysOffEarly();                 // before anything else
void hwBegin();                          // storage, timers, buffers
void hwBluetoothBegin(const char *name);
struct LinkEvents { bool closed, opened; };
LinkEvents hwLinkEvents();
size_t hwReceive(uint8_t *d, size_t max, uint32_t waitMs);
