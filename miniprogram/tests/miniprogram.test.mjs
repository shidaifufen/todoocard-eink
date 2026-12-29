import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPayloads,W,H} from '../shared/payload.js';
import {push,verify,scanCards} from '../lib/bluetooth.js';
import {openCardConnection} from '../shared/card-connection.js';
import {duePlans} from '../lib/store.js';
import {parsePack,githubFile} from '../shared/layout-pack.js';
import {hasHan,stripSeparators} from '../shared/text.js';

function bluetooth({mtu=247,failBattery=false,disconnectAt=-1,connectionError,platform='android',shortUuids=false}={}) {
  const full = value => '0000'+value+'-0000-1000-8000-00805f9b34fb';
  const bleUuid = value => shortUuids ? value : full(value);
  const deviceId = 'FF:FF:00:12:34:56';
  const control = bleUuid('fef1');
  const chars = new Set(), links = new Set(), scanner = new Set();
  const operations=[], frames=[];
  let paddedLength=0;
  const ok = value => options => options.success(value);
  const emit = (serviceId,characteristicId,bytes) => {
    for (const callback of chars) callback({deviceId,serviceId,characteristicId,value:Uint8Array.from(bytes).buffer});
  };
  globalThis.wx={
    getDeviceInfo:()=>({platform}), openBluetoothAdapter:ok(),
    createBLEConnection:({success,fail})=>{
      operations.push('connect');
      if (connectionError) fail(connectionError);
      else success();
    },
    closeBLEConnection:({success})=>{operations.push('disconnect');success();},
    setBLEMTU:({success,mtu})=>{operations.push('mtu:'+mtu);success();},
    getBLEMTU:ok({mtu}),
    getBLEDeviceServices:ok({services:[{uuid:bleUuid('180f')},{uuid:bleUuid('fef0')}]}),
    getBLEDeviceCharacteristics:({serviceId,success})=>success({
      characteristics:(serviceId===bleUuid('180f') ? ['2a19'] : ['fef1','fef2']).map(code => ({
        uuid:bleUuid(code),properties:{write:true,writeNoResponse:true},
      })),
    }),
    onBLECharacteristicValueChange:callback=>chars.add(callback),
    offBLECharacteristicValueChange:callback=>chars.delete(callback),
    onBLEConnectionStateChange:callback=>links.add(callback),
    offBLEConnectionStateChange:callback=>links.delete(callback),
    notifyBLECharacteristicValueChange:({state,success})=>{operations.push(state?'subscribe':'unsubscribe');success();},
    readBLECharacteristicValue:({serviceId,characteristicId,success,fail})=>{
      operations.push('battery');
      if (failBattery) { fail({errCode:10008,errMsg:'authentication failed'}); return; }
      emit(serviceId,characteristicId,[73]); success();
    },
    writeBLECharacteristicValue:({characteristicId,value,writeType,success})=>{
      const bytes=new Uint8Array(value);
      assert.equal(writeType,'write');
      if (characteristicId===control) {
        operations.push('control:'+bytes[0]);
        if (bytes[0]===1) emit(bleUuid('fef0'),control,[1,244,0]);
        if (bytes[0]===2) paddedLength=bytes[1] + (bytes[2]<<8) + (bytes[3]<<16);
      } else {
        const frameIndex=new DataView(value).getUint32(0,true);
        assert.equal(frameIndex,frames.length);
        assert.equal(bytes.length,244);
        frames.push(bytes.slice(4));
        if (frameIndex === disconnectAt) {
          for (const callback of links) callback({deviceId,connected:false});
          return;
        }
        emit(bleUuid('fef0'),control,[5,0,frameIndex&255,(frameIndex>>8)&255,0,0]);
        if (frames.length*240===paddedLength) emit(bleUuid('fef0'),control,[5,8]);
      }
      success();
    },
    onBluetoothDeviceFound:callback=>scanner.add(callback),
    offBluetoothDeviceFound:callback=>scanner.delete(callback),
    startBluetoothDevicesDiscovery:({success})=>{
      for (const callback of scanner) callback({devices:[{deviceId,name:'FFFF00123456',RSSI:-44},
        {deviceId:'AB:CD:EF:12:34:56',name:'Speaker',RSSI:-31}]});
      success();
    },
    stopBluetoothDevicesDiscovery:ok(),
  };
  return {device:{id:deviceId,name:'Card'},operations,frames,chars,links,scanner};
}

test('Mini Program BLE adapter sends only the expected D-profile bytes', async () => {
  const fake=bluetooth();
  const rgba=new Uint8ClampedArray(W*H*4);
  let rng=731;
  for (let i=0;i<rgba.length;i+=4) {
    rng=(Math.imul(rng,1664525)+1013904223)>>>0;
    rgba.set([rng&255,(rng>>8)&255,(rng>>16)&255,255],i);
  }
  const {payload}=buildPayloads({width:W,height:H,data:rgba});
  assert.ok(payload.length > 300*240);
  const logs=[];
  const progress=[];
  const result=await push(fake.device,payload,line=>logs.push(line),value=>progress.push(value));
  assert.equal(result.acked,true);
  assert.equal(result.blocks,Math.ceil(payload.length/240));
  assert.equal(progress.at(-1),1);
  assert.ok(logs.some(line=>line.includes('256/')));
  assert.ok(!logs.some(line=>line.startsWith('control ←')));
  assert.deepEqual(fake.operations.filter(item=>item==='battery'||item.startsWith('control:')),
    ['battery','control:1','control:2','control:3']);
  const output=Buffer.concat(fake.frames.map(bytes=>Buffer.from(bytes)));
  assert.deepEqual(output.subarray(0,payload.length),Buffer.from(payload));
  assert.ok(output.subarray(payload.length).every(byte=>byte===0));
  assert.equal(fake.chars.size,0);
  assert.equal(fake.links.size,0);
});

test('iPhone BLE adapter accepts short Bluetooth service and characteristic UUIDs',async()=>{
  const fake=bluetooth({platform:'ios',shortUuids:true});
  const result=await push(fake.device,new Uint8Array(16),()=>{});
  assert.equal(result.acked,true);
  assert.ok(fake.operations.includes('battery'));
  assert.equal(fake.operations.filter(item=>item==='connect').length,1);
});

test('A disconnect during block 321 rejects the pending native write and closes once',async()=>{
  const fake=bluetooth({disconnectAt:320});
  await assert.rejects(push(fake.device,new Uint8Array(350*240),()=>{}),/发送时卡片蓝牙已断开/);
  assert.equal(fake.frames.length,321);
  assert.equal(fake.operations.filter(item=>item==='disconnect').length,1);
  assert.equal(fake.links.size,0);
  assert.equal(fake.chars.size,0);
});

test('Online scene text handles Han and ignores punctuation in lyric matching',()=>{
  assert.equal(hasHan('No English Han'),false);
  assert.equal(hasHan('歌名 Love'),true);
  assert.equal(hasHan('𠀀'),true);
  assert.equal(stripSeparators('歌名（现场版） · Live!'), '歌名现场版Live');
});

test('Pair verification does not send image commands',async()=>{
  const fake=bluetooth();
  assert.equal((await verify(fake.device,()=>{})).battery,73);
  assert.ok(!fake.operations.some(item=>item.startsWith('control:')));
  assert.equal(fake.chars.size,0);
});

test('A low MTU stops before length and data writes',async()=>{
  const fake=bluetooth({mtu:23});
  await assert.rejects(push(fake.device,Uint8Array.of(1),()=>{}),/MTU/);
  assert.deepEqual(fake.operations.filter(item=>item.startsWith('control:')),['control:1']);
  assert.equal(fake.frames.length,0);
  assert.equal(fake.chars.size,0);
});

test('Authentication errors block control writes and release listeners',async()=>{
  const fake=bluetooth({failBattery:true});
  await assert.rejects(push(fake.device,Uint8Array.of(1),()=>{}),/authentication/);
  assert.ok(!fake.operations.some(item=>item.startsWith('control:')));
  assert.equal(fake.chars.size,0);
});

test('Scan filters devices by default and supports all-device scan',async()=>{
  const fake=bluetooth();
  assert.equal((await scanCards(()=>{},false,0)).length,1);
  assert.equal((await scanCards(()=>{},true,0)).length,2);
  assert.equal(fake.scanner.size,0);
});

test('Bluetooth initialization explains simulator, switch and permission failures', async () => {
  const fake = bluetooth();
  let platform = 'devtools';
  let enabled = true;
  let authorized = 'authorized';
  let code;
  Object.assign(wx, {
    getDeviceInfo: () => ({ platform }),
    getSystemSetting: () => ({ bluetoothEnabled: enabled }),
    getAppAuthorizeSetting: () => ({ bluetoothAuthorized: authorized }),
    openBluetoothAdapter: ({ mode, fail }) => {
      assert.equal(mode, 'central');
      fail({ errCode: code, errMsg: 'openBluetoothAdapter:fail' });
    },
  });
  await assert.rejects(scanCards(() => {}), /openBluetoothAdapter:fail.*允许开发者工具访问电脑蓝牙.*用手机微信扫码/);
  platform = 'android';
  enabled = false;
  code = 10001;
  await assert.rejects(scanCards(() => {}), /手机蓝牙已关闭/);
  enabled = true;
  authorized = 'denied';
  await assert.rejects(verify(fake.device, () => {}), /微信的蓝牙权限已关闭/);
  authorized = 'authorized';
  code = 10008;
  await assert.rejects(scanCards(() => {}), /初始化蓝牙失败.*10008.*openBluetoothAdapter:fail/);
  wx.getSetting = ({ success }) => success({authSetting: {'scope.bluetooth': false}});
  await assert.rejects(scanCards(() => {}), {
    message: /小程序的蓝牙权限已关闭/,
    canOpenMiniProgramSettings: true,
  });
  assert.equal(fake.scanner.size, 0);
  assert.equal(fake.operations.length, 0);
});

test('iPhone 10003 stale pairing error gives repair steps before any BLE write', async () => {
  const fake=bluetooth({connectionError:{errCode:10003,
    errMsg:'createBLEConnection:fail Peer removed pairing information'}});
  wx.getDeviceInfo=()=>({platform:'ios'});
  const states=[];
  await assert.rejects(verify(fake.device,()=>{},step=>states.push(step)), error=>{
    assert.match(error.message,/旧蓝牙配对记录与卡片不一致.*10003|卡片与手机的旧蓝牙配对记录不一致.*10003/);
    assert.match(error.message,/设置 → 蓝牙/);
    assert.match(error.message,/忽略此设备/);
    assert.match(error.message,/长按卡片背面按钮约 5 秒唤醒/);
    assert.match(error.message,/重新扫描并选择卡片/);
    assert.match(error.message,/系统配对提示时点“配对”/);
    assert.doesNotMatch(error.message,/FF:FF:00:12:34:56/);
    return true;
  });
  assert.deepEqual(states,['连接卡片；如出现配对窗口请完成确认']);
  assert.deepEqual(fake.operations,['connect']);
  assert.equal(fake.chars.size,0);
});

test('Scan startup failure releases the listener and can be retried', async () => {
  const fake = bluetooth();
  const startDiscovery = wx.startBluetoothDevicesDiscovery;
  wx.startBluetoothDevicesDiscovery = ({ fail }) => fail({ errCode: 10008, errMsg: 'system error' });
  await assert.rejects(scanCards(() => {}), /启动蓝牙扫描失败.*10008/);
  assert.equal(fake.scanner.size, 0);
  wx.startBluetoothDevicesDiscovery = startDiscovery;
  assert.equal((await scanCards(() => {}, false, 0)).length, 1);
});

test('Scan can reuse an already-open adapter when WeChat reports it is available', async () => {
  const fake = bluetooth();
  let available = true;
  wx.getDeviceInfo = () => ({ platform: 'devtools' });
  wx.openBluetoothAdapter = ({ fail }) => fail({ errMsg: 'openBluetoothAdapter:fail already opened' });
  wx.getBluetoothAdapterState = ({ success }) => success({ available, discovering: false });
  assert.equal((await scanCards(() => {}, false, 0)).length, 1);
  available = false;
  await assert.rejects(scanCards(() => {}, false, 0), /模拟器暂时无法访问蓝牙/);
  assert.equal(fake.scanner.size, 0);
});

test('Overnight workday plans use the day their window starts',()=>{
  const item={enabled:true,start:'22:00',end:'02:00',interval:60,days:'workday',kinds:['summary']};
  assert.equal(duePlans([item],new Date(2026,10,28,1)).length,1);
  assert.equal(duePlans([item],new Date(2026,10,30,1)).length,0);
  assert.equal(duePlans([{...item,last:'2026-11-28 01:00'}],new Date(2026,10,28,1)).length,0);
});

test('Layout parser and GitHub subscription validate their input',()=>{
  const valid={schemaVersion:1,name:'测试',templates:{quote:{nodes:[{type:'text',text:'{{quote}}'}]}}};
  assert.deepEqual(parsePack(JSON.stringify(valid)),valid);
  assert.throws(()=>parsePack(JSON.stringify({...valid,schemaVersion:2})),/schemaVersion/);
  assert.equal(githubFile('https://github.com/shidaifufen/todoocard-eink/blob/main/layouts/featured.json').raw,
    'https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/featured.json');
  assert.throws(()=>githubFile('https://github.com.example.org/x/y/a/b'),/GitHub/);
});

function iphoneGatt({transportReadyOn = 2} = {}) {
  const full = value => '0000' + value.toString(16).padStart(4, '0') + '-0000-1000-8000-00805f9b34fb';
  const stats = { connects: 0, disconnects: 0, writes: 0, batteries: 0 };
  let connected = false;
  let notification;
  const gatt = {
    get connected() { return connected; },
    async connect() { stats.connects++; connected = true; return gatt; },
    async disconnect() { stats.disconnects++; connected = false; },
    async getPrimaryService(number) {
      if (number === 0x180f) return {
        async getCharacteristic() {
          return { async readValue() {
            stats.batteries++;
            return new DataView(Uint8Array.of(70).buffer);
          }};
        },
      };
      if (number === 0xfef0 && stats.connects >= transportReadyOn) return {
        async getCharacteristic(code) {
          if (code === 0xfef2) return { uuid:full(code), properties:{write:true} };
          return {
            uuid:full(code), properties:{write:true},
            addEventListener(_, callback) { notification = callback; },
            removeEventListener() { notification = undefined; },
            async startNotifications() {},
            async writeValue() {
              stats.writes++;
              notification({target:{value:new DataView(Uint8Array.of(1,244,0).buffer)}});
            },
          };
        },
      };
      throw Object.assign(new Error('not found'), {name:'NotFoundError',availableUuids:[full(0x180f)]});
    },
  };
  return { device:{gatt,platform:'ios'}, stats };
}

test('iPhone retries once when battery works but the first transport service list is incomplete',async()=>{
  const fake=iphoneGatt({transportReadyOn:2});
  const session=await openCardConnection(fake.device,()=>{},()=>{},{securePause:0,retryPause:0,replyTimeout:100});
  assert.equal(session.battery,70);
  assert.equal(session.blockSize,240);
  assert.equal(fake.stats.connects,2);
  assert.equal(fake.stats.disconnects,1);
  assert.equal(fake.stats.writes,1);
  await session.close();
  assert.equal(fake.stats.disconnects,2);
});

test('iPhone reports a transport discovery failure after one clean reconnect',async()=>{
  const fake=iphoneGatt({transportReadyOn:3});
  await assert.rejects(
    openCardConnection(fake.device,()=>{},()=>{},{securePause:0,retryPause:0,replyTimeout:100}),
    error=>error.transportDiscoveryMissing && /结束其他设备连接/.test(error.message) && /180f/i.test(error.message),
  );
  assert.equal(fake.stats.connects,2);
  assert.equal(fake.stats.disconnects,2);
  assert.equal(fake.stats.writes,0);
});
