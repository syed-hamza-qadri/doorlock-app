# ESD Projects

## DoorLock
Arduino Uno door lock: 4x3 keypad password, voice/phone control through an HC-05 Bluetooth module.

- `DoorLock-Web` - web app (Chrome/Edge on laptop, Web Serial). Also the UI source for the phone app.
- `DoorLock-Android` - native Android app (WebView + Bluetooth SPP bridge). Builds the APK.
- `Arduino/Door_Lock/Door_Lock.ino` - final Arduino sketch.

Commands sent to the Arduino (9600 baud, plain text): `open 1234` and `close 1234`.
The app checks the password before sending. Wrong password shows an error and nothing is sent.
