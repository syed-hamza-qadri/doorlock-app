# Smart Door Lock

An Arduino Uno door lock that opens with a 4 digit keypad code or from a phone over Bluetooth. The Arduino does all the work (checking codes, guest codes, alarm, lockout, auto lock, log). The phone app is only a remote and a display.

Built by Syed Hamza Arif Qadri, with Aiman and the group, at Bahria University Karachi Campus (BS Robotics and Intelligent Systems).

## Features

- Open and lock with the keypad, or with the Android app (typed code or voice).
- Servo moves the latch. The LCD shows every step.
- Master code (default `1234`). Change it from the app. It is saved in EEPROM.
- Guest codes: up to 5. Each one is either one time, or valid until an expiry date and time.
- Allowed hours for guest codes (the master code always works).
- Night lock: the door locks itself at a set time.
- Auto lock after a set number of seconds.
- Wrong code: the buzzer rings until `*` is pressed, the app mute button is used, or 60 s pass. 3 wrong tries lock the keypad for 30 s.
- Event log of the last 20 events (who opened, wrong tries, lockout).
- Settings, guest codes and log survive power off.

## Parts

| Part | Notes |
|---|---|
| Arduino Uno | main controller |
| 4x3 keypad | rows D2 D3 D4 D5, columns D6 D7 D8 |
| HC-05 Bluetooth module | 9600 baud, PIN 1234 or 0000 |
| Servo motor | signal A1 |
| Buzzer | A2 |
| 16x2 I2C LCD | address 0x27, SDA A4, SCL A5 |
| Resistors | 1k and 2k for the HC-05 RXD divider |

## Wiring

- Keypad: rows to D2 D3 D4 D5, columns to D6 D7 D8.
- HC-05: VCC to 5V, GND to GND, TXD to D0.
- HC-05 RXD: Arduino D1 to 1k, 1k to RXD, RXD to 2k, 2k to GND. This lowers the 5V signal to about 3.3V for the HC-05. Three equal resistors also work.
- Servo: signal to A1, red to 5V, brown or black to GND. If the Arduino resets when the servo moves, use a separate 5V supply and join the grounds.
- Buzzer: positive to A2, negative to GND.
- LCD: SDA to A4, SCL to A5, VCC 5V, GND.
- Remove the D0 and D1 wires while uploading, then put them back.

## Folders

- `Arduino/Door_Lock/Door_Lock.ino` - the firmware (one file, search for "PART").
- `DoorLock-Android` - Android app (Kotlin WebView with a Bluetooth bridge). Builds the APK.
- `DoorLock-Web` - the app screens (HTML, CSS, JS). The Android app uses the same files. It also runs in Chrome or Edge on a computer with Web Serial.

## Setup

1. Arduino IDE: install the libraries Keypad and LiquidCrystal_I2C (Servo is built in).
2. Open `Arduino/Door_Lock/Door_Lock.ino`, choose Arduino Uno, upload (D0 and D1 wires removed).
3. Pair the HC-05 in the phone's Bluetooth settings (PIN 1234 or 0000).
4. Install the APK and open the app. It finds the paired HC-05 and connects. The phone sets the door clock on every connect.

## Keypad

- 4 digits: tries to open.
- `*`: clears the entry and mutes the buzzer.
- `#`: locks the door.

## Getting the APK

The APK is built by GitHub Actions on every push. Open the Actions tab, open the latest run and download the artifact `DoorLock-debug-apk`. Local build: `./gradlew assembleDebug` inside `DoorLock-Android` (JDK 17 and Android SDK).

## Web version

Double click `DoorLock-Web/Run-Web.bat`, or serve `DoorLock-Web/public` with any static server. Pair the HC-05 in the computer's Bluetooth settings first, then choose its COM port in the page.

## Serial protocol

Text lines ending with a newline, 9600 baud. Commands from the app:

`open <code>`, `close <code>`, `time Y M D h m s`, `get`, `ping`, `mute`, `log`, `auth <code>`, `pw <old> <new>`, `al`, `buz`, `lo`, `night`, `hours`, `gadd`, `gdel`, `glist`.

Replies: `READY`, `VER 2`, `CFG`, `ST`, `EV`, `LOG`, `GL`, `G`, `OK x`, `ERR x`, `PONG`.

## Known limits

- The Arduino has no battery clock. The time is lost at power off, so guest codes and night lock pause until the phone connects again. A DS3231 module can fix this later.
- The firmware was tested on a PC simulation and on the real hardware by the team. Tested on Android only.
