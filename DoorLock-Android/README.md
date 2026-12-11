# Door Lock Android app

A WebView shell (Kotlin) that packages `../DoorLock-Web/public` and talks to the HC-05 over classic Bluetooth SPP.

The APK is built by GitHub Actions on every push (Actions tab, artifact `DoorLock-debug-apk`).
Local build: `./gradlew assembleDebug` with JDK 17 and the Android SDK.

Pair the HC-05 in the phone's Bluetooth settings first (PIN 1234 or 0000), then open the app.
