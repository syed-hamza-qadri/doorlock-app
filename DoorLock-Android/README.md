# Door Lock - Android app

A small native Android shell (Kotlin, no external libraries): a WebView that shows the shared UI from
`../DoorLock-Web/public`, plus a Bluetooth Classic (SPP) bridge to the HC-05 and Android speech recognition.

## Build the APK (Android Studio)
1. Install Android Studio (it brings the Android SDK and JDK 17).
2. File, Open, choose this `DoorLock-Android` folder. Wait for Gradle sync (needs internet the first time).
3. Build, Build Bundle(s) / APK(s), Build APK(s).
4. The file is `app/build/outputs/apk/debug/app-debug.apk`. Copy it to the phone and install it
   (allow "install unknown apps" when asked).

Command line: `gradlew assembleDebug` (Windows) / `./gradlew assembleDebug` (Linux, Mac), JDK 17 and ANDROID_HOME set.

## Build without Android Studio (GitHub Actions)
Push the whole `ESD Projects` folder to a GitHub repository. The workflow in `.github/workflows/android.yml`
builds the APK; download it from the Actions run, section Artifacts, `DoorLock-debug-apk`.

## First run on the phone
1. Pair HC-05 in phone Bluetooth settings first (PIN `1234` or `0000`).
2. Open Door Lock, allow **Nearby devices** and **Microphone**.
3. Tap **Connect to HC-05**. If more than one paired device exists, pick HC-05 from the list.
4. Type the 4 digit code and tap Open / Close, or tap **Speak command**, say `open` or `close`, then say the code. The Arduino checks it.
Voice uses the Google speech service of the phone, which needs internet.

## Notes
- Android only (HC-05 is Bluetooth Classic, iPhone cannot connect to it).
- The wiring is one way (HC-05 TXD to Arduino D0), so the app cannot read the real door state. The screen shows
  the last command that was sent. The keypad can change the door without the app knowing.
- The password lives only in the Arduino sketch (`String pass`). The app just sends the code.
