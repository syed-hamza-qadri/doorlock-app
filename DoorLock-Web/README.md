# Door Lock - Web app

Same UI as the Android app. Runs in **Chrome or Edge on a laptop** and talks to the HC-05 through
the Web Serial API (the paired HC-05 shows up as a Bluetooth COM port).

## Run
1. Pair the HC-05 in Windows: Settings, Bluetooth and devices, Add device, Bluetooth, HC-05, PIN `1234` (or `0000`).
2. Double click `Run-Web.bat` (needs Python; otherwise run `npx serve public`). It opens http://localhost:8080.
3. Tap **Connect to HC-05**, pick `Standard Serial over Bluetooth link (COMx)`. Windows creates two COM ports for HC-05.
   If one does not connect, try the other one.
4. Typing: enter the 4 digit code and tap **Open** or **Close**. The app sends it as typed and the Arduino decides: right code gives one beep, wrong code keeps the buzzer on until `*` is pressed on the keypad.
5. Voice: tap **Speak command**, say `open` or `close`, then say the 4 digit code (`one two three four`).
   Voice uses the browser speech service, so it needs internet and microphone permission.

`Demo mode` (small text at the bottom) lets you try the whole UI without hardware.

Web Serial only works on `localhost` or `https`, not on plain `http://` addresses, and not on iPhone/Safari/Firefox.
To host it online, upload the `public` folder to any https static host (GitHub Pages, Netlify, Vercel).

## Change the password
Only `String pass` in the Arduino sketch (the app does not know the password).

## Files
- `public/index.html`, `style.css` - screen layout and theme
- `public/app.js` - connection, buttons, voice flow
- `public/logic.js` - code and voice-command parsing
- `public/config.js` - code length, baud rate, command text
