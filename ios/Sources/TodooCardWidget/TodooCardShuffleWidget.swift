import SwiftUI
import WidgetKit
import UIKit

private struct ShuffleEntry: TimelineEntry {
    let date: Date
    let cardName: String
}

private struct ShuffleProvider: TimelineProvider {
    func placeholder(in context: Context) -> ShuffleEntry { ShuffleEntry(date: .now, cardName: "每日一句") }
    func getSnapshot(in context: Context, completion: @escaping (ShuffleEntry) -> Void) {
        completion(ShuffleEntry(date: .now, cardName: randomCardName()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<ShuffleEntry>) -> Void) {
        let entry = ShuffleEntry(date: .now, cardName: randomCardName())
        completion(Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(60 * 60))))
    }
    private func randomCardName() -> String {
        guard let defaults = UserDefaults(suiteName: "group.com.shidaifufen.todocard"),
              let data = defaults.data(forKey: "todocard.widgetCards"),
              let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: String]],
              !rows.isEmpty else { return "随机一张卡片" }
        return rows.randomElement()?["title"] ?? rows.randomElement()?["kind"] ?? "随机一张卡片"
    }
}

private struct ShuffleWidgetView: View {
    let entry: ShuffleEntry
    var body: some View {
        Link(destination: URL(string: "todocard://shuffle")!) {
            VStack(alignment: .leading, spacing: 10) {
                Image(systemName: "circle.hexagongrid.fill").font(.system(size: 28, weight: .medium))
                Spacer(minLength: 0)
                Text("随机推送").font(.headline)
                Text(entry.cardName).font(.caption).lineLimit(1).foregroundStyle(.secondary)
            }
            .padding(14)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .foregroundStyle(.primary)
            .background(Color(.systemBackground))
        }
    }
}

@main
struct TodooCardShuffleWidget: Widget {
    let kind = "TodooCardShuffleWidget"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: ShuffleProvider()) { entry in
            ShuffleWidgetView(entry: entry)
        }
        .configurationDisplayName("土豆片随机推送")
        .description("点一下打开土豆片，随机挑选并推送一张卡片。")
        .supportedFamilies([.systemSmall])
    }
}

