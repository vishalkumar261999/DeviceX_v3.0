#include "dx_frame.h"
uint16_t dxCrc16(const uint8_t *d, size_t n, uint16_t c) {   // CRC-16/CCITT-FALSE
  while (n--) { c ^= (uint16_t)*d++ << 8; for (int i = 0; i < 8; i++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1; }
  return c;
}
size_t dxBuild(uint8_t *o, uint8_t type, uint16_t seq, const void *p, size_t len) {
  if (len > DX_MAX_PAYLOAD) return 0;
  o[0] = DX_SOF0; o[1] = DX_SOF1; o[2] = DX_PROTO_VERSION; o[3] = type;
  o[4] = seq; o[5] = seq >> 8; o[6] = len; o[7] = len >> 8;
  if (len) memcpy(o + DX_HEADER, p, len);
  uint16_t c = dxCrc16(o + 2, DX_HEADER - 2 + len);
  o[DX_HEADER + len] = c; o[DX_HEADER + len + 1] = c >> 8;
  return DX_HEADER + len + 2;
}
int FrameParser::next(Frame &f, size_t &used) {
  if (n == 0) return 0;
  size_t s = 0;
  while (s < n && !(buf[s] == DX_SOF0 && (s + 1 >= n || buf[s + 1] == DX_SOF1))) s++;
  if (s) { badBytes += s; used = s; return -1; }
  if (n < DX_HEADER) return 0;
  size_t len = buf[6] | buf[7] << 8;
  if (buf[2] != DX_PROTO_VERSION || len > DX_MAX_PAYLOAD) { crcErrors++; used = 1; return -1; }
  if (n < DX_HEADER + len + 2) return 0;
  uint16_t c = buf[DX_HEADER + len] | buf[DX_HEADER + len + 1] << 8;
  if (c != dxCrc16(buf + 2, DX_HEADER - 2 + len)) { crcErrors++; used = 1; return -1; }
  f = {buf[3], (uint16_t)(buf[4] | buf[5] << 8), (uint16_t)len, buf + DX_HEADER};
  good++; used = DX_HEADER + len + 2; return 1;
}
