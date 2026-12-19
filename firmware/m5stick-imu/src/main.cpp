// AI PT 운동 센서 — M5StickC Plus2
//
// Reads the MPU6886 6-axis IMU at 100 Hz and sends it over Bluetooth LE to the workout
// web app (Chrome on Android uses Web Bluetooth). All the math (reps, speed, angles) is
// done in the app; this firmware only measures, timestamps and sends.
//
// BLE service 6e5a1000-3c2b-4c7a-9f1e-a1b2c3d4e5f6
//   ...1001 data    notify  packets of IMU samples (format below)
//   ...1002 status  read/notify  [battery %, charging 0/1, firmware version, reset reason,
//                                 u32 seconds since power-on, u16 disconnects since power-on]
//   ...1003 control write   'Z' = beep (find the sensor), 'O' = power off
//   ...1004 update  write/notify  over-the-air update (protocol below)
//
// Over-the-air update (the app sends the new firmware.bin over Bluetooth):
//   app → 'S' u32 size, u32 crc32        start; sensor replies 0x01 u16 maxChunk (bytes per 'D')
//   app → 'D' u32 offset, bytes...       data, in order; the sensor keeps it in a 4 KB window
//                                         and writes it to the free app slot from loop()
//   sensor → 0x02 u32 written            after each window is written (the app waits for it)
//   sensor → 0xE2 u32 expected           a chunk arrived at the wrong offset: resend from there
//   app → 'Q'                            where are you? (no answer for a while: the window's last
//                                         chunk may be lost) → 0xE2 u32 received, or the 0x02 soon
//   app → 'E'                            end: size and CRC-32 checked, slot switched, 0x03, reboot
//   app → 'A'                            abort (also on disconnect); the old program stays
//   sensor → 0xE1 / 0xE3 / 0xE4 code     cannot start / check failed / write failed
// While updating, no IMU data is sent. If anything fails the old program keeps running.
//
// Data packet (little endian):
//   u8 version (=1), u8 n (samples), u16 seq, u32 t0 (ms since boot of sample 0),
//   then n × { i16 ax, ay, az  [mg],  i16 gx, gy, gz  [0.1 °/s] }, 10 ms apart.
//
// Buttons: A (front, M5 logo) short = screen on/off, A long (2 s) = power off.
// Powers itself off after 5 minutes without a connection.

#include <M5Unified.h>
#include <NimBLEDevice.h>
#include <Update.h>
#include <rom/crc.h>

static const char *DEVICE_NAME = "AI PT Sensor";
static const uint8_t FW_VERSION = 4;  // 2: Bluetooth update, 3: why it restarted / uptime for diagnosis, 4: raw IMU (no stored offsets)
static const char *SVC_UUID = "6e5a1000-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
static const char *DATA_UUID = "6e5a1001-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
static const char *STATUS_UUID = "6e5a1002-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
static const char *CTRL_UUID = "6e5a1003-3c2b-4c7a-9f1e-a1b2c3d4e5f6";
static const char *OTA_UUID = "6e5a1004-3c2b-4c7a-9f1e-a1b2c3d4e5f6";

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
static uint8_t bootReason = 0;            // esp_reset_reason() of this power-on
static volatile uint16_t disconnects = 0;  // since power-on

// ---- over-the-air update state (BLE callbacks fill the window, loop() writes flash) ----
static const uint32_t OTA_WINDOW = 4096;
static NimBLECharacteristic *otaChr = nullptr;
static volatile bool otaActive = false;
static volatile bool otaFlush = false;   // a full (or the last) window is ready for loop()
static volatile bool otaFinish = false;  // 'E' received
static volatile bool otaAbort = false;
static uint8_t otaBuf[OTA_WINDOW];
static volatile uint32_t otaLen = 0;       // bytes in the window
static volatile uint32_t otaRecv = 0;      // bytes received in total
static uint32_t otaWritten = 0;            // bytes written to flash
static uint32_t otaSize = 0, otaCrcWant = 0, otaCrc = 0;
static uint32_t otaLastDraw = 0;

static void draw();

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
    disconnects++;
    if (otaActive) otaAbort = true;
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

static inline uint32_t get32(const uint8_t *p) { return p[0] | (p[1] << 8) | (p[2] << 16) | ((uint32_t)p[3] << 24); }

static void otaNotify(uint8_t code, uint32_t v, uint8_t n = 4) {
  uint8_t r[5] = {code, 0, 0, 0, 0};
  for (int i = 0; i < n; i++) r[1 + i] = (v >> (8 * i)) & 0xff;
  otaChr->setValue(r, 1 + n);
  otaChr->notify();
}

class OtaCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *c) override {
    std::string v = c->getValue();
    if (v.empty()) return;
    const uint8_t *p = (const uint8_t *)v.data();
    size_t n = v.size();
    switch (p[0]) {
      case 'S': {
        if (n < 9 || otaActive) return otaNotify(0xE1, 1, 1);
        otaSize = get32(p + 1);
        otaCrcWant = get32(p + 5);
        if (!otaSize || !Update.begin(otaSize, U_FLASH)) return otaNotify(0xE1, Update.getError(), 1);
        otaLen = otaRecv = otaWritten = otaCrc = 0;
        otaFlush = otaFinish = otaAbort = false;
        otaActive = true;
        uint16_t maxChunk = peerMtu > 3 + 5 + 16 ? peerMtu - 3 - 5 : 16;
        if (maxChunk > 240) maxChunk = 240;
        otaNotify(0x01, maxChunk, 2);
        break;
      }
      case 'D': {
        if (!otaActive || n < 6) return;
        uint32_t off = get32(p + 1);
        size_t len = n - 5;
        // wrong place, window still being written, or it would not fit: ask for a resend
        if (off != otaRecv || otaFlush || otaLen + len > OTA_WINDOW || otaRecv + len > otaSize) return otaNotify(0xE2, otaRecv);
        memcpy(otaBuf + otaLen, p + 5, len);
        otaCrc = crc32_le(otaCrc, p + 5, len);
        otaLen += len;
        otaRecv += len;
        if (otaLen == OTA_WINDOW || otaRecv == otaSize) otaFlush = true;
        break;
      }
      case 'Q':
        if (otaActive && !otaFlush) otaNotify(0xE2, otaRecv);
        break;
      case 'E':
        if (otaActive) otaFinish = true;
        break;
      case 'A':
        if (otaActive) otaAbort = true;
        break;
    }
  }
};

static void drawOta(const char *msg) {
  auto &d = M5.Display;
  d.setBrightness(80);
  d.startWrite();
  d.fillScreen(TFT_BLACK);
  d.setTextColor(0xFAA0, TFT_BLACK);
  d.setTextSize(2);
  d.setCursor(8, 8);
  d.print("UPDATING");
  d.setTextColor(TFT_WHITE, TFT_BLACK);
  d.setCursor(8, 44);
  if (msg) d.print(msg);
  else d.printf("%u%%", otaSize ? (unsigned)(100ull * otaWritten / otaSize) : 0);
  d.fillRect(8, 80, otaSize ? (int)(220ull * otaWritten / otaSize) : 0, 10, TFT_GREEN);
  d.endWrite();
}

// Runs from loop(): flash writes stay out of the Bluetooth task.
static void otaLoop() {
  if (otaAbort) {
    Update.abort();
    otaActive = otaFlush = otaFinish = otaAbort = false;
    drawOta("CANCELLED");
    delay(800);
    draw();
    return;
  }
  if (otaFlush) {
    size_t w = Update.write(otaBuf, otaLen);
    if (w != otaLen) {
      otaNotify(0xE4, Update.getError(), 1);
      Update.abort();
      otaActive = otaFlush = false;
      return;
    }
    otaWritten += w;
    otaLen = 0;
    otaFlush = false;
    otaNotify(0x02, otaWritten);
    if (millis() - otaLastDraw > 300) {
      otaLastDraw = millis();
      drawOta(nullptr);
    }
  }
  if (otaFinish && !otaFlush) {
    otaFinish = false;
    bool ok = otaWritten == otaSize && otaCrc == otaCrcWant && Update.end(true);
    if (!ok) {
      if (Update.isRunning()) Update.abort();
      otaActive = false;
      otaNotify(0xE3, otaCrc == otaCrcWant ? 2 : 1, 1);
      drawOta("FAILED");
      delay(1500);
      draw();
      return;
    }
    otaNotify(0x03, 0, 0);
    drawOta("DONE - RESTART");
    M5.Speaker.tone(2600, 150);
    delay(800);
    ESP.restart();
  }
}

static void sendStatus() {
  uint8_t s[10];
  int level = M5.Power.getBatteryLevel();
  s[0] = level < 0 ? 0 : (level > 100 ? 100 : level);
  s[1] = M5.Power.isCharging() == m5::Power_Class::is_charging ? 1 : 0;
  s[2] = FW_VERSION;
  s[3] = bootReason;
  put32(s + 4, millis() / 1000);
  put16(s + 8, disconnects);
  statusChr->setValue(s, 10);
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
  // for diagnosis: why it last started, how long ago, how many times Bluetooth dropped
  static const char *why[] = {"?", "power on", "?", "restart", "crash", "watchdog", "watchdog", "watchdog", "sleep", "low battery", "?"};
  d.setCursor(8, 116);
  d.printf("v%u  boot: %s  up %lum  drops %u", FW_VERSION, why[bootReason < 11 ? bootReason : 10], (unsigned long)(millis() / 60000), disconnects);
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
  bootReason = (uint8_t)esp_reset_reason();
  auto cfg = M5.config();
  cfg.internal_imu = true;
  M5.begin(cfg);
  // Send the chip's own readings. An offset kept in this board's flash (by an earlier program's
  // "zero" step) made a sensor lying on a table read 106/50/-28 °/s (2026-12-19). The app learns
  // the offset itself while the sensor rests and from the six-face calibration.
  M5.Imu.setCalibration(0, 0, 0);
  M5.Imu.clearOffsetData();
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
  otaChr = svc->createCharacteristic(OTA_UUID, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR | NIMBLE_PROPERTY::NOTIFY);
  otaChr->setCallbacks(new OtaCallbacks());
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
  if (otaActive || otaAbort) {
    otaLoop();
    lastActive = now;
    delay(1);
    return;
  }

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
