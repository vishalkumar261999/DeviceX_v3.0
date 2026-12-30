# DeviceX v1.01: tests

## A. Tests done (23 December 2026, on a PC, no real hardware)
| What | Result |
|---|---|
| Firmware build, ESP32 Dev Module, Arduino core 3.3.5 | OK, 59% flash, 14% RAM |
| APK build, signature check | OK |
| Firmware start in an ESP32 emulator | Starts, memory and login setup work. The emulator has no Bluetooth radio, so it stops there |
| Same firmware with only Bluetooth start-up removed, 72 s in the emulator | No restart, all tasks run, missing sensor causes no crash |
| App logic against control logic over TCP | 55 of 55, list below |
| App screens in a browser against control logic | 13 of 13, list below |

The simulator uses the same control files as the ESP32 (`dx_*.cpp`) and the same app core as the phone. Bluetooth, relay pins, I2C sensor driver and flash writing are replaced by PC versions.

```
PASS  Relays: all outputs stay HIGH (OFF) at start
PASS  Login: asks for password when none is saved
PASS  Login: wrong password is refused
PASS  Login: correct password is accepted
PASS  Safety: relays blocked until default password is changed
PASS  Login: password change
PASS  Relay: MAIN_ON / OFF switches only its own pin
PASS  Relay: SW_ON / OFF switches only its own pin
PASS  Relay: FOG_ON / OFF switches only its own pin
PASS  Relay: HB_ON / OFF switches only its own pin
PASS  Relay: L_DRL_ON / OFF switches only its own pin
PASS  Relay: R_DRL_ON / OFF switches only its own pin
PASS  Relay: L_IND_ON / OFF switches only its own pin
PASS  Relay: R_IND_ON / OFF switches only its own pin
PASS  Starter: refused when not armed
PASS  Starter: ON while held, OFF on release
PASS  Starter: app freezes while pressed, released after 508 ms (limit 500)
PASS  Starter: held too long, released after 3000 ms (limit 3000), no restart
PASS  Starter: released at once when Bluetooth closes
PASS  Link: reconnects and logs in by itself
PASS  Link: no relay turns on after reconnect
PASS  Horn: GND then +12V (29 ms), release +12V then GND (30 ms)
PASS  Quick Start: closes Main and Kill/Wake, never the starter
PASS  Link loss: Main, Kill and lights keep their state
PASS  Lock: turns all relays off
PASS  Lock: relays refused while locked
PASS  Unlock: turns nothing on
PASS  Modes: undefined modes are refused, not guessed
PASS  Pattern: 4 Hz for 1 s gives 4 flashes, output is reserved, stop works
PASS  Pattern: 9 Hz is refused (relay limit 5 Hz)
PASS  Protocol: lost ACK is repeated but relay switches only once
PASS  Protocol: controller counted the duplicates
PASS  Protocol: damaged frames are found and recovered
PASS  Protocol: 80 fast commands, final state is correct
PASS  Telemetry: marked 'calibration needed' at first
PASS  Telemetry: 12 packets in 3 s (target 12)
PASS  Calibration: cannot save before all steps
PASS  Calibration: five positions, sensor turned 90 deg, quality 99%
PASS  Calibration: saved
PASS  Angles: worst error 0.07 deg in 6 simulated positions
PASS  Telemetry: now marked valid
PASS  Event: hard braking
PASS  Event: impact
PASS  Event: fall
PASS  Starter: refused when the bike has fallen
PASS  Sensor: failure is reported and relays still work
PASS  Sensor: recovers
PASS  Link: silent controller is noticed
PASS  Link: recovers after silence
PASS  Update: damaged file is refused by the app
PASS  Update: refused while Main relay is on
PASS  Update: broken transfer keeps the old firmware
PASS  Update: relay commands are blocked
PASS  Update: restart, login and confirmation (1140 KB)
      update took 9 s over TCP; Firmware 1.01.0 is installed and confirmed
PASS  Logout: saved login is deleted

55 passed, 0 failed

PASS  First login asks for a new password
PASS  Header shows Connected
PASS  Home switches turn four relays on
PASS  START works only after arming, stops on release
PASS  Pattern starts from the screen
PASS  Guided calibration completes
PASS  Monitor shows the simulated lean (-21.9)
PASS  Fall alert is shown as a sensor reading
PASS  Firmware update finishes from the screen
PASS  Link loss is clearly shown
PASS  No sideways scrolling at 390 px
PASS  No sideways scrolling at 340 px
PASS  No script errors
13 of 13 passed
```

## B. NOT tested. You must test these on the bench
* Real Bluetooth on any phone, and the APK on a real phone
* Real relay pins, boot pulses, relay board voltage
* Real MPU6050
* Update over real Bluetooth, and automatic return to old firmware
* Power cuts, low voltage, heat, vibration, long running time

## C. Bench test plan (write the result)
Use a 5 V supply and LEDs or relay clicks. No motorcycle.

| # | Test | Must happen | Result |
|---|---|---|---|
| 1 | Power on/off 20 times, EN button 20 times | No relay clicks | |
| 2 | Pair, log in, set password | Connected | |
| 3 | Each switch ON and OFF | Only the correct relay moves | |
| 4 | START without arming | Refused | |
| 5 | Arm, hold START 1 s, release | Relay on 1 s | |
| 6 | Hold START 5 s | Opens after 3 s | |
| 7 | Hold START and turn phone Bluetooth off | Opens within 0.6 s | |
| 8 | Hold START and press Home, or force-stop the app | Opens within 0.6 s | |
| 9 | Horn: watch both relays | GND first, +12V second, opposite when released | |
| 10 | Walk away until link is lost, come back | Reconnects, no relay turns ON | |
| 11 | Pull the MPU6050 plug, then connect again | Sensor failure shown, relays still work, sensor comes back | |
| 12 | Calibrate, then compare with a phone angle app at 0, 15, 30 deg | Within 2 deg while standing still | |
| 13 | Install the `.dxfw` file by app | Confirmed after restart | |
| 14 | Cut power in the middle of an update | Old firmware starts | |
| 15 | Cut power while START is held | Relay opens, stays open after power returns | |
| 16 | Lower the 12 V supply slowly to 6 V and back | No relay turns ON by itself | |
| 17 | Leave connected for 8 hours | Still connected, *Starts* number did not rise | |

Connect to the motorcycle only when tests 1 to 16 pass.

## D. Run the PC tests again
Ubuntu with g++, libssl-dev, Java 21, Python Playwright. From the project folder:
```
mkdir -p out/jt
g++ -std=c++17 sim/main_sim.cpp firmware/DeviceX_Firmware/dx_*.cpp -lcrypto -o out/dxsim
javac -d out/jt android/app/src/main/java/com/devicex/app/core/*.java sim/java/*.java
python3 tools/sign_firmware.py <firmware.ino.bin> 1.01.0 out/test.dxfw
(cd out && java -cp jt SimTest ./dxsim test.dxfw)
python3 sim/ui_test.py
```
