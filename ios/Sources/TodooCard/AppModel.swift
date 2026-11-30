import Foundation
import SwiftUI
import UIKit
import UserNotifications
import TodooCardCore
import WidgetKit

enum CardKind: String, CaseIterable, Codable, Identifiable {
    case summary = "每日总结", quote = "每日一句", poem = "每日诗词", weather = "天气看板"
    case history = "历史上的今天", holiday = "假日倒数", music = "音乐封面", movie = "电影海报", series = "电视剧海报", manga = "动漫封面"
    case english = "英语短语", todo = "待办清单", photo = "照片", custom = "自定义卡片"
    var id: String { rawValue }
    var symbol: String {
        switch self {
        case .summary: "sun.max"
        case .quote: "quote.opening"
        case .poem: "text.book.closed"
        case .weather: "cloud.sun"
        case .history: "clock.arrow.circlepath"
        case .holiday: "calendar"
        case .music: "music.note"
        case .movie: "film"
        case .series: "tv"
        case .manga: "sparkles.tv"
        case .english: "character.book.closed"
        case .todo: "checklist"
        case .photo: "photo"
        case .custom: "rectangle.3.group"
        }
    }
}

struct CardRecord: Identifiable, Codable, Equatable {
    var id: UUID = UUID()
    var kind: CardKind
    var title: String
    var subtitle: String = ""
    var body: String = ""
    var attribution: String = ""
    var imagePath: String?
    var providerID: String?
    var updatedAt: Date = .now
    var isCloud: Bool = false

    static func starter(_ kind: CardKind) -> CardRecord {
        switch kind {
        case .summary: CardRecord(kind: kind, title: "把今天过好，就是对明天最好的准备。", subtitle: Date.now.formatted(date: .complete, time: .omitted))
        case .quote: CardRecord(kind: kind, title: "把今天过好，就是对明天最好的准备。", attribution: "汪曾祺")
        case .poem: CardRecord(kind: kind, title: "春晓", subtitle: "唐 · 孟浩然", body: "春眠不觉晓，\n处处闻啼鸟。\n夜来风雨声，\n花落知多少。")
        case .weather: CardRecord(kind: kind, title: "天气看板", subtitle: "联网刷新后显示你所在城市的天气")
        case .history: CardRecord(kind: kind, title: "历史上的今天", subtitle: "联网刷新今日历史事件")
        case .holiday: CardRecord(kind: kind, title: "假日倒数", subtitle: "中国节假日")
        case .music: CardRecord(kind: kind, title: "音乐封面", subtitle: "搜索歌曲并获取封面")
        case .movie, .series, .manga: CardRecord(kind: kind, title: kind.rawValue, subtitle: "搜索中文影视、电视剧或动漫")
        case .english: CardRecord(kind: kind, title: "英语短语", subtitle: "联网刷新短语、释义与例句")
        case .todo: CardRecord(kind: kind, title: "今天的计划", body: "整理桌面\n读书 20 分钟\n给家人打电话")
        case .photo: CardRecord(kind: kind, title: "照片")
        case .custom: CardRecord(kind: kind, title: "自定义卡片", body: "编辑你的卡片内容")
        }
    }
}

struct PushEntry: Identifiable, Codable {
    var id: UUID = UUID()
    var date: Date = .now
    var title: String
    var kind: CardKind
    var success: Bool
    var message: String
    var snapshot: CardRecord
}

struct PushPlan: Identifiable, Codable {
    var id: UUID = UUID()
    var time: Date = .now
    var kinds: [CardKind] = [.quote]
    var enabled = true
    var random = true
    var weekdays = Set<Int>(1...7)
    var lastRunKey: String = ""
}

@MainActor
final class AppModel: ObservableObject {
    @Published var cards: [CardRecord] = [] { didSet { persist(); syncWidgetCards() } }
    @Published var selectedID: UUID? { didSet { UserDefaults.standard.set(selectedID?.uuidString, forKey: "ios.selectedCard") } }
    @Published var history: [PushEntry] = [] { didSet { persist() } }
    @Published var plans: [PushPlan] = [] { didSet { persist(); updatePlanReminders() } }
    @Published var preferredProviders: [String: String] = [:] { didSet { persist() } }
    @Published var widgetKinds: Set<CardKind> = [.quote, .poem, .weather, .photo, .movie] { didSet { persist(); syncWidgetCards() } }
    @Published var defaultKind: CardKind = .quote { didSet { persist() } }
    @Published var loading = false
    @Published var message = "就绪"
    @Published var searchQuery = ""
    @Published var brightness = 0.0
    @Published var contrast = 1.0
    @Published var saturation = 1.0
    @Published var speckleSnap = 0.35
    @Published var photoZoom = 1.0
    @Published var photoPanX = 0.0
    @Published var photoPanY = 0.0

    private let fileURL: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("todocard-ios.json")
    }()
    var selected: CardRecord? { cards.first(where: { $0.id == selectedID }) }
    var filteredCards: [CardRecord] {
        guard !searchQuery.isEmpty else { return cards }
        return cards.filter { $0.title.localizedCaseInsensitiveContains(searchQuery) || $0.kind.rawValue.localizedCaseInsensitiveContains(searchQuery) }
    }

    init() {
        if let data = try? Data(contentsOf: fileURL), let saved = try? JSONDecoder().decode(Persisted.self, from: data) {
            cards = saved.cards
            history = saved.history
            plans = saved.plans
            preferredProviders = saved.providers
            widgetKinds = saved.widgetKinds
            defaultKind = saved.defaultKind
            brightness = saved.brightness; contrast = saved.contrast; saturation = saved.saturation; speckleSnap = saved.speckleSnap
            photoZoom = saved.photoZoom; photoPanX = saved.photoPanX; photoPanY = saved.photoPanY
        }
        if cards.isEmpty { cards = [.starter(.summary), .starter(.quote), .starter(.poem), .starter(.weather), .starter(.history), .starter(.holiday), .starter(.music), .starter(.movie), .starter(.english), .starter(.todo), .starter(.photo)] }
        let storedID = UserDefaults.standard.string(forKey: "ios.selectedCard").flatMap(UUID.init(uuidString:))
        selectedID = storedID.flatMap { id in cards.contains(where: { $0.id == id }) ? id : nil } ?? cards.first(where: { $0.kind == defaultKind })?.id ?? cards.first?.id
        syncWidgetCards()
    }

    func addCard(_ kind: CardKind) {
        let card = CardRecord.starter(kind); cards.append(card); selectedID = card.id; message = "已添加\(kind.rawValue)"
    }
    func updateSelected(_ transform: (inout CardRecord) -> Void) {
        guard let index = cards.firstIndex(where: { $0.id == selectedID }) else { return }
        transform(&cards[index]); cards[index].updatedAt = .now
    }
    func removeCard(_ card: CardRecord) {
        cards.removeAll { $0.id == card.id }
        if selectedID == card.id { selectedID = cards.first?.id }
    }
    func importPhoto(_ data: Data) throws {
        let name = "photo-\(UUID().uuidString).jpg", url = fileURL.deletingLastPathComponent().appendingPathComponent(name)
        guard let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.94) else { throw TransferError.invalidImage }
        try jpeg.write(to: url, options: .atomic)
        updateSelected { $0.kind = .photo; $0.imagePath = name; $0.title = "照片" }
    }
    func importSharedPhotoIfAvailable() {
        let suite = "group.com.shidaifufen.todocard"
        guard let defaults = UserDefaults(suiteName: suite),
              let filename = defaults.string(forKey: "todocard.sharedPhoto"),
              let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: suite) else { return }
        let url = container.appendingPathComponent(filename)
        guard let data = try? Data(contentsOf: url) else { return }
        var card = cards.first(where: { $0.kind == .photo }) ?? .starter(.photo)
        if !cards.contains(where: { $0.kind == .photo }) { cards.append(card) }
        selectedID = card.id
        do {
            try importPhoto(data)
            defaults.removeObject(forKey: "todocard.sharedPhoto")
            try? FileManager.default.removeItem(at: url)
            message = "分享图片已导入；请确认卡面后推送"
        } catch { message = "分享图片导入失败：\(error.localizedDescription)" }
    }
    func image(for card: CardRecord) -> UIImage? {
        guard let name = card.imagePath else { return nil }
        return UIImage(contentsOfFile: fileURL.deletingLastPathComponent().appendingPathComponent(name).path)
    }
    func addOnlineCard(_ source: CardRecord) async {
        var card = source; card.id = UUID()
        if let address = card.imagePath, let url = URL(string: address), url.scheme == "https" {
            do {
                var request = URLRequest(url: url); request.timeoutInterval = 12
                let (data, response) = try await URLSession.shared.data(for: request)
                guard (response as? HTTPURLResponse)?.statusCode == 200, data.count < 8 * 1024 * 1024,
                      let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.92) else { throw TransferError.invalidImage }
                let name = "art-\(UUID().uuidString).jpg"
                try jpeg.write(to: fileURL.deletingLastPathComponent().appendingPathComponent(name), options: .atomic)
                card.imagePath = name
            } catch { message = "封面下载失败：\(error.localizedDescription)"; return }
        }
        if card.kind == .music {
            card.body = (try? await ContentClient.shared.lyrics(for: card)) ?? ""
        }
        cards.append(card); selectedID = card.id; message = "已添加\(card.kind.rawValue)"
    }
    func savePush(_ entry: PushEntry) { history.append(entry); history = Array(history.suffix(300)) }
    func refreshSelected() async {
        guard let card = selected else { return }
        guard [.quote, .poem, .weather, .history, .english, .music, .movie, .series, .manga, .holiday].contains(card.kind) else { message = "此卡片无需联网刷新"; return }
        loading = true; message = "正在获取\(card.kind.rawValue)…"
        defer { loading = false }
        do {
            let result = try await ContentClient.shared.refresh(card, preferred: preferredProviders[providerKey(card.kind)] ?? "auto")
            updateSelected { $0 = result }
            message = "已更新 · \(result.attribution.isEmpty ? result.subtitle : result.attribution)"
        } catch { message = "获取失败，保留当前内容：\(error.localizedDescription)" }
    }
    func providerKey(_ kind: CardKind) -> String {
        switch kind { case .quote: "quote"; case .poem: "poem"; case .weather: "weather"; case .history: "history"; case .music: "music"; case .movie: "movie"; case .series: "series"; case .manga: "manga"; case .english: "english"; case .holiday: "holiday"; default: kind.rawValue }
    }
    func importCloudCard(from input: String) async {
        loading = true; defer { loading = false }
        do {
            let url = try CloudBoardURL.resolve(input)
            var request = URLRequest(url: url); request.timeoutInterval = 15
            let (data, _) = try await URLSession.shared.data(for: request)
            let source: CardRecord
            if let decoded = try? JSONDecoder().decode(CardRecord.self, from: data) { source = decoded }
            else {
                let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
                let title = object["name"] as? String ?? object["title"] as? String ?? object["label"] as? String ?? "云端看板"
                let subtitle = object["description"] as? String ?? object["subtitle"] as? String ?? ""
                let text = Self.collectText(object).prefix(16).joined(separator: "\n")
                source = CardRecord(kind: .custom, title: title, subtitle: subtitle, body: text.isEmpty ? "已导入布局配置，可在编辑区补充卡片内容。" : text)
            }
            var imported = source; imported.id = UUID(); imported.isCloud = true
            cards.append(imported); selectedID = imported.id; message = "已导入云端看板"
        } catch { message = "导入失败：\(error.localizedDescription)" }
    }
    private static func collectText(_ value: Any, into output: inout [String], depth: Int = 0) {
        guard depth < 8, output.count < 32 else { return }
        if let string = value as? String {
            if string.count > 1, string.count < 300, !string.hasPrefix("#"), !string.hasPrefix("http") { output.append(string) }
        } else if let dictionary = value as? [String: Any] {
            for key in ["text", "title", "label", "value", "content", "name"] {
                if let item = dictionary[key] { collectText(item, into: &output, depth: depth + 1) }
            }
            for (key, item) in dictionary where !["text", "title", "label", "value", "content", "name"].contains(key) {
                collectText(item, into: &output, depth: depth + 1)
            }
        } else if let array = value as? [Any] {
            for item in array { collectText(item, into: &output, depth: depth + 1) }
        }
    }
    private static func collectText(_ value: Any) -> [String] {
        var output: [String] = []
        collectText(value, into: &output)
        return output.reduce(into: []) { if !$0.contains($1) { $0.append($1) } }
    }
    func pushSelected(using bluetooth: CardBluetooth) async {
        guard let card = selected else { return }
        if card.kind == .photo && image(for: card) == nil { message = "请先选择照片"; return }
        let image = CardRenderer.render(card, photo: image(for: card), adjustments: adjustments)
        bluetooth.speckleSnap = Float(speckleSnap)
        do {
            if bluetooth.connectedName.isEmpty { throw TransferError.bluetooth("请先连接土豆片设备") }
            try await bluetooth.send(image)
            savePush(PushEntry(title: card.title, kind: card.kind, success: true, message: "墨水屏已确认刷新", snapshot: card))
            message = "推送成功"
        } catch {
            savePush(PushEntry(title: card.title, kind: card.kind, success: false, message: error.localizedDescription, snapshot: card))
            message = "推送失败：\(error.localizedDescription)"
        }
    }
    var adjustments: ImageAdjustments { ImageAdjustments(brightness: brightness, contrast: contrast, saturation: saturation, speckleSnap: speckleSnap, zoom: photoZoom, panX: photoPanX, panY: photoPanY) }
    func retry(_ entry: PushEntry, bluetooth: CardBluetooth) async {
        selectedID = cards.first(where: { $0.id == entry.snapshot.id })?.id
        if selectedID == nil { var copy = entry.snapshot; copy.id = UUID(); cards.append(copy); selectedID = copy.id }
        await pushSelected(using: bluetooth)
    }
    func shuffleAndPush(using bluetooth: CardBluetooth) async {
        let candidates = cards.filter { widgetKinds.contains($0.kind) }
        guard let card = candidates.randomElement() else { message = "先在设置中选择随机看板"; return }
        selectedID = card.id
        if [.quote, .poem, .weather, .history, .holiday, .english, .music, .movie, .series, .manga].contains(card.kind) {
            await refreshSelected()
            if message.hasPrefix("获取失败") {
                savePush(PushEntry(title: card.title, kind: card.kind, success: false, message: "小组件随机抽取时获取内容失败：\(message)", snapshot: selected ?? card))
                return
            }
        }
        do { try await bluetooth.connectLastDevice(); await pushSelected(using: bluetooth) }
        catch {
            let current = selected ?? card
            let detail = "小组件已抽中「\(current.title)」，连接失败：\(error.localizedDescription)"
            savePush(PushEntry(title: current.title, kind: current.kind, success: false, message: detail, snapshot: current))
            message = detail
        }
    }
    private func syncWidgetCards() {
        guard let defaults = UserDefaults(suiteName: "group.com.shidaifufen.todocard") else { return }
        let rows = cards.filter { widgetKinds.contains($0.kind) }.map { ["title": $0.title.isEmpty ? $0.kind.rawValue : $0.title, "kind": $0.kind.rawValue] }
        defaults.set(try? JSONSerialization.data(withJSONObject: rows), forKey: "todocard.widgetCards")
        WidgetCenter.shared.reloadAllTimelines()
    }
    func checkDuePlans(bluetooth: CardBluetooth) async {
        let calendar = Calendar.current, now = Date()
        for index in plans.indices where plans[index].enabled {
            let plan = plans[index], weekday = ((calendar.component(.weekday, from: now) + 5) % 7) + 1
            guard plan.weekdays.contains(weekday),
                  let due = calendar.date(bySettingHour: calendar.component(.hour, from: plan.time), minute: calendar.component(.minute, from: plan.time), second: 0, of: now),
                  now >= due else { continue }
            let key = ISO8601DateFormatter().string(from: calendar.startOfDay(for: now)) + "-" + String(calendar.component(.hour, from: plan.time)) + ":" + String(calendar.component(.minute, from: plan.time))
            guard plans[index].lastRunKey != key else { continue }
            plans[index].lastRunKey = key
            guard UIApplication.shared.applicationState == .active else { message = "计划已到时间；请打开应用完成蓝牙推送"; continue }
            guard now.timeIntervalSince(due) <= 15 * 60 else {
                savePush(PushEntry(title: "计划错过 · " + plan.kinds.map(\.rawValue).joined(separator: "、"), kind: plan.kinds.first ?? .quote, success: false, message: "应用未在计划时间附近运行，iOS 未能后台传输；打开应用后可手动补发。", snapshot: cards.first ?? .starter(.quote)))
                message = "有计划错过了，已记录到发送历史"
                continue
            }
            let choices = cards.filter { plan.kinds.contains($0.kind) }
            guard !choices.isEmpty else { message = "计划中的卡片已不存在"; continue }
            let ordered = plan.random ? choices.shuffled() : Array(choices.prefix(1))
            var prepared = false
            for card in ordered {
                selectedID = card.id
                if [.quote, .poem, .weather, .history, .holiday, .english, .music, .movie, .series, .manga].contains(card.kind) {
                    await refreshSelected()
                    if message.hasPrefix("获取失败") {
                        let latest = selected ?? card
                        savePush(PushEntry(title: latest.title, kind: latest.kind, success: false, message: "定时获取在线内容失败：\(message)", snapshot: latest))
                        if plan.random { continue }
                        break
                    }
                }
                prepared = true
                break
            }
            guard prepared else { continue }
            await pushSelected(using: bluetooth)
        }
    }
    func addPlan() { plans.append(PushPlan(time: Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: .now) ?? .now)) }
    private func updatePlanReminders() {
        let center = UNUserNotificationCenter.current()
        let planSnapshot = plans
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            guard granted else { return }
            center.getPendingNotificationRequests { requests in
                center.removePendingNotificationRequests(withIdentifiers: requests.map(\.identifier).filter { $0.hasPrefix("plan-") })
                for plan in planSnapshot where plan.enabled {
                    let hour = Calendar.current.component(.hour, from: plan.time)
                    let minute = Calendar.current.component(.minute, from: plan.time)
                    for weekday in plan.weekdays {
                        var date = DateComponents(); date.weekday = weekday == 7 ? 1 : weekday + 1; date.hour = hour; date.minute = minute
                        let content = UNMutableNotificationContent()
                        content.title = "土豆片定时推送"
                        content.body = "计划时间到了。打开应用并保持前台，完成墨水屏蓝牙推送。"
                        let trigger = UNCalendarNotificationTrigger(dateMatching: date, repeats: true)
                        center.add(UNNotificationRequest(identifier: "plan-\(plan.id.uuidString)-\(weekday)", content: content, trigger: trigger))
                    }
                }
            }
        }
    }
    weak var bluetoothReference: CardBluetooth?
    private func persist() {
        let value = Persisted(cards: cards, history: history, plans: plans, providers: preferredProviders, widgetKinds: widgetKinds, defaultKind: defaultKind, brightness: brightness, contrast: contrast, saturation: saturation, speckleSnap: speckleSnap, photoZoom: photoZoom, photoPanX: photoPanX, photoPanY: photoPanY)
        if let data = try? JSONEncoder().encode(value) { try? data.write(to: fileURL, options: .atomic) }
    }
}

private struct Persisted: Codable {
    var cards: [CardRecord]; var history: [PushEntry]; var plans: [PushPlan]; var providers: [String: String]; var widgetKinds: Set<CardKind>
    var defaultKind: CardKind; var brightness: Double; var contrast: Double; var saturation: Double; var speckleSnap: Double
    var photoZoom: Double = 1; var photoPanX: Double = 0; var photoPanY: Double = 0
}

enum CloudBoardURL {
    static func resolve(_ input: String) throws -> URL {
        let raw = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard var components = URLComponents(string: raw), components.scheme == "https", let host = components.host else { throw TransferError.invalidPayload }
        if host == "github.com", components.path.split(separator: "/").count >= 5 {
            let parts = components.path.split(separator: "/")
            guard parts[2] == "blob" else { throw TransferError.invalidPayload }
            components.host = "raw.githubusercontent.com"
            components.path = "/\(parts[0])/\(parts[1])/\(parts[3...].joined(separator: "/"))"
        }
        guard let url = components.url, ["raw.githubusercontent.com", "github.com"].contains(url.host ?? "") else { throw TransferError.invalidPayload }
        return url
    }
}
