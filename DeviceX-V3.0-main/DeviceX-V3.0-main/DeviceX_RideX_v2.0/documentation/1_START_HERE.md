# DeviceX v1.01: start here

**Do the first test on a table, with nothing from the motorcycle connected.** Read `2_HARDWARE.md` before you connect the bike.

## 1. Flash the ESP32 (first time, USB)
Disconnect the relay board first.

**Easy way (Windows, Mac, Linux)**
1. Install Python, then run: `pip install esptool`
2. Fix D12 one time (permanent, see `2_HARDWARE.md` section 1). For ESP32 Dev Modules with a WROOM-32 module:
   `espefuse --port COM5 set-flash-voltage 3.3V`
3. Flash: `esptool --chip esp32 --port COM5 write-flash 0x0 DeviceX_Firmware_FULL.bin`

Change `COM5` to your port. If it does not connect, hold the BOOT button while it starts. This full file also clears saved settings.

**Arduino IDE way**: open `firmware/DeviceX_Firmware/DeviceX_Firmware.ino`. Boards Manager: *esp32 by Espressif* **3.3.5**. Board: **ESP32 Dev Module**, Flash Mode: **DIO**, Partition Scheme: **Minimal SPIFFS (1.9MB APP with OTA)**. No other library is needed.

4. Open Serial Monitor at 115200, press the EN button, type `STATUS`. You should see `DeviceX v1.01.0` and `sensor 1` if the MPU6050 is connected.

## 2. Install the app
Copy `DeviceX_1.01.0.apk` to the phone and open it. Allow "install unknown apps". Needs Android 6 or newer. Allow *Nearby devices* and *Location* (Android needs Location for Bluetooth search).

## 3. First login
1. Tap the name at the top, choose Device 1, then your controller (`DeviceX-XXXX`). Accept the pairing message.
2. Password: `DeviceX@101`
3. The app asks for your own password. Relays stay blocked until you set it.

Forgot the password? Connect USB, open Serial Monitor, type `RESET PASSWORD`.

## 4. How the controls work
| Control | What it does |
|---|---|
| Main, Kill/Wake, lights | Tap: relay ON or OFF. The state is what was commanded, not measured |
| START | Tap to arm (30 s), then hold. Stops when you let go, after 3 s, or 0.5 s after the link or app stops |
| HORN | Hold. GND relay closes first, +12V 20 ms later. Opens in the opposite order. Limit 8 s |
| Quick Start | Main ON and Kill/Wake ON. It never starts the engine |
| Lock | All relays OFF and blocked until Unlock. Unlock turns nothing ON |
| Mode buttons | Disabled until you send their definitions |

Lock, Unlock and Quick Start were not defined in your file. These are my choices; tell me if you want them different.

## 5. Later firmware updates (no USB)
1. Build the new firmware (raise the version in `config.h`). In Arduino IDE use *Sketch > Export Compiled Binary*.
2. `python tools/sign_firmware.py DeviceX_Firmware.ino.bin 1.01.1 DeviceX_1.01.1.dxfw`
3. In the app: Settings > Firmware update > Choose file > Install.

To update from the internet, put this file on any https server and enter its address in the app:
`{"version":"1.01.1","url":"https://your-site/DeviceX_1.01.1.dxfw","sha256":"<from the sign tool>","notes":"..."}`

If the new firmware does not start, or nobody logs in within 5 minutes, the controller goes back to the old one.

## 6. Keep these secret
`tools/keys/devicex_private.pem` (firmware signing) and `android/devicex-app.jks` (app signing). Anyone with the first file can make firmware that your controller accepts. Do not put the source ZIP on a public site. For new keys run `tools/make_keys.py`, build the app again and flash by USB.

## 7. Build the app
* Android Studio: open the `android` folder (project files included, **not tested in Android Studio by me**).
* Command line on Ubuntu: `android/build_apk.sh` (this is how the delivered APK was built).

The app is native Java for Bluetooth, protocol, login and update. The screens are local files inside the app. I chose this over Unity/Flutter because it uses Android's own Bluetooth SPP with no plugin, is only 0.1 MB, and lets the same code be tested on a PC against the firmware logic. (Earlier I planned Kotlin and ESP-IDF. Java could be fully built and tested here. Arduino core sits on top of ESP-IDF and lets you flash from Arduino IDE.)

## 8. PC simulator
`sim/` runs the real app code against the real control logic without hardware. See `4_TESTS.md`.
