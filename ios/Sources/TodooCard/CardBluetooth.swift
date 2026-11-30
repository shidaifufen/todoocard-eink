@preconcurrency import CoreBluetooth
import Foundation
import Combine
import TodooCardCore
import UIKit

@MainActor
final class CardBluetooth:NSObject,ObservableObject {
    @Published private(set) var state="蓝牙尚未扫描"
    @Published private(set) var peripherals:[CBPeripheral]=[]
    @Published private(set) var progress=0.0
    @Published private(set) var connectedName=""
    @Published private(set) var isSending=false
    var speckleSnap: Float = 0.35
    private var central:CBCentralManager!
    private var peripheral:CBPeripheral?
    private var control:CBCharacteristic?
    private var dataPoint:CBCharacteristic?
    private var connectionWaiter:CheckedContinuation<Void,Error>?
    private var readyWaiter:CheckedContinuation<Void,Error>?
    private var notificationWaiter:CheckedContinuation<Void,Error>?
    private var writeWaiter:CheckedContinuation<Void,Error>?
    private var blockWaiter:CheckedContinuation<Int,Error>?
    private var ackWaiter:CheckedContinuation<Void,Error>?
    private var latestAck = -1
    private var finalAck = false
    private let serviceIds=[CBUUID(string:"FEF0"),CBUUID(string:"FDF0")]
    private let controlIds=[CBUUID(string:"FEF1"),CBUUID(string:"FDF1")]
    private let dataIds=[CBUUID(string:"FEF2"),CBUUID(string:"FDF2")]
    private var primary: CBUUID { serviceIds[0] }
    private var fallback: CBUUID { serviceIds[1] }
    private let batteryService=CBUUID(string:"180F"),batteryLevel=CBUUID(string:"2A19")

    override init(){super.init();central=CBCentralManager(delegate:self,queue:.main)}
    func showStatus(_ message: String) { state = message }
    func scan(){
        peripherals=[];state="正在查找土豆片…"
        guard central.state == .poweredOn else{state="请在系统设置中打开蓝牙";return}
        // iOS intentionally provides a CoreBluetooth identifier rather than a BLE MAC address.
        central.scanForPeripherals(withServices:nil,options:[CBCentralManagerScanOptionAllowDuplicatesKey:false])
        Task { try? await Task.sleep(for:.seconds(12));if central.isScanning{central.stopScan()};if peripherals.isEmpty{state="未发现设备；唤醒卡片后重试"}else{state="已发现 \(peripherals.count) 台设备"} }
    }

    func connect(_ target:CBPeripheral) async throws {
        if peripheral !== target {disconnect()}
        peripheral=target;target.delegate=self;state="正在连接 \(target.name ?? "土豆片")…"
        UserDefaults.standard.set(target.identifier.uuidString, forKey: "todocard.lastPeripheral")
        central.connect(target)
        try await waitForConnection()
        state="发现卡片服务…";target.discoverServices([batteryService]+serviceIds);try await waitForReady("服务发现超时")
        // The D profile reads encrypted battery state before touching the image service.
        if let battery=target.services?.first(where:{$0.uuid==batteryService}) {
            target.discoverCharacteristics([batteryLevel],for:battery);try await waitForReady("电量特征发现超时")
            if let characteristic=battery.characteristics?.first(where:{$0.uuid==batteryLevel}) {
                state="读取加密电量；如系统询问，请确认配对"
                target.readValue(for:characteristic);try await waitForReady("配对验证超时")
                guard let value=characteristic.value,value.count==1,value[0]<=100 else{throw TransferError.bluetooth("电量验证回执无效")}
                try await Task.sleep(for:.milliseconds(1_800))
            }
        }
        guard let service=target.services?.first(where:{$0.uuid==serviceIds[0]}) ?? target.services?.first(where:{$0.uuid==serviceIds[1]}) else {
            throw TransferError.bluetooth("未找到 FEF0/FDF0 卡片服务")
        }
        target.discoverCharacteristics(controlIds+dataIds,for:service);try await waitForReady("控制特征发现超时")
        guard let control,let dataPoint else{throw TransferError.bluetooth("缺少控制或数据特征")}
        guard control.properties.contains(.notify) || control.properties.contains(.indicate) else{throw TransferError.bluetooth("卡片控制特征不支持通知")}
        target.setNotifyValue(true,for:control);try await waitForNotifications()
        connectedName=target.name ?? "土豆片";state="已连接，可以推送";return
    }

    func connectLastDevice() async throws {
        if let peripheral, peripheral.state == .connected { return }
        guard let raw = UserDefaults.standard.string(forKey: "todocard.lastPeripheral"),
              let identifier = UUID(uuidString: raw),
              let target = central.retrievePeripherals(withIdentifiers: [identifier]).first else {
            throw TransferError.bluetooth("请先在应用中手动连接一次土豆片，再使用小组件")
        }
        try await connect(target)
    }

    func send(_ image:UIImage) async throws {
        guard !isSending,let peripheral,peripheral.state == .connected,let control,let dataPoint else{throw TransferError.bluetooth("请先连接土豆片")}
        guard dataPoint.properties.contains(.write) || dataPoint.properties.contains(.writeWithoutResponse) else { throw TransferError.bluetooth("卡片数据特征不可写") }
        isSending=true;progress=0;finalAck=false;latestAck = -1
        defer{isSending=false}
        do {
            let encoded=try TodooPayload.encodeRGBA(CardRenderer.rgba(image), settings: .init(speckleSnap: speckleSnap))
            let body=try TodooPayload.protocolPayload(encoded)
            state="正在查询分块大小…"
            let blockSize=try await requestBlockSize(peripheral:peripheral,control:control)
            guard blockSize>0,blockSize<=512 else{throw TransferError.bluetooth("卡片返回的分块大小无效")}
            var padded=body
            if padded.count%blockSize != 0 {padded += [UInt8](repeating:0,count:blockSize-padded.count%blockSize)}
            guard padded.count<=0xff_ffff else{throw TransferError.bluetooth("卡片数据超过协议长度")}
            state="正在准备 \(padded.count) 字节…"
            try await writeControl(Data([0x02,UInt8(padded.count&0xff),UInt8((padded.count>>8)&0xff),UInt8((padded.count>>16)&0xff)]))
            try await Task.sleep(for:.milliseconds(200))
            try await writeControl(Data([0x03]))
            let total=padded.count/blockSize
            state="正在推送 0/\(total)"
            for index in 0..<total {
                guard peripheral.state == .connected else{throw TransferError.bluetooth("推送时卡片已断开")}
                while index-latestAck>20 && !finalAck { try await waitForAck() }
                var packet=[UInt8](repeating:0,count:4+blockSize)
                packet[0]=UInt8(index&0xff);packet[1]=UInt8((index>>8)&0xff)
                packet[2]=UInt8((index>>16)&0xff);packet[3]=UInt8((index>>24)&0xff)
                packet.replaceSubrange(4..<packet.count,with:padded[(index*blockSize)..<((index+1)*blockSize)])
                if dataPoint.properties.contains(.write) {
                    try await writeValue(Data(packet),characteristic:dataPoint,peripheral:peripheral)
                } else {
                    while !peripheral.canSendWriteWithoutResponse {try await Task.sleep(for:.milliseconds(10))}
                    peripheral.writeValue(Data(packet),for:dataPoint,type:.withoutResponse)
                }
                if index%8==0 {progress=Double(index+1)/Double(total);state="正在推送 \(index+1)/\(total)"}
            }
            progress=1;state="等待墨水屏刷新确认…"
            let deadline = Date.now.addingTimeInterval(20)
            while !finalAck && Date.now < deadline { try await waitForAck(timeout: max(1, Int(deadline.timeIntervalSinceNow))) }
            guard finalAck else { throw TransferError.bluetooth("数据已写入，但未收到墨水屏刷新确认") }
            state=finalAck ? "推送成功，墨水屏已确认刷新":"数据已写入，未收到最终刷新确认"
        } catch {
            state="推送失败：\(error.localizedDescription)"
            throw error
        }
    }

    func disconnect(){
        if let peripheral {central.cancelPeripheralConnection(peripheral)}
        peripheral=nil;control=nil;dataPoint=nil;connectedName="";state="已断开"
    }
    private func requestBlockSize(peripheral:CBPeripheral,control:CBCharacteristic) async throws->Int {
        try await withCheckedThrowingContinuation{(c:CheckedContinuation<Int,Error>) in
            blockWaiter=c
            let type: CBCharacteristicWriteType = control.properties.contains(.write) ? .withResponse : .withoutResponse
            guard control.properties.contains(.write) || control.properties.contains(.writeWithoutResponse) else {
                blockWaiter=nil
                c.resume(throwing:TransferError.bluetooth("卡片控制特征不可写"))
                return
            }
            peripheral.writeValue(Data([0x01]),for:control,type:type)
            Task {try? await Task.sleep(for:.seconds(8));if let waiter=self.blockWaiter{self.blockWaiter=nil;waiter.resume(throwing:TransferError.bluetooth("未收到分块大小回执"))}}
        }
    }
    private func writeControl(_ data:Data) async throws {
        guard let peripheral,let control else{throw TransferError.bluetooth("控制连接不可用")}
        if control.properties.contains(.write){try await writeValue(data,characteristic:control,peripheral:peripheral)}
        else if control.properties.contains(.writeWithoutResponse){peripheral.writeValue(data,for:control,type:.withoutResponse);try await Task.sleep(for:.milliseconds(30))}
        else{throw TransferError.bluetooth("卡片控制特征不可写")}
    }
    private func writeValue(_ data:Data,characteristic:CBCharacteristic,peripheral:CBPeripheral) async throws {
        try await withCheckedThrowingContinuation{(c:CheckedContinuation<Void,Error>) in
            writeWaiter=c;peripheral.writeValue(data,for:characteristic,type:.withResponse)
            Task {try? await Task.sleep(for:.seconds(15));if let waiter=self.writeWaiter{self.writeWaiter=nil;waiter.resume(throwing:TransferError.bluetooth("蓝牙写入超时"))}}
        }
    }
    private func waitForConnection() async throws {
        try await withCheckedThrowingContinuation{(c:CheckedContinuation<Void,Error>) in
            connectionWaiter=c;Task {try? await Task.sleep(for:.seconds(20));if let waiter=self.connectionWaiter{self.connectionWaiter=nil;waiter.resume(throwing:TransferError.bluetooth("连接卡片超时"))}}
        }
    }
    private func waitForReady(_ message:String) async throws {
        try await withCheckedThrowingContinuation{(c:CheckedContinuation<Void,Error>) in
            readyWaiter=c;Task {try? await Task.sleep(for:.seconds(18));if let waiter=self.readyWaiter{self.readyWaiter=nil;waiter.resume(throwing:TransferError.bluetooth(message))}}
        }
    }
    private func waitForNotifications() async throws {
        try await withCheckedThrowingContinuation{(c:CheckedContinuation<Void,Error>) in
            notificationWaiter=c;Task {try? await Task.sleep(for:.seconds(18));if let waiter=self.notificationWaiter{self.notificationWaiter=nil;waiter.resume(throwing:TransferError.bluetooth("通知订阅超时"))}}
        }
    }
    private func waitForAck(timeout:Int=10) async throws {
        try await withCheckedThrowingContinuation{(c:CheckedContinuation<Void,Error>) in
            ackWaiter=c;Task {try? await Task.sleep(for:.seconds(timeout));if let waiter=self.ackWaiter{self.ackWaiter=nil;waiter.resume(throwing:TransferError.bluetooth("卡片回执超时"))}}
        }
    }
    private func resumeReady(_ error:Error?=nil){if let waiter=readyWaiter{readyWaiter=nil;if let error{waiter.resume(throwing:error)}else{waiter.resume()}}}
}

extension CardBluetooth:CBCentralManagerDelegate,CBPeripheralDelegate {
    func centralManagerDidUpdateState(_ central:CBCentralManager){if central.state != .poweredOn{state="请打开系统蓝牙"}}
    func centralManager(_ central:CBCentralManager,didDiscover peripheral:CBPeripheral,advertisementData:[String:Any],rssi RSSI:NSNumber){
        guard peripherals.allSatisfy({$0.identifier != peripheral.identifier}) else{return}
        let services=advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []
        let advertisedName = ((advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name ?? "").uppercased()
        if services.contains(where:{serviceIds.contains($0)}) || advertisedName.contains("TODOO") || advertisedName.hasPrefix("FFFF") {
            peripherals.append(peripheral);peripherals.sort{($0.name ?? "土豆片")<($1.name ?? "土豆片")}
        }
    }
    func centralManager(_ central:CBCentralManager,didConnect peripheral:CBPeripheral){resumeConnection()}
    func centralManager(_ central:CBCentralManager,didFailToConnect peripheral:CBPeripheral,error:Error?){resumeConnection(error ?? TransferError.bluetooth("连接失败"))}
    func centralManager(_ central:CBCentralManager,didDisconnectPeripheral peripheral:CBPeripheral,error:Error?){
        guard peripheral===self.peripheral else{return}
        let failure = error ?? TransferError.bluetooth("土豆片已断开连接")
        resumeConnection(failure);resumeReady(failure)
        if let waiter=notificationWaiter{notificationWaiter=nil;waiter.resume(throwing:failure)}
        if let waiter=writeWaiter{writeWaiter=nil;waiter.resume(throwing:failure)}
        if let waiter=blockWaiter{blockWaiter=nil;waiter.resume(throwing:failure)}
        if let waiter=ackWaiter{ackWaiter=nil;waiter.resume(throwing:failure)}
        state="连接已断开";connectedName="";self.peripheral=nil
    }
    func peripheral(_ peripheral:CBPeripheral,didDiscoverServices error:Error?){resumeReady(error)}
    func peripheral(_ peripheral:CBPeripheral,didDiscoverCharacteristicsFor service:CBService,error:Error?){
        guard error==nil else{resumeReady(error);return}
        if service.uuid==primary || service.uuid==fallback {
            control=service.characteristics?.first{controlIds.contains($0.uuid)}
            dataPoint=service.characteristics?.first{dataIds.contains($0.uuid)}
        }
        resumeReady()
    }
    func peripheral(_ peripheral:CBPeripheral,didUpdateNotificationStateFor characteristic:CBCharacteristic,error:Error?){
        if let waiter=notificationWaiter{notificationWaiter=nil;if let error{waiter.resume(throwing:error)}else{waiter.resume()}}
    }
    func peripheral(_ peripheral:CBPeripheral,didWriteValueFor characteristic:CBCharacteristic,error:Error?){
        if characteristic.uuid==controlIds.first || characteristic.uuid==controlIds.last, let error, let waiter=blockWaiter {
            blockWaiter=nil;waiter.resume(throwing:error);return
        }
        if let waiter=writeWaiter{writeWaiter=nil;if let error{waiter.resume(throwing:error)}else{waiter.resume()}}
    }
    func peripheral(_ peripheral:CBPeripheral,didUpdateValueFor characteristic:CBCharacteristic,error:Error?){
        if characteristic.uuid==batteryLevel {resumeReady(error);return}
        guard controlIds.contains(characteristic.uuid),let bytes=characteristic.value.map(Array.init),!bytes.isEmpty else{return}
        if bytes[0]==0x01 {
            if let waiter=blockWaiter{blockWaiter=nil
                if bytes.count>=3 && bytes[2]==0 && bytes[1]>4 {waiter.resume(returning:Int(bytes[1])-4)}
                else{waiter.resume(throwing:TransferError.bluetooth("卡片拒绝分块查询"))}
            }
        } else if bytes[0]==0x05 && bytes.count>=2 {
            if bytes[1]==0x08 {finalAck=true;let waiter=ackWaiter;ackWaiter=nil;waiter?.resume()}
            else if bytes[1]==0 && bytes.count>=6 {
                latestAck=max(latestAck,Int(bytes[2])|(Int(bytes[3])<<8)|(Int(bytes[4])<<16)|(Int(bytes[5])<<24))
                let waiter=ackWaiter;ackWaiter=nil;waiter?.resume()
            }
        }
    }
}

private extension CardBluetooth {
    func resumeConnection(_ error:Error?=nil){if let waiter=connectionWaiter{connectionWaiter=nil;if let error{waiter.resume(throwing:error)}else{waiter.resume()}}}
}
