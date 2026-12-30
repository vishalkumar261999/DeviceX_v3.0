// Frame: D5 58 | version | type | seq(2) | length(2) | payload | crc16(2). All numbers little-endian.
#pragma once
#include "dx_ids.h"
#include <stddef.h>
#include <string.h>
#define DX_HEADER 8
#define DX_MAX_FRAME (DX_HEADER + DX_MAX_PAYLOAD + 2)
uint16_t dxCrc16(const uint8_t *d, size_t n, uint16_t c = 0xFFFF);
size_t dxBuild(uint8_t *out, uint8_t type, uint16_t seq, const void *payload, size_t len);
struct Frame { uint8_t type; uint16_t seq; uint16_t len; const uint8_t *data; };
class FrameParser {   // accepts any split or merge of the byte stream
 public:
  uint32_t good = 0, crcErrors = 0, badBytes = 0;
  void reset() { n = 0; }
  template <class F> void feed(const uint8_t *d, size_t len, F onFrame) {
    while (len) {
      size_t k = sizeof(buf) - n; if (k > len) k = len;
      memcpy(buf + n, d, k); n += k; d += k; len -= k;
      size_t used; Frame f; int r;
      while ((r = next(f, used)) != 0) { if (r > 0) onFrame(f); drop(used); }
    }
  }
 private:
  uint8_t buf[DX_MAX_FRAME * 2]; size_t n = 0;
  int next(Frame &f, size_t &used);   // 1 = frame, -1 = skip bytes, 0 = need more
  void drop(size_t k) { n -= k; memmove(buf, buf + k, n); }
};
struct Writer {
  uint8_t b[DX_MAX_PAYLOAD]; size_t n = 0;
  Writer &u8(uint32_t v) { if (n < sizeof b) b[n++] = v; return *this; }
  Writer &u16(uint32_t v) { return u8(v).u8(v >> 8); }
  Writer &u32(uint32_t v) { return u16(v).u16(v >> 16); }
  Writer &raw(const void *d, size_t k) { if (n + k <= sizeof b) { memcpy(b + n, d, k); n += k; } return *this; }
  Writer &str(const char *s) { size_t k = strlen(s); u8(k); return raw(s, k); }
};
struct Reader {
  const uint8_t *p; size_t n; bool ok = true;
  Reader(const uint8_t *d, size_t l) : p(d), n(l) {}
  uint32_t u8() { if (!n) { ok = false; return 0; } n--; return *p++; }
  uint32_t u16() { uint32_t a = u8(); return a | u8() << 8; }
  uint32_t u32() { uint32_t a = u16(); return a | u16() << 16; }
  const uint8_t *raw(size_t k) { if (n < k) { ok = false; return nullptr; } const uint8_t *q = p; p += k; n -= k; return q; }
};
