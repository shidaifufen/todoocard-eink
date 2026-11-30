import Foundation
import TodooCardCore

enum ContentProvider: String, CaseIterable, Identifiable {
    case auto = "自动选择", domestic = "国内优先", global = "国际来源"
    var id: String { rawValue }
}

struct ContentClient {
    static let shared = ContentClient()
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 16
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: config)
    }()

    func refresh(_ card: CardRecord, preferred: String) async throws -> CardRecord {
        switch card.kind {
        case .quote: try await quote(card, preferred: preferred)
        case .poem: try await poem(card, preferred: preferred)
        case .weather: try await weather(card, preferred: preferred)
        case .history: try await history(card, preferred: preferred)
        case .music: try await music(card, query: card.title, preferred: preferred)
        case .movie, .series, .manga: try await movie(card, query: card.title, preferred: preferred)
        case .english: try await english(card, query: card.title, preferred: preferred)
        case .holiday: try await holiday(card, preferred: preferred)
        default: throw TransferError.invalidPayload
        }
    }
    func refreshBoard(_ card: CardRecord) async throws -> CardRecord {
        guard !card.feeds.isEmpty else { throw TransferError.invalidPayload }
        var fields = card.fieldValues
        for feed in card.feeds {
            guard let url = URL(string: feed.url), url.scheme == "https",
                  let host = url.host, !host.hasSuffix(".local"), host != "localhost" else { continue }
            var request = URLRequest(url: url); request.timeoutInterval = 6
            let (bytes, response) = try await session.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200, bytes.count <= 512 * 1024 else { continue }
            let payload = try JSONSerialization.jsonObject(with: bytes)
            for (field, path) in feed.bindings {
                if let value = Self.value(at: path, in: payload) { fields[field] = Self.string(value) }
            }
        }
        var updated = card; updated.fieldValues = fields
        updated.body = updated.layoutNodes.filter { $0.type == "text" }.map(\.text).joined(separator: "\n")
        updated.updatedAt = .now
        return updated
    }
    private static func value(at path: String, in object: Any) -> Any? {
        var current: Any = object
        for component in path.split(separator: ".") {
            if let dictionary = current as? [String: Any], let next = dictionary[String(component)] { current = next }
            else if let array = current as? [Any], let index = Int(component), array.indices.contains(index) { current = array[index] }
            else { return nil }
        }
        return current
    }
    private static func string(_ value: Any) -> String {
        if let text = value as? String { return text }
        if JSONSerialization.isValidJSONObject(value), let data = try? JSONSerialization.data(withJSONObject: value), let text = String(data: data, encoding: .utf8) { return text }
        return String(describing: value)
    }

    func searchMedia(kind: CardKind, query: String, preferred: String = "auto") async throws -> [CardRecord] {
        let sources = kind == .music
            ? (preferred == "apple" ? ["apple", "netease"] : ["netease", "apple"])
            : kind == .manga
                ? (preferred == "anilist" ? ["anilist", "wmdb"] : ["wmdb", "anilist"])
                : (preferred == "apple" ? ["apple", "wmdb"] : ["wmdb", "apple"])
        var lastError: Error = TransferError.invalidPayload
        for source in sources {
            do {
                let results: [CardRecord]
                if source == "netease" { results = try await neteaseSearch(query) }
                else if source == "wmdb" { results = try await wmdbSearch(query, kind: kind) }
                else if source == "anilist" { results = try await aniListSearch(query) }
                else { results = try await appleSearch(query, kind: kind) }
                if !results.isEmpty { return results }
            } catch { lastError = error }
        }
        throw lastError
    }
    func lyrics(for card: CardRecord) async throws -> String {
        if let id = card.providerID, let numeric = Int(id) {
            let url = try makeURL("https://music.163.com/api/song/lyric", ["lv": "-1", "id": String(numeric)])
            if let payload = try? await object(url), let lrc = payload["lrc"] as? [String: Any], let value = lrc["lyric"] as? String {
                let lines = value.components(separatedBy: .newlines).compactMap { line -> String? in
                    let clean = line.replacingOccurrences(of: "\\[[0-9:.]+\\]", with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
                    return clean.isEmpty ? nil : clean
                }
                if !lines.isEmpty { return lines.joined(separator: "\n") }
            }
        }
        let url = try makeURL("https://lrclib.net/api/search", ["track_name": card.title, "artist_name": card.subtitle])
        let rows = try await json(url) as? [[String: Any]] ?? []
        guard let row = rows.first(where: { $0["plainLyrics"] as? String != nil }) ?? rows.first,
              let lyrics = row["plainLyrics"] as? String ?? row["syncedLyrics"] as? String else { throw TransferError.invalidPayload }
        return lyrics.components(separatedBy: .newlines).map { $0.replacingOccurrences(of: "\\[[0-9:.]+\\]", with: "", options: .regularExpression) }.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }.joined(separator: "\n")
    }

    private func quote(_ card: CardRecord, preferred: String) async throws -> CardRecord {
        let local = URL(string: "https://v1.hitokoto.cn/?encode=json&max_length=80")!
        let international = URL(string: "https://international.v1.hitokoto.cn/?encode=json&max_length=80")!
        let urls = preferred == "hitokoto_backup" ? [international, local] : [local, international]
        let result = try await firstValid(urls) { json in
            guard let text = json["hitokoto"] as? String, !text.isEmpty else { throw TransferError.invalidPayload }
            return (text, (json["from_who"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? json["from"] as? String ?? "佚名")
        }
        var updated = card; updated.title = result.0; updated.attribution = result.1; updated.updatedAt = .now; return updated
    }

    private func poem(_ card: CardRecord, preferred: String) async throws -> CardRecord {
        do {
            if preferred == "jinrishici_v1" { throw TransferError.invalidPayload }
            let data = try await object(URL(string: "https://v2.jinrishici.com/one.json?timestamp=\(Int(Date.now.timeIntervalSince1970))")!)
            let origin = data["data"] as? [String: Any], poem = origin?["origin"] as? [String: Any]
            guard let title = poem?["title"] as? String, let lines = poem?["content"] as? [String], !lines.isEmpty else { throw TransferError.invalidPayload }
            var updated = card; updated.title = title; updated.subtitle = "\(poem?["dynasty"] as? String ?? "") · \(poem?["author"] as? String ?? "")"; updated.body = lines.joined(separator: "\n"); updated.attribution = (poem?["translate"] as? [String])?.joined(separator: " ") ?? ""; updated.updatedAt = .now; return updated
        } catch {
            let data = try await object(URL(string: "https://v1.jinrishici.com/all.json?timestamp=\(Int(Date.now.timeIntervalSince1970))")!)
            guard let line = data["content"] as? String, !line.isEmpty else { throw error }
            var updated = card; updated.title = data["origin"] as? String ?? "古诗词"; updated.subtitle = "\(data["author"] as? String ?? "佚名")"; updated.body = line; updated.attribution = ""; updated.updatedAt = .now; return updated
        }
    }

    private func neteaseSearch(_ query: String) async throws -> [CardRecord] {
        let url = try makeURL("https://music.163.com/api/search/get", ["s": query, "type": "1", "limit": "20"])
        let data = try await object(url), result = data["result"] as? [String: Any], rows = result?["songs"] as? [[String: Any]] ?? []
        return rows.compactMap { row in
            guard let title = row["name"] as? String, let id = row["id"] as? Int else { return nil }
            let artists = (row["artists"] as? [[String: Any]])?.compactMap { $0["name"] as? String }.joined(separator: " / ") ?? ""
            let album = row["album"] as? [String: Any] ?? [:]
            var card = CardRecord(kind: .music, title: title, subtitle: artists, attribution: "网易云音乐")
            card.body = album["name"] as? String ?? ""
            card.imagePath = (album["picUrl"] as? String)?.replacingOccurrences(of: "http://", with: "https://")
            card.providerID = String(id)
            return card
        }
    }

    private func appleSearch(_ query: String, kind: CardKind) async throws -> [CardRecord] {
        let media = kind == .music ? "music" : kind == .series ? "tvShow" : "movie"
        let entity = kind == .music ? "song" : kind == .series ? "tvSeason" : "movie"
        let url = try makeURL("https://itunes.apple.com/search", ["term": query, "media": media, "entity": entity, "limit": "25", "country": "hk"])
        let data = try await object(url), rows = data["results"] as? [[String: Any]] ?? []
        return rows.compactMap { row in
            guard let artwork = row["artworkUrl100"] as? String else { return nil }
            let title = row["trackName"] as? String ?? row["collectionName"] as? String ?? row["trackCensoredName"] as? String
            guard let title else { return nil }
            let date = (row["releaseDate"] as? String).map { String($0.prefix(4)) } ?? ""
            let cardKind: CardKind = kind == .music ? .music : kind == .series ? .series : .movie
            var card = CardRecord(kind: cardKind, title: title, subtitle: row["artistName"] as? String ?? date, attribution: "Apple")
            card.imagePath = artwork.replacingOccurrences(of: "100x100", with: "600x900")
            card.body = row["collectionName"] as? String ?? row["longDescription"] as? String ?? ""
            if let trackID = row["trackId"] as? Int { card.providerID = String(trackID) }
            return card
        }
    }

    private func wmdbSearch(_ query: String, kind: CardKind) async throws -> [CardRecord] {
        let url = try makeURL("https://api.wmdb.tv/api/v1/movie/search", ["q": query, "limit": "30", "skip": "0", "lang": "Cn"])
        let response = try await json(url)
        let rows = (response as? [[String: Any]]) ?? ((response as? [String: Any])?["data"] as? [[String: Any]]) ?? []
        return rows.compactMap { row in
            let items = row["data"] as? [[String: Any]] ?? []
            let localized = items.first(where: { ($0["lang"] as? String) == "Cn" }) ?? items.first
            guard let localized, let title = localized["name"] as? String, let poster = localized["poster"] as? String else { return nil }
            let type = row["type"] as? String ?? ""
            let genre = localized["genre"] as? String ?? ""
            let isSeries = type.localizedCaseInsensitiveContains("tv") || (row["episodes"] as? Int ?? 0) > 0
            let isManga = genre.range(of: "动漫|动画|anime|animation", options: .regularExpression.union(.caseInsensitive)) != nil
            if kind == .series && !isSeries { return nil }
            if kind == .manga && !isManga { return nil }
            if kind == .movie && (isSeries || isManga) { return nil }
            let resultKind: CardKind = isManga ? .manga : isSeries ? .series : .movie
            var card = CardRecord(kind: resultKind, title: title, subtitle: String(describing: row["year"] ?? ""), attribution: "WMDB 中文影视")
            card.imagePath = poster; card.body = genre
            return card
        }
    }

    private func aniListSearch(_ query: String) async throws -> [CardRecord] {
        let requestURL = URL(string: "https://graphql.anilist.co")!
        var request = URLRequest(url: requestURL); request.httpMethod = "POST"; request.timeoutInterval = 10
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let gql = "query($search:String,$type:MediaType){Page(perPage:20){media(search:$search,type:$type){id title{romaji english native} startDate{year} coverImage{extraLarge large} genres}}}"
        request.httpBody = try JSONSerialization.data(withJSONObject: ["query": gql, "variables": ["search": query, "type": "MANGA"]])
        let (bytes, response) = try await session.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let envelope = try JSONSerialization.jsonObject(with: bytes) as? [String: Any],
              let data = envelope["data"] as? [String: Any],
              let page = data["Page"] as? [String: Any],
              let rows = page["media"] as? [[String: Any]] else { throw TransferError.invalidPayload }
        return rows.compactMap { row in
            let titles = row["title"] as? [String: Any] ?? [:]
            guard let title = titles["native"] as? String ?? titles["english"] as? String ?? titles["romaji"] as? String,
                  let covers = row["coverImage"] as? [String: Any],
                  let artwork = covers["extraLarge"] as? String ?? covers["large"] as? String else { return nil }
            let year = (row["startDate"] as? [String: Any])?["year"] as? Int
            var card = CardRecord(kind: .manga, title: title, subtitle: year.map(String.init) ?? "", attribution: "AniList")
            card.imagePath = artwork; card.body = (row["genres"] as? [String])?.joined(separator: " · ") ?? ""
            return card
        }
    }

    private func weather(_ card: CardRecord, preferred: String) async throws -> CardRecord {
        let placeData = try await object(URL(string: "https://ipwho.is/?lang=zh")!)
        let city = placeData["city"] as? String ?? placeData["region"] as? String ?? "Hong Kong"
        guard let lat = placeData["latitude"] as? Double, let lon = placeData["longitude"] as? Double else { throw TransferError.invalidPayload }
        if preferred != "openmeteo", (18...54).contains(lat), (73...135).contains(lon) {
            do { return try await tencentWeather(city: city, card: card) }
            catch { if preferred == "tencent" { return try await openMeteoWeather(city: city, lat: lat, lon: lon, card: card) } }
        }
        return try await openMeteoWeather(city: city, lat: lat, lon: lon, card: card)
    }

    private func openMeteoWeather(city: String, lat: Double, lon: Double, card: CardRecord) async throws -> CardRecord {
        let query = try makeURL("https://api.open-meteo.com/v1/forecast", ["latitude": "\(lat)", "longitude": "\(lon)", "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code", "hourly": "temperature_2m,weather_code", "daily": "temperature_2m_max,temperature_2m_min,weather_code", "forecast_days": "4", "timezone": "auto"])
        let forecast = try await object(query), current = forecast["current"] as? [String: Any], daily = forecast["daily"] as? [String: Any]
        guard let temp = current?["temperature_2m"] as? Double, let code = current?["weather_code"] as? Int,
              let highs = daily?["temperature_2m_max"] as? [Double], let lows = daily?["temperature_2m_min"] as? [Double] else { throw TransferError.invalidPayload }
        let desc = condition(code), next = (1..<min(4, highs.count)).map { "第\($0)天  \(condition((daily?["weather_code"] as? [Int])?[safe: $0] ?? 0))  \(Int(lows[$0]))°–\(Int(highs[$0]))°" }.joined(separator: "\n")
        var updated = card; updated.title = "\(city)  \(Int(temp))°"; updated.subtitle = "\(desc) · 体感 \(Int(current?["apparent_temperature"] as? Double ?? temp))° · 湿度 \(Int(current?["relative_humidity_2m"] as? Double ?? 0))%"; updated.body = "今日  \(Int(lows.first ?? temp))°–\(Int(highs.first ?? temp))°\n\(next)"; updated.attribution = "Open-Meteo · 更新于 \(Date.now.formatted(date: .omitted, time: .shortened))"; updated.updatedAt = .now; return updated
    }

    private func tencentWeather(city: String, card: CardRecord) async throws -> CardRecord {
        let search = try makeURL("https://toy1.weather.com.cn/search", ["cityname": city])
        let raw = try await text(search).trimmingCharacters(in: CharacterSet(charactersIn: "() \n\r"))
        guard let bytes = raw.data(using: .utf8), let matches = try JSONSerialization.jsonObject(with: bytes) as? [[String: Any]],
              let fields = (matches.first?["ref"] as? String)?.split(separator: "~"), fields.count >= 10 else { throw TransferError.invalidPayload }
        let cityName = String(fields[2]), province = String(fields[9])
        let request = try makeURL("https://wis.qq.com/weather/common", ["source": "xw", "weather_type": "observe|forecast_24h|air", "province": province, "city": cityName])
        let reply = try await object(request), data = reply["data"] as? [String: Any], observe = data?["observe"] as? [String: Any]
        guard let observe, let degrees = observe["degree"] as? String else { throw TransferError.invalidPayload }
        let forecast = data?["forecast_24h"] as? [String: [String: Any]] ?? [:]
        let rows = forecast.values.sorted { ($0["time"] as? String ?? "") < ($1["time"] as? String ?? "") }
        let today = String(ISO8601DateFormatter().string(from: Date.now).prefix(10))
        let todayRow = rows.first(where: { ($0["time"] as? String ?? "").hasPrefix(today) }) ?? rows.first
        let upcoming = rows.filter { ($0["time"] as? String ?? "") >= today }.prefix(4).map { row in
            "\(row["time"] as? String ?? "")  \(row["day_weather"] as? String ?? "")  \(row["min_degree"] as? String ?? "")°–\(row["max_degree"] as? String ?? "")°"
        }.joined(separator: "\n")
        var updated = card
        updated.title = "\(cityName)  \(degrees)°"
        updated.subtitle = "\(observe["weather"] as? String ?? "") · 湿度 \(observe["humidity"] as? String ?? "--")%"
        updated.body = "今日 \(todayRow?["min_degree"] as? String ?? "--")°–\(todayRow?["max_degree"] as? String ?? "--")°\n\(upcoming)"
        updated.attribution = "腾讯天气 · 更新于 \(Date.now.formatted(date: .omitted, time: .shortened))"
        updated.updatedAt = .now
        return updated
    }

    private func history(_ card: CardRecord, preferred: String) async throws -> CardRecord {
        let calendar = Calendar.current, month = calendar.component(.month, from: .now), day = calendar.component(.day, from: .now)
        let urls: [(String, URL)] = [
            ("百度百科", URL(string: String(format: "https://baike.baidu.com/cms/home/eventsOnHistory/%02d.json", month))!),
            ("Wikipedia", URL(string: "https://byabbe.se/on-this-day/\(month)/\(day)/events.json")!)
        ]
        let ordered = preferred == "wikipedia" ? Array(urls.reversed()) : urls
        var errors: [String] = []
        for (name, url) in ordered {
            do {
                let value = try await object(url)
                let rows: [(String, String)]
                if name == "百度百科" {
                    let key = String(format: "%02d%02d", month, day)
                    let list = ((value[String(format: "%02d", month)] as? [String: Any])?[key] as? [[String: Any]]) ?? []
                    rows = list.compactMap { row in guard let title = row["title"] as? String else { return nil }; return (title, row["desc"] as? String ?? title) }
                } else {
                    rows = ((value["events"] as? [[String: Any]]) ?? []).compactMap { row in
                        guard let title = (row["wikipedia"] as? [[String: Any]])?.first?["title"] as? String else { return nil }
                        return ("\(row["year"] ?? "") · \(title)", row["description"] as? String ?? "")
                    }
                }
                guard !rows.isEmpty else { throw TransferError.invalidPayload }
                var updated = card; updated.title = "历史上的今天 · \(month)月\(day)日"; updated.body = rows.prefix(8).map { "\($0.0)\n\($0.1)" }.joined(separator: "\n\n"); updated.attribution = name; updated.updatedAt = .now; return updated
            } catch { errors.append(error.localizedDescription) }
        }
        throw NSError(domain: "TodooCard.Content", code: 2, userInfo: [NSLocalizedDescriptionKey: "历史接口暂不可用：\(errors.joined(separator: "；"))"])
    }

    private func music(_ card: CardRecord, query: String, preferred: String) async throws -> CardRecord {
        let q = query.isEmpty || query == "音乐封面" ? "周杰伦" : query
        let results = try await searchMedia(kind: .music, query: q, preferred: preferred)
        guard let first = results.first else { throw TransferError.invalidPayload }; return first
    }
    private func movie(_ card: CardRecord, query: String, preferred: String) async throws -> CardRecord {
        let q = query.isEmpty || query == card.kind.rawValue ? "流浪地球" : query
        let results = try await searchMedia(kind: card.kind, query: q, preferred: preferred)
        guard let first = results.first else { throw TransferError.invalidPayload }; return first
    }
    private func english(_ card: CardRecord, query: String, preferred: String) async throws -> CardRecord {
        let term = query.isEmpty || query == "英语短语" ? "resilience" : query
        if preferred == "datamuse" {
            let url = try makeURL("https://api.datamuse.com/words", ["sp": term, "md": "dpe", "max": "8"])
            let rows = try await json(url) as? [[String: Any]] ?? []
            if let row = rows.first, let word = row["word"] as? String {
                let defs = row["defs"] as? [String] ?? []
                let examples = row["examples"] as? [[String: Any]] ?? []
                var updated = card; updated.title = word; updated.subtitle = "英语词语 · Datamuse"
                updated.body = (defs + examples.compactMap { $0["text"] as? String }.map { "例句：\($0)" }).joined(separator: "\n\n")
                updated.attribution = "Datamuse"; updated.updatedAt = .now; return updated
            }
        }
        let url = URL(string: "https://api.dictionaryapi.dev/api/v2/entries/en/\(term.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? term)")!
        let data = try await json(url), entries = data as? [[String: Any]] ?? []
        let meanings = entries.first?["meanings"] as? [[String: Any]] ?? []
        let parts = meanings.prefix(3).flatMap { meaning -> [String] in
            let part = meaning["partOfSpeech"] as? String ?? ""
            return ((meaning["definitions"] as? [[String: Any]]) ?? []).prefix(2).compactMap { row in
                guard let definition = row["definition"] as? String else { return nil }
                let example = row["example"] as? String
                return "\(part)：\(definition)" + (example.map { "\n例句：\($0)" } ?? "")
            }
        }
        guard !parts.isEmpty else { throw TransferError.invalidPayload }
        var updated = card; updated.title = term; updated.subtitle = "英語释义 · Free Dictionary"; updated.body = parts.joined(separator: "\n\n"); updated.attribution = "Free Dictionary"; updated.updatedAt = .now; return updated
    }
    private func holiday(_ card: CardRecord, preferred: String) async throws -> CardRecord {
        let year = Calendar.current.component(.year, from: .now)
        let sources = [year, year + 1].flatMap { value in
            preferred == "official"
                ? ["https://shidaifufen.github.io/todoocard-eink/holidays-cn/\(value).json", "https://timor.tech/api/holiday/year/\(value)"]
                : ["https://timor.tech/api/holiday/year/\(value)", "https://shidaifufen.github.io/todoocard-eink/holidays-cn/\(value).json"]
        }
        var events: [(Date, String, String)] = []
        var lastError: Error = TransferError.invalidPayload
        for address in sources {
            do {
                let response = try await json(URL(string: address)!) as? [String: Any] ?? [:]
                let data = response["holiday"] as? [String: Any] ?? response["data"] as? [String: Any] ?? response as? [String: Any] ?? [:]
                let formatter = DateFormatter(); formatter.calendar = Calendar(identifier: .gregorian); formatter.dateFormat = "yyyy-MM-dd"; formatter.timeZone = TimeZone(secondsFromGMT: 0)
                events = data.compactMap { key, value in
                    let row = value as? [String: Any] ?? [:]
                    guard row["holiday"] as? Bool != false,
                          let date = formatter.date(from: (row["date"] as? String) ?? key),
                          date >= Calendar.current.startOfDay(for: .now) else { return nil }
                    return (date, row["name"] as? String ?? key, row["wage"] as? String ?? "")
                }.sorted { $0.0 < $1.0 }
                if !events.isEmpty { break }
            } catch { lastError = error }
        }
        guard let next = events.first else { throw lastError }
        let days = max(0, Calendar.current.dateComponents([.day], from: Calendar.current.startOfDay(for: .now), to: next.0).day ?? 0)
        let dateText = next.0.formatted(date: .numeric, time: .omitted)
        var updated = card; updated.title = next.1; updated.subtitle = days == 0 ? "今天开始" : "还有 \(days) 天"
        updated.body = "放假日期：\(dateText)\n\(next.2.isEmpty ? "安排以官方公布为准" : "假期安排已公布")"
        updated.attribution = preferred == "official" ? "官方假日日历" : "Timor 假期接口"
        updated.updatedAt = .now; return updated
    }

    private func json(_ url: URL) async throws -> Any {
        var request = URLRequest(url: url); request.timeoutInterval = 8; request.setValue("TodooCard iOS", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { throw URLError(.badServerResponse) }
        return try JSONSerialization.jsonObject(with: data)
    }
    private func object(_ url: URL) async throws -> [String: Any] {
        guard let value = try await json(url) as? [String: Any] else { throw TransferError.invalidPayload }
        return value
    }
    private func text(_ url: URL) async throws -> String {
        var request = URLRequest(url: url); request.timeoutInterval = 8
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { throw URLError(.badServerResponse) }
        return String(decoding: data, as: UTF8.self)
    }
    private func makeURL(_ raw: String, _ values: [String: String]) throws -> URL {
        var parts = URLComponents(string: raw); parts?.queryItems = values.map { URLQueryItem(name: $0.key, value: $0.value) }
        guard let url = parts?.url else { throw TransferError.invalidPayload }; return url
    }
    private func firstValid<T>(_ raw: [URL], parse: ([String: Any]) throws -> T) async throws -> T {
        var failure: Error = TransferError.invalidPayload
        for value in raw { do { return try parse(try await object(value)) } catch { failure = error } }
        throw failure
    }
    private func condition(_ code: Int) -> String {
        if code == 0 { "晴" } else if code <= 2 { "多云" } else if code == 3 { "阴" } else if [45, 48].contains(code) { "雾" } else if (71...77).contains(code) { "雪" } else if code >= 95 { "雷雨" } else { "雨" }
    }
}

private extension Collection {
    subscript(safe index: Index) -> Element? { indices.contains(index) ? self[index] : nil }
}
