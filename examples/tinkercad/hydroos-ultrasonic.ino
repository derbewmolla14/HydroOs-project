// HydroOS Tinkercad HC-SR04 water tank demo
// HC-SR04: VCC -> 5V, GND -> GND, TRIG -> D7, ECHO -> D6
// Prints one numeric distance in centimeters every 2 seconds.

const int TRIG_PIN = 7;
const int ECHO_PIN = 6;
const unsigned long ECHO_TIMEOUT_US = 30000UL;

void setup() {
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  digitalWrite(TRIG_PIN, LOW);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  unsigned long duration = pulseIn(ECHO_PIN, HIGH, ECHO_TIMEOUT_US);
  if (duration > 0) {
    float distanceCm = duration * 0.0343f / 2.0f;
    Serial.println(distanceCm, 1);
  } else {
    Serial.println("NO_ECHO");
  }
  delay(2000);
}
