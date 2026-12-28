/**
 * Opening the sensor over Bluetooth: the same steps for the measuring page (sensor.js) and the
 * settings page (sensor-setup.js). Keeps no state; the pages hold what it returns.
 */
import { CTRL_UUID, DATA_UUID, STATUS_UUID, SVC_UUID } from "./imu.js";
import { OTA_UUID } from "./ota.js";
import { rememberDevice } from "./sensor-link.js";

/** The name a sensor's calibration is kept under. */
export const calId = (device) => device?.id || device?.name || "sensor";

/** The phone's own list of sensors to choose from. Null when it was closed. */
export async function pickSensor() {
  try {
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC_UUID] }], optionalServices: [SVC_UUID] });
    rememberDevice(device);
    return device;
  } catch (error) {
    if (error?.name === "NotFoundError") return null;
    throw error;
  }
}

/**
 * Connect and listen. Give the SAME functions every time: a reconnect must not add a second
 * listener. @returns { ctrl, ota } (ota null: program version 1, or not asked for)
 */
export async function openSensor(device, { onData, onStatus, withOta = false }) {
  const server = await device.gatt.connect();
  const svc = await server.getPrimaryService(SVC_UUID);
  const data = await svc.getCharacteristic(DATA_UUID);
  const status = await svc.getCharacteristic(STATUS_UUID);
  const ctrl = await svc.getCharacteristic(CTRL_UUID);
  const ota = withOta ? await svc.getCharacteristic(OTA_UUID).catch(() => null) : null;
  status.addEventListener("characteristicvaluechanged", onStatus);
  await status.startNotifications().catch(() => {});
  const first = await status.readValue().catch(() => null);
  if (first) onStatus({ target: { value: first } });
  data.addEventListener("characteristicvaluechanged", onData);
  await data.startNotifications();
  return { ctrl, ota };
}
