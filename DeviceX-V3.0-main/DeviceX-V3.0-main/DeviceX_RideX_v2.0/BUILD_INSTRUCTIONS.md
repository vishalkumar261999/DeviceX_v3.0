# Build & Installation Instructions

## 1. Protocol Generation (Optional if editing `protocol/protocol.json`)
```bash
python3 protocol/generate.py
```

## 2. ESP32 Firmware (`firmware/DeviceX_RideX/DeviceX_RideX.ino`)
1. Open `firmware/DeviceX_RideX/DeviceX_RideX.ino` in **Arduino IDE 2.x** (ESP32 board package 3.x).
2. Select Board: **ESP32 Dev Module** (Partition Scheme: `partitions.csv` / Minimal SPIFFS with OTA).
3. **Important:** Move the physical Ignition relay wire from GPIO12 to **GPIO25** before powering on.
4. Upload via USB. Open Serial Monitor at `115200` baud; type `STATUS` to verify IMU, CAN, and relay state.

## 3. Android APK (`android/`)
Build with Gradle:
```bash
cd android
gradle assembleDebug
```
The signed debug APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`.
Install on your phone via `adb install -r app/build/outputs/apk/debug/app-debug.apk` or copy the APK to your phone.

## 4. PC C++ Simulator (`simulator/`)
```bash
g++ -std=c++17 -O2 -DDX_EMULATOR -Ifirmware/DeviceX_RideX simulator/main_sim.cpp firmware/DeviceX_RideX/dx_core.cpp firmware/DeviceX_RideX/dx_imu.cpp firmware/DeviceX_RideX/dx_frame.cpp firmware/DeviceX_RideX/dx_crypto.cpp firmware/DeviceX_RideX/dx_security.cpp firmware/DeviceX_RideX/hw_can.cpp -lcrypto -o simulator/dx_sim
```
