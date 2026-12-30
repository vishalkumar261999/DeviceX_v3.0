// Runs the real control logic (dx_*.cpp) on a PC. TCP replaces Bluetooth, text commands on stdin replace the bike.
// stdin: imu ok|fail   pose <roll> <pitch>   accel <lon> <lat> <up>   shake <g>   mount <deg>   drop   mute 0|1   corrupt <n>   quit
#include "../firmware/DeviceX_RideX/dx_core.h"
#include <arpa/inet.h>
#include <netinet/tcp.h>
#include <openssl/evp.h>
#include <openssl/x509.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>
#include <fcntl.h>
#include <chrono>
#include <cstdio>
#include <cmath>
#include <map>
#include <string>
#include <vector>
#include <random>
#include "../firmware/DeviceX_RideX/dx_pubkey.h"
static auto T0 = std::chrono::steady_clock::now(); static int cl = -1; static std::map<std::string, std::string> nv; static bool pending = false, wantReboot = false, wantDrop = false, mute = false; static int corrupt = 0;
static std::vector<uint8_t> image; static uint32_t stopAt[RLY_COUNT]; static bool level[RLY_COUNT]; static std::mt19937 rng(std::random_device{}());
static const char *NAMES[] = {"MAIN","SW","IGN","HORN_GND","HORN_POS","FOG","HB","L_DRL","R_DRL","L_IND","R_IND"};
namespace hal {
uint32_t ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - T0).count() + 1; }
void relayWrite(uint8_t r, bool on) { if (level[r] != on) { printf("RELAY %u %s D%d %s\n", ms(), NAMES[r], DX_RELAY_PINS[r], on ? "LOW(ON)" : "HIGH(OFF)"); fflush(stdout); } level[r] = on; }
void hardStop(uint8_t r, uint32_t a) { stopAt[r] = a ? ms() + a : 0; }
bool send(const uint8_t *d, size_t n, bool) { if (cl < 0 || mute) return false; std::string b((const char *)d, n); if (corrupt > 0) { corrupt--; b[n / 2] ^= 0x55; } return ::send(cl, b.data(), n, MSG_NOSIGNAL) == (ssize_t)n; }
void dropLink() { wantDrop = true; }
bool load(const char *k, void *d, size_t n) { auto i = nv.find(k); if (i == nv.end() || i->second.size() != n) return false; memcpy(d, i->second.data(), n); return true; }
bool save(const char *k, const void *d, size_t n) { nv[k] = std::string((const char *)d, n); return true; }
void random(void *d, size_t n) { for (size_t i = 0; i < n; i++) ((uint8_t *)d)[i] = rng(); }
void uid(uint8_t o[6]) { const uint8_t u[6] = {0x24, 0x6F, 0x28, 0x5A, 0x1C, 0x3E}; memcpy(o, u, 6); }
bool verifySignature(const uint8_t h[32], const uint8_t *s, size_t l) {
  const uint8_t *p = DX_PUBKEY; EVP_PKEY *k = d2i_PUBKEY(nullptr, &p, sizeof DX_PUBKEY); EVP_PKEY_CTX *c = EVP_PKEY_CTX_new(k, nullptr);
  bool ok = EVP_PKEY_verify_init(c) > 0 && EVP_PKEY_CTX_set_signature_md(c, EVP_sha256()) > 0 && EVP_PKEY_verify(c, s, l, h, 32) == 1; EVP_PKEY_CTX_free(c); EVP_PKEY_free(k); return ok;
}
bool otaBegin(uint32_t n) { image.clear(); return n <= 0x1E0000 && n > 0; }
bool otaWrite(const uint8_t *d, size_t n) { image.insert(image.end(), d, d + n); return true; }
bool otaFinish() { return !image.empty() && image[0] == 0xE9; }
void otaAbort() { image.clear(); }
bool otaPending() { return pending; } void otaConfirm() { pending = false; puts("OTA confirmed"); fflush(stdout); } void otaRollback() { pending = false; }
void reboot() { pending = !image.empty(); wantReboot = true; }
uint8_t resetReason() { return 1; } uint32_t freeHeap() { return 150000; } uint32_t rxOverflows() { return 0; }
static bool imuOk = true;
uint8_t i2cStatus() { return imuOk; } uint8_t imuAddress() { return 0x68; } uint8_t imuWhoAmI() { return 0x70; } uint8_t boardFlags() { return 0; }
}
int main(int argc, char **argv) {
  int port = argc > 1 ? atoi(argv[1]) : 7777, sv = socket(AF_INET, SOCK_STREAM, 0), one = 1; setsockopt(sv, SOL_SOCKET, SO_REUSEADDR, &one, 4);
  sockaddr_in a = {}; a.sin_family = AF_INET; a.sin_port = htons(port); a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (bind(sv, (sockaddr *)&a, sizeof a) || listen(sv, 1)) { perror("port"); return 1; }
  DxCore *core = new DxCore; core->begin(); printf("READY\n"); fflush(stdout);
  float roll = 0, pitch = 0, tr = 0, tp = 0, lon = 0, lat = 0, upA = 0, shake = 0, mount = 0; uint32_t nt = 0; std::normal_distribution<float> N(0, 1); std::string line;
  for (;;) {
    pollfd p[3] = {{cl < 0 ? sv : cl, POLLIN, 0}, {0, POLLIN, 0}, {0, 0, 0}}; poll(p, 2, 2);
    if (p[0].revents) {
      if (cl < 0) { cl = accept(sv, 0, 0); setsockopt(cl, IPPROTO_TCP, TCP_NODELAY, &one, 4); core->onConnect(); }
      else { uint8_t b[777]; ssize_t n = recv(cl, b, sizeof b, 0); if (n <= 0) wantDrop = true; else for (ssize_t i = 0; i < n; ) { size_t k = 1 + rng() % 60; if (k > size_t(n - i)) k = n - i; core->onBytes(b + i, k); i += k; } }  // random split
    }
    if (p[1].revents & POLLIN) { char b[256]; ssize_t n = read(0, b, 256); if (n <= 0) return 0; line.append(b, n); size_t e;
      while ((e = line.find('\n')) != std::string::npos) { std::string s = line.substr(0, e); line.erase(0, e + 1); char w[16] = ""; float x = 0, y = 0, z = 0; char t[16] = "";
        sscanf(s.c_str(), "%15s %15s", w, t); std::string c = w; sscanf(s.c_str(), "%*s %f %f %f", &x, &y, &z);
        if (c == "imu") hal::imuOk = std::string(t) == "ok"; if (c == "pose") tr = x, tp = y; if (c == "accel") lon = x, lat = y, upA = z; if (c == "shake") shake = x; if (c == "mount") mount = x;
        if (c == "drop") wantDrop = true; if (c == "mute") mute = x > 0; if (c == "corrupt") corrupt = x; if (c == "quit") return 0; } }
    if (wantDrop) { wantDrop = false; if (cl >= 0) close(cl); cl = -1; core->onDisconnect(); }
    uint32_t now = hal::ms();
    if ((int32_t)(now - nt) >= 0) { nt = now + 10;
      float dr = (tr - roll) * 0.05f, dp = (tp - pitch) * 0.05f; roll += dr; pitch += dp; const float D = 57.29578f; float r = roll / D, q = pitch / D;
      float f = sinf(q) + lon, l = cosf(q) * sinf(r) - lat, u = cosf(q) * cosf(r) + upA, k = mount / D; ImuSample s;   // bike axes, then sensor turned by "mount" around the up axis
      auto nz = [&] { return N(rng) * (0.004f + shake); };
      s.a.x = f * cosf(k) + l * sinf(k) + nz(); s.a.y = -f * sinf(k) + l * cosf(k) + nz(); s.a.z = u + nz();
      float gx = dr * 100, gy = -dp * 100; s.g.x = gx * cosf(k) + gy * sinf(k) + 1.2f + N(rng) * 0.05f; s.g.y = -gx * sinf(k) + gy * cosf(k) - 0.8f + N(rng) * 0.05f; s.g.z = 0.4f + N(rng) * 0.05f;
      s.temp = 31; s.ok = hal::imuOk; core->onImu(s); core->tick();
      for (int i = 0; i < RLY_COUNT; i++) if (stopAt[i] && now >= stopAt[i]) { stopAt[i] = 0; if (level[i]) { printf("HARDSTOP %s\n", NAMES[i]); hal::relayWrite(i, false); } }
    }
    if (wantReboot) { wantReboot = false; if (cl >= 0) close(cl); cl = -1; for (bool &x : level) x = false; puts("REBOOT"); fflush(stdout); usleep(300000); delete core; core = new DxCore; core->begin(); puts("READY"); fflush(stdout); }
  }
}
