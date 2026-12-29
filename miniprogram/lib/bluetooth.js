import { call, message, sleep } from '../shared/miniplatform.js';
import { withCardLock } from '../shared/lock.js';
import { openCardConnection, verifyCardPairing } from '../shared/card-connection.js';
import { sendToCard } from '../shared/ble-legacy.js';

const uuid = number => '0000' + number.toString(16).padStart(4, '0') + '-0000-1000-8000-00805f9b34fb';
const sameId = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const canonicalBluetoothUuid = value => {
  const hex = String(value || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  if (hex.length === 4) return '0000' + hex + '00001000800000805f9b34fb';
  if (hex.length === 8) return hex + '00001000800000805f9b34fb';
  return hex;
};
const sameBluetoothUuid = (a, b) => !!a && !!b && canonicalBluetoothUuid(a) === canonicalBluetoothUuid(b);
const missing = (message, availableUuids = []) => Object.assign(new Error(message), {
  name: 'NotFoundError', availableUuids,
});
const hardwareError = error => Object.assign(Error(error.errMsg || '蓝牙操作失败'), {
  errCode: error.errCode,
  name: error.errCode === 10006 ? 'NetworkError' : 'Error',
});

function bluetoothError(error, action) {
  const platform = wx.getDeviceInfo?.()?.platform;
  const code = error?.errCode ?? error?.errno;
  const detail = [code, error && message(error)].filter(value => value != null && value !== '').join(' · ');
  const suffix = detail ? '（' + detail + '）' : '';
  if (/peer removed pairing information/i.test(detail)) {
    const instruction = platform === 'ios'
      ? '打开 iPhone「设置 → 蓝牙」，点 TodooCard 旁的 ⓘ，选择「忽略此设备」。列表里找不到时跳过这步。'
      : platform === 'android'
        ? '打开 Android「设置 → 蓝牙」，取消 TodooCard 的旧配对。'
        : '在手机「设置 → 蓝牙」中移除 TodooCard 的旧记录。';
    return Object.assign(new Error('卡片与手机的旧蓝牙配对记录不一致（10003）。' + instruction +
      '长按卡片背面按钮约 5 秒唤醒，重新扫描并选择卡片，系统配对提示时点“配对”。'), {repair:true});
  }
  if (platform === 'devtools') {
    return new Error(action + suffix + '。请允许开发者工具访问电脑蓝牙，或点击「预览」后用手机微信扫码测试。');
  }
  if (wx.getSystemSetting?.()?.bluetoothEnabled === false) {
    return new Error('手机蓝牙已关闭。请打开蓝牙后重试。');
  }
  if (wx.getAppAuthorizeSetting?.()?.bluetoothAuthorized === 'denied') {
    return new Error('微信的蓝牙权限已关闭。请在手机设置中允许微信使用蓝牙后重试。');
  }
  if (Number(code) === 10003 || /errorCode:\s*10003/i.test(detail)) {
    return new Error('连接失败（10003）。请靠近卡片，长按背面按钮约 5 秒至指示灯快闪，再试一次。');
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
    if (/already opened/i.test(error?.errMsg || '')) {
      if (wx.getDeviceInfo?.()?.platform === 'devtools') {
        throw new Error('模拟器暂时无法访问蓝牙。请用微信扫描开发者工具的预览码，在手机上连接。');
      }
      throw new Error('微信蓝牙暂时不可用，请检查系统蓝牙开关与微信权限后重试。');
    }
    throw bluetoothError(error, '初始化蓝牙失败');
  }
}

export async function scanCards(onDevices, includeAll = false, duration = 8000, stopSignal) {
  return withCardLock(async () => {
    await openAdapter();
    const found = new Map();
    const listener = ({devices}) => {
      for (const item of devices || []) {
        const name = item.name || item.localName || '未命名设备';
        if (!item.deviceId) continue;
        const cardName = /^(todoo?card|potatocard|picksmart|nemr|ff:?ff)/i;
        const advertisesCard = item.advertisServiceUUIDs?.some(service =>
          sameBluetoothUuid(service, uuid(0xfef0)) || sameBluetoothUuid(service, uuid(0xfdf0)));
        if (includeAll || cardName.test(item.localName || '') || cardName.test(name) ||
            /^ff:?ff/i.test(item.deviceId) || advertisesCard) {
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
      let timer;
      const elapsed = new Promise(resolve => { timer = setTimeout(resolve, duration); });
      try { await (stopSignal ? Promise.race([elapsed, stopSignal]) : elapsed); }
      finally { clearTimeout(timer); }
    } finally {
      wx.offBluetoothDeviceFound(listener);
      await call('stopBluetoothDevicesDiscovery').catch(() => {});
    }
    return [...found.values()];
  });
}

function gattDevice(selected) {
  const deviceId = selected.id;
  const gatt = { connected: false, platform: wx.getDeviceInfo?.()?.platform };
  let closing = Promise.resolve();
  let opening = false;
  let connectionOpen = false;
  let pendingRead;
  let pendingWrite;
  let writes = 0;
  let serviceList;
  let generation = 0;
  const discoveries = new Set();
  // WeChat on iOS can leave a service/characteristic request without either
  // callback. End that connection before retrying; never stack GATT requests.
  const discover = (name, options) => {
    if (!gatt.connected) throw Object.assign(Error("卡片已断开"), {name:"NetworkError"});
    const session = generation;
    return new Promise((resolve, reject) => {
      let finished = false;
      const finish = (error, value) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        discoveries.delete(cancel);
        if (error) reject(error);
        else if (session !== generation || !gatt.connected) reject(Object.assign(Error('发现服务时连接已失效'), {name:'NetworkError'}));
        else resolve(value);
      };
      const cancel = () => finish(Object.assign(Error('发现服务时卡片已断开'), {name:'NetworkError'}));
      const timer = setTimeout(() => finish(Object.assign(
        Error('卡片未在 8 秒内响应'),
        {name:'NetworkError', discoveryTimeout:true},
      )), 8000);
      discoveries.add(cancel);
      call(name, options).then(value => finish(null,value), error => finish(hardwareError(error)));
    });
  };
  const subscriptions = new Set();
  const matches = (event, options) => sameId(event.deviceId, options.deviceId) &&
    sameBluetoothUuid(event.serviceId, options.serviceId) &&
    sameBluetoothUuid(event.characteristicId, options.characteristicId);
  const handleDisconnect = event => {
    if (sameId(event.deviceId, deviceId) && !event.connected) {
      gatt.connected = false;
      pendingRead?.(new Error('读取电量时卡片已断开'));
      pendingWrite?.(new Error('发送时卡片蓝牙已断开'));
      for (const cancel of [...discoveries]) cancel();
    }
  };

  gatt.connect = async () => {
    await closing;
    generation++;
    serviceList = undefined;
    const session = generation;
    await openAdapter();
    if (generation !== session) throw new Error('连接已取消');
    wx.offBLEConnectionStateChange(handleDisconnect);
    wx.onBLEConnectionStateChange(handleDisconnect);
    opening = true;
    try {
      await call('createBLEConnection', { deviceId, timeout: 15000 });
      if (session !== generation) {
        await call('closeBLEConnection', {deviceId}).catch(() => {});
        throw new Error('连接已取消');
      }
      connectionOpen = true;
      gatt.connected = true;
    } catch (error) { throw bluetoothError(error, '连接卡片失败'); }
    finally { opening = false; }
    if (wx.getDeviceInfo().platform === 'android' && wx.setBLEMTU) {
      await call('setBLEMTU', { deviceId, mtu: 247 }).catch(() => {});
    }
    // CoreBluetooth may signal connected before service discovery is ready.
    if (wx.getDeviceInfo().platform === 'ios') await sleep(600);
    return gatt;
  };
  gatt.disconnect = () => {
    const shouldClose = connectionOpen || opening;
    connectionOpen = false;
    gatt.connected = false;
    generation++;
    for (const cancel of [...discoveries]) cancel();
    pendingRead?.(new Error('卡片连接已关闭'));
    pendingWrite?.(new Error('卡片连接已关闭'));
    serviceList = undefined;
    wx.offBLEConnectionStateChange(handleDisconnect);
    for (const listener of subscriptions) wx.offBLECharacteristicValueChange(listener);
    subscriptions.clear();
    if (shouldClose) closing = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('微信未确认断开旧连接，请重新打开小程序后再试。')), 5000);
      call('closeBLEConnection', {deviceId}).then(() => {
        clearTimeout(timer);
        resolve();
      }, error => {
        clearTimeout(timer);
        if (error.errCode === 10006) resolve();
        else reject(Error('释放卡片连接失败：' + (error.errMsg || error.errCode || '未知错误') + '，已停止重连'));
      });
    });
    return closing;
  };
  gatt.getPrimaryService = async number => {
    if (!serviceList) {
      const reply = await discover('getBLEDeviceServices', { deviceId });
      serviceList = Array.isArray(reply?.services) ? reply.services : [];
    }
    const entry = serviceList.find(service => sameBluetoothUuid(service.uuid, uuid(number)));
    if (!entry) throw missing('找不到服务 ' + number.toString(16), serviceList.map(service => service.uuid));
    const serviceId = entry.uuid;
    let characters;
    return {
      async getCharacteristic(code) {
        if (!characters) {
          const reply = await discover('getBLEDeviceCharacteristics', { deviceId, serviceId });
          characters = Array.isArray(reply?.characteristics) ? reply.characteristics : [];
        }
        const characteristic = characters.find(item => sameBluetoothUuid(item.uuid, uuid(code)));
        if (!characteristic) throw missing('找不到特征 ' + code.toString(16), characters.map(item => item.uuid));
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
              gatt.disconnect().catch(() => {});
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
              pendingRead = reject;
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
              pendingRead = undefined;
              clearTimeout(timer);
              wx.offBLECharacteristicValueChange(listener);
              subscriptions.delete(listener);
            }
          }
        };
      }
    };
  };
  return { id: deviceId, name: selected.name, platform: gatt.platform, gatt };
}

export async function verify(selected, log, onState) {
  const device = gattDevice(selected);
  try { return await verifyCardPairing(device, log, onState); }
  finally { await device.gatt.disconnect(); }
}

async function prepare(device, log, onPhase) {
  const session = await openCardConnection(device, log, undefined, { onPhase });
  try {
    let timer;
    let mtu;
    if (typeof wx.getBLEMTU === 'function') {
      try {
        mtu = await Promise.race([
          call('getBLEMTU', { deviceId: device.id, writeType: 'write' }).catch(() => null),
          new Promise(resolve => { timer = setTimeout(() => resolve(null), 3000); }),
        ]);
      } finally { clearTimeout(timer); }
    }
    if (!device.gatt.connected) throw new Error('卡片已断开，请重新连接');
    if (mtu?.mtu > 0 && mtu.mtu < session.blockSize + 7) {
      throw new Error('当前蓝牙 MTU ' + mtu.mtu + ' 小于设备整包所需 ' + (session.blockSize + 7));
    }
    return session;
  } catch (error) {
    await session.close();
    throw error;
  }
}

// Probe the same channel used for sending. Query only the block size, never send a frame.
export function checkConnection(selected, onPhase) {
  return withCardLock(async () => {
    const session = await prepare(gattDevice(selected), () => {}, onPhase);
    try { return { battery: session.battery }; }
    finally { await session.close(); }
  });
}

export async function push(selected, payload, log, progress, onPhase) {
  return withCardLock(async () => {
    const device = gattDevice(selected);
    const session = await prepare(device, log, onPhase);
    return sendToCard(payload, log, progress, device, session, { packetLog: false, onPhase });
  });
}
