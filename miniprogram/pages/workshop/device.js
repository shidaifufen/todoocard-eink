import { scanCards, checkConnection } from '../../lib/bluetooth.js';
import { stamp, clock } from '../../lib/store.js';
import { message } from '../../shared/miniplatform.js';

const stages = {
  idle: ['未连接', '长按卡片背面按钮约 5 秒，等指示灯快闪。'],
  selected: ['待验证', '唤醒墨水屏后，验证这台设备的传图连接。'],
  scanning: ['正在扫描', '请将卡片靠近手机，点选下方设备即可验证。'],
  connecting: ['正在连接', '若系统弹出配对请求，请点「配对」。'],
  reconnecting: ['正在重连', '上次连接已释放，正在进行最后一次尝试。'],
  verifying: ['已连接 · 验证配对中', '请保持靠近，等待卡片返回电量。'],
  discovering: ['已连接 · 检查服务', '正在查找传图通道。'],
  checking: ['已连接 · 等待回执', '正在确认卡片可以接收图片。'],
  transportMissing: ['配对已通过 · 传图通道未响应', '已读取电量，iPhone 微信没有收到传图特征列表。请先结束其他设备上的连接，再重新扫描验证。'],
  transferring: ['已连接 · 发送中', '请保持微信在前台。'],
  confirming: ['等待显影确认', '图片已写入，请等待墨水屏刷新。'],
  verified: ['连接验证通过', '推送时会自动连接。'],
  sent: ['已显影', '卡片已确认刷新，推送时会自动连接。'],
  uncertain: ['显影待确认', '数据已写入，请先查看墨水屏再决定是否重推。'],
  failed: ['连接失败', '请唤醒卡片后重试。'],
  interrupted: ['发送中断', '请检查卡片后重试。'],
  offline: ['蓝牙不可用', '请打开手机蓝牙，并允许微信使用蓝牙。'],
};

const finished = ['verified', 'sent', 'uncertain', 'failed', 'interrupted', 'transportMissing'];
const successful = ['verified', 'sent'];
const failed = ['failed', 'interrupted', 'offline'];

export function deviceView(device, phase, extra = {}) {
  const [label, hint] = stages[phase];
  const ready = successful.includes(phase);
  const error = failed.includes(phase) || phase === 'transportMissing';
  const active = !finished.includes(phase) && !['idle', 'selected', 'offline'].includes(phase);
  const tone = ready ? 'good' : failed.includes(phase) ? 'bad' : phase === 'transportMissing' ? 'waiting' : active ? 'working' : phase === 'idle' ? 'idle' : 'waiting';
  const battery = Number.isFinite(extra.battery) ? extra.battery : null;
  const measured = extra.at ? new Date(extra.at) : null;
  const date = measured && stamp(measured) !== stamp(new Date()) ? stamp(measured).slice(5) + ' ' : '';
  const time = measured ? date + clock(measured) : '';
  const detail = extra.detail || (phase === 'transportMissing' && battery !== null
    ? '已读取电量 ' + battery + '%，iPhone 微信没有收到传图特征列表。请先结束其他设备上的连接，再重新扫描验证。'
    : hint);
  return {
    phase, tone, ready, active, error, battery, time, detail,
    title: device?.name || '墨水屏',
    label: extra.previous && ready ? (phase === 'sent' ? '上次已显影' : '上次验证通过')
      : extra.previous && error ? '上次连接失败' : label,
    detail:extra.previous && error ? '上次记录 · ' + detail : detail,
    action: active ? '查看进度' : phase === 'transportMissing' ? '重试服务' : error ? '排查' : !device ? '去连接' : ready ? '管理' : '验证',
    repair: /配对记录与卡片不一致/.test(detail),
  };
}

export function savedDeviceView(state, previous = false) {
  const { device, lastConnection } = state;
  if (!device) return deviceView(null, 'idle');
  if (!device.id || !lastConnection || lastConnection.deviceId !== device.id || !finished.includes(lastConnection.phase)) {
    return deviceView(device, 'selected');
  }
  return deviceView(device, lastConnection.phase, { ...lastConnection, previous });
}

export function friendlyFailure(error) {
  const text = message(error);
  if (/peer removed pairing information|errorCode:\s*10003/i.test(text) || error?.errCode === 10003) {
    if (wx.getDeviceInfo?.()?.platform === 'ios') {
      return 'iPhone 中的旧蓝牙配对记录与卡片不一致（10003）。打开「设置 → 蓝牙」，点 TodooCard 旁的 ⓘ，选「忽略此设备」。列表里找不到时跳过。唤醒卡片后重新扫描配对。';
    }
    return '卡片的旧蓝牙配对记录已失效（10003）。请在系统蓝牙设置中移除 TodooCard，唤醒后重新扫描配对。';
  }
  if (/authentication|authorization|encryption/i.test(text)) {
    return '配对验证失败，请唤醒卡片，重新扫描后确认系统配对请求。';
  }
  if (/deviceid\s*:|appid\s*:|:fail\b/i.test(text)) {
    const code = error.errCode || text.match(/\b10\d{3}\b/)?.[0];
    return '蓝牙连接失败' + (code ? '（' + code + '）' : '') + '。请靠近已唤醒的卡片，确认其他设备已结束传输。';
  }
  return text;
}

export const deviceActions = {
  setupDevice() {
    this.setData({ link: savedDeviceView(this.state, true), isAndroid:wx.getDeviceInfo?.()?.platform === 'android' });
    this.adapterListener = ({available}) => {
      if (this.unloaded || typeof available !== 'boolean') return;
      this.bluetoothOff = !available;
      if (this.data.busy || this.data.scanning) return;
      if (!available) this.setData({link:deviceView(this.state.device,'offline')});
      else if (this.data.link.phase === 'offline') this.setData({link:savedDeviceView(this.state,true)});
    };
    wx.onBluetoothAdapterStateChange?.(this.adapterListener);
  },

  releaseDevice() {
    this.stopScan?.();
    wx.offBluetoothAdapterStateChange?.(this.adapterListener);
  },

  showPhase(phase, battery) {
    if (this.unloaded) return;
    if (phase === 'connecting' || phase === 'reconnecting') this.linkBattery = null;
    if (Number.isFinite(battery)) this.linkBattery = battery;
    const link = deviceView(this.state.device, phase, {battery:this.linkBattery});
    this.setData({link, ...(phase === 'confirming' ? {progress:100} : {})});
  },

  recordConnection(phase, detail = '') {
    if (this.unloaded) return;
    const device = this.state.device;
    const result = {deviceId:device.id, phase, detail, battery:this.linkBattery, at:Date.now()};
    const link = this.bluetoothOff && phase !== 'transportMissing'
      ? deviceView(device, 'offline') : deviceView(device,phase,result);
    this.setData({link});
    try { this.commit({lastConnection:result}, false); }
    catch { this.setData({status:'本机存储空间不足，连接结果仅在本次使用中显示。'}); }
  },

  openDevice() {
    if (this.data.nav === 'settings') return this.toggleHelp();
    this.setData({historyItem:null, previewPack:null, presetEditor:false, pendingIndependent:false,
      settingsGroup:'', connectionHelp:false});
    this.goTo('settings');
  },

  toggleHelp() { this.setData({connectionHelp:!this.data.connectionHelp}); },

  async discover(includeAll) {
    if (this.data.scanning || this.data.busy || this.planRunning) return;
    this.pendingSelection = null;
    const stop = new Promise(resolve => { this.stopScan = resolve; });
    this.setData({scanning:true, devices:[], scanEmpty:false, scanPermission:false, status:'',
      scanStatus:'查找附近设备…', link:deviceView(this.state.device,'scanning')});
    try {
      const results = await scanCards(devices => {
        if (!this.unloaded) this.setData({devices, scanStatus:devices.length ? '点选要连接的墨水屏' : '查找附近设备…'});
      }, includeAll, 8000, stop);
      if (this.unloaded) return;
      this.setData({scanEmpty:!results.length, link:this.bluetoothOff
          ? deviceView(this.state.device,'offline') : savedDeviceView(this.state, true),
        scanStatus:results.length ? '点选要连接的墨水屏' : '未发现卡片，请确认指示灯快闪后重新扫描。'});
    } catch (error) {
      this.pendingSelection = null;
      if (!this.unloaded) this.setData({link:deviceView(this.state.device, 'offline', {detail:friendlyFailure(error)}),
        scanStatus:'', scanPermission:!!error.canOpenMiniProgramSettings});
    } finally {
      this.stopScan = null;
      if (!this.unloaded) this.setData({scanning:false});
    }
    if (this.pendingSelection && this.visible && !this.unloaded) await this.connectDevice(this.pendingSelection);
  },

  scan() { return this.discover(false); },
  scanAll() { return this.discover(true); },
  scanAfterSettings({detail}) {
    if (detail.authSetting?.['scope.bluetooth']) return this.scan();
  },
  selectDevice({currentTarget:{dataset:{id}}}) {
    if (this.data.busy || this.planRunning || this.pendingSelection) return;
    const selected = this.data.devices.find(device => device.id === id);
    if (!selected) return;
    if (this.data.scanning) {
      this.pendingSelection = selected;
      this.stopScan();
      return;
    }
    return this.connectDevice(selected);
  },
  connectDevice(device) {
    this.pendingSelection = null;
    try { this.commit({device, lastConnection:null}); }
    catch {
      this.setData({scanStatus:'本机存储空间不足，无法保存设备。'});
      return;
    }
    this.setData({devices:[], scanStatus:'', scanEmpty:false, link:deviceView(device,'selected')});
    return this.pair();
  },
  async pair() {
    if (!this.state.device || this.data.scanning || this.data.busy || this.planRunning) return;
    this.setData({busy:true, pairing:true, status:'', scanStatus:'', scanEmpty:false,
      scanPermission:false, devices:[], progress:0});
    try {
      await checkConnection(this.state.device, (phase,battery) => this.showPhase(phase,battery));
      this.recordConnection('verified');
    } catch (error) {
      const transportTimeout = error?.discoveryTimeout || error?.transportDiscoveryMissing ||
        /未能发现传图服务|没有回调.*特征|未发现完整的传图服务/i.test(message(error));
      if (transportTimeout && Number.isFinite(this.linkBattery)) {
        const detail = error.message || ('已读取电量 ' + this.linkBattery + '%，加密配对通过；iPhone 微信连续两次未返回完整传图服务（FEF0/FDF0）。结束其他设备连接后，点「重试服务」或重新扫描。');
        this.recordConnection('transportMissing', detail);
      } else this.recordConnection('failed', friendlyFailure(error));
      if (error.canOpenMiniProgramSettings) this.setData({scanPermission:true});
    } finally {
      if (!this.unloaded) this.setData({busy:false,pairing:false});
    }
  },
};
