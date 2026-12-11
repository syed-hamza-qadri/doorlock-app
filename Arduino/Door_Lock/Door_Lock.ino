/*
  DOOR LOCK  -  Arduino Uno, keypad, servo, LCD, HC-05 Bluetooth, buzzer

  Everything important happens here, inside the Arduino. The phone app is only a remote:
  it sends commands over Bluetooth and shows what the Arduino answers.

  The code is in one file, in these parts (search for "PART"):
    PART 1-7   settings, pins, variables, setup() and loop()
    PART 8     Storage: settings + password saved in EEPROM
    PART 9     Clock: date and time (set by the phone)
    PART 10    Display: LCD text and buzzer
    PART 11    Log: last 20 events
    PART 12    Guests: guest codes and allowed hours
    PART 13    Door: open, lock, wrong code alarm, lockout, auto lock, night lock
    PART 14    Keypad
    PART 15    Bluetooth: reading lines from the app, sending status
    PART 16    Commands: one function for each app command

  Libraries to install: Keypad, LiquidCrystal_I2C.
  Wiring:
    Keypad rows D2 D3 D4 D5, columns D6 D7 D8
    Servo signal A1, buzzer A2, LCD I2C (SDA A4, SCL A5) address 0x27
    HC-05 TXD -> D0.  D1 -> 1k -> HC-05 RXD, and HC-05 RXD -> 2k -> GND.
    Remove the D0 and D1 wires while uploading.
  Default master code: 1234 (change it from the app).
*/

#include <Keypad.h>
#include <EEPROM.h>

// ===== 1. SWITCHES: set to 0 if that part is not connected =====
#define HAS_LCD 1
#define HAS_SERVO 1
#define FW_VER 2 // version number the app can read

#if HAS_LCD
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
#endif
#if HAS_SERVO
#include <Servo.h>
Servo lockServo;
#endif

// ===== 2. PINS =====
const byte buzzerPin = A2;
const byte servoPin = A1;
const byte ANGLE_LOCKED = 110;  // servo angle when locked
const byte ANGLE_OPEN = 50;     // servo angle when open (swap the two if it turns the wrong way)
char keys[4][3] = {{'1', '2', '3'}, {'4', '5', '6'}, {'7', '8', '9'}, {'*', '0', '#'}};
byte rowPins[4] = {2, 3, 4, 5};
byte colPins[3] = {6, 7, 8};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 3);

// ===== 3. EEPROM MAP (where each thing is saved) =====
const byte MAX_GUEST = 5; // guest codes
const byte LOG_N = 20;    // log entries
const byte SLOT = 18;     // bytes per guest
const int EE_MAGIC = 0;   // 0xD2 means "already set up"
const int EE_PASS = 2;    // 4 bytes
const int EE_AL = 6, EE_BUZ = 7, EE_LO = 8, EE_NIGHT = 9, EE_NH = 10, EE_NM = 11;
const int EE_HRS = 12, EE_FH = 13, EE_FM = 14, EE_TH = 15, EE_TM = 16, EE_DAYS = 17;
const int EE_GUEST = 20; // 5 slots x 18 bytes
const int EE_LOG = 112;  // 20 entries x 8 bytes

// ===== 4. SETTINGS (loaded from EEPROM, changed from the app) =====
char pass[5] = "1234";                            // master code
byte cfgAL = 15;                                  // auto lock after this many seconds
byte cfgBuz = 1;                                  // buzzer on/off
byte cfgLo = 1;                                   // lockout after 3 wrong tries on/off
byte cfgNight = 0;                                // night lock on/off
byte cfgNH = 23, cfgNM = 0;                       // night lock time
byte cfgHrs = 0;                                  // allowed hours for guests on/off
byte cfgFH = 8, cfgFM = 0, cfgTH = 18, cfgTM = 0; // from / to
byte cfgDays = 127;                               // allowed days, bit0 = Monday

// ===== 5. STATE (changes while running) =====
bool doorOpen = false;
uint32_t openAt = 0;  // when it was opened
bool ringing = false; // wrong code alarm
uint32_t ringStart = 0, ringEnd = 0;
byte wrong = 0; // wrong tries in a row
bool lockedOut = false;
uint32_t lockEnd = 0;
uint32_t beepEnd = 0;
bool beeping = false;
char entry[5]; // digits typed on the keypad
byte elen = 0;
uint32_t lastKey = 0;
char msgA[17], msgB[17]; // LCD message
uint32_t msgUntil = 0;
bool msgOn = false;
char lastA[17], lastB[17]; // what the LCD shows now
bool clockSet = false;
uint32_t clkEpoch = 0, clkMs = 0, lastRebase = 0, lastSec = 0;
long lastNightDay = -1;
uint16_t logSeq = 0; // number of the newest log entry
char rbuf[48];       // incoming line
byte rlen = 0;
bool rover = false;
uint32_t lastRx = 0;
byte dumpKind = 0; // 0 nothing, 1 log, 2 guest list
byte dumpI = 0;
uint32_t dumpSeq = 0, dumpEnd = 0;
char *tok[12]; // words of the current command
byte ntok = 0;

enum { A_NONE = 0, A_MASTER, A_GUEST, A_GUEST_BAD }; // result of authCode()

// ===== 6. FUNCTION LIST (all functions are below, in parts 8 to 16) =====
void pn(long v);
uint32_t eeR32(int a);
void eeW32(int a, uint32_t v);
long daysFromCivil(int y, int m, int d);
void civilFromDays(long z, int &y, int &m, int &d);
bool validDate(int y, int mo, int d, int h, int mi);
uint32_t toEpoch(int y, int mo, int d, int h, int mi, int s);
uint32_t nowEpoch();
void rebaseClock();
long epochDay(uint32_t e);
int epochMinute(uint32_t e);
int epochDow(uint32_t e);
void loadCfg();
void logScan();
void setPad(char *dst, const char *s);
void say(const char *a, const char *b, uint32_t ms);
void refreshLcd();
void moveLock(byte angle);
void beep(unsigned int t);
void updateBuzzer();
byte lockLeft();
void sendStatus();
void sendCfg();
void logEvent(char type, char src, bool guest);
bool slotUsed(byte i);
void slotCode(byte i, char *o);
byte slotMode(byte i);
uint32_t slotUntil(byte i);
bool inHours();
bool guestValid(byte i);
byte authCode(const char *c, byte &slot);
void startRing();
void mute();
byte wrongAttempt(char src);
void replyWrong(const __FlashStringHelper *what, byte r);
void setDoor(bool open);
void grantOpen(char src, bool guest, byte slot);
void lockDoor(char src, char type);
byte tokenize(char *s, char **t, byte mx);
bool isNum(const char *s, long &v);
bool isCode(const char *s);
bool needMaster(const char *c);
void startDump(byte kind);
void handleLine();
void pump();
void readSerial();
void checkKeypad();
void housekeeping();
bool num(byte i, long &v, long lo, long hi);
void cmdDoor(bool wantOpen);
void cmdTime();
void cmdGet();
void cmdLog();
void cmdAuth();
void cmdPassword();
void cmdAutoLock();
void cmdSwitch(bool isBuzzer);
void cmdNight();
void cmdHours();
void cmdGuestAdd();
void cmdGuestDelete();
void cmdGuestList();

// ===== 7. START AND MAIN LOOP =====

// Runs once at power on.
void setup() {
  pinMode(buzzerPin, OUTPUT);
  digitalWrite(buzzerPin, LOW);
  Serial.begin(9600);
  loadCfg();
  logScan();
#if HAS_SERVO
  lockServo.attach(servoPin);
  lockServo.write(ANGLE_LOCKED);
#endif
#if HAS_LCD
  lcd.init();
  lcd.backlight();
#endif
  memset(lastA, 0, 17);
  memset(lastB, 0, 17);
  say("   WELCOME TO", "DOOR LOCK SYSTEM", 2500);
  lastSec = millis();
  Serial.println(F("READY"));
}

// Runs forever. Each part does a tiny job and returns quickly, so nothing blocks.
void loop() {
  checkKeypad();
  readSerial();
  housekeeping();
  pump();
  updateBuzzer();
  refreshLcd();
}

// ==========================================================================
// PART 8: STORAGE: settings and password saved in EEPROM (they survive power off)
// ==========================================================================

// Read / write a 4 byte number in EEPROM.
uint32_t eeR32(int a) {
  uint32_t v = 0;
  for (byte i = 0; i < 4; i++)
    v |= ((uint32_t)EEPROM.read(a + i)) << (8 * i);
  return v;
}

void eeW32(int a, uint32_t v) {
  for (byte i = 0; i < 4; i++)
    EEPROM.update(a + i, (v >> (8 * i)) & 255);
}

// Runs once at power on. First ever start: writes the factory settings. Always: loads settings from
// EEPROM.
void loadCfg() {
  if (EEPROM.read(EE_MAGIC) != 0xD2) {
    EEPROM.update(EE_MAGIC, 0xD2);
    for (byte i = 0; i < 4; i++)
      EEPROM.update(EE_PASS + i, "1234"[i]);
    EEPROM.update(EE_AL, 15);
    EEPROM.update(EE_BUZ, 1);
    EEPROM.update(EE_LO, 1);
    EEPROM.update(EE_NIGHT, 0);
    EEPROM.update(EE_NH, 23);
    EEPROM.update(EE_NM, 0);
    EEPROM.update(EE_HRS, 0);
    EEPROM.update(EE_FH, 8);
    EEPROM.update(EE_FM, 0);
    EEPROM.update(EE_TH, 18);
    EEPROM.update(EE_TM, 0);
    EEPROM.update(EE_DAYS, 127);
    for (int i = 0; i < MAX_GUEST * SLOT; i++)
      EEPROM.update(EE_GUEST + i, 0);
    for (int i = 0; i < LOG_N * 8; i++)
      EEPROM.update(EE_LOG + i, 0);
  }
  for (byte i = 0; i < 4; i++)
    pass[i] = EEPROM.read(EE_PASS + i);
  pass[4] = 0;
  cfgAL = EEPROM.read(EE_AL);
  cfgBuz = EEPROM.read(EE_BUZ) ? 1 : 0;
  cfgLo = EEPROM.read(EE_LO) ? 1 : 0;
  cfgNight = EEPROM.read(EE_NIGHT) ? 1 : 0;
  cfgNH = EEPROM.read(EE_NH);
  cfgNM = EEPROM.read(EE_NM);
  cfgHrs = EEPROM.read(EE_HRS) ? 1 : 0;
  cfgFH = EEPROM.read(EE_FH);
  cfgFM = EEPROM.read(EE_FM);
  cfgTH = EEPROM.read(EE_TH);
  cfgTM = EEPROM.read(EE_TM);
  cfgDays = EEPROM.read(EE_DAYS);
  if (cfgAL < 3)
    cfgAL = 15;
}

// Finds the highest log number stored in EEPROM so new events continue from there.
void logScan() {
  logSeq = 0;
  for (byte i = 0; i < LOG_N; i++) {
    uint16_t s = EEPROM.read(EE_LOG + i * 8) | ((uint16_t)EEPROM.read(EE_LOG + i * 8 + 1) << 8);
    if (s > logSeq)
      logSeq = s;
  }
}

// ==========================================================================
// PART 9: CLOCK: the phone sets the time when it connects (lost at power off)
// ==========================================================================

// Calendar maths: date <-> days since 2000-01-01.
long daysFromCivil(int y, int m, int d) {
  y -= m <= 2;
  long era = (y >= 0 ? y : y - 399) / 400;
  long yoe = y - era * 400;
  long doy = (153L * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  long doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097L + doe - 719468L - 10957L;
}

void civilFromDays(long z, int &y, int &m, int &d) {
  z += 10957L + 719468L;
  long era = (z >= 0 ? z : z - 146096) / 146097;
  long doe = z - era * 146097;
  long yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  long yy = yoe + era * 400;
  long doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  long mp = (5 * doy + 2) / 153;
  d = doy - (153 * mp + 2) / 5 + 1;
  m = mp < 10 ? mp + 3 : mp - 9;
  y = yy + (m <= 2);
}

// Checks that a date and time really exist (2024..2099).
bool validDate(int y, int mo, int d, int h, int mi) {
  if (y < 2024 || y > 2099 || mo < 1 || mo > 12 || d < 1 || h < 0 || h > 23 || mi < 0 || mi > 59)
    return false;
  static const byte dm[12] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
  int mx = dm[mo - 1];
  if (mo == 2 && (y % 4 == 0))
    mx = 29;
  return d <= mx;
}

uint32_t toEpoch(int y, int mo, int d, int h, int mi, int s) {
  return (uint32_t)daysFromCivil(y, mo, d) * 86400UL + (uint32_t)h * 3600UL + (uint32_t)mi * 60UL +
         s;
}

// Current time in seconds since 2000-01-01. Works only after the phone has set the clock.
uint32_t nowEpoch() {
  return clkEpoch + (millis() - clkMs) / 1000UL;
}

// Called every hour so the millis() counter never overflows the clock.
void rebaseClock() {
  uint32_t n = millis();
  uint32_t s = (n - clkMs) / 1000UL;
  clkEpoch += s;
  clkMs += s * 1000UL;
}

long epochDay(uint32_t e) {
  return e / 86400UL;
}

int epochMinute(uint32_t e) {
  return (e % 86400UL) / 60;
}

int epochDow(uint32_t e) {
  return (epochDay(e) + 5) % 7;
}

// ==========================================================================
// PART 10: DISPLAY: LCD text and buzzer
// ==========================================================================

// Copies text into a 16 character LCD line (padded with spaces).
void setPad(char *dst, const char *s) {
  byte i = 0;
  for (; i < 16 && s[i]; i++)
    dst[i] = s[i];
  for (; i < 16; i++)
    dst[i] = ' ';
  dst[16] = 0;
}

// Shows a 2 line message on the LCD for some milliseconds.
void say(const char *a, const char *b, uint32_t ms) {
  setPad(msgA, a);
  setPad(msgB, b);
  msgOn = true;
  msgUntil = millis() + ms;
}

// Decides what the LCD shows: message, lockout timer, wrong code, or the password stars.
void refreshLcd() {
  char a[17], b[17];
  uint32_t n = millis();
  if (msgOn && (int32_t)(msgUntil - n) <= 0)
    msgOn = false;
  if (msgOn) {
    memcpy(a, msgA, 17);
    memcpy(b, msgB, 17);
  } else if (lockedOut) {
    setPad(a, "   LOCKED OUT");
    char t[17];
    int32_t left = (int32_t)(lockEnd - n);
    if (left < 0)
      left = 0;
    snprintf(t, 17, "  WAIT %d SEC", (int)(((left + 999) / 1000) % 100));
    setPad(b, t);
  } else if (ringing) {
    setPad(a, "WRONG PASSWORD");
    setPad(b, "PRESS * TO STOP");
  } else if (doorOpen && elen == 0) {
    // door is open: show how long until the auto lock
    setPad(a, "  DOOR IS OPEN");
    char t[24];
    int32_t left = (int32_t)cfgAL * 1000L - (int32_t)(n - openAt);
    if (left < 0)
      left = 0;
    snprintf(t, 24, " LOCKS IN %d SEC", (int)((left + 999) / 1000));
    setPad(b, t);
  } else {
    setPad(a, " ENTER PASSWORD");
    char t[17];
    snprintf(t, 17, "     ");
    byte k = 5;
    for (byte i = 0; i < elen && k < 16; i++)
      t[k++] = '*';
    t[k] = 0;
    setPad(b, t);
  }
  if (memcmp(a, lastA, 17) || memcmp(b, lastB, 17)) {
    memcpy(lastA, a, 17);
    memcpy(lastB, b, 17);
#if HAS_LCD
    lcd.setCursor(0, 0);
    lcd.print(a);
    lcd.setCursor(0, 1);
    lcd.print(b);
#endif
  }
}

// Short beep. The buzzer is switched in updateBuzzer().
void beep(unsigned int t) {
  beeping = true;
  beepEnd = millis() + t;
}

// Runs every loop. Buzzer on = alarm pattern when ringing, or a short beep. Buzzer setting OFF =
// silence.
void updateBuzzer() {
  bool on = false;
  uint32_t n = millis();
  if (cfgBuz) {
    if (ringing)
      on = (((n - ringStart) / 150) % 2) == 0;
    else if (beeping && (int32_t)(beepEnd - n) > 0)
      on = true;
  }
  if (beeping && (int32_t)(beepEnd - n) <= 0)
    beeping = false;
  digitalWrite(buzzerPin, on ? HIGH : LOW);
}

// ==========================================================================
// PART 11: LOG: the last 20 events are kept in EEPROM
// ==========================================================================

// Saves one event (open, close, wrong code...) in the EEPROM ring of 20 and tells the app.
void logEvent(char type, char src, bool guest) {
  logSeq++;
  if (logSeq == 0) {
    for (int i = 0; i < LOG_N * 8; i++)
      EEPROM.update(EE_LOG + i, 0);
    logSeq = 1;
  }
  int a = EE_LOG + ((logSeq - 1) % LOG_N) * 8;
  uint32_t ts = clockSet ? nowEpoch() : 0;
  EEPROM.update(a, logSeq & 255);
  EEPROM.update(a + 1, logSeq >> 8);
  EEPROM.update(a + 2, type);
  EEPROM.update(a + 3, src | (guest ? 0x80 : 0));
  eeW32(a + 4, ts);
  Serial.print(F("EV "));
  pn(logSeq);
  Serial.print(type);
  Serial.print(' ');
  Serial.print(src);
  Serial.print(' ');
  pn(guest ? 1 : 0);
  Serial.println((uint32_t)ts);
}

// ==========================================================================
// PART 12: GUESTS: up to 5 temporary codes (one time, or until an expiry time)
// ==========================================================================

// Guest slot helpers. A slot is 18 bytes in EEPROM: used, code, mode, expiry, name.
bool slotUsed(byte i) {
  return EEPROM.read(EE_GUEST + i * SLOT) == 1;
}

void slotCode(byte i, char *o) {
  for (byte k = 0; k < 4; k++)
    o[k] = EEPROM.read(EE_GUEST + i * SLOT + 1 + k);
  o[4] = 0;
}

byte slotMode(byte i) {
  return EEPROM.read(EE_GUEST + i * SLOT + 5);
}

uint32_t slotUntil(byte i) {
  return eeR32(EE_GUEST + i * SLOT + 6);
}

// True if guest codes are allowed right now (allowed hours + days). Master code ignores this.
bool inHours() {
  if (!cfgHrs)
    return true;
  if (!clockSet)
    return false;
  uint32_t e = nowEpoch();
  if (!(cfgDays & (1 << epochDow(e))))
    return false;
  int m = epochMinute(e);
  int f = cfgFH * 60 + cfgFM, t = cfgTH * 60 + cfgTM;
  if (f <= t)
    return m >= f && m < t;
  return m >= f || m < t;
}

// A guest code works only if the clock is set, it has not expired and it is inside allowed hours.
bool guestValid(byte i) {
  if (!clockSet)
    return false;
  if (nowEpoch() >= slotUntil(i))
    return false;
  return inHours();
}

// Checks a 4 digit code. Master code first, then guest codes.
byte authCode(const char *c, byte &slot) {
  if (strcmp(c, pass) == 0)
    return A_MASTER;
  for (byte i = 0; i < MAX_GUEST; i++) {
    if (!slotUsed(i))
      continue;
    char g[5];
    slotCode(i, g);
    if (strcmp(g, c) == 0) {
      slot = i;
      return guestValid(i) ? A_GUEST : A_GUEST_BAD;
    }
  }
  return A_NONE;
}

// ==========================================================================
// PART 13: DOOR: open, lock, wrong code alarm, lockout, auto lock, night lock
// ==========================================================================

// Turns the servo to an angle (see ANGLE_LOCKED / ANGLE_OPEN at the top of this file).
void moveLock(byte angle) {
#if HAS_SERVO
  lockServo.write(angle);
#endif
}

// Moves the servo and remembers when the door was opened (for auto lock).
void setDoor(bool open) {
  doorOpen = open;
  openAt = millis();
  moveLock(open ? ANGLE_OPEN : ANGLE_LOCKED);
}

// Opens the door. One time guest codes are deleted here.
void grantOpen(char src, bool guest, byte slot) {
  beep(300);
  if (guest && slotMode(slot) == 1)
    EEPROM.update(EE_GUEST + slot * SLOT, 0);
  setDoor(true);
  wrong = 0;
  ringing = false;
  say(guest ? "GUEST ACCESS" : "ACCESS GRANTED", "DOOR OPENED", 2000);
  logEvent('O', src, guest);
  sendStatus();
}

// Locks the door. type: C = closed by user, A = auto lock timer, N = night lock.
void lockDoor(char src, char type) {
  bool was = doorOpen;
  setDoor(false);
  beep(100);
  say("DOOR LOCKED", "", 2000);
  if (was)
    logEvent(type, src, false);
  sendStatus();
}

// Seconds left of the lockout (0 if not locked out).
byte lockLeft() {
  if (!lockedOut)
    return 0;
  int32_t l = (int32_t)(lockEnd - millis());
  if (l < 0)
    l = 0;
  return (l + 999) / 1000;
}

// Starts the wrong code alarm. Rings until * is pressed, mute from app, lockout ends, or 60
// seconds.
void startRing() {
  if (!cfgBuz)
    return;
  ringing = true;
  ringStart = millis();
  ringEnd = lockedOut ? lockEnd : ringStart + 60000UL;
}

// Stops the alarm sound.
void mute() {
  if (ringing) {
    ringing = false;
    sendStatus();
  }
}

// Counts a wrong try. 3 wrong tries = lockout for 30 seconds (if lockout setting is on).
byte wrongAttempt(char src) {
  if (wrong < 255)
    wrong++;
  logEvent('W', src, false);
  say("WRONG PASSWORD", "", 2000);
  if (cfgLo && wrong >= 3) {
    lockedOut = true;
    lockEnd = millis() + 30000UL;
    startRing();
    logEvent('L', src, false);
    sendStatus();
    return 2;
  }
  startRing();
  sendStatus();
  return 1;
}

// Tells the app a code was wrong and how many tries are left.
void replyWrong(const __FlashStringHelper *what, byte r) {
  if (r == 2) {
    Serial.println(F("ERR LOCKOUT 30"));
    return;
  }
  Serial.print(F("ERR "));
  Serial.print(what);
  Serial.print(' ');
  Serial.println(cfgLo ? (int)(3 - wrong) : 9);
}

// Runs every loop: auto lock timer, lockout end, alarm time out, night lock.
void housekeeping() {
  uint32_t n = millis();
  if (doorOpen && cfgAL > 0 && n - openAt >= cfgAL * 1000UL)
    lockDoor('S', 'A');
  if (lockedOut && (int32_t)(lockEnd - n) <= 0) {
    lockedOut = false;
    wrong = 0;
    ringing = false;
    sendStatus();
  }
  if (ringing && (int32_t)(ringEnd - n) <= 0) {
    ringing = false;
    sendStatus();
  }
  if (n - lastSec >= 1000UL) {
    lastSec += 1000UL;
    if (n - lastSec > 5000UL)
      lastSec = n;
    if (clockSet) {
      if (n - clkMs > 3600000UL)
        rebaseClock();
      if (cfgNight) {
        uint32_t e = nowEpoch();
        long dn = epochDay(e);
        if (epochMinute(e) == cfgNH * 60 + cfgNM && dn != lastNightDay) {
          lastNightDay = dn;
          if (doorOpen)
            lockDoor('S', 'N');
        }
      }
    }
  }
}

// ==========================================================================
// PART 14: KEYPAD: reading the 4x3 keypad
// ==========================================================================

// Reads the keypad. 4 digits = try to open. * = clear + mute. # = lock.
void checkKeypad() {
  char k = keypad.getKey();
  uint32_t n = millis();
  if (elen && n - lastKey > 10000UL) {
    elen = 0;
    entry[0] = 0;
  }
  if (!k)
    return;
  lastKey = n;
  if (k == '*') {
    elen = 0;
    entry[0] = 0;
    mute();
  } else if (k == '#')
    lockDoor('K', 'C');
  else if (k >= '0' && k <= '9') {
    if (lockedOut)
      return;
    if (elen < 4) {
      entry[elen++] = k;
      entry[elen] = 0;
    }
    if (elen == 4) {
      byte slot = 0;
      byte r = authCode(entry, slot);
      elen = 0;
      entry[0] = 0;
      if (r == A_MASTER || r == A_GUEST)
        grantOpen('K', r == A_GUEST, slot);
      else
        wrongAttempt('K');
    }
  }
}

// ==========================================================================
// PART 15: BLUETOOTH: commands in from the app, status out (HC-05, 9600 baud)
// ==========================================================================

// Print a number followed by a space (used to build replies for the app).
void pn(long v) {
  Serial.print(v);
  Serial.print(' ');
}

// Reply line: ST <L|O> <ringing> <lockout seconds> <wrong tries>
void sendStatus() {
  Serial.print(F("ST "));
  Serial.print(doorOpen ? 'O' : 'L');
  Serial.print(' ');
  pn(ringing ? 1 : 0);
  pn(lockLeft());
  Serial.println((int)wrong);
}

// Reply line: CFG with all 12 settings + clock flag.
void sendCfg() {
  Serial.print(F("CFG "));
  pn(cfgAL);
  pn(cfgBuz);
  pn(cfgLo);
  pn(cfgNight);
  pn(cfgNH);
  pn(cfgNM);
  pn(cfgHrs);
  pn(cfgFH);
  pn(cfgFM);
  pn(cfgTH);
  pn(cfgTM);
  pn(cfgDays);
  Serial.println(clockSet ? 1 : 0);
}

// Reads Bluetooth bytes into a line. A line ends with newline (or 300 ms of silence).
void readSerial() {
  uint32_t n = millis();
  while (Serial.available()) {
    char c = Serial.read();
    lastRx = n;
    if (c == '\n' || c == '\r') {
      if (rover) {
        Serial.println(F("ERR LONG"));
      } else if (rlen) {
        rbuf[rlen] = 0;
        handleLine();
      }
      rlen = 0;
      rover = false;
    } else if (c >= 32 && c < 127) {
      if (rlen < sizeof(rbuf) - 1)
        rbuf[rlen++] = c;
      else
        rover = true;
    }
  }
  if ((rlen || rover) && n - lastRx > 300) {
    if (rover)
      Serial.println(F("ERR LONG"));
    else {
      rbuf[rlen] = 0;
      handleLine();
    }
    rlen = 0;
    rover = false;
  }
}

// Takes the finished line in rbuf, splits it in words and calls the right command.
// Commands are not case sensitive. Wrong commands answer "ERR CMD".
void handleLine() {
  ntok = tokenize(rbuf, tok, 12);
  if (!ntok) {
    return;
  }
  for (char *p = tok[0]; *p; p++) {
    if (*p >= 'A' && *p <= 'Z') {
      *p += 32;
    }
  }
  const char *c = tok[0];
  if (!strcmp(c, "open") || !strcmp(c, "unlock")) {
    cmdDoor(true);
  } else if (!strcmp(c, "close") || !strcmp(c, "lock")) {
    cmdDoor(false);
  } else if (!strcmp(c, "time")) {
    cmdTime();
  } else if (!strcmp(c, "get")) {
    cmdGet();
  } else if (!strcmp(c, "ping")) {
    Serial.println(F("PONG"));
  } else if (!strcmp(c, "mute")) {
    mute();
    Serial.println(F("OK MUTE"));
  } else if (!strcmp(c, "log")) {
    cmdLog();
  } else if (!strcmp(c, "auth")) {
    cmdAuth();
  } else if (!strcmp(c, "pw")) {
    cmdPassword();
  } else if (!strcmp(c, "al")) {
    cmdAutoLock();
  } else if (!strcmp(c, "buz")) {
    cmdSwitch(true);
  } else if (!strcmp(c, "lo")) {
    cmdSwitch(false);
  } else if (!strcmp(c, "night")) {
    cmdNight();
  } else if (!strcmp(c, "hours")) {
    cmdHours();
  } else if (!strcmp(c, "gadd")) {
    cmdGuestAdd();
  } else if (!strcmp(c, "gdel")) {
    cmdGuestDelete();
  } else if (!strcmp(c, "glist")) {
    cmdGuestList();
  } else {
    Serial.println(F("ERR CMD"));
  }
}

// Starts sending a list (1 = log, 2 = guests) from pump().
void startDump(byte kind) {
  dumpKind = kind;
  dumpI = 0;
}

// Sends the log or guest list a little at a time so the serial buffer never overflows.
void pump() {
  if (!dumpKind)
    return;
  if (Serial.availableForWrite() < 40)
    return;
  if (dumpKind == 1) {
    while (dumpSeq <= dumpEnd && dumpEnd) {
      int a = EE_LOG + ((dumpSeq - 1) % LOG_N) * 8;
      uint16_t q = EEPROM.read(a) | ((uint16_t)EEPROM.read(a + 1) << 8);
      uint32_t s = dumpSeq++;
      if (q != (uint16_t)s)
        continue;
      byte sg = EEPROM.read(a + 3);
      Serial.print(F("EV "));
      pn(s);
      Serial.print((char)EEPROM.read(a + 2));
      Serial.print(' ');
      Serial.print((char)(sg & 0x7F));
      Serial.print(' ');
      pn((sg & 0x80) ? 1 : 0);
      Serial.println((uint32_t)eeR32(a + 4));
      return;
    }
    Serial.println(F("OK LOG"));
    dumpKind = 0;
  } else if (dumpKind == 2) {
    while (dumpI < MAX_GUEST) {
      byte i = dumpI++;
      if (!slotUsed(i))
        continue;
      char g[5];
      slotCode(i, g);
      uint32_t u = slotUntil(i);
      int y, mo, d;
      civilFromDays(u / 86400UL, y, mo, d);
      int hh = (u % 86400UL) / 3600, mm = (u % 3600UL) / 60;
      Serial.print(F("G "));
      pn(i);
      Serial.print(g);
      Serial.print(' ');
      pn(slotMode(i));
      pn(y);
      pn(mo);
      pn(d);
      pn(hh);
      pn(mm);
      int a = EE_GUEST + i * SLOT + 10;
      for (byte k = 0; k < 8; k++) {
        char ch = EEPROM.read(a + k);
        if (!ch)
          break;
        Serial.print(ch);
      }
      Serial.print(' ');
      Serial.println(guestValid(i) ? 1 : 0);
      return;
    }
    Serial.println(F("OK GLIST"));
    dumpKind = 0;
  }
}

// ==========================================================================
// PART 16: COMMANDS: one small function for each app command
// ==========================================================================

// Splits a command line into words.
byte tokenize(char *s, char **t, byte mx) {
  byte n = 0;
  while (*s && n < mx) {
    while (*s == ' ')
      s++;
    if (!*s)
      break;
    t[n++] = s;
    while (*s && *s != ' ')
      s++;
    if (*s)
      *s++ = 0;
  }
  return n;
}

// True if the text is a plain number (up to 6 digits).
bool isNum(const char *s, long &v) {
  if (!*s)
    return false;
  long r = 0;
  byte n = 0;
  for (; *s; s++) {
    if (*s < '0' || *s > '9')
      return false;
    r = r * 10 + (*s - '0');
    if (++n > 6)
      return false;
  }
  v = r;
  return true;
}

// True if the text is exactly 4 digits.
bool isCode(const char *s) {
  if (strlen(s) != 4)
    return false;
  for (byte i = 0; i < 4; i++)
    if (s[i] < '0' || s[i] > '9')
      return false;
  return true;
}

// Reads word number i of the command as a number and checks lo <= value <= hi.
bool num(byte i, long &v, long lo, long hi) {
  return i < ntok && isNum(tok[i], v) && v >= lo && v <= hi;
}

// Management commands carry the master code. A wrong one counts as a wrong try.
bool needMaster(const char *c) {
  if (!isCode(c)) {
    Serial.println(F("ERR FMT"));
    return false;
  }
  if (lockedOut) {
    Serial.print(F("ERR LOCKOUT "));
    Serial.println((int)lockLeft());
    return false;
  }
  if (strcmp(c, pass) != 0) {
    byte r = wrongAttempt('P');
    replyWrong(F("AUTH"), r);
    return false;
  }
  wrong = 0;
  return true;
}

// open <code> [v]   close <code> [v]   (v = the command came from voice)
// Works with the master code or a valid guest code. Anyone can send it, so a wrong code counts.
void cmdDoor(bool wantOpen) {
  if (ntok < 2 || !isCode(tok[1])) {
    Serial.println(F("ERR FMT"));
    return;
  }
  char src = (ntok > 2 && (tok[2][0] == 'v' || tok[2][0] == 'V')) ? 'V' : 'P';
  if (lockedOut) {
    Serial.print(F("ERR LOCKOUT "));
    Serial.println((int)lockLeft());
    return;
  }
  byte slot = 0;
  byte r = authCode(tok[1], slot);
  if (r == A_MASTER || r == A_GUEST) {
    if (wantOpen) {
      grantOpen(src, r == A_GUEST, slot);
      Serial.println(F("OK OPEN"));
    } else {
      wrong = 0;
      lockDoor(src, 'C');
      Serial.println(F("OK CLOSE"));
    }
  } else {
    byte w = wrongAttempt(src);
    replyWrong(r == A_GUEST_BAD ? F("GUEST") : F("CODE"), w);
  }
}

// time <year> <month> <day> <hour> <minute> <second>
void cmdTime() {
  long y, mo, d, h, mi, s;
  if (!num(1, y, 0, 999999) || !num(2, mo, 0, 999999) || !num(3, d, 0, 999999) ||
      !num(4, h, 0, 999999) || !num(5, mi, 0, 999999) || !num(6, s, 0, 59) ||
      !validDate(y, mo, d, h, mi)) {
    Serial.println(F("ERR TIME"));
    return;
  }
  clkEpoch = toEpoch(y, mo, d, h, mi, s);
  clkMs = millis();
  clockSet = true;
  Serial.println(F("OK TIME"));
  sendCfg();
}

// get: version, all settings and the door status
void cmdGet() {
  Serial.print(F("VER "));
  Serial.println(FW_VER);
  sendCfg();
  sendStatus();
  Serial.println(F("OK GET"));
}

// log: counts the valid entries, then pump() sends them one by one
void cmdLog() {
  uint32_t first = logSeq > LOG_N ? logSeq - LOG_N + 1 : 1;
  byte cnt = 0;
  for (uint32_t s = first; s <= logSeq && logSeq; s++) {
    int a = EE_LOG + ((s - 1) % LOG_N) * 8;
    uint16_t q = EEPROM.read(a) | ((uint16_t)EEPROM.read(a + 1) << 8);
    if (q == (uint16_t)s) {
      cnt++;
    }
  }
  Serial.print(F("LOG "));
  Serial.println((int)cnt);
  dumpSeq = first;
  dumpEnd = logSeq;
  startDump(1);
}

// auth <code>: the app asks "is this the master code?" before opening settings
void cmdAuth() {
  if (ntok < 2) {
    Serial.println(F("ERR FMT"));
    return;
  }
  if (needMaster(tok[1])) {
    Serial.println(F("OK AUTH"));
  }
}

// pw <old> <new>: change the master code
void cmdPassword() {
  if (ntok < 3 || !isCode(tok[2])) {
    Serial.println(F("ERR FMT"));
    return;
  }
  if (!needMaster(tok[1])) {
    return;
  }
  for (byte i = 0; i < MAX_GUEST; i++) { // the new code must not be a guest code
    if (!slotUsed(i)) {
      continue;
    }
    char g[5];
    slotCode(i, g);
    if (!strcmp(g, tok[2])) {
      Serial.println(F("ERR DUP"));
      return;
    }
  }
  for (byte i = 0; i < 4; i++) {
    pass[i] = tok[2][i];
    EEPROM.update(EE_PASS + i, pass[i]);
  }
  Serial.println(F("OK PW"));
}

// al <code> <seconds 3..250>: auto lock time
void cmdAutoLock() {
  long v;
  if (!num(2, v, 3, 250)) {
    Serial.println(F("ERR FMT"));
    return;
  }
  if (!needMaster(tok[1])) {
    return;
  }
  cfgAL = v;
  EEPROM.update(EE_AL, cfgAL);
  Serial.print(F("OK AL "));
  Serial.println((int)cfgAL);
  sendCfg();
}

// buz <code> <0|1>  and  lo <code> <0|1>: buzzer on/off, lockout on/off
void cmdSwitch(bool isBuzzer) {
  long v;
  if (!num(2, v, 0, 1)) {
    Serial.println(F("ERR FMT"));
    return;
  }
  if (!needMaster(tok[1])) {
    return;
  }
  if (isBuzzer) {
    cfgBuz = v;
    EEPROM.update(EE_BUZ, cfgBuz);
    if (!cfgBuz && ringing) {
      mute();
    }
    Serial.println(F("OK BUZ"));
  } else {
    cfgLo = v;
    EEPROM.update(EE_LO, cfgLo);
    Serial.println(F("OK LO"));
  }
  sendCfg();
}

// night <code> <0|1> <hour> <minute>: lock the door every day at this time
void cmdNight() {
  long on, h, m;
  if (!num(2, on, 0, 1) || !num(3, h, 0, 23) || !num(4, m, 0, 59)) {
    Serial.println(F("ERR FMT"));
    return;
  }
  if (!needMaster(tok[1])) {
    return;
  }
  cfgNight = on;
  cfgNH = h;
  cfgNM = m;
  EEPROM.update(EE_NIGHT, cfgNight);
  EEPROM.update(EE_NH, cfgNH);
  EEPROM.update(EE_NM, cfgNM);
  lastNightDay = -1;
  Serial.println(F("OK NIGHT"));
  sendCfg();
}

// hours <code> <0|1> <from h> <from m> <to h> <to m> <days 1..127>: allowed hours for guest codes
void cmdHours() {
  long on, fh, fm, th, tm, days;
  if (!num(2, on, 0, 1) || !num(3, fh, 0, 23) || !num(4, fm, 0, 59) || !num(5, th, 0, 23) ||
      !num(6, tm, 0, 59) || !num(7, days, 1, 127)) {
    Serial.println(F("ERR FMT"));
    return;
  }
  if (!needMaster(tok[1])) {
    return;
  }
  cfgHrs = on;
  cfgFH = fh;
  cfgFM = fm;
  cfgTH = th;
  cfgTM = tm;
  cfgDays = days;
  EEPROM.update(EE_HRS, cfgHrs);
  EEPROM.update(EE_FH, cfgFH);
  EEPROM.update(EE_FM, cfgFM);
  EEPROM.update(EE_TH, cfgTH);
  EEPROM.update(EE_TM, cfgTM);
  EEPROM.update(EE_DAYS, cfgDays);
  Serial.println(F("OK HOURS"));
  sendCfg();
}

// gadd <code> <guest code> <mode 1|2> <year> <month> <day> <hour> <minute> <name>
void cmdGuestAdd() {
  long mode, y, mo, d, h, mi;
  if (ntok < 10 || !isCode(tok[2]) || !num(3, mode, 1, 2) || !num(4, y, 0, 999999) ||
      !num(5, mo, 0, 999999) || !num(6, d, 0, 999999) || !num(7, h, 0, 999999) ||
      !num(8, mi, 0, 999999) || !validDate(y, mo, d, h, mi)) {
    Serial.println(F("ERR FMT"));
    return;
  }
  if (!needMaster(tok[1])) {
    return;
  }
  if (!strcmp(tok[2], pass)) { // guest code cannot equal the master code
    Serial.println(F("ERR DUP"));
    return;
  }
  int freeSlot = -1;
  for (byte i = 0; i < MAX_GUEST; i++) {
    if (!slotUsed(i)) {
      if (freeSlot < 0) {
        freeSlot = i;
      }
      continue;
    }
    char g[5];
    slotCode(i, g);
    if (!strcmp(g, tok[2])) {
      Serial.println(F("ERR DUP"));
      return;
    }
  }
  if (freeSlot < 0) {
    Serial.println(F("ERR FULL"));
    return;
  }
  int a = EE_GUEST + freeSlot * SLOT;
  EEPROM.update(a, 1);
  for (byte k = 0; k < 4; k++) {
    EEPROM.update(a + 1 + k, tok[2][k]);
  }
  EEPROM.update(a + 5, mode);
  eeW32(a + 6, toEpoch(y, mo, d, h, mi, 0));
  for (byte k = 0; k < 8; k++) { // name: up to 8 letters, digits or _
    char ch = tok[9][k];
    if (!ch) {
      for (; k < 8; k++) {
        EEPROM.update(a + 10 + k, 0);
      }
      break;
    }
    bool ok = (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') ||
              ch == '_';
    EEPROM.update(a + 10 + k, ok ? ch : '_');
  }
  Serial.print(F("OK GADD "));
  Serial.println(freeSlot);
}

// gdel <code> <slot 0..4>
void cmdGuestDelete() {
  long slot;
  if (!num(2, slot, 0, MAX_GUEST - 1)) {
    Serial.println(F("ERR FMT"));
    return;
  }
  if (!needMaster(tok[1])) {
    return;
  }
  EEPROM.update(EE_GUEST + slot * SLOT, 0);
  Serial.println(F("OK GDEL"));
}

// glist <code>: counts the guests, then pump() sends them one by one
void cmdGuestList() {
  if (ntok < 2) {
    Serial.println(F("ERR FMT"));
    return;
  }
  if (!needMaster(tok[1])) {
    return;
  }
  byte cnt = 0;
  for (byte i = 0; i < MAX_GUEST; i++) {
    if (slotUsed(i)) {
      cnt++;
    }
  }
  Serial.print(F("GL "));
  Serial.println((int)cnt);
  startDump(2);
}
