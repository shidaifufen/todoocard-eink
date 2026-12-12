"""Render random online scenes for the desktop scheduler without an open page."""

from contextvars import ContextVar
import gzip
import json
import random
import re
import time
import sys
from collections import deque
from datetime import date, datetime, timezone
from io import BytesIO
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw, ImageOps

import card_render as render
from image_tone import INKS, VIVID, NEUTRAL, panel_preview, tune, adaptive_settings

CATEGORIES = {
    "online_music": "随机音乐封面", "online_movie": "随机电影海报",
    "online_series": "随机电视剧海报",
    "online_manga": "随机漫画封面", "online_acg": "随机二次元图片",
    "online_english": "随机英语短语", "online_idiom": "随机成语",
    "online_rates": "汇率速览", "online_holidays": "假日倒数",
    "online_earthquake": "一周地震", "online_television": "随机剧集档案",
}
INFORMATION_COLORS = {"rates": "blue", "holidays": "yellow", "earthquake": "red", "television": "black"}
SHOWS = ("Sherlock", "The Office", "Planet Earth", "Friends", "Doctor Who", "The Crown")
W, H = 528, 792
recent = {kind: deque(maxlen=45) for kind in CATEGORIES}
cache = {}
dictionary_dir = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent)) / "web" / "online"
PHRASE_LAYOUT_URL = "https://shidaifufen.github.io/todoocard-eink/online-layouts/english.json"
PHRASE_LAYOUT_DEFAULTS = dict(inset=28, markerWidth=8, markerHeight=16, markerGap=10, headingSize=21, bodyOffset=32)
PHRASE_LAYOUT_LIMITS = dict(inset=(18, 42), markerWidth=(4, 12), markerHeight=(8, 24),
                            markerGap=(6, 20), headingSize=(17, 24), bodyOffset=(29, 37))


def read(url, limit, referer=None, timeout=12):
    headers = {"User-Agent": "TodooCard/1.0 (https://github.com/shidaifufen/todoocard-eink)"}
    if referer:
        headers.update(Referer=referer, **{"User-Agent": "Mozilla/5.0"})
    request = Request(url, headers=headers)
    with urlopen(request, timeout=timeout) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError("在线来源返回的数据过大")
    return data


def feed(url, limit=1024 * 1024, referer=None):
    now = time.monotonic()
    old = cache.get(url)
    if old and old[0] > now:
        return old[1]
    data = json.loads(read(url, limit, referer))
    cache[url] = (now + 900, data)
    return data


def chart(mode):
    countries = ["hk", "us"] if mode == "music" else ["us"]
    feed_type = "songs" if mode == "music" else "movies"
    random.shuffle(countries)
    for country in countries:
        try:
            data = feed(f"https://itunes.apple.com/{country}/rss/top{feed_type}/limit=50/json")
            if entries := data.get("feed", {}).get("entry"):
                return entries
        except (OSError, ValueError):
            continue
    raise ValueError("Apple 榜单暂时不可用")


def domestic_art(kind):
    music = kind == "music"
    manga = kind == "manga"
    provider = "https://music.163.com/" if music else (
        "https://book.douban.com/" if manga else "https://movie.douban.com/")
    search = ("周杰伦 晴天", "陈奕迅 十年", "孙燕姿 遇见", "周杰伦 青花瓷") if music else (
        ("繁花", "漫长的季节", "请回答1988", "神探夏洛克") if kind == "series"
        else ("流浪地球", "星际穿越", "盗梦空间", "哪吒之魔童闹海"))
    if manga:
        search = ("灌篮高手", "葬送的芙莉莲", "海贼王", "火影忍者", "鬼灭之刃")
    candidates = []
    for query in random.sample(search, len(search)):
        try:
            if music:
                address = provider + "api/search/get?" + urlencode({"s": query, "limit": 5, "type": 1})
                rows = feed(address, referer=provider).get("result", {}).get("songs", [])
                ids = [str(row["id"]) for row in rows if isinstance(row.get("id"), int)]
                if not ids:
                    continue
                address = provider + "api/song/detail/?" + urlencode({"ids": "[" + ",".join(ids) + "]"})
                for item in feed(address, referer=provider).get("songs", []):
                    cover = (item.get("album") or {}).get("picUrl") or ""
                    if re.fullmatch(r"https://p\d+\.music\.126\.net/[A-Za-z0-9_=-]+/\d+\.jpg", cover, re.ASCII):
                        artist = " / ".join(row["name"] for row in item.get("artists", []))
                        candidates.append((item["name"], artist, cover + "?param=600y600"))
            elif manga:
                address = provider + "j/subject_suggest?" + urlencode({"q": query})
                for item in feed(address, referer=provider):
                    cover = item.get("pic") or ""
                    if re.fullmatch(r"https://img\d+\.doubanio\.com/view/subject/[sl]/public/s\d+\.jpg", cover, re.ASCII):
                        candidates.append((item["title"], item.get("year", ""), cover.replace("/subject/s/", "/subject/l/")))
            else:
                address = provider + "j/subject_suggest?" + urlencode({"q": query, "cat": 1002})
                for item in feed(address, referer=provider):
                    cover = item.get("img") or ""
                    series = str(item.get("episode", "")).isdigit() or item.get("type") == "tv"
                    if series == (kind == "series") and item.get("type") in {"movie", "tv"} and re.fullmatch(
                        r"https://img\d+\.doubanio\.com/view/photo/s_ratio_poster/public/p\d+\.jpg", cover, re.ASCII
                    ):
                        candidates.append((item["title"], item.get("year", ""), cover))
            if candidates:
                break
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return provider, candidates


def draw_domestic(kind):
    mode = kind.removeprefix("online_")
    provider, candidates = domestic_art(mode)
    candidates = [item for item in candidates if item[0] not in recent[kind]]
    for title, info, artwork in random.sample(candidates, min(3, len(candidates))):
        try:
            image = art_card("music" if mode == "music" else "movie", title, {}, artwork, info, provider)
            recent[kind].append(title)
            return image
        except (OSError, ValueError):
            continue
    raise ValueError("备用来源暂无可用的封面")


def draw_legacy(kind, allow_domestic=True):
    mode = kind.removeprefix("online_")
    if mode in INFORMATION_COLORS:
        title, subtitle, rows, source = information_fields(mode)
        return information_card(mode, title, subtitle, rows, source)
    if mode in ("series", "manga"):
        return draw_domestic(kind)
    if mode in ("music", "movie"):
        try:
            entries = chart(mode)
        except (OSError, ValueError):
            if allow_domestic:
                return draw_domestic(kind)
            raise
        keys = [entry["im:name"]["label"] for entry in entries]
    elif mode == "english":
        if "english_phrases" not in cache:
            cache["english_phrases"] = json.loads((dictionary_dir / "english-phrases.json").read_text(encoding="utf-8"))
        entries = cache["english_phrases"]
        keys = [entry["title"] for entry in entries]
    else:
        if "idioms" not in cache:
            entries = []
            for index in range(1, 9):
                with gzip.open(dictionary_dir / f"idiom-dictionary-{index}.json.gz", "rt", encoding="utf-8") as source:
                    entries.extend(json.load(source))
            cache["idioms"] = entries
        dictionary = cache["idioms"]
        entries = [entry for entry in dictionary if len(entry["word"]) == 4 and entry.get("explanation", "").strip()]
        keys = [entry["word"] for entry in entries]
    candidates = [index for index, key in enumerate(keys) if key not in recent[kind]]
    if not candidates:
        candidates = [index for index, key in enumerate(keys) if not recent[kind] or key != recent[kind][-1]]
    if not candidates:
        raise ValueError("此类别暂时没有其他在线内容可抽取")
    for index in random.sample(candidates, min(3, len(candidates))):
        title = keys[index]
        entry = entries[index]
        try:
            image = art_card(mode, title, entry) if mode in ("music", "movie") else text_card(mode, title, entry)
        except (OSError, ValueError):
            continue
        recent[kind].append(title)
        return image
    if mode in ("music", "movie") and allow_domestic:
        return draw_domestic(kind)
    raise ValueError("暂时无法生成此类别的在线卡片")


def information_fields(mode):
    if mode == "rates":
        symbols = ("CNY", "HKD", "EUR", "JPY")
        data = feed("https://api.frankfurter.dev/v1/latest?base=USD&symbols=" + ",".join(symbols))
        rows = [(code, f"{data['rates'][code]:.6f}".rstrip("0").rstrip(".")) for code in symbols if code in data["rates"]]
        return "1 USD", data["date"] + " · 参考汇率", rows, "Frankfurter"
    if mode == "holidays":
        today = date.today()
        upcoming = {}
        for year in (today.year, today.year + 1):
            try:
                holidays = feed(f"https://date.nager.at/api/v3/PublicHolidays/{year}/HK")
            except (OSError, ValueError):
                if not upcoming:
                    raise
                break
            for item in holidays:
                day = date.fromisoformat(item["date"])
                if day >= today and item.get("global"):
                    upcoming.setdefault(day, item.get("localName") or item["name"])
            if len(upcoming) >= 4:
                break
        if not upcoming:
            raise ValueError("暂时查不到未来公共假日")
        days = (min(upcoming) - today).days
        rows = [(day.strftime("%m-%d"), upcoming[day]) for day in sorted(upcoming)[:4]]
        return f"还有 {days} 天" if days else "今天是假日", "中国香港", rows, "Nager.Date · 全国或全区公共假日"
    if mode == "earthquake":
        endpoint = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson"
        features = feed(endpoint)["features"]
        eligible = [item for item in features if item["properties"].get("mag") is not None]
        if not eligible:
            raise ValueError("近一周没有符合条件的重要地震")
        latest = max(eligible, key=lambda item: item["properties"]["time"])
        number = latest["properties"]
        timestamp = datetime.fromtimestamp(number["time"] / 1000, timezone.utc)
        depth = latest["geometry"]["coordinates"][2]
        rows = [("时间 UTC", timestamp.strftime("%Y-%m-%d %H:%M")), ("深度", f"{depth:.1f} km")]
        return f"M {number['mag']:.1f}", number["place"], rows, "USGS · 近一周重要地震"
    for query in random.sample(SHOWS, 3):
        matches = feed("https://api.tvmaze.com/search/shows?" + urlencode({"q": query}))
        available = [item["show"] for item in matches if item["show"]["id"] not in recent["online_television"]]
        if available:
            show = random.choice(available[:5])
            break
    else:
        raise ValueError("暂时没有其他剧集可抽取")
    recent["online_television"].append(show["id"])
    provider = show.get("network") or show.get("webChannel") or {}
    status = {"Running": "播出中", "Ended": "已完结", "In Development": "制作中"}
    rating = (show.get("rating") or {}).get("average")
    rows = [("首播", show.get("premiered")), ("状态", status.get(show.get("status"), show.get("status"))),
            ("平台", provider.get("name")), ("评分", f"{rating:.1f} / 10" if rating is not None else "暂无")]
    return show["name"], " · ".join(show["genres"]) or show.get("language"), rows, "TVmaze · CC BY-SA"


_typography = ContextVar('scene_typography', default=None)

def _body(*args, **kwargs):
    scale, line = _typography.get() or (render.scale(), render._LINE)
    return render._box(*args, **kwargs, scale=scale, line=line)

def holiday_row(label, value):
    """Keep name, dates, duration and countdown in semantic fields, never narrow columns."""
    if re.fullmatch(r'\d{2}-\d{2}',str(label)):
        return str(value), str(label), ''
    name, _, length = str(label).partition(' · ')
    dates, _, countdown = str(value).partition(' · ')
    detail = dates + ('  ·  放假' + length if length else '')
    return name,detail,countdown.replace('天后',' 天后')


def information_card(mode, title, subtitle, rows, source):
    image = Image.new("RGB", (W, H), "white")
    painter = ImageDraw.Draw(image)
    color = INFORMATION_COLORS[mode]
    ink = "black" if color == "yellow" else "white"
    painter.rectangle((0, 0, W, 241), fill=color)
    _body(painter,CATEGORIES["online_" + mode].removeprefix("随机"),28,24,472,35,25,'bold',ink,max_lines=1)
    painter.rectangle((28, 65, 74, 70), fill=ink)
    _body(painter,title,28,86,472,91,49 if mode=='television' else 70,'bold',ink,max_lines=1)
    _body(painter,subtitle or '',28,191,472,30,23,'light',ink,max_lines=1)
    rows = [(str(label),str(value)) for label,value in rows if value][:4]
    spacing=(_typography.get() or (render.scale(),render._LINE))[1]
    height=min(464//max(1,len(rows)),max(88,round(104*spacing)))
    for index,(label,value) in enumerate(rows):
        y=252+index*height
        if mode=='holidays':
            name,detail,countdown=holiday_row(label,value)
            name_h=min(43,round((height-28)*.58))
            gap=min(15,max(7,round(10*spacing)))
            _body(painter,name,28,y+10,300 if countdown else 472,name_h,30,'bold',max_lines=1)
            if countdown:
                _body(painter,countdown,344,y+10,156,name_h,27,'bold','blue',align='right',max_lines=1)
            _body(painter,detail,28,y+10+name_h+gap,472,height-name_h-gap-23,24,'light',max_lines=1)
        elif mode=='rates':
            _body(painter,label,28,y+10,104,height-24,24,'bold',color, valign='center',max_lines=1)
            _body(painter,value,148,y+10,352,height-24,42,'bold',align='right',valign='center',max_lines=1)
        else:
            # Long places, platform names and dates get the whole value row.
            label_h=min(28,round(height*.27))
            gap=min(14,max(7,round(10*spacing)))
            _body(painter,label,28,y+9,472,label_h,21,'bold',color,max_lines=1)
            _body(painter,value,28,y+9+label_h+gap,472,height-label_h-gap-23,32,'bold',max_lines=2)
        painter.rectangle((28,y+height-3,500,y+height-2),fill='black')
    painter.rectangle((0,736,W,H),fill='black')
    _body(painter,source,28,752,472,26,19,'light','white',max_lines=1)
    result=render.snap_palette(image)
    result.info['typography_source']=('information',(mode,title,subtitle,rows,source))
    return result


def text(draw, value, x, y, size, width, color="black", bold=False):
    font = render.font_px("bold" if bold else "light", size)
    value = str(value or "")
    if draw.textlength(value, font=font) > width:
        while value and draw.textlength(value + "…", font=font) > width:
            value = value[:-1]
        value += "…"
    draw.text((x, y), value, font=font, fill=color, anchor="lt")
    return draw.textbbox((x, y), value, font=font, anchor="lt")[3]


def analyze_cover(image):
    size = 128
    sample = image.resize((size, size), Image.Resampling.BILINEAR).load()

    def matte_depth(pixel_at):
        for depth in range(int(size * .16)):
            pixels = [pixel_at(depth, position) for position in range(size)]
            dark = sum(max(pixel) <= 22 for pixel in pixels)
            light = sum(min(pixel) >= 241 for pixel in pixels)
            if max(dark, light) < size * .98:
                return depth
        return int(size * .16)

    left = matte_depth(lambda d, y: sample[d, y])
    right = matte_depth(lambda d, y: sample[size - 1 - d, y])
    top = matte_depth(lambda d, x: sample[x, d])
    bottom = matte_depth(lambda d, x: sample[x, size - 1 - d])
    if min(left, right) < 2 or abs(left - right) > 3:
        left = right = 0
    if min(top, bottom) < 2 or abs(top - bottom) > 3:
        top = bottom = 0
    counts = [0] * len(INKS)
    for y in range(top, size - bottom):
        for x in range(left, size - right):
            rgb = sample[x, y]
            high, low = max(rgb), min(rgb)
            if high < 52 or high - low < 24:
                counts[int(sum(rgb) >= 384)] += 1
                continue
            vivid = tuple((channel - low) * 255 / (high - low) for channel in rgb)
            winner = min(range(len(INKS)),
                         key=lambda index: sum((channel - target) ** 2 for channel, target in zip(vivid, INKS[index])))
            counts[winner] += 1
    winner = max(range(2, len(INKS)), key=counts.__getitem__)
    area = (size - left - right) * (size - top - bottom)
    if counts[winner] < area * .035:
        winner = int(counts[1] > counts[0])
    crop = (round(image.width * left / size), round(image.height * top / size),
            round(image.width * (size - right) / size), round(image.height * (size - bottom) / size))
    return INKS[winner], image.crop(crop)


_art_tone = ContextVar("art_tone", default={**NEUTRAL, "adaptive": True})

def _toned_provider(kind, source_id, tone, typography=None):
    type_token = _typography.set(typography)
    token = _art_tone.set(tone or {**NEUTRAL, "adaptive": True})
    try:
        return draw_provider(kind, source_id)
    finally:
        _art_tone.reset(token)
        _typography.reset(type_token)

def art_card(mode, title, entry, address=None, info=None, referer=None):
    movie = mode == "movie"
    if address is None:
        address = entry["im:image"][-1]["label"]
        parsed = urlsplit(address)
        if parsed.scheme != "https" or not re.fullmatch(r"is\d+-ssl\.mzstatic\.com", parsed.netloc):
            raise ValueError("封面地址无效")
        address = re.sub(r"/\d+x\d+bb\.(?:jpg|png)$", f"/600x{900 if movie else 600}bb.jpg", address)
    raw = read(address, 6 * 1024 * 1024, referer)
    import base64
    with Image.open(BytesIO(raw)) as source:
        mime = Image.MIME.get(source.format, 'image/png')
        original_data = 'data:' + mime + ';base64,' + base64.b64encode(raw).decode()
        size = (W, H if movie else W)
        cover = source.convert("RGB")
        theme, cover = (INKS[0], cover) if movie else analyze_cover(cover)
        artwork = ImageOps.fit(cover, size, Image.Resampling.LANCZOS)
    return paint_artwork(artwork, theme, mode, title, entry, info, referer, _art_tone.get(), original_data)


def paint_artwork(artwork, theme, mode, title, entry, info, referer, options, original_data=None):
    """Repaint the same source when tuning; never fetch a different random cover."""
    movie = mode == "movie"
    original_title = title
    image = Image.new("RGB", (W, H), theme)
    applied = adaptive_settings(artwork) if options.get("adaptive") else options
    adjusted = tune(artwork, applied)
    image.paste(adjusted if movie else panel_preview(adjusted), (0, 0))
    painter = ImageDraw.Draw(image)
    if movie:
        named_year = re.search(r"\s*\(((?:18|19|20)\d{2})\)$", title)
        year = info or (named_year[1] if named_year else entry.get("im:releaseDate", {}).get("label", "")[:4])
        if named_year:
            title = title[:named_year.start()]
        mask = Image.linear_gradient("L").resize((W, 96))
        image.paste("black", (0, 590, W, 686), mask)
        painter.rectangle((0, 686, W, H), fill="black")
        text(painter, title, 26, 700, 38, 476, "white", True)
        text(painter, year, 26, 754, 22, 476, "yellow", True)
    else:
        ink = "black" if theme in (INKS[1], INKS[2]) else "white"
        accent = "blue" if theme in (INKS[1], INKS[2]) else "yellow"
        painter.rectangle((28, 551, 92, 559), fill=accent)
        title_bottom = text(painter, title, 28, 575, 41, 472, ink, True)
        text(painter, info or entry.get("im:artist", {}).get("label"), 28, title_bottom + 9, 24, 472, ink)
        text(painter, "网易云音乐" if referer else "Apple Music", 28, 758, 17, 472, ink)
        image = render.snap_palette(image, keep=[(0, 0, W, W)])
    image.info["tone_applied"] = applied
    image.info["tone_source"] = dict(artwork=artwork, theme=theme, mode=mode,
                                     title=original_title, entry=entry, info=info, referer=referer,
                                     original_data=original_data)
    if original_data:
        year = str(info or entry.get('im:releaseDate', {}).get('label', '')[:4] or '')
        source = '网易云音乐' if referer and not movie else 'Apple Music' if not movie else '在线海报'
        artist = info or entry.get('im:artist', {}).get('label', '')
        image.info['editor_source'] = dict(version=1,kind='movie' if movie else 'music',font='100',
            item=dict(title=original_title,by=artist,year=year,source=source,artwork=original_data),
            artwork=original_data,verses=[],anchor=-1,end=-1,tone=options,style='cover',
            theme='auto',ink='auto',query='')
    return image


def retone(image, options):
    typography = image.info.get('typography_source')
    if typography:
        name, args = typography
        return {'information': information_card, 'text': text_card, 'phrase': phrase_card}[name](*args)
    source = image.info.get("tone_source")
    if not source:
        return image.copy()
    if source.get('mode') == 'acg':
        artwork = source['artwork']
        applied = adaptive_settings(artwork) if options.get('adaptive') else options
        result = panel_preview(tune(artwork, applied))
        result.info.update(tone_source=source, tone_applied=applied)
        if image.info.get('editor_source'):
            result.info['editor_source'] = {**image.info['editor_source'], 'tone': options}
        return result
    return paint_artwork(**source, options=options)


def text_card(mode, title, entry):
    if mode == "english":
        return phrase_card(title, entry)
    image = Image.new("RGB", (W, H), "white")
    painter = ImageDraw.Draw(image)
    painter.rectangle((0, 0, W, 247), fill="yellow")
    text(painter, "成语", 30, 26, 24, 468, "black", True)
    text(painter, title, 30, 86, 86, 468, "black", True)
    text(painter, entry.get("pinyin"), 32, 197, 26, 464, "black")
    fields = [(label, entry.get(key)) for label, key in zip(("释义", "例句", "出处"), ("explanation", "example", "derivation"))]
    fields = [(label, value) for label, value in fields if value and value.strip()]
    height = 464 // max(1, len(fields))
    for index, (label, value) in enumerate(fields):
        y = 272 + height * index
        painter.rectangle((30, y + 4, 78, y + 10), fill=("blue", "red", "yellow")[index])
        text(painter, label, 95, y, 18, 402, bold=True)
        _body(painter, value, 30, y+35, 468, height-40, 23)
    painter.rectangle((0, 744, W, H), fill="black")
    text(painter, "chinese-xinhua", 30, 756, 18, 468, "white")
    result = render.snap_palette(image)
    result.info['typography_source'] = ('text', (mode, title, entry))
    return result


def phrase_layout():
    now = time.monotonic()
    updated, old = cache.get("phrase_layout", (None, PHRASE_LAYOUT_DEFAULTS))
    if updated is not None and now - updated < 900:
        return old
    try:
        raw = json.loads(read(PHRASE_LAYOUT_URL, 8 * 1024, timeout=2))
        if not isinstance(raw, dict) or raw.get("schemaVersion") != 1:
            raise ValueError("英语卡片版式版本无效")
        layout = {name: raw.get(name, default) for name, default in PHRASE_LAYOUT_DEFAULTS.items()}
        for name, (lower, upper) in PHRASE_LAYOUT_LIMITS.items():
            if type(layout[name]) is not int or not lower <= layout[name] <= upper:
                raise ValueError("英语卡片版式超出范围")
    except (OSError, ValueError):
        layout = old
    cache["phrase_layout"] = (now, layout)
    return layout


def phrase_card(title, entry):
    layout = phrase_layout()
    x = layout["inset"]
    text_x = x + layout["markerWidth"] + layout["markerGap"]
    width = W - 2 * x
    text_width = W - x - text_x
    heading_size = layout["headingSize"]
    body_offset = layout["bodyOffset"]
    image = Image.new("RGB", (W, H), "white")
    painter = ImageDraw.Draw(image)
    painter.rectangle((0, 0, W, 166), fill="blue")
    text(painter, entry["type"], x, 22, 23, width, "white", True)
    text(painter, title, x, 72, 57, width, "white", True)
    fields = [
        ("中文释义", " / ".join(zh for zh, _ in entry["senses"])),
        ("英文释义", "\n".join(f"{i}. {en}" for i, (_, en) in enumerate(entry["senses"], 1))),
        ("双语例句", entry["example"] + "\n" + entry["translation"]),
        ("用法解析", entry["note"]),
    ]
    weights = [max(len(value.splitlines()), (len(value) + 67) // 68) for _, value in fields]
    y = 184
    for index, ((label, value), weight) in enumerate(zip(fields, weights)):
        height = 65 + 282 * weight // sum(weights)
        bottom = text(painter, label, text_x, y, heading_size, text_width, bold=True)
        marker_y = (y + bottom - layout["markerHeight"]) // 2
        painter.rectangle((x, marker_y, x + layout["markerWidth"] - 1,
                           marker_y + layout["markerHeight"] - 1), fill="blue" if index % 2 == 0 else "red")
        body_height = height - body_offset - 7
        _body(painter, value, text_x, y+body_offset, text_width, body_height,
                    28 if index == 0 else 23)
        y += height
    painter.rectangle((0, 741, W, H), fill="black")
    text(painter, entry.get("source", "土豆片英语词条"), x, 756, 20, width, "white")
    result = render.snap_palette(image)
    result.info['typography_source'] = ('phrase', (title, entry))
    return result


# The portable desktop scheduler uses the same saved interface preference as its page.
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FetchTimeout
from threading import BoundedSemaphore, Event
_provider_workers = ThreadPoolExecutor(max_workers=4, thread_name_prefix="todocard-source")
_provider_slots = BoundedSemaphore(4)
provider_info = {}


def provider_catalog():
    return json.loads((dictionary_dir / "provider-catalog.json").read_text(encoding="utf-8"))


def provider_notice(kind):
    info = provider_info.get(kind, {})
    if not info.get("fallback"):
        return ""
    return "备用接口：" + info["name"] + "（" + "；".join(f["name"] + "：" + f["message"] for f in info["failures"]) + "）"


def draw(kind, preferred="auto", *, per_provider=7.0, total=16.5, tone=None):
    typography = (render.scale(), render._LINE)
    mode = kind.removeprefix("online_")
    choices = provider_catalog().get(mode, [])
    if not choices:
        token=_art_tone.set(tone or {**NEUTRAL, "adaptive": True})
        try:
            return draw_legacy(kind)
        finally:
            _art_tone.reset(token)
    if preferred != "auto" and preferred not in {row[0] for row in choices}:
        raise ValueError("接口选项无效")
    first = "apple" if mode == "movie" and preferred == "auto" else preferred
    order = [row for row in choices if row[0] == first] + [row for row in choices if row[0] != first]
    failures, deadline = [], time.monotonic() + total
    for source_id, name in order:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        abandoned = Event()
        future = None
        try:
            if not _provider_slots.acquire(blocking=False):
                raise ValueError("联网请求仍在释放，请稍后重试")
            try:
                future = _provider_workers.submit(_toned_provider, kind, source_id, tone, typography)
            except BaseException:
                _provider_slots.release()
                raise
            def release(done, cancelled=abandoned):
                _provider_slots.release()
                if cancelled.is_set():
                    try:
                        result = done.result()
                        if hasattr(result, "close"):
                            result.close()
                    except Exception:
                        pass
            future.add_done_callback(release)
            value = future.result(timeout=min(per_provider, remaining))
            provider_info[kind] = dict(id=source_id, name=name, requested=preferred, fallback=bool(failures), failures=failures)
            return value
        except Exception as error:
            abandoned.set()
            failures.append(dict(id=source_id, name=name, message="连接超时" if isinstance(error, FetchTimeout) else str(error)[:160]))
    provider_info[kind] = dict(requested=preferred, failures=failures)
    raise ValueError("可用接口均获取失败：" + "；".join(f["name"] + "：" + f["message"] for f in failures))


def _poster(kind, candidates, referer=None):
    eligible = [row for row in candidates if row[0] not in recent[kind]] or candidates
    for title, year, image in random.sample(eligible, min(3, len(eligible))):
        try:
            result = art_card("movie", title, {}, image, str(year or ""), referer)
            recent[kind].append(title)
            return result
        except (OSError, ValueError):
            pass
    raise ValueError("暂无可用封面")


def draw_provider(kind, provider):
    if kind == "online_acg":
        import acg_art
        return acg_art.render(provider, lambda address: json.loads(read(address, 64*1024)), read, _art_tone.get())
    mode = kind.removeprefix("online_")
    if provider == "netease" or provider == "douban":
        return draw_domestic(kind)
    if provider == "apple":
        return draw_legacy(kind, allow_domestic=False)
    if provider == "wmdb":
        query=random.choice(("灌篮高手","葬送的芙莉莲","海贼王")) if mode=="manga" else random.choice(("繁花","漫长的季节","请回答1988")) if mode=="series" else random.choice(("流浪地球","哪吒之魔童闹海","星际穿越"))
        data=feed("https://api.wmdb.tv/api/v1/movie/search?"+urlencode(dict(q=query,limit=20,skip=0,lang="Cn")))
        rows=[]
        for row in data.get("data",[]):
            item=next((v for v in row.get("data",[]) if v.get("lang")=="Cn"),None) or next(iter(row.get("data",[])),{})
            series=row.get("type") in ("TVSeries","TV") or (row.get("episodes") or 0)>0
            if mode=="manga":
                if not re.search("动画|動漫|动漫|animation|anime",item.get("genre", ""),re.I):continue
            elif series!=(mode=="series"):continue
            art=item.get("poster", "")
            if art.startswith("https://img.wmdb.tv/movie/poster/"):
                rows.append((item.get("name") or row.get("originalName"),row.get("year", ""),art))
        return _poster(kind,rows,"https://www.wmdb.tv/")
    if mode in ("movie", "series"):
        query = random.choice(SHOWS if mode == "series" else ("Dune", "Interstellar", "Inception", "The Matrix"))
        rows = []
        if provider == "cinemeta":
            values = feed("https://v3-cinemeta.strem.io/catalog/" + mode + "/top/search=" + urlencode({"q": query})[2:] + ".json").get("metas", [])
            for row in values:
                imdb = row.get("imdb_id") or row.get("id", "")
                if row.get("type") == mode and re.fullmatch(r"tt\d{7,10}", imdb) and row.get("name"):
                    rows.append((row["name"], str(row.get("releaseInfo", ""))[:4], "https://images.metahub.space/poster/medium/" + imdb + "/img"))
        elif provider == "tvmaze":
            for row in feed("https://api.tvmaze.com/search/shows?" + urlencode({"q": query})):
                show = row.get("show", {})
                art = (show.get("image") or {}).get("original", "")
                if art.startswith("https://static.tvmaze.com/uploads/"):
                    rows.append((show.get("name", ""), (show.get("premiered") or "")[:4], art))
        elif provider == "wikipedia":
            data = feed("https://en.wikipedia.org/w/api.php?" + urlencode(dict(action="query", generator="search", gsrsearch=query+" film", gsrlimit=12, prop="pageimages|description", pilicense="any", pithumbsize=650, format="json")))
            for row in data.get("query", {}).get("pages", {}).values():
                art = row.get("thumbnail", {})
                if art.get("source", "").startswith("https://upload.wikimedia.org/") and art.get("height", 0) > art.get("width", 0)*1.12:
                    rows.append((row["title"], "", art["source"]))
        return _poster(kind, rows)
    if mode == "manga" and provider == "anilist":
        query = random.choice(("Slam Dunk", "One Piece", "Sousou no Frieren", "Naruto"))
        body = json.dumps({"query":"query($term:String!){Page(perPage:15){media(search:$term,type:MANGA,isAdult:false){id format title{english native romaji} startDate{year} coverImage{large}}}}", "variables":{"term":query}}).encode()
        request = Request("https://graphql.anilist.co", data=body, headers={"Content-Type":"application/json", "User-Agent":"TodooCard"})
        with urlopen(request, timeout=6) as response:
            data = json.loads(response.read(1024*1024))
        rows = []
        for row in data.get("data", {}).get("Page", {}).get("media", []):
            art = (row.get("coverImage") or {}).get("large", "")
            if row.get("format") != "NOVEL" and art.startswith("https://s4.anilist.co/file/anilistcdn/media/manga/"):
                title = row.get("title") or {}
                rows.append((title.get("english") or title.get("native") or title.get("romaji"), (row.get("startDate") or {}).get("year"), art))
        return _poster(kind, rows)
    if mode == "english":
        if provider == "phrases":
            return draw_legacy(kind)
        word = random.choice(("breakthrough", "resilience", "perspective"))
        if provider == "dictionary":
            data = feed("https://api.dictionaryapi.dev/api/v2/entries/en/"+word)
            meanings = [definition for row in data for meaning in row.get("meanings", []) for definition in meaning.get("definitions", []) if definition.get("definition")]
            if not meanings:
                raise ValueError("没有可用释义")
            entry = dict(type="英语词条", senses=[["此接口提供英文释义", row["definition"]] for row in meanings[:3]], example=next((r.get("example") for r in meanings if r.get("example")), ""), translation="", note="暂无中文用法解析", source="Free Dictionary / Wiktionary")
            return phrase_card(word, entry)
        words = feed("https://api.datamuse.com/words?"+urlencode(dict(sp=random.choice(("get *","take *","look *")),md="d",max=45)))
        choices = [r for r in words if " " in r.get("word", "") and r.get("defs")]
        if not choices:
            raise ValueError("没有可用短语")
        entry = random.choice(choices)
        return phrase_card(entry["word"], dict(type="英语短语",senses=[["此接口提供英文释义",d.split("\t")[-1]] for d in entry["defs"][:3]],example="",translation="",note="暂无中文用法解析",source="Datamuse / Wiktionary"))
    if mode == "holidays":
        return _mainland_holiday(provider)
    raise ValueError("此接口暂时没有可用内容")


def _mainland_holiday(provider):
    today = date.today()
    days = []
    for year in (today.year, today.year+1):
        try:
            data = feed(f"https://timor.tech/api/holiday/year/{year}" if provider == "timor" else f"https://shidaifufen.github.io/todoocard-eink/holidays-cn/{year}.json")
            entries = data.get("days") if provider == "official" else [dict(date=r["date"],name=r["name"],isOffDay=r["holiday"]) for r in data.get("holiday",{}).values()]
            days.extend(r for r in entries or [] if r.get("isOffDay") is True)
        except (OSError, ValueError, KeyError, TypeError):
            continue
    if not days:
        raise ValueError("已公布的中国内地假期暂时不可用")
    ordered = sorted(days,key=lambda r:r["date"])
    periods = []
    for row in ordered:
        at=date.fromisoformat(row["date"])
        name="春节" if re.fullmatch(r"除夕|初[一二三四五六七八九十]+",row["name"]) else row["name"].replace("调休", "")
        if periods and periods[-1]["name"]==name and (at-periods[-1]["end"]).days==1:
            periods[-1].update(end=at,length=periods[-1]["length"]+1)
        else:
            periods.append(dict(name=name,start=at,end=at,length=1))
    periods=[r for r in periods if r["end"]>=today]
    if not periods:
        raise ValueError("暂无未来已公布假期")
    next_day=max(0,(periods[0]["start"]-today).days)
    rows=[(r["name"]+f" · {r['length']}天",r["start"].strftime("%m-%d")+f" · {max(0,(r['start']-today).days)}天后") for r in periods[:4]]
    return information_card("holidays",f"还有 {next_day} 天" if next_day else "正在放假","中国内地",rows,"Timor · 已公布假期" if provider=="timor" else "国务院办公厅假期安排")
