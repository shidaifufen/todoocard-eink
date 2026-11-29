import { call, message, sleep } from '../shared/miniplatform.js';
import { withCardLock } from '../shared/lock.js';
import { openCardConnection, verifyCardPairing } from '../shared/card-connection.js';
import { sendToCard } from '../shared/ble-legacy.js';

const uuid = number => '0000' + number.toString(16).padStart(4, '0') + '-0000-1000-8000-00805f9b34fb';
const sameId = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const missing = message => Object.assign(new Error(message), { name: 'NotFoundError' });
const hardwareError = error => Error(error.errMsg || '蓝牙操作失败');

function bluetoothError(error, action) {
  const platform = wx.getDeviceInfo?.()?.platform;
  const code = error?.errCode ?? error?.errno;
  const detail = [code, error && message(error)].filter(value => value != null && value !== '').join(' · ');
  const suffix = detail ? '（' + detail + '）' : '';
  if (platform === 'devtools') {
    return new Error(action + suffix + '。请允许开发者工具访问电脑蓝牙，或点击「预览」后用手机微信扫码测试。');
  }
  if (wx.getSystemSetting?.()?.bluetoothEnabled === false) {
    return new Error('手机蓝牙已关闭。请打开蓝牙后重试。');
  }
  if (wx.getAppAuthorizeSetting?.()?.bluetoothAuthorized === 'denied') {
    return new Error('微信的蓝牙权限已关闭。请在手机设置中允许微信使用蓝牙后重试。');
  }
  if (code === 10009) return new Error('当前系统不支持低功耗蓝牙（10009）。');
  if (code === 10001) {
    return new Error('当前蓝牙不可用。请检查手机蓝牙开关和微信的蓝牙权限' + suffix + '。');
  }
  return new Error(action + suffix + '。');
}

async function openAdapter() {
  if (typeof wx.openBluetoothAdapter !== 'function') {
    throw bluetoothError(null, '当前客户端缺少微信蓝牙接口，请更新手机微信后重试');
  }
  try {
    await call('openBluetoothAdapter', { mode: 'central' });
  } catch (error) {
    // The desktop simulator may report this after a device chooser is dismissed.
    if (/\balready opened\b/i.test(error?.errMsg || '') && typeof wx.getBluetoothAdapterState === 'function') {
      const state = await call('getBluetoothAdapterState').catch(() => null);
      if (state?.available === true) return;
    }
    const settings = typeof wx.getSetting === 'function'
      ? await call('getSetting').catch(() => null) : null;
    if (settings?.authSetting?.['scope.bluetooth'] === false) {
      throw Object.assign(new Error('土豆片小程序的蓝牙权限已关闭。请在小程序设置中打开蓝牙权限。'), {
        canOpenMiniProgramSettings: true,
      });
    }
    throw bluetoothError(error, '初始化蓝牙失败');
  }
}

export async function scanCards(onDevices, includeAll = false, duration = 8000) {
  return withCardLock(async () => {
    await openAdapter();
    const found = new Map();
    const listener = ({devices}) => {
      for (const item of devices || []) {
        const name = item.name || item.localName || '未命名设备';
        if (includeAll || /^ff:?ff/i.test(item.deviceId) || /^ff:?ff/i.test(name) ||
            item.advertisServiceUUIDs?.some(service => [uuid(0xfef0), uuid(0xfdf0)].some(id => sameId(id, service)))) {
          found.set(item.deviceId, { id: item.deviceId, name, rssi: item.RSSI });
        }
      }
      onDevices([...found.values()].sort((a, b) => b.rssi - a.rssi));
    };
    wx.onBluetoothDeviceFound(listener);
    try {
      try {
        await call('startBluetoothDevicesDiscovery', { allowDuplicatesKey: true });
      } catch (error) {
        throw bluetoothError(error, '启动蓝牙扫描失败');
      }
      await sleep(duration);
    } finally {
      wx.offBluetoothDeviceFound(listener);
      await call('stopBluetoothDevicesDiscovery').catch(() => {});
    }
    return [...found.values()];
  });
}

function gattDevice(selected) {
  const deviceId = selected.id;
  const gatt = { connected: false };
  let closing = Promise.resolve();
  let opening = false;
  let connectionOpen = false;
  let pendingWrite;
  let writes = 0;
  let serviceList;
  const subscriptions = new Set();
  const matches = (event, options) => sameId(event.deviceId, options.deviceId) &&
    sameId(event.serviceId, options.serviceId) && sameId(event.characteristicId, options.characteristicId);
  const handleDisconnect = event => {
    if (sameId(event.deviceId, deviceId) && !event.connected) {
      gatt.connected = false;
      pendingWrite?.(new Error('发送时卡片蓝牙已断开'));
    }
  };

  gatt.connect = async () => {
    await closing;
    await openAdapter();
    wx.offBLEConnectionStateChange(handleDisconnect);
    wx.onBLEConnectionStateChange(handleDisconnect);
    opening = true;
    try {
      await call('createBLEConnection', { deviceId, timeout: 15000 });
      connectionOpen = true;
      gatt.connected = true;
    } catch (error) { throw hardwareError(error); }
    finally { opening = false; }
    if (wx.getDeviceInfo().platform === 'android' && wx.setBLEMTU) {
      await call('setBLEMTU', { deviceId, mtu: 247 }).catch(() => {});
    }
    return gatt;
  };
  gatt.disconnect = () => {
    const shouldClose = connectionOpen || opening;
    connectionOpen = false;
    gatt.connected = false;
    pendingWrite?.(new Error('卡片连接已关闭'));
    serviceList = undefined;
    wx.offBLEConnectionStateChange(handleDisconnect);
    for (const listener of subscriptions) wx.offBLECharacteristicValueChange(listener);
    subscriptions.clear();
    if (shouldClose) closing = call('closeBLEConnection', { deviceId }).catch(() => {});
    return closing;
  };
  gatt.getPrimaryService = async number => {
    if (!serviceList) serviceList = (await call('getBLEDeviceServices', { deviceId })).services;
    const entry = serviceList.find(service => sameId(service.uuid, uuid(number)));
    if (!entry) throw missing('找不到服务 ' + number.toString(16));
    const serviceId = entry.uuid;
    let characters;
    return {
      async getCharacteristic(code) {
        if (!characters) characters = (await call('getBLEDeviceCharacteristics', { deviceId, serviceId })).characteristics;
        const characteristic = characters.find(item => sameId(item.uuid, uuid(code)));
        if (!characteristic) throw missing('找不到特征 ' + code.toString(16));
        const options = { deviceId, serviceId, characteristicId: characteristic.uuid };
        const listeners = new Map();
        const properties = characteristic.properties;
        async function write(bytes, writeType) {
          if (++writes % 16 === 0) await sleep(0);
          if (!gatt.connected) throw new Error('卡片蓝牙已断开');
          const {buffer, byteOffset, byteLength} = bytes;
          const value = byteLength === buffer.byteLength ? buffer : buffer.slice(byteOffset, byteOffset + byteLength);
          await new Promise((resolve, reject) => {
            let finished = false;
            const finish = error => {
              if (finished) return;
              finished = true;
              clearTimeout(timer);
              pendingWrite = undefined;
              if (error) reject(error);
              else resolve();
            };
            const timer = setTimeout(() => {
              // The native write may still be pending. Discard the connection before it can be reused.
              const failure = new Error('微信蓝牙写入超时，请重新连接卡片');
              finish(failure);
              gatt.disconnect();
            }, 8000);
            pendingWrite = finish;
            call('writeBLECharacteristicValue', { ...options, value, writeType }).then(
              () => finish(),
              error => finish(error.errCode === 10007 ? new Error('not supported') : hardwareError(error)),
            );
          });
        }
        return {
          uuid: characteristic.uuid, properties,
          addEventListener(_, callback) {
            const listener = event => {
              if (matches(event, options)) callback({ target: { value: new DataView(event.value) } });
            };
            listeners.set(callback, listener);
            subscriptions.add(listener);
            wx.onBLECharacteristicValueChange(listener);
          },
          removeEventListener(_, callback) {
            const listener = listeners.get(callback);
            if (listener) {
              wx.offBLECharacteristicValueChange(listener);
              listeners.delete(callback);
              subscriptions.delete(listener);
            }
          },
          startNotifications: () => call('notifyBLECharacteristicValueChange', { ...options, state: true }),
          stopNotifications: () => call('notifyBLECharacteristicValueChange', { ...options, state: false }),
          writeValue: bytes => write(bytes, properties.write ? 'write' : 'writeNoResponse'),
          writeValueWithResponse: bytes => properties.write ? write(bytes, 'write') : Promise.reject(new Error('not supported')),
          writeValueWithoutResponse: bytes => write(bytes, 'writeNoResponse'),
          async readValue() {
            let timer, listener;
            const response = new Promise((resolve, reject) => {
              listener = event => {
                if (matches(event, options)) resolve(new DataView(event.value));
              };
              wx.onBLECharacteristicValueChange(listener);
              subscriptions.add(listener);
              timer = setTimeout(() => reject(new Error('等待电量回执超时，请检查系统配对状态')), 24000);
            });
            try {
              const [, value] = await Promise.all([
                call('readBLECharacteristicValue', options).catch(error => { throw hardwareError(error); }),
                response,
              ]);
              return value;
            } finally {
              clearTimeout(timer);
              wx.offBLECharacteristicValueChange(listener);
              subscriptions.delete(listener);
            }
          }
        };
      }
    };
  };
  return { id: deviceId, name: selected.name, gatt };
}

export async function verify(selected, log) {
  const device = gattDevice(selected);
  try { return await verifyCardPairing(device, log); }
  finally { await device.gatt.disconnect(); }
}

export async function push(selected, payload, log, progress) {
  return withCardLock(async () => {
    const device = gattDevice(selected);
    try {
      const session = await openCardConnection(device, log);
      const mtu = typeof wx.getBLEMTU === 'function'
        ? await call('getBLEMTU', { deviceId: selected.id, writeType: 'write' }).catch(() => null) : null;
      if (mtu?.mtu > 0 && mtu.mtu < session.blockSize + 7) {
        throw new Error('当前蓝牙 MTU ' + mtu.mtu + ' 小于设备整包所需 ' + (session.blockSize + 7));
      }
      return await sendToCard(payload, log, progress, device, session, { packetLog: false });
    } finally {
      await device.gatt.disconnect();
    }
  });
}
