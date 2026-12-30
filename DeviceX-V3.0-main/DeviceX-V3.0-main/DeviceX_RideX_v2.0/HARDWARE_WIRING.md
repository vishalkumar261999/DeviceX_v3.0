# Hardware Wiring & Electrical Safety – Bajaj Pulsar NS400Z

## Critical Safety Notice
- **Ignition Pin Changed (v1.01 -> v2.0):** `IGN` moved from **GPIO12** to **GPIO25**. Move the physical ignition relay signal wire to GPIO25 before flashing v2.0. GPIO12 is a boot-strapping pin and must not be used.
- **Active-LOW Relays:** `HIGH = OFF`, `LOW = ON`. Firmware forces all 11 relay GPIOs to `HIGH` (`__attribute__((constructor))` + `initVariant()`) before `setup()`.
- **Horn Circuit:** `HORN GND` (GPIO33) and `HORN +12V` (GPIO27) control separate sides of the horn. Autonomous security horn pulsing is **disabled by default** (`hornVerified = 0`) until you bench-test with a safe dummy load.
- **CAN Bus Listen-Only:** Initial CAN operation uses `TWAI_MODE_LISTEN_ONLY`. Never add a 120-ohm termination resistor blindly; measure bus resistance (ignition OFF, battery disconnected) first.

## 1. Relay GPIO Mapping (11 Channels)
| Function | ESP32 GPIO | Relay Board | Channel | Protocol ID |
|---|---:|---|---|---:|
| MAIN | 13 | Board A | CH1 | 0 |
| KILL / WAKE | 14 | Board A | CH2 | 1 |
| IGNITION | **25** | Board A | CH3 | 2 |
| HORN GND | 33 | Board A | CH4 | 3 |
| HORN +12 V | 27 | Board A | CH5 | 4 |
| FOG LIGHTS | 16 | Board A | CH6 | 5 |
| HIGH BEAM | 5 | Board A | CH7 | 6 |
| DRL LEFT | 19 | Board B | CH1 | 7 |
| DRL RIGHT | 4 | Board B | CH2 | 8 |
| LEFT INDICATOR | 23 | Board B | CH3 | 9 |
| RIGHT INDICATOR | 26 | Board B | CH4 | 10 |

## 2. MPU6050 / Compatible IMU (I2C)
Modules reporting `WHO_AM_I = 0x70` (MPU6500) as well as `0x68` (MPU6050), `0x71`, `0x73`, `0x98` are automatically supported.

| IMU Pin | ESP32 Pin |
|---|---|
| VCC | 3.3 V |
| GND | GND |
| SDA | GPIO21 |
| SCL | GPIO22 |
| AD0 | GND (address 0x68) |

## 3. SN65HVD230 CAN Transceiver (ESP32 TWAI)
| CAN Module Pin | ESP32 Pin | Notes |
|---|---|---|
| VCC | 3.3 V | Do NOT power SN65HVD230 from 5 V |
| GND | GND | Common ground with ESP32 |
| TXD / CTX | GPIO18 | TWAI TX |
| RXD / CRX | GPIO34 | TWAI RX (input-only pin) |
| CANH | NS400Z CAN-H | Verify diagnostic connector pinout with multimeter first |
| CANL | NS400Z CAN-L | Verify diagnostic connector pinout with multimeter first |

## 4. Motorcycle 12 V Power Conditioning (XL4015)
- Use an automotive fuse (e.g., 3 A – 5 A) on the +12 V feed.
- Add a TVS diode (e.g., SMBJ18A / 1.5KE18A) + bulk electrolytic & 100 nF ceramic capacitors at the XL4015 input to absorb load-dump and starter cranking transients.
- Verify XL4015 output is a clean, stable **5.0 V** (to ESP32 `VIN`) or **3.3 V** before connecting the ESP32.
