// SHA-256, HMAC-SHA-256 and PBKDF2 (portable, no library needed)
#pragma once
#include <stdint.h>
#include <stddef.h>
struct Sha256 {
  uint32_t h[8]; uint64_t n; uint8_t b[64];
  Sha256() { reset(); }
  void reset(); void add(const void *d, size_t len); void done(uint8_t out[32]);
 private: void block(const uint8_t *p);
};
struct Hmac {
  Sha256 in, out;
  Hmac(const uint8_t *key, size_t len);
  void add(const void *d, size_t len) { in.add(d, len); }
  void done(uint8_t mac[32]);
};
void pbkdf2(const char *pw, const uint8_t *salt, size_t saltLen, uint32_t rounds, uint8_t key[32]);
bool ctEqual(const uint8_t *a, const uint8_t *b, size_t n);
