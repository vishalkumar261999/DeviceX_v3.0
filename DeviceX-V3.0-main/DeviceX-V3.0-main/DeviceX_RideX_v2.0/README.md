# DeviceX RideX v2.0 – Bajaj Pulsar NS400Z Edition

Complete motorcycle electronics ecosystem combining an **ESP32 DevKit V1** controller, **11-channel active-LOW relay control**, **MPU6050/clone IMU tilt security**, **SN65HVD230 TWAI listen-only CAN Bus Explorer**, **SQLite high-volume CAN recording**, **Signal Analysis & Custom Decoder**, and **Offline Simulation Mode**.

## Directory Structure
- `android/` — Android application (`DeviceX RideX v2.0`, Java + SQLite + WebView cockpit)
- `firmware/DeviceX_RideX/` — Modular ESP32 Arduino/FreeRTOS firmware
- `protocol/` — Single source of truth (`protocol.json` + `generate.py`)
- `simulator/` — C++ PC firmware/bike simulator (`dx_sim`) + built-in Android `SimEngine`
- `tests/` — Java & C++ verification tests
- `HARDWARE_WIRING.md` — Complete pin tables, GPIO25 ignition fix, and electrical safety
- `CAN_REVERSE_ENGINEERING_GUIDE.md` — Safe listen-only CAN discovery workflow for the NS400Z
- `SECURITY_SYSTEM_GUIDE.md` — Independent 5° relative tilt alarm, NVS recovery, and horn safety
- `BUILD_INSTRUCTIONS.md` — Step-by-step firmware upload & Android APK build instructions
- `TROUBLESHOOTING.md` — Common hardware, Bluetooth, IMU, and CAN issues
