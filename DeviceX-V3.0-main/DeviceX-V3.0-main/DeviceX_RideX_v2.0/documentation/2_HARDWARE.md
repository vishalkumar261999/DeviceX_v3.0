# DeviceX v1.01: wiring and hardware

## 1. D12: do this before you connect the relay board
D12 decides the ESP32 flash voltage at power-up. If the relay board pulls D12 HIGH, the ESP32 selects 1.8 V and **does not start**. Your pin map stays, so the fix is one command that fixes the voltage at 3.3 V for ever:

`espefuse --port COM5 set-flash-voltage 3.3V`

* It is permanent and correct for ESP32-WROOM-32, 32D and 32E modules (3.3 V flash). Check the text on your metal module first. **Do not run it on a module with 1.8 V flash.**
* The app shows *Status > D12 boot fix: Done* after it.

## 2. Relay pins (active LOW: HIGH = OFF)
| Pin | Relay | Note at power-up |
|---|---|---|
| D13 | Main | weak pull-down inside ESP32 |
| D14 | Kill/Wake | can pulse during boot |
| D12 | Engine Start | see section 1 |
| D33 | Horn GND | floating until firmware starts |
| D27 | Horn +12V | floating until firmware starts |
| D16 | Fog | not usable on WROVER modules |
| D5 | High Beam | can pulse during boot |
| D19 | DRL Left | floating until firmware starts |
| D4 | DRL Right | weak pull-down inside ESP32 |
| D23 | Left Indicator | floating until firmware starts |
| D26 | Right Indicator | floating until firmware starts |

Not used and never touched: D18, D2, D25, D15.

**Firmware cannot hold the pins during the first part of boot.** So also do this:
1. 10k resistor from **each** of the 11 pins to 3.3 V.
2. Switch the relay **coil** supply on 1 to 2 seconds after power-up, with a small delay circuit (for example a P-MOSFET with an RC delay). This stops boot pulses on D5 and D14 from moving a relay. It matters most for Engine Start.

## 3. Relay board drive
* 5 V active-LOW boards often need nearly 5 V to be fully OFF. The ESP32 gives 3.3 V, so relays may stay ON or feel weak.
* Best: board with a **JD-VCC** jumper. Remove the jumper. VCC to 3.3 V, JD-VCC to 5 V.
* Test: with the ESP32 running and all relays OFF, every relay LED must be fully dark.
* Contact rating: use relays with at least 2 times the real current. Use a separate automotive relay for a headlamp, fog lamps or horn above 5 A.

## 4. MPU6050
| MPU6050 | ESP32 |
|---|---|
| VCC | 3.3 V |
| GND | GND |
| SDA | D21 |
| SCL | D22 |

You wrote address `0x07`; your file says `0x70`. A normal MPU6050 is at 0x68 or 0x69. Many modules sold as MPU6050 have an MPU6500 chip, which gives **0x70 as its identity number**. That may be your 0x70. The firmware searches 0x68, 0x69, all other addresses including 0x07, and 8 channels of a multiplexer at 0x70 to 0x77. *Status* shows what it found. SDA/SCL were not in your file; change them in `config.h` if yours are different.

Keep the wires under 20 cm and fix the sensor firmly to the frame.

## 5. Connecting to the motorcycle
**The firmware treats each command as one relay ON or OFF, as you asked. How the contacts are wired decides if the bike is safe.** Before connecting each switch, measure it with the battery disconnected and check: which wire is live, which side is switched, and the current.

* Wire relay **COM and NO in parallel** with the original switch. Then the bike's own switch works even if the ESP32 has no power.
* In parallel, a relay can only add ON. **MAIN_OFF cannot switch off a bike whose key is ON.**
* **Do not ride with Main or Kill/Wake held on only by a relay.** Any ESP32 reset opens the relay and the engine stops. Turn the real key ON for riding.
* Some bikes stop the engine by closing the kill circuit to ground. There, relay ON would mean STOP. Measure first.
* Bikes with an immobiliser or a smart ECU may not accept a relay on the key line.
* Starter: connect to the low-current **button** circuit, never to the starter motor cable. Keep the bike's own clutch, neutral and side-stand safety switches in the circuit.
* Horn: check with a meter that closing both relays cannot connect +12 V to GND directly. A horn must be between them.
* Indicators: the relay gives steady ON. Flashing needs the bike's flasher or the custom pattern.

## 6. Power
* 11 relays: about 0.8 to 0.9 A at 5 V, plus ESP32 peaks of 0.5 A. Use an **automotive buck converter, 5 V, 3 A**, input rated 40 V or more.
* From the battery in this order: fuse 3 A close to the battery, reverse-polarity P-MOSFET, TVS diode (SMBJ24A type), LC filter, buck converter.
* 1000 uF at the 5 V relay supply and 470 uF plus 100 nF at the ESP32. The battery drops while cranking; without this the ESP32 can reset during start.
* Each load keeps its own fuse. Do not take load current from the controller's fuse.
* Feed the board from a switched line if the bike stands for many days, because Bluetooth uses about 0.1 A.

## 7. Ground, noise, case
* One ground wire from the board to battery minus. Do not send lamp or horn current through the ESP32 ground.
* Flyback diode on every coil (most relay boards have one). RC snubber or TVS over horn contacts.
* Sealed connectors (Superseal, JST-JWPF), strain relief, IP65 case, conformal coating, rubber mounting. Not next to the exhaust or ignition coil.
* PCB: 2 oz copper for contacts, 3 mm distance between 12 V and logic, no copper under the ESP32 antenna.

## 8. Wiring check
- [ ] D12 fix done, *Status* says Done
- [ ] 10k pull-ups on all 11 pins, relay coil supply is delayed
- [ ] All relay LEDs dark after power-up. Press EN 20 times: **no relay clicks**
- [ ] Each app button moves the correct relay and no other
- [ ] Horn relays: no short circuit with both closed
- [ ] Original switches work with the controller unplugged
- [ ] Fuses fitted, no wire gets hot after 10 minutes with all lights on

## 9. Ideas for later
| Works with this hardware (needs firmware) | Needs more hardware | Needs checks on your bike |
|---|---|---|
| Tamper alert from movement | Battery voltage input, needs a free analog pin | Neutral, clutch, side-stand inputs before any remote start |
| Ride log stored in flash | Contact or current sensing for real relay feedback | CAN transceiver and message list |
| Turn indicator off after a turn | GPS, more sensors | Smart key or immobiliser |

Already included: event log, highest values, relay switch counters, backup and restore, sensor self-check, 11 device places. For light patterns use MOSFET switches: at 4 Hz a mechanical relay wears out quickly.
