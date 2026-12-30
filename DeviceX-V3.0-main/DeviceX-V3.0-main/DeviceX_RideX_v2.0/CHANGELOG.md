# Changelog

## v2.0.0 – Bajaj Pulsar NS400Z Edition
- **Hardware Safety Fix:** Moved `IGN` relay from strapping pin GPIO12 to **GPIO25**.
- **CAN Bus Explorer:** Added ESP32 TWAI listen-only driver (`hw_can.h/cpp`) on GPIO18/GPIO34 with 125k/250k/500k/1M selectable bitrates, auto-detect diagnostic, binary `DXT_CAN_BATCH` streaming, live filtering, and per-ID statistical/bit-level analysis.
- **Large-Scale SQLite Recording:** Added `CanDatabase.java` with indexed `can_id`/`session_id` tables, bounded background batch writer, CSV/JSON/Binary export, and offline Replay mode.
- **Custom Signal Decoder:** Added `CanDecoder.java` supporting Intel (little-endian) and Motorola (big-endian) bit extraction, signed/unsigned, scale/offset, and JSON import/export.
- **Independent Security Centre:** Added `dx_security.h/cpp` with NVS-persisted lock state & parked reference roll/pitch, 5° relative tilt detection, debounce, safe horn pulse/cooldown gating (`hornVerified`), and power-loss recovery.
- **Android UI Upgrade:** Upgraded to 10-section `DeviceX RideX` cockpit with interactive NS400Z SVG lighting visualization, Dark/Light themes, Engineering Lab, and built-in offline Simulation Mode (`SimEngine.java`).
