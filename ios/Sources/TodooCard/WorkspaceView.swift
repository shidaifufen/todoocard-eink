import PhotosUI
import SwiftUI
import TodooCardCore

private enum AppTab: String, CaseIterable {
    case home = "工作台", library = "看板", plans = "计划", history = "历史", settings = "设置"
    var symbol: String { switch self { case .home: "rectangle.on.rectangle"; case .library: "square.grid.2x2"; case .plans: "calendar"; case .history: "clock"; case .settings: "gearshape" } }
}
private struct ProviderOption: Identifiable {
    var id: String
    var title: String
}

struct WorkspaceView: View {
    @EnvironmentObject private var bluetooth: CardBluetooth
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var tab: AppTab = .home
    @AppStorage("todocard.ios.theme") private var theme = "system"
    @State private var selectedPhoto: PhotosPickerItem?
    @State private var cloudURL = ""
    @State private var mediaQuery = ""
    @State private var mediaResults: [CardRecord] = []
    @State private var showMediaSearch = false
    @State private var showLyricsPicker = false
    @State private var showDevices = false
    @State private var editMode: EditMode = .inactive

    var body: some View {
        TabView(selection: $tab) {
            home.tag(AppTab.home).tabItem { Label(AppTab.home.rawValue, systemImage: AppTab.home.symbol) }
            library.tag(AppTab.library).tabItem { Label(AppTab.library.rawValue, systemImage: AppTab.library.symbol) }
            plans.tag(AppTab.plans).tabItem { Label(AppTab.plans.rawValue, systemImage: AppTab.plans.symbol) }
            history.tag(AppTab.history).tabItem { Label(AppTab.history.rawValue, systemImage: AppTab.history.symbol) }
            settings.tag(AppTab.settings).tabItem { Label(AppTab.settings.rawValue, systemImage: AppTab.settings.symbol) }
        }
        .tint(.primary)
        .preferredColorScheme(theme == "light" ? .light : theme == "dark" ? .dark : nil)
        .sheet(item: $model.layoutPreview) { card in
            NavigationStack {
                ScrollView { preview(card).padding() }
                    .navigationTitle(card.title)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("取消") { model.layoutPreview = nil }
                        }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("使用此版本") { model.applyLayoutPreview(card) }
                        }
                    }
            }
        }
        .sheet(isPresented: $showDevices) { devicePicker }
        .sheet(isPresented: $showMediaSearch) { mediaSearch }
        .sheet(isPresented: $showLyricsPicker) { lyricsPicker }
        .onAppear { model.importSharedPhotoIfAvailable(); Task { await model.loadLayoutCatalog() } }
        .onChange(of: scenePhase) { phase in if phase == .active { model.importSharedPhotoIfAvailable() } }
        .onOpenURL { url in
            if url.scheme == "todocard", url.host == "shuffle" {
                Task { await model.shuffleAndPush(using: bluetooth) }
            }
        }
    }

    private var home: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    HStack {
                        VStack(alignment: .leading, spacing: 4) { Text("土豆片").font(.largeTitle.bold()); Text("把喜欢的内容，送上墨水屏").font(.subheadline).foregroundStyle(.secondary) }
                        Spacer()
                        Menu {
                            ForEach(CardKind.allCases) { kind in Button { model.addCard(kind) } label: { Label(kind.rawValue, systemImage: kind.symbol) } }
                        } label: { Image(systemName: "plus.circle.fill").font(.system(size: 27)).foregroundStyle(.primary) }
                    }
                    cardPicker
                    if let card = model.selected {
                        preview(card)
                        HStack(spacing: 10) {
                            Button { tab = .library } label: { Label("编辑", systemImage: "slider.horizontal.3").frame(maxWidth: .infinity).padding(13).background(.thinMaterial, in: RoundedRectangle(cornerRadius: 14)) }
                            if [.quote, .poem, .weather, .history, .english, .holiday].contains(card.kind) || !card.feeds.isEmpty {
                                Button { Task { await model.refreshSelected() } } label: { Label(model.loading ? "获取中" : "刷新", systemImage: "arrow.clockwise").frame(maxWidth: .infinity).padding(13).background(.thinMaterial, in: RoundedRectangle(cornerRadius: 14)) }.disabled(model.loading)
                            } else if [.music, .movie, .series, .manga].contains(card.kind) {
                                Button { mediaQuery = card.title; showMediaSearch = true } label: { Label("搜索", systemImage: "magnifyingglass").frame(maxWidth: .infinity).padding(13).background(.thinMaterial, in: RoundedRectangle(cornerRadius: 14)) }
                            }
                        }.buttonStyle(.plain)
                        if card.kind == .photo {
                            PhotosPicker(selection: $selectedPhoto, matching: .images) {
                                Label(card.imagePath == nil ? "选择照片" : "更换照片", systemImage: "photo.on.rectangle.angled")
                                    .frame(maxWidth: .infinity).padding(13).background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 14))
                            }.onChange(of: selectedPhoto) { item in
                                Task { if let data = try? await item?.loadTransferable(type: Data.self) { do { try model.importPhoto(data) } catch { model.message = error.localizedDescription } } }
                            }
                        }
                        deviceCard
                        Button { Task { await model.pushSelected(using: bluetooth) } } label: {
                            HStack { Image(systemName: "dot.radiowaves.left.and.right"); Text(bluetooth.isSending ? "正在推送…" : "推送到土豆片") }
                                .font(.headline).frame(maxWidth: .infinity).padding(16).foregroundStyle(.white).background(.black, in: RoundedRectangle(cornerRadius: 16))
                        }.disabled(bluetooth.isSending || (card.kind == .photo && card.imagePath == nil))
                        Text(model.message).font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
                    } else { VStack(spacing: 8) { Image(systemName: "square.grid.2x2").font(.largeTitle); Text("还没有看板").font(.headline); Text("点右上角 + 添加第一张卡片").font(.caption).foregroundStyle(.secondary) }.frame(maxWidth: .infinity).padding(50) }
                }.padding(18)
            }
            .background(Color(.systemGroupedBackground))
            .toolbar(.hidden, for: .navigationBar)
        }
    }

    private var cardPicker: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 9) {
                ForEach(model.cards) { card in
                    Button { model.selectedID = card.id } label: {
                        HStack(spacing: 7) { Image(systemName: card.kind.symbol); Text(card.kind.rawValue).lineLimit(1) }
                            .font(.subheadline.weight(.medium)).padding(.horizontal, 13).padding(.vertical, 10)
                            .foregroundStyle(model.selectedID == card.id ? .white : .primary)
                            .background(model.selectedID == card.id ? .black : Color(.secondarySystemBackground), in: Capsule())
                    }.buttonStyle(.plain)
                }
            }
        }
    }

    private func preview(_ card: CardRecord) -> some View {
        let image = CardRenderer.render(card, photo: model.image(for: card), adjustments: model.adjustments)
        return VStack(alignment: .leading, spacing: 9) {
            HStack { Text("卡面预览").font(.headline); Spacer(); Text("528 × 792").font(.caption).foregroundStyle(.secondary) }
            Image(uiImage: image).resizable().aspectRatio(contentMode: .fit).clipShape(RoundedRectangle(cornerRadius: 17))
                .overlay(RoundedRectangle(cornerRadius: 17).stroke(Color.black.opacity(0.06), lineWidth: 1))
                .shadow(color: .black.opacity(0.08), radius: 15, y: 7)
        }
    }

    private var deviceCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack { Label(bluetooth.connectedName.isEmpty ? "土豆片设备" : bluetooth.connectedName, systemImage: "dot.radiowaves.left.and.right").font(.headline); Spacer(); Button("查找") { bluetooth.scan(); showDevices = true } }
            Text(bluetooth.state).font(.caption).foregroundStyle(.secondary)
            if bluetooth.isSending { ProgressView(value: bluetooth.progress).tint(.primary) }
        }.padding(15).background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private var library: some View {
        NavigationStack {
            List {
                Section("我的看板") {
                    ForEach(model.filteredCards) { card in
                        HStack {
                            Image(systemName: card.kind.symbol).frame(width: 25).foregroundStyle(.secondary)
                            VStack(alignment: .leading, spacing: 3) { Text(card.title.isEmpty ? card.kind.rawValue : card.title).font(.body.weight(.medium)); Text(card.kind.rawValue + (card.isCloud ? " · 云端" : "")).font(.caption).foregroundStyle(.secondary) }
                            Spacer()
                            if model.selectedID == card.id { Image(systemName: "checkmark.circle.fill") }
                        }.contentShape(Rectangle()).onTapGesture { model.selectedID = card.id }
                    }
                    .onMove { model.cards.move(fromOffsets: $0, toOffset: $1) }
                    .onDelete { offsets in offsets.map { model.filteredCards[$0] }.forEach(model.removeCard) }
                }
                if let card = model.selected {
                    Section("编辑 · \(card.kind.rawValue)") {
                        TextField("标题", text: binding(\.title))
                        if ![CardKind.summary, .quote, .poem, .photo].contains(card.kind) { TextField("副标题", text: binding(\.subtitle)) }
                        if ![CardKind.photo, .movie, .series, .manga].contains(card.kind) { TextEditor(text: binding(\.body)).frame(minHeight: 140) }
                        if card.kind == .music && !card.body.isEmpty { Button("从歌词中选一句") { showLyricsPicker = true } }
                        if [CardKind.quote, .poem].contains(card.kind) { TextField("署名 / 作者", text: binding(\.attribution)) }
                        if !card.fieldValues.isEmpty {
                            ForEach(card.fieldValues.keys.sorted(), id: \.self) { key in
                                TextField(card.fieldLabels[key] ?? key, text: fieldBinding(key))
                            }
                        }
                        if [.music, .movie, .series, .manga].contains(card.kind) { Button("搜索\(card.kind.rawValue)") { mediaQuery = card.title; showMediaSearch = true } }
                    }
                    if card.kind == .photo || [.music, .movie, .series, .manga].contains(card.kind) {
                        Section("图片调整") {
                            adjustmentSlider("提亮暗部", value: $model.brightness, range: -0.4...0.5)
                            adjustmentSlider("对比度", value: $model.contrast, range: 0.5...1.8)
                            adjustmentSlider("饱和度", value: $model.saturation, range: 0...1.6)
                            adjustmentSlider("杂色吸附", value: $model.speckleSnap, range: 0...1)
                            adjustmentSlider("照片缩放", value: $model.photoZoom, range: 1...2.5)
                            adjustmentSlider("水平移动", value: $model.photoPanX, range: -0.5...0.5)
                            adjustmentSlider("垂直移动", value: $model.photoPanY, range: -0.5...0.5)
                            Button("恢复默认") { resetImageAdjustments() }
                        }
                    }
                    Section("官方看板目录") {
                        if model.layoutCategories.isEmpty {
                            Text(model.layoutCatalogMessage.isEmpty ? "正在读取版本目录…" : model.layoutCatalogMessage)
                                .font(.caption).foregroundStyle(.secondary)
                        } else {
                            Picker("卡片类型", selection: Binding(get: { model.layoutCategoryID }, set: model.chooseLayoutCategory)) {
                                ForEach(model.layoutCategories) { category in Text(category.title).tag(category.id) }
                            }
                            Picker("样式分支", selection: Binding(get: { model.layoutBranchID }, set: model.chooseLayoutBranch)) {
                                ForEach(model.layoutBranches) { branch in Text(branch.title).tag(branch.id) }
                            }
                            Picker("版本", selection: Binding(get: { model.layoutVersionID }, set: model.chooseLayoutVersion)) {
                                ForEach(model.layoutVersions) { version in Text(version.name).tag(version.id) }
                            }
                            Button { Task { await model.importSelectedLayoutVersion() } } label: {
                                Label(model.loading ? "正在获取…" : "预览并添加所选版本", systemImage: "arrow.down.doc")
                            }.disabled(model.selectedLayoutVersion == nil || model.loading)
                        }
                        Button("刷新官方目录") { Task { await model.loadLayoutCatalog(force: true) } }.disabled(model.loading)
                    }
                    Section("导入自定义看板") {
                        TextField("GitHub 文件链接或 raw 链接", text: $cloudURL).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                        Button { Task { await model.importCloudCard(from: cloudURL) } } label: { Label(model.loading ? "导入中…" : "导入", systemImage: "arrow.down.doc") }.disabled(cloudURL.isEmpty || model.loading)
                        Text("导入 JSON 看板配置并保存为本地副本。").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .searchable(text: $model.searchQuery, prompt: "搜索看板")
            .environment(\.editMode, $editMode)
            .navigationTitle("看板")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { Menu { ForEach(CardKind.allCases) { kind in Button(kind.rawValue) { model.addCard(kind) } } } label: { Image(systemName: "plus") } }
                ToolbarItem(placement: .topBarLeading) { EditButton() }
            }
        }
    }

    private var plans: some View {
        NavigationStack {
            List {
                Section { Text("计划仅在应用前台时自动连接并推送。iOS 暂停应用后，系统不保证唤醒蓝牙传输；错过计划会在下次打开时提示。").font(.footnote).foregroundStyle(.secondary) }
                ForEach($model.plans) { $plan in
                    VStack(alignment: .leading, spacing: 12) {
                        HStack { DatePicker("执行时间", selection: $plan.time, displayedComponents: .hourAndMinute); Toggle("启用", isOn: $plan.enabled).labelsHidden() }
                        Toggle("到点随机推送所选类别", isOn: $plan.random)
                        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading) {
                            ForEach(CardKind.allCases) { kind in
                                if model.cards.contains(where: { $0.kind == kind }) {
                                    Toggle(kind.rawValue, isOn: Binding(get: { plan.kinds.contains(kind) }, set: { on in if on { if !plan.kinds.contains(kind) { plan.kinds.append(kind) } } else { plan.kinds.removeAll { $0 == kind } } })).font(.caption)
                                }
                            }
                        }
                        HStack { ForEach(1...7, id: \.self) { day in Button(["一", "二", "三", "四", "五", "六", "日"][day - 1]) { if plan.weekdays.contains(day) { plan.weekdays.remove(day) } else { plan.weekdays.insert(day) } }.buttonStyle(.bordered).tint(plan.weekdays.contains(day) ? .primary : .gray) } }
                    }.padding(.vertical, 6)
                }.onDelete { model.plans.remove(atOffsets: $0) }
                Section { Button { model.addPlan() } label: { Label("添加定时计划", systemImage: "plus.circle") } }
            }.navigationTitle("定时计划")
        }
    }

    private var history: some View {
        NavigationStack {
            List {
                if model.history.isEmpty { VStack(spacing: 8) { Image(systemName: "clock").font(.largeTitle); Text("还没有发送记录").font(.headline); Text("成功和失败都会保留记录").font(.caption).foregroundStyle(.secondary) }.frame(maxWidth: .infinity).padding(45) }
                ForEach(model.history.reversed()) { entry in
                    VStack(alignment: .leading, spacing: 7) {
                        HStack { Image(systemName: entry.success ? "checkmark.circle.fill" : "exclamationmark.circle.fill").foregroundStyle(entry.success ? .green : .red); Text(entry.title).font(.headline); Spacer(); Text(entry.date.formatted(date: .abbreviated, time: .shortened)).font(.caption).foregroundStyle(.secondary) }
                        Text(entry.message).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                        HStack {
                            Button("再次推送") { Task { await model.retry(entry, bluetooth: bluetooth) } }
                            Button("编辑此卡片") { model.selectedID = model.cards.first(where: { $0.id == entry.snapshot.id })?.id ?? entry.snapshot.id; if !model.cards.contains(where: { $0.id == entry.snapshot.id }) { model.cards.append(entry.snapshot) }; tab = .library }
                        }.font(.caption.weight(.semibold)).buttonStyle(.bordered)
                    }.padding(.vertical, 4)
                }.onDelete { offsets in let rows = Array(model.history.reversed()); for i in offsets { model.history.removeAll { $0.id == rows[i].id } } }
            }.navigationTitle("发送历史").toolbar { EditButton() }
        }
    }

    private var settings: some View {
        NavigationStack {
            Form {
                Section("默认看板") {
                    Picker("进入应用时", selection: $model.defaultKind) { ForEach(CardKind.allCases) { kind in Text(kind.rawValue).tag(kind) } }
                }
                Section("外观") {
                    Picker("应用主题", selection: $theme) { Text("跟随系统").tag("system"); Text("浅色").tag("light"); Text("深色").tag("dark") }
                }
                Section("随机推送小组件") {
                    Text("点桌面小组件会打开应用，刷新随机卡片并尝试连接上次使用的土豆片。蓝牙发送会在前台完成。").font(.footnote).foregroundStyle(.secondary)
                    ForEach(CardKind.allCases) { kind in
                        Toggle(kind.rawValue, isOn: Binding(get: { model.widgetKinds.contains(kind) }, set: { enabled in
                            if enabled { model.widgetKinds.insert(kind) } else { model.widgetKinds.remove(kind) }
                        }))
                    }
                }
                Section("接口来源 · 失败会尝试备用") {
                    ForEach([CardKind.quote, .poem, .weather, .history, .music, .movie, .series, .manga, .english, .holiday], id: \.self) { kind in
                        Picker(kind.rawValue, selection: Binding(get: { model.preferredProviders[model.providerKey(kind)] ?? "auto" }, set: { model.preferredProviders[model.providerKey(kind)] = $0 })) {
                            ForEach(providerOptions(kind)) { option in Text(option.title).tag(option.id) }
                        }
                    }
                }
                Section("默认图片调色") {
                    adjustmentSlider("提亮暗部", value: $model.brightness, range: -0.4...0.5)
                    adjustmentSlider("对比度", value: $model.contrast, range: 0.5...1.8)
                    adjustmentSlider("饱和度", value: $model.saturation, range: 0...1.6)
                    adjustmentSlider("杂色吸附", value: $model.speckleSnap, range: 0...1)
                    Button("恢复调色默认值") { resetImageAdjustments() }
                }
                Section("蓝牙与隐私") {
                    Text("iOS 不向应用提供 BLE MAC 地址，设备列表显示系统标识或广播名称。蓝牙连接需要前台使用；锁屏后台不承诺计划推送。").font(.footnote).foregroundStyle(.secondary)
                    Text("看板、计划和发送记录保存在本机。联网数据仅在主动刷新时请求。").font(.footnote).foregroundStyle(.secondary)
                }
                Section("关于") {
                    LabeledContent("版本", value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0")
                    Link("GitHub 项目", destination: URL(string: "https://github.com/shidaifufen/todoocard-eink")!)
                }
            }.navigationTitle("设置")
        }
    }

    private var devicePicker: some View {
        NavigationStack {
            List(bluetooth.peripherals, id: \.identifier) { peripheral in
                Button {
                    showDevices = false
                    Task { do { try await bluetooth.connect(peripheral) } catch { bluetooth.showStatus("连接失败：\(error.localizedDescription)") } }
                } label: { VStack(alignment: .leading, spacing: 4) { Text(peripheral.name ?? "土豆片设备"); Text(peripheral.identifier.uuidString).font(.caption2).foregroundStyle(.secondary) } }
            }
            .overlay { if bluetooth.peripherals.isEmpty { ProgressView("正在搜索设备…") } }
            .navigationTitle("选择设备")
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("完成") { showDevices = false } } }
        }.presentationDetents([.medium, .large])
    }

    private var mediaSearch: some View {
        NavigationStack {
            VStack {
                HStack { TextField("搜索歌曲、电影、电视剧或动漫", text: $mediaQuery).textFieldStyle(.roundedBorder); Button("查找") { Task { await searchMedia() } }.disabled(mediaQuery.isEmpty) }.padding()
                if model.loading { ProgressView("正在查询来源…") }
                List(mediaResults) { result in
                    Button { Task { await model.addOnlineCard(result); showMediaSearch = false } } label: {
                        VStack(alignment: .leading) { Text(result.title).font(.headline); Text([result.subtitle, result.attribution].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary) }
                    }
                }
            }.navigationTitle("在线搜索").toolbar { ToolbarItem(placement: .topBarTrailing) { Button("完成") { showMediaSearch = false } } }
        }.presentationDetents([.medium, .large])
    }

    private func searchMedia() async {
        guard let card = model.selected else { return }
        model.loading = true; defer { model.loading = false }
        do { mediaResults = try await ContentClient.shared.searchMedia(kind: card.kind, query: mediaQuery, preferred: model.preferredProviders[model.providerKey(card.kind)] ?? "auto"); model.message = "找到 \(mediaResults.count) 项" }
        catch { model.message = "搜索失败：\(error.localizedDescription)" }
    }
    private var lyricsPicker: some View {
        NavigationStack {
            List {
                if let card = model.selected {
                    ForEach(Array(card.body.split(whereSeparator: \.isNewline).enumerated()), id: \.offset) { _, line in
                        Button(String(line)) { model.updateSelected { $0.body = String(line) }; showLyricsPicker = false }
                            .foregroundStyle(.primary)
                    }
                }
            }
            .navigationTitle("选择一句歌词")
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("完成") { showLyricsPicker = false } } }
        }.presentationDetents([.medium, .large])
    }
    private func binding(_ keyPath: WritableKeyPath<CardRecord, String>) -> Binding<String> {
        Binding(get: { model.selected.map { $0[keyPath: keyPath] } ?? "" }, set: { value in model.updateSelected { $0[keyPath: keyPath] = value } })
    }
    private func fieldBinding(_ key: String) -> Binding<String> {
        Binding(get: { model.selected?.fieldValues[key] ?? "" }, set: { value in model.updateSelected { $0.fieldValues[key] = value } })
    }
    private func adjustmentSlider(_ title: String, value: Binding<Double>, range: ClosedRange<Double>) -> some View {
        VStack(alignment: .leading) { HStack { Text(title); Spacer(); Text(value.wrappedValue.formatted(.number.precision(.fractionLength(2)))).foregroundStyle(.secondary) }; Slider(value: value, in: range) }
    }
    private func resetImageAdjustments() {
        model.brightness = 0; model.contrast = 1; model.saturation = 1; model.speckleSnap = 0.35
        model.photoZoom = 1; model.photoPanX = 0; model.photoPanY = 0
    }
    private func providerOptions(_ kind: CardKind) -> [ProviderOption] {
        let values: [(String, String)] = switch kind {
        case .quote: [("auto", "自动选择"), ("hitokoto", "一言国内线路"), ("hitokoto_backup", "一言备用线路")]
        case .poem: [("auto", "自动选择"), ("jinrishici", "今日诗词"), ("jinrishici_v1", "古诗词备用")]
        case .weather: [("auto", "自动选择"), ("tencent", "腾讯天气"), ("openmeteo", "Open-Meteo")]
        case .history: [("auto", "自动选择"), ("baike", "百度百科"), ("wikipedia", "Wikipedia")]
        case .music: [("auto", "自动选择"), ("netease", "网易云音乐"), ("apple", "Apple Music")]
        case .movie, .series: [("auto", "自动选择"), ("wmdb", "WMDB 中文影视"), ("apple", "Apple / 国际来源")]
        case .manga: [("auto", "自动选择"), ("wmdb", "WMDB 动漫"), ("anilist", "AniList")]
        case .english: [("auto", "自动选择"), ("dictionary", "Free Dictionary"), ("datamuse", "Datamuse")]
        case .holiday: [("auto", "自动选择"), ("timor", "Timor 假日接口"), ("official", "官方已公布日历")]
        default: [("auto", "自动选择")]
        }
        return values.map { ProviderOption(id: $0.0, title: $0.1) }
    }
}
