#include <Keypad.h>
#include <Servo.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27,16,2);
Servo lockServo;
const byte buzzerPin=A2;
char keys[4][3]={{'1','2','3'},{'4','5','6'},{'7','8','9'},{'*','0','#'}};
byte rowPins[4]={2,3,4,5};
byte colPins[3]={6,7,8};
Keypad keypad=Keypad(makeKeymap(keys),rowPins,colPins,4,3);
String pass="1234";
String entry="";
void beep(int t){digitalWrite(buzzerPin,HIGH);delay(t);digitalWrite(buzzerPin,LOW);}
void showEntry(){
lcd.clear();
lcd.setCursor(1,0);
lcd.print("ENTER PASSWORD");
lcd.setCursor(5,1);
for(byte i=0;i<entry.length();i++)lcd.print('*');
}
void grant(){
beep(300);
lockServo.write(50);
lcd.clear();
lcd.print("ACCESS GRANTED");
lcd.setCursor(0,1);
lcd.print("DOOR OPENED");
delay(2000);
entry="";
showEntry();
}
void deny(String msg){
for(byte i=0;i<3;i++){beep(200);delay(200);}
lcd.clear();
lcd.print("ACCESS DENIED");
lcd.setCursor(0,1);
lcd.print(msg);
delay(2000);
entry="";
showEntry();
}
void lockDoor(){
lockServo.write(110);
lcd.clear();
lcd.print("DOOR LOCKED");
delay(2000);
entry="";
showEntry();
}
void checkKeypad(){
char k=keypad.getKey();
if(!k)return;
if(k=='*'){entry="";showEntry();}
else if(k=='#')lockDoor();
else if(k>='0'&&k<='9'&&entry.length()<4){
entry+=k;
showEntry();
if(entry.length()==4){
if(entry==pass)grant();
else deny("WRONG PASSWORD");
}
}
}
void checkVoice(){
if(!Serial.available())return;
String v=Serial.readString();
v.toLowerCase();
if(v.indexOf("open")>=0||v.indexOf("unlock")>=0){
String d="";
for(byte i=0;i<v.length();i++)if(isDigit(v[i]))d+=v[i];
if(d==pass)grant();
else deny("WRONG VOICE CODE");
}
else if(v.indexOf("lock")>=0||v.indexOf("close")>=0)lockDoor();
}
void setup(){
pinMode(buzzerPin,OUTPUT);
lockServo.attach(A1);
lockServo.write(110);
Serial.begin(9600);
Serial.setTimeout(300);
lcd.init();
lcd.backlight();
lcd.setCursor(3,0);
lcd.print("WELCOME TO");
lcd.setCursor(0,1);
lcd.print("DOOR LOCK SYSTEM");
delay(3000);
showEntry();
}
void loop(){
checkKeypad();
checkVoice();
}
