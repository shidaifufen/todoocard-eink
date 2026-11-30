import PhotosUI
import SwiftUI
import TodooCardCore

struct WorkspaceView: View {
    @EnvironmentObject private var bluetooth: CardBluetooth
    @State private var selectedItem: PhotosPickerItem?
    @State private var photo: UIImage?
    @State private var showingDevices = false
    @State private var activeCard = "每日一句"

    private let cards = ["每日总结", "每日一句", "每日诗词", "待办", "照片"]

    var body: some View {
        NavigationStack {
            VStack(spacing: 18) {
                header
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 10) {
                        ForEach(cards, id: \.self) { card in
                            Button { activeCard = card } label: {
                                Text(card).font(.subheadline.weight(.semibold))
                                    .padding(.horizontal, 16).padding(.vertical, 10)
                                    .foregroundStyle(activeCard == card ? .white : Color.primary)
                                    .background(activeCard == card ? Color.black : Color(.secondarySystemBackground), in: Capsule())
                            }.buttonStyle(.plain)
                        }
                    }.padding(.horizontal, 1)
                }
                cardPreview
                if activeCard == "照片" {
                    PhotosPicker(selection: $selectedItem, matching: .images) {
                        Label(photo == nil ? "选择照片" : "更换照片", systemImage: "photo.on.rectangle.angled")
                            .frame(maxWidth: .infinity).padding(14)
                            .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
                    }.onChange(of: selectedItem) { item in
                        Task {
                            guard let data = try? await item?.loadTransferable(type: Data.self),
                                  let loaded = UIImage(data: data) else { return }
                            photo = loaded
                        }
                    }
                }
                Spacer(minLength: 0)
                devicePanel
                Button {
                    Task {
                        do {
                            try await bluetooth.send(currentCardImage)
                        } catch { bluetooth.showStatus("推送失败：\(error.localizedDescription)") }
                    }
                } label: {
                    HStack { Image(systemName: "dot.radiowaves.left.and.right"); Text(bluetooth.isSending ? "正在推送…" : "推送到土豆片") }
                        .font(.headline).frame(maxWidth: .infinity).padding(16)
                        .foregroundStyle(.white).background(Color.black, in: RoundedRectangle(cornerRadius: 16))
                }.disabled(bluetooth.isSending || (activeCard == CardKind.photo.rawValue && photo == nil))
            }
            .padding(.horizontal, 20).padding(.top, 12).padding(.bottom, 12)
            .background(Color(.systemGroupedBackground).ignoresSafeArea())
            .navigationBarHidden(true)
            .sheet(isPresented: $showingDevices) { devicePicker }
        }
    }

    private var header: some View {
        HStack(alignment: .center) {
            VStack(alignment: .leading, spacing: 4) {
                Text("土豆片").font(.largeTitle.bold())
                Text("把喜欢的内容，送上墨水屏").font(.subheadline).foregroundStyle(.secondary)
            }
            Spacer()
            Image(systemName: "circle.hexagongrid.fill").font(.system(size: 28)).foregroundStyle(.primary)
        }
    }

    private var cardPreview: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 24).fill(.white).shadow(color: .black.opacity(0.08), radius: 18, y: 8)
            if activeCard == CardKind.photo.rawValue {
                if let photo {
                    Image(uiImage: CardRenderer.render(kind: .photo, image: photo)).resizable().aspectRatio(contentMode: .fit)
                        .clipShape(RoundedRectangle(cornerRadius: 18)).padding(12)
                } else {
                    VStack(spacing: 14) {
                        Image(systemName: "photo").font(.system(size: 42, weight: .light))
                        Text("选择一张照片开始").font(.title2.bold())
                    }
                }
            } else {
                Image(uiImage: currentCardImage).resizable().aspectRatio(contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 18)).padding(12)
            }
        }
        .aspectRatio(CGFloat(TodooPayload.width) / CGFloat(TodooPayload.height), contentMode: .fit)
    }

    private var devicePanel: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label(bluetooth.connectedName.isEmpty ? "墨水屏设备" : bluetooth.connectedName, systemImage: "dot.radiowaves.left.and.right")
                    .font(.headline)
                Spacer()
                Button(bluetooth.peripherals.isEmpty ? "查找设备" : "选择设备") {
                    bluetooth.scan(); showingDevices = true
                }.font(.subheadline.weight(.semibold))
            }
            Text(bluetooth.state).font(.caption).foregroundStyle(.secondary).lineLimit(2)
            if bluetooth.isSending { ProgressView(value: bluetooth.progress).tint(.primary) }
        }
        .padding(16).background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 18))
    }

    private var devicePicker: some View {
        NavigationStack {
            List(bluetooth.peripherals, id: \.identifier) { peripheral in
                Button {
                    showingDevices = false
                    Task {
                        do { try await bluetooth.connect(peripheral) }
                        catch { bluetooth.showStatus("连接失败：\(error.localizedDescription)") }
                    }
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(peripheral.name ?? "土豆片设备")
                        Text(peripheral.identifier.uuidString).font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("选择设备")
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("完成") { showingDevices = false } } }
        }
        .presentationDetents([.medium, .large])
    }

    private var currentCardImage: UIImage {
        switch activeCard {
        case CardKind.summary.rawValue:
            return CardRenderer.render(kind: .summary, title: "把今天过好，就是对明天最好的准备。")
        case CardKind.poem.rawValue:
            return CardRenderer.render(kind: .poem, title: "春晓 · 孟浩然", detail: "春眠不觉晓，\n处处闻啼鸟。\n夜来风雨声，\n花落知多少。", attribution: "唐 · 孟浩然")
        case CardKind.todo.rawValue:
            return CardRenderer.render(kind: .todo, title: "今天的计划", detail: "整理桌面\n读书 20 分钟\n给家人打电话")
        case CardKind.photo.rawValue:
            return CardRenderer.render(kind: .photo, image: photo)
        default:
            return CardRenderer.render(kind: .quote, title: "把今天过好，就是对明天最好的准备。", attribution: "汪曾祺")
        }
    }
}
