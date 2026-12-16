// AI PT 운동 센서 — M5StickC Plus2
//
// Reads the MPU6886 6-axis IMU at 100 Hz and sends it over Bluetooth LE to the workout
// web app (Chrome on Android uses Web Bluetooth). All the math (reps, speed, angles) is
// done in the app; this firmware only measures, timestamps and sends.
//
// BLE service 6e5a1000-3c2b-4c7a-9f1e-a1b2c3d4e5f6
//   ...1001 data    notify  packets of IMU samples (format below)
//   ...1002 status  read/notify  [battery %, charging 0/1, firmware version]
//   ...1003 control write   'Z' = beep (find the sensor), 'O' = power off
//
// Data packet (little endian):
//   u8 version (=1), u8 n (samples), u16 seq, u32 t0 (ms since boot of sample 0),
//   then n × { i16 ax, ay, az  [mg],  i16 gx, gy, gz  [0.1 °/s] }, 10 ms apart.
//
// Buttons: A (front, M5 logo) short = screen on/off, A long (2 s) = power off.
// Powers itself off after 5 minutes without a connection.

#include <M5Unified.h>
#include <NimBLEDevice.h>

static const char *DEVICE_NAME = "AI PT Sensor";
static const uint8_t FW_VERSION = 1;
static const char *SVC_UUID = "6e5a1000-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
static const char *DATA_UUID = "6e5a1001-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
static const char *STATUS_UUID = "6e5a1002-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
static const char *CTRL_UUID = "6e5a1003-3c2b-4c7a-9f1e-a1b2c3d4e5f6";

static const uint32_t SAMPLE_MS = 10;          // 100 Hz
static const uint8_t MAX_BATCH = 5;            // samples per packet when the MTU allows
static const uint32_t IDLE_OFF_MS = 5 * 60 * 1000;

static NimBLEServer *server = nullptr;
static NimBLECharacteristic *dataChr = nullptr;
static NimBLECharacteristic *statusChr = nullptr;
static volatile bool connected = false;
static volatile uint16_t peerMtu = 23;
static volatile bool wantOff = false;
static volatile bool wantBeep = false;

static uint8_t packet[8 + MAX_BATCH * 12];
static uint8_t batch = 0;
static uint8_t batchSize = 1;
static uint16_t seq = 0;
static uint32_t nextSample = 0;
static uint32_t lastActive = 0;
static uint32_t sent = 0;
static bool screenOn = true;

static inline void put16(uint8_t *p, int16_t v) { p[0] = v & 0xff; p[1] = (v >> 8) & 0xff; }
static inline void put32(uint8_t *p, uint32_t v) { for (int i = 0; i < 4; i++) p[i] = (v >> (8 * i)) & 0xff; }
static inline int16_t clamp16(float v) { return v > 32767 ? 32767 : v < -32768 ? -32768 : (int16_t)lroundf(v); }

class ServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer *s, ble_gap_conn_desc *desc) override {
    connected = true;
    // ask for a short connection interval so 20 packets/s get through
    s->updateConnParams(desc->conn_handle, 6, 12, 0, 400);
  }
  void onDisconnect(NimBLEServer *s) override {
    connected = false;
    peerMtu = 23;
    NimBLEDevice::startAdvertising();
  }
  void onMTUChange(uint16_t mtu, ble_gap_conn_desc *desc) override { peerMtu = mtu; }
};

class ControlCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *c) override {
    std::string v = c->getValue();
    if (v.empty()) return;
    if (v[0] == 'O') wantOff = true;
    if (v[0] == 'Z') wantBeep = true;
  }
};

static void sendStatus() {
  uint8_t s[3];
  int level = M5.Power.getBatteryLevel();
  s[0] = level < 0 ? 0 : (level > 100 ? 100 : level);
  s[1] = M5.Power.isCharging() == m5::Power_Class::is_charging ? 1 : 0;
  s[2] = FW_VERSION;
  statusChr->setValue(s, 3);
  if (connected) statusChr->notify();
}

static void draw() {
  if (!screenOn) return;
  auto &d = M5.Display;
  d.startWrite();
  d.fillScreen(TFT_BLACK);
  d.setTextColor(0xFAA0, TFT_BLACK);  // coral-ish
  d.setTextSize(2);
  d.setCursor(8, 8);
  d.print("AI PT SENSOR");
  d.setTextSize(2);
  d.setCursor(8, 44);
  if (connected) {
    d.setTextColor(TFT_GREEN, TFT_BLACK);
    d.print("CONNECTED");
    d.setTextColor(TFT_LIGHTGREY, TFT_BLACK);
    d.setTextSize(1);
    d.setCursor(8, 70);
    d.printf("%u Hz  x%u  MTU %u", (unsigned)(1000 / SAMPLE_MS), batchSize, peerMtu);
  } else {
    d.setTextColor(TFT_YELLOW, TFT_BLACK);
    d.print("WAITING...");
    d.setTextColor(TFT_LIGHTGREY, TFT_BLACK);
    d.setTextSize(1);
    d.setCursor(8, 70);
    d.print("Open the app > Sensor > Connect");
  }
  d.setTextSize(1);
  d.setTextColor(TFT_DARKGREY, TFT_BLACK);
  d.setCursor(8, 100);
  int level = M5.Power.getBatteryLevel();
  d.printf("Battery %d%%   A: screen  hold A: off", level);
  d.endWrite();
}

static void powerOff() {
  M5.Display.fillScreen(TFT_BLACK);
  M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);
  M5.Display.setTextSize(2);
  M5.Display.setCursor(8, 50);
  M5.Display.print("BYE");
  delay(500);
  M5.Power.powerOff();
}

void setup() {
  auto cfg = M5.config();
  cfg.internal_imu = true;
  M5.begin(cfg);
  M5.Display.setRotation(1);
  M5.Display.setBrightness(80);

  NimBLEDevice::init(DEVICE_NAME);
  NimBLEDevice::setPower(ESP_PWR_LVL_P9);
  NimBLEDevice::setMTU(185);
  server = NimBLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());
  NimBLEService *svc = server->createService(SVC_UUID);
  dataChr = svc->createCharacteristic(DATA_UUID, NIMBLE_PROPERTY::NOTIFY);
  statusChr = svc->createCharacteristic(STATUS_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  NimBLECharacteristic *ctrl = svc->createCharacteristic(CTRL_UUID, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);
  ctrl->setCallbacks(new ControlCallbacks());
  svc->start();
  sendStatus();

  NimBLEAdvertising *adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(SVC_UUID);
  adv->setScanResponse(true);
  adv->setName(DEVICE_NAME);
  adv->start();

  M5.Speaker.tone(2000, 80);
  lastActive = millis();
  nextSample = millis();
  draw();
}

void loop() {
  M5.update();
  uint32_t now = millis();

  if (M5.BtnA.pressedFor(2000)) powerOff();
  if (M5.BtnA.wasReleased() && !M5.BtnA.wasReleasedAfterHold()) {
    screenOn = !screenOn;
    M5.Display.setBrightness(screenOn ? 80 : 0);
    if (screenOn) draw();
  }
  if (wantOff) powerOff();
  if (wantBeep) {
    wantBeep = false;
    M5.Speaker.tone(2600, 120);
  }

  // one IMU sample every 10 ms, batched into packets
  if ((int32_t)(now - nextSample) >= 0) {
    nextSample += SAMPLE_MS;
    if ((int32_t)(now - nextSample) > 50) nextSample = now + SAMPLE_MS;  // fell behind: skip ahead
    if (connected) {
      float ax, ay, az, gx, gy, gz;
      M5.Imu.update();
      M5.Imu.getAccel(&ax, &ay, &az);
      M5.Imu.getGyro(&gx, &gy, &gz);
      if (batch == 0) {
        uint8_t fit = (peerMtu > 3 + 8) ? (uint8_t)((peerMtu - 3 - 8) / 12) : 1;
        batchSize = fit < 1 ? 1 : (fit > MAX_BATCH ? MAX_BATCH : fit);
        packet[0] = 1;
        put16(packet + 2, seq);
        put32(packet + 4, now);
      }
      uint8_t *p = packet + 8 + batch * 12;
      put16(p + 0, clamp16(ax * 1000));
      put16(p + 2, clamp16(ay * 1000));
      put16(p + 4, clamp16(az * 1000));
      put16(p + 6, clamp16(gx * 10));
      put16(p + 8, clamp16(gy * 10));
      put16(p + 10, clamp16(gz * 10));
      batch++;
      if (batch >= batchSize) {
        packet[1] = batch;
        dataChr->setValue(packet, 8 + batch * 12);
        dataChr->notify();
        seq++;
        sent++;
        batch = 0;
      }
      lastActive = now;
    } else {
      batch = 0;
    }
  }

  // status and screen: slow
  static uint32_t lastStatus = 0, lastDraw = 0;
  static bool wasConnected = false;
  if (now - lastStatus > 10000) {
    lastStatus = now;
    sendStatus();
  }
  if (connected != wasConnected || now - lastDraw > 5000) {
    if (connected != wasConnected) M5.Speaker.tone(connected ? 2400 : 1200, 60);
    wasConnected = connected;
    lastDraw = now;
    draw();
  }
  if (!connected && now - lastActive > IDLE_OFF_MS) powerOff();
  delay(1);
}
