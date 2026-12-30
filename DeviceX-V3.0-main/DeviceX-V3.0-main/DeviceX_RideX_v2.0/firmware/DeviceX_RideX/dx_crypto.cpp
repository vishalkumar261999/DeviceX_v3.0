#include "dx_crypto.h"
#include <string.h>
static const uint32_t K[64] = {
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2};
static inline uint32_t ror(uint32_t x, int n) { return (x >> n) | (x << (32 - n)); }
void Sha256::reset() {
  static const uint32_t i[8] = {0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
  memcpy(h, i, 32); n = 0;
}
void Sha256::block(const uint8_t *p) {
  uint32_t w[64];
  for (int i = 0; i < 16; i++) w[i] = (uint32_t)p[i*4] << 24 | (uint32_t)p[i*4+1] << 16 | (uint32_t)p[i*4+2] << 8 | p[i*4+3];
  for (int i = 16; i < 64; i++)
    w[i] = w[i-16] + (ror(w[i-15],7) ^ ror(w[i-15],18) ^ (w[i-15] >> 3)) + w[i-7] + (ror(w[i-2],17) ^ ror(w[i-2],19) ^ (w[i-2] >> 10));
  uint32_t v[8]; memcpy(v, h, 32);
  for (int i = 0; i < 64; i++) {
    uint32_t t1 = v[7] + (ror(v[4],6) ^ ror(v[4],11) ^ ror(v[4],25)) + ((v[4] & v[5]) ^ (~v[4] & v[6])) + K[i] + w[i];
    uint32_t t2 = (ror(v[0],2) ^ ror(v[0],13) ^ ror(v[0],22)) + ((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]));
    v[7]=v[6]; v[6]=v[5]; v[5]=v[4]; v[4]=v[3]+t1; v[3]=v[2]; v[2]=v[1]; v[1]=v[0]; v[0]=t1+t2;
  }
  for (int i = 0; i < 8; i++) h[i] += v[i];
}
void Sha256::add(const void *d, size_t len) {
  const uint8_t *p = (const uint8_t *)d;
  while (len) {
    size_t o = n & 63, k = 64 - o; if (k > len) k = len;
    memcpy(b + o, p, k); n += k; p += k; len -= k;
    if ((n & 63) == 0) block(b);
  }
}
void Sha256::done(uint8_t out[32]) {
  uint64_t bits = n * 8; uint8_t x = 0x80, z = 0; add(&x, 1);
  while ((n & 63) != 56) add(&z, 1);
  uint8_t l[8]; for (int i = 0; i < 8; i++) l[i] = bits >> (56 - 8*i);
  add(l, 8);
  for (int i = 0; i < 32; i++) out[i] = h[i/4] >> (24 - 8*(i%4));
}
Hmac::Hmac(const uint8_t *key, size_t len) {
  uint8_t k[64] = {0};
  if (len > 64) { Sha256 s; s.add(key, len); s.done(k); } else memcpy(k, key, len);
  uint8_t p[64];
  for (int i = 0; i < 64; i++) p[i] = k[i] ^ 0x36;
  in.add(p, 64);
  for (int i = 0; i < 64; i++) p[i] = k[i] ^ 0x5c;
  out.add(p, 64);
}
void Hmac::done(uint8_t mac[32]) { uint8_t t[32]; in.done(t); out.add(t, 32); out.done(mac); }
void pbkdf2(const char *pw, const uint8_t *salt, size_t saltLen, uint32_t rounds, uint8_t key[32]) {
  const Hmac base((const uint8_t *)pw, strlen(pw));
  uint8_t u[32], one[4] = {0, 0, 0, 1};
  Hmac a = base; a.add(salt, saltLen); a.add(one, 4); a.done(u); memcpy(key, u, 32);
  for (uint32_t r = 1; r < rounds; r++) {
    Hmac m = base; m.add(u, 32); m.done(u);
    for (int i = 0; i < 32; i++) key[i] ^= u[i];
  }
}
bool ctEqual(const uint8_t *a, const uint8_t *b, size_t n) { uint8_t d = 0; while (n--) d |= *a++ ^ *b++; return d == 0; }
