# Door Lock firmware (v2)

All logic runs inside the Arduino. The phone app is only a remote and a display.

## Libraries
Keypad, LiquidCrystal_I2C (Library Manager).

## Wiring
- Keypad rows D2 to D5, columns D6 to D8
- Buzzer A2, servo signal A1 (HAS_SERVO is 1; set it to 0 if no motor is connected)
- LCD I2C address 0x27
- HC-05 TXD to Arduino D0
- HC-05 RXD to Arduino D1 through a divider: D1 to 1k to HC-05 RXD, and HC-05 RXD to 2k to GND (5V to 3.3V)
- Remove the D0 and D1 wires while uploading the sketch, then put them back

## Pair
HC-05 PIN is 1234 or 0000. Baud 9600.

## Master code
Default 1234. Change it from the app. It is stored in EEPROM.

## Clock
The phone sets the clock on every connect. It is lost at power off, so guest codes and night lock pause until the next connect. A DS3231 module would fix that later.

## Protocol
Text lines ending with newline. The code is one file. Search for "PART" to find each section; each app command has its own small function in PART 16.
