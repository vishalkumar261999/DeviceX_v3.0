# DeviceX protocol, version 1

Bluetooth Classic SPP, UUID `00001101-0000-1000-8000-00805F9B34FB`. IDs live in `protocol/protocol.json`; `generate.py` writes them into firmware and app, so both always match.

## Frame (all numbers little-endian)
| Byte | Field |
|---|---|
| 0, 1 | Start `D5 58` |
| 2 | Version = 1 |
| 3 | Type |
| 4, 5 | Sequence number |
| 6, 7 | Payload length, 0 to 512 |
| 8 ... | Payload |
| last 2 | CRC-16/CCITT-FALSE (start FFFF, polynomial 1021) over bytes 2 to end of payload |

A bad frame is dropped with no answer; the sender repeats it.

## Login
1. App: `HELLO` = version u8, nonce_c[16], app version text
2. ESP32: `HELLO_ACK` = version u8, nonce_s[16], UID[6], firmware[3], hardware u8, device number u8, flags u8 (1 = password must change, 2 = locked), name text
3. App: `AUTH` = HMAC(K, "DXC" + nonce_c + nonce_s + UID)
4. ESP32: `AUTH_OK` = HMAC(K, "DXS" + same), flags. Or `AUTH_FAIL` = tries left u8, wait seconds u16

HMAC is HMAC-SHA-256. K = PBKDF2-HMAC-SHA256(password, UID, 4096 rounds). The password is never sent. The app also checks the controller (step 4). 5 wrong tries: 30 s block.
Session key S = HMAC(K, "DXK" + nonces + UID). `SET_PASSWORD` = (newK xor HMAC(S, "DXP" + seq)), HMAC(S, "DXM" + seq + first 32 bytes).

## Commands and answers
`CMD` = command u8 + data. `ACK` / `NACK` = seq u16, type u8, code u8.
ACK means *accepted and relay output set*. It does not prove that a contact closed.
* The controller remembers the last 16 sequence numbers. A repeat gets the same answer and is **not run again**.
* An older command can not undo a newer one for the same relay (`STALE`).
* `IGN_ON`, `HORN_PRESS`, `HORN_GND_ON`, `HORN_POS_ON` carry a press number u8. The app sends them every 150 ms while the finger is down and never repeats a lost one. A finished press number can not start again.
* OFF commands are never blocked by lock or rate limit. During an update all relays are already off and commands get `OTA_ACTIVE`.
* `CUSTOM_START` = Hz u8, duration ms u16, delay ms u16, lights u8 (bits: DRL L, DRL R, IND L, IND R, FOG, HB).

## Payloads
| Type | Payload |
|---|---|
| RELAY_STATE | relays u16 (bit 0 = MAIN ... bit 10 = R_IND), flags u8 (1 armed, 2 locked, 4 pattern, 8 update, 16 change password), pattern lights u8, arm seconds u8 |
| TELEMETRY | format u8 = 1, number u16, time ms u32, validity u8, flags u16, roll, pitch, total (0.01 deg), acc forward, right, up (mg), gyro x, y, z (0.1 deg/s), forward g, side g, vibration (mg), temperature (0.01 C), peak (mg), all i16, extra length u8 = 0 |
| validity | 0 valid, 1 not available, 2 stale, 3 calibration needed, 4 sensor failure |
| telemetry flags | 1 braking, 2 impact, 4 fall, 8 stationary, 16 vibration, 32 inclination |
| EVENT | old u8, event u8, boot number u16, time ms u32, value u16 |
| HEARTBEAT / _ACK | app time u32 / same u32 + controller time u32 |
| CAL | step u8: 0 start, 1 upright, 2 nose down, 3 nose up, 4 left, 5 right, 6 calculate, 7 save, 8 reset, 9 status, 10 cancel |
| CONFIG, SET_CONFIG | see `configWrite` in `dx_core.cpp` |
| OTA_BEGIN | version[3], hardware u8, size u32, SHA-256[32], signature length u8, ECDSA P-256 signature |
| OTA_DATA | position u32, up to 480 bytes |
| OTA_ACK | status u8 (0 ok, 1 continue from position, 2 failed, 3 done), position u32, error u8 |

## Times
| What | Time |
|---|---|
| Starter/horn release when presses stop | 500 ms |
| Starter limit / horn limit | 3 s / 8 s (settings), extra independent timer +0.3 s |
| Answer timeout, tries | 350 ms, 5 |
| Heartbeat / link lost | 1 s / 3.5 s |
| Reconnect wait | 1, 2, 4, 8, 15, then 30 s |
| Connect timeout | 15 s |
| Update cancelled if data stops | 15 s |

After link loss starter, horn and patterns stop. Main, Kill/Wake and lights keep their state (setting: lights OFF). After a reconnect or restart no relay is switched ON.

## CAN (reserved, no data today)
Types 112 to 120: CAN_STATUS, CAN_ENGINE, CAN_SPEED, CAN_RPM, CAN_FUEL, CAN_TEMPERATURE, CAN_THROTTLE, CAN_DIAGNOSTICS, CAN_FAULT_CODES. The controller answers `CAN_ABSENT`. Telemetry also has an extra-data length byte, so new fields will not break this version.

## Example frames
```
FOG_ON, seq 7               D5 58 01 10 07 00 01 00 0B A4 B2
ACK for it                  D5 58 01 11 2D 01 04 00 07 00 10 0B 58 46
RELAY_STATE, fog is on      D5 58 01 31 2E 01 05 00 20 00 00 00 00 D3 2C
IGN_ON, press number 5      D5 58 01 10 08 00 02 00 05 05 EC 0E
NACK, starter not armed     D5 58 01 12 2F 01 04 00 08 00 10 08 37 00
HEARTBEAT                   D5 58 01 20 09 00 04 00 40 E2 01 00 D4 E5
```


## All IDs
**Message types:** HELLO 1, HELLO_ACK 2, AUTH 3, AUTH_OK 4, AUTH_FAIL 5, LOGOUT 6, SET_PASSWORD 7, CMD 16, ACK 17, NACK 18, HEARTBEAT 32, HEARTBEAT_ACK 33, TELEMETRY 48, RELAY_STATE 49, EVENT 50, GET_DIAG 51, DIAG 52, GET_LOG 53, GET_CONFIG 64, CONFIG 65, SET_CONFIG 66, SET_NAME 67, CAL 80, CAL_STATUS 81, OTA_BEGIN 96, OTA_DATA 97, OTA_END 98, OTA_ACK 99, OTA_ABORT 100, CAN_STATUS 112, CAN_ENGINE 113, CAN_SPEED 114, CAN_RPM 115, CAN_FUEL 116, CAN_TEMPERATURE 117, CAN_THROTTLE 118, CAN_DIAGNOSTICS 119, CAN_FAULT_CODES 120

**Commands:** MAIN_ON 1, MAIN_OFF 2, SW_ON 3, SW_OFF 4, IGN_ON 5, IGN_OFF 6, HORN_GND_ON 7, HORN_GND_OFF 8, HORN_POS_ON 9, HORN_POS_OFF 10, FOG_ON 11, FOG_OFF 12, HB_ON 13, HB_OFF 14, L_DRL_ON 15, L_DRL_OFF 16, R_DRL_ON 17, R_DRL_OFF 18, L_IND_ON 19, L_IND_OFF 20, R_IND_ON 21, R_IND_OFF 22, HORN_PRESS 32, HORN_RELEASE 33, ARM_START 34, LOCK 35, UNLOCK 36, QUICK_START 37, ALL_OFF 38, MODE_12A 48, MODE_12B 49, MODE_5 50, MODE_34 51, MODE_SYNC 52, MODE_ALTER 53, MODE_COMB 54, MODE_SOLO_DRL 55, MODE_SOLO_IND 56, MODE_FJ_CUSTOM 57, CUSTOM_START 58, CUSTOM_STOP 59

**NACK codes**

| Code | Name | Meaning |
|---|---|---|
| 1 | UNKNOWN | Unknown command |
| 2 | BAD_PAYLOAD | Bad data in command |
| 3 | NOT_AUTH | Not logged in |
| 4 | LOCKED | Controller is locked |
| 5 | OTA_ACTIVE | Blocked during firmware update |
| 6 | RATE_LIMIT | Too many commands, slow down |
| 7 | CONFLICT | A light pattern is using this output, stop it first |
| 8 | NOT_ARMED | Starter is not armed |
| 9 | NOT_DEFINED | This mode is not defined yet |
| 10 | SAFETY | Blocked for safety: bike is tilted or fallen |
| 11 | MUST_CHANGE_PW | Change the default password first |
| 12 | STORAGE | Could not save to memory |
| 13 | CAL_UNSTABLE | Bike moved during capture, hold still |
| 14 | CAL_INCOMPLETE | Calibration steps are missing |
| 15 | CAL_GEOMETRY | Tilt too small or positions mixed up |
| 16 | SENSOR | Motion sensor not available |
| 17 | OTA_SIGNATURE | Firmware signature is not valid |
| 18 | OTA_VERSION | Firmware is not for this controller or is older |
| 19 | OTA_SIZE | Firmware is too large |
| 20 | OTA_WRITE | Firmware write or check failed |
| 21 | COOLDOWN | Wait a moment before pressing again |
| 22 | STALE | Old command ignored |
| 23 | CAN_ABSENT | CAN is not connected |
| 24 | HOLD_ENDED | Time limit reached, release and press again |
| 25 | RELAYS_ON | Turn Main and Kill/Wake relays off first |
