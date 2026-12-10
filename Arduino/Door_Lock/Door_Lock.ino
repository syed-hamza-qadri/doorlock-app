#include <Keypad.h>
#define HAS_LCD 0
#define HAS_SERVO 0
#if HAS_LCD
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27,16,2);
#endif
#if HAS_SERVO
#include <Servo.h>
Servo lockServo;
#endif
const byte buzzerPin=A2;
char keys[4][3]={{'1','2','3'},{'4','5','6'},{'7','8','9'},{'*','0','#'}};
byte rowPins[4]={2,3,4,5};
byte colPins[3]={6,7,8};
Keypad keypad=Keypad(makeKeymap(keys),rowPins,colPins,4,3);
String pass="1234";
String entry="";
void beep(int t){digitalWrite(buzzerPin,HIGH);delay(t);digitalWrite(buzzerPin,LOW);}
void show(String a,String b){
#if HAS_LCD
lcd.clear();
lcd.setCursor(0,0);
lcd.print(a);
lcd.setCursor(0,1);
lcd.print(b);
#endif
Serial.println(a+" | "+b);
}
void moveLock(byte angle){
#if HAS_SERVO
lockServo.write(angle);
#endif
}
void showEntry(){
String s="";
for(byte i=0;i<entry.length();i++)s+='*';
show(" ENTER PASSWORD","     "+s);
}
void grant(){
beep(300);
moveLock(50);
show("ACCESS GRANTED","DOOR OPENED");
delay(2000);
entry="";
showEntry();
}
void deny(String msg){
show(msg,"PRESS * TO STOP");
digitalWrite(buzzerPin,HIGH);
while(keypad.getKey()!='*');
digitalWrite(buzzerPin,LOW);
while(Serial.available())Serial.read();
entry="";
showEntry();
}
void lockDoor(){
moveLock(110);
beep(100);
show("DOOR LOCKED","");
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
String d="";
for(byte i=0;i<v.length();i++)if(isDigit(v[i]))d+=v[i];
if(v.indexOf("open")>=0||v.indexOf("unlock")>=0){
if(d==pass)grant();
else deny("WRONG CODE");
}
else if(v.indexOf("lock")>=0||v.indexOf("close")>=0){
if(d==pass)lockDoor();
else deny("WRONG CODE");
}
}
void setup(){
pinMode(buzzerPin,OUTPUT);
Serial.begin(9600);
Serial.setTimeout(300);
#if HAS_SERVO
lockServo.attach(A1);
lockServo.write(110);
#endif
#if HAS_LCD
lcd.init();
lcd.backlight();
#endif
show("   WELCOME TO","DOOR LOCK SYSTEM");
delay(3000);
showEntry();
}
void loop(){
checkKeypad();
checkVoice();
}
