"""Render portable schemaVersion 1 layout packs using the local card data."""
import poem_lines
import calendar
import json
import math
import time
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw

import card_render as R
import layout_capabilities as C

LIMIT = 256 * 1024
KINDS = set("summary quote todo progress calendar weather weather2 countdown poem custom".split())
SOURCES = {"weather", "quote", "poem", "history"}
COLORS = {k: getattr(R, k.upper()) for k in ("black", "white", "red", "blue", "green", "yellow")}
FIELDS = set(("weatherCity weatherText weatherTemp weatherHigh weatherLow weatherAqi weatherHumidity "
              "weatherFeels weatherSunrise weatherSunset weatherUpdated weatherSource wearAdvice date time week year "
              "month day yearPercent quote quoteBy poemTitle poemBy poemText poemNote customTitle customText todoCount").split())
LISTS = {"todos", "poemLines", "customLines", "weatherForecast", "countdowns"}
FIELDS.update("historyDate historyTitle historyText historySource".split())
BLOCKS = set("title bigdate weather todos quote poem dots countdown text qr rule".split())
BIND = re.compile(r"\{\{([A-Za-z][A-Za-z0-9]*)\}\}")
STYLE = "textSize color bold align lineHeight " + " ".join(C.TEXT_KEYS)
OPTIONS = {
    "rect": "fill border borderWidth radius", "text": STYLE + " text wrap shrink",
    "list": STYLE + " source numbered emptyText", "weatherIcon": "", "weatherHours": "color",
    "forecastBars": "color " + " ".join(C.CHART_KEYS), "block": "blockType text textSize centered color", "builtin": "kind",
}
BOUNDS = {"textSize": (10, 160), "lineHeight": (1, 2.5), "borderWidth": (0, 20), "radius": (0, 80)}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def keys(obj, allowed):
    require(isinstance(obj, dict) and obj.keys() <= set(allowed.split()), "版式含不支持的字段")


def geometry(node):
    x, y = node.get("x", 0), node.get("y", 0)
    return x, y, node.get("width", 528 - x), node.get("height", 792 - y)


def parse(raw):
    require(len(raw) <= LIMIT, "版式包不能超过 256 KB")
    pack = json.loads(raw.decode("utf-8-sig"))
    keys(pack, "schemaVersion name templates requires")
    require(isinstance(pack.get("requires", []),list) and all(isinstance(f,str) and f in C.FEATURES for f in pack.get("requires", [])), "此版式需要新版应用支持")
    require(type(pack.get("schemaVersion")) in (int, float) and pack["schemaVersion"] == 1, "仅支持 schemaVersion 1")
    label(pack, "name")
    templates = pack.get("templates")
    require(isinstance(templates, dict) and templates and templates.keys() <= KINDS, "卡片类型无效")
    for template in templates.values():
        keys(template, "name sources nodes viewport")
        C.validate_viewport(template)
        label(template, "name")
        sources = template.get("sources", [])
        require(isinstance(sources, list) and all(isinstance(s, str) and s in SOURCES for s in sources), "数据来源无效")
        nodes = template.get("nodes")
        require(isinstance(nodes, list) and 1 <= len(nodes) <= 96, "每张卡片需要 1～96 个元素")
        for node in nodes:
            validate_node(node)
    required=set(pack.get("requires",[])).union(*(C.required(t) for t in templates.values()))
    if required:pack["requires"]=sorted(required)
    return pack


def label(obj, key):
    value = obj.get(key, "")
    require(isinstance(value, str) and len(value) <= 4096, f"{key} 文字无效")
    return value


def validate_node(node):
    kind = node.get("type") if isinstance(node, dict) else None
    require(isinstance(kind, str) and kind in OPTIONS, "元素类型无效")
    keys(node, "type x y width height showIf adjustments " + OPTIONS[kind])
    for key, (lo, hi) in {**BOUNDS, "x": (0, 527), "y": (0, 791), "width": (1, 528), "height": (1, 792)}.items():
        if key in node:
            value = node[key]
            require(type(value) in (int, float) and lo <= value <= hi, f"{key} 数值越界")
    C.validate(node)
    x, y, w, h = geometry(node)
    require(w >= 1 and h >= 1 and x + w <= 528.01 and y + h <= 792.01, "元素超出 528×792 画布")
    for key in {"fill", "border", "color"} & node.keys():
        require(label(node, key) in {*COLORS, "aqiColor", "aqiInk"}, "请使用六色名称")
    for key in {"bold", "wrap", "shrink", "numbered", "centered"} & node.keys():
        require(isinstance(node[key], bool), f"{key} 必须为布尔值")
    for key, allowed in {"align": {"left", "center", "right"}, "showIf": FIELDS | {""}}.items():
        if key in node:
            require(label(node, key) in allowed, f"{key} 无效")
    for key in ("text", "emptyText"):
        value = label(node, key)
        require(set(BIND.findall(value)) <= FIELDS and "{{" not in BIND.sub("", value), "内容绑定字段无效")
    if kind in ("list", "block", "builtin"):
        key, choices = {"list": ("source", LISTS), "block": ("blockType", BLOCKS), "builtin": ("kind", KINDS)}[kind]
        require(label(node, key) in choices, f"{key} 无效")


def sources(template):
    result = set(template.get("sources", []))
    for n in template["nodes"]:
        used = BIND.findall(n.get("text", "") + n.get("emptyText", "")) + [n.get("showIf", "")]
        kind = n.get("kind") or n.get("blockType")
        if n["type"] in ("weatherIcon", "weatherHours", "forecastBars") or kind in ("summary", "weather", "weather2", "custom") or n.get("source") == "weatherForecast" or any(v.startswith("weather") or v == "wearAdvice" for v in used):
            result.add("weather")
        if kind in ("summary", "quote", "custom") or any(v.startswith("quote") for v in used):
            result.add("quote")
        if kind == "poem" or n.get("source") == "poemLines" or any(v.startswith("poem") for v in used):
            result.add("poem")
        if any(v.startswith("history") for v in used):
            result.add("history")
    return result


def github_url(link):
    u = urllib.parse.urlsplit(link.strip())
    require(u.scheme == "https" and u.netloc in ("github.com", "raw.githubusercontent.com"), "请输入公开 GitHub HTTPS 文件链接")
    parts = u.path.strip("/").split("/")
    if u.hostname == "raw.githubusercontent.com" and len(parts) >= 4:
        return "https://raw.githubusercontent.com" + u.path
    if len(parts) >= 5 and parts[2] in ("blob", "raw"):
        return "https://raw.githubusercontent.com/" + "/".join(parts[:2] + parts[3:])
    if len(parts) >= 6 and parts[2:4] == ["releases", "download"] or len(parts) >= 6 and parts[2:5] == ["releases", "latest", "download"]:
        return "https://github.com" + u.path
    raise ValueError("请使用 GitHub 文件或 Release 附件下载链接")


class GitHubRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urllib.parse.urlsplit(newurl)
        require(parsed.scheme == "https" and parsed.netloc in {
            "github.com", "raw.githubusercontent.com", "api.github.com", "objects.githubusercontent.com",
            "release-assets.githubusercontent.com", "github-releases.githubusercontent.com",
        }, "GitHub 下载重定向地址不受支持")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def download(link):
    url = github_url(link)
    opener = urllib.request.build_opener(GitHubRedirect())
    def read(address, accept):
        req = urllib.request.Request(address, headers={"Accept": accept, "Cache-Control": "no-cache",
                                                        "User-Agent": "TodooCard-Layouts"})
        with opener.open(req, timeout=10) as response:
            return response.read(LIMIT + 1)
    try:
        address = url + "?refresh=" + str(time.time_ns()) if urllib.parse.urlsplit(url).hostname == "raw.githubusercontent.com" else url
        raw = read(address, "application/json, text/plain")
    except (OSError, urllib.error.URLError):
        p = urllib.parse.urlsplit(url)
        if p.hostname != "raw.githubusercontent.com":
            raise
        owner, repo, ref, *path = p.path.strip("/").split("/")
        if ref == "refs" and len(path) >= 3 and path[0] in ("heads", "tags"):
            ref, path = path[1], path[2:]
        api = f"https://api.github.com/repos/{owner}/{repo}/contents/" + "/".join(path)
        try:
            raw = read(api + "?ref=" + urllib.parse.quote(urllib.parse.unquote(ref), safe=""), "application/vnd.github.raw+json")
        except OSError:
            snapshots_path = Path(__file__).parent / "web/online/layout-snapshots.json"
            if snapshots_path.exists():
                snapshot = json.loads(snapshots_path.read_text("utf-8")).get(url)
                if snapshot is not None:
                    return parse(json.dumps(snapshot, ensure_ascii=False).encode("utf-8"))
            raise
    return parse(raw)


def content(ctx):
    now = ctx["now"]
    weather = ctx.get("weather") or {}
    quote = ctx.get("quote") or {}
    poem = ctx.get("poem") or {}
    custom = ctx.get("custom") or {}
    todos = ctx.get("todos") or []
    def number(key):
        value = weather.get(key)
        return str(round(value)) if isinstance(value, (float, int)) else "--"
    temp = weather.get("temp")
    advice = ("选择城市后显示" if temp is None else "厚外套，注意保暖" if temp < 10
              else "外套加长袖" if temp < 18 else "长袖或薄外套" if temp < 26 else "轻薄短袖，注意补水")
    values = {
        "weatherCity": weather.get("city", ""), "weatherText": weather.get("text", ""),
        "weatherTemp": number("temp"), "weatherHigh": number("hi"), "weatherLow": number("lo"),
        "weatherAqi": number("aqi"), "weatherHumidity": number("hum"), "weatherFeels": number("feels"),
        "weatherSunrise": weather.get("sunrise") or "--:--", "weatherSunset": weather.get("sunset") or "--:--",
        "weatherUpdated": weather.get("clock", "未更新"), "weatherSource": weather.get("source", ""), "wearAdvice": advice,
        "date": now.date().isoformat(), "time": now.strftime("%H:%M"), "week": R.WEEKDAYS[now.weekday()],
        "year": now.year, "month": now.month, "day": now.day,
        "yearPercent": now.timetuple().tm_yday * 100 // (365 + calendar.isleap(now.year)),
        "quote": quote.get("text", ""), "quoteBy": quote.get("from", ""), "poemTitle": poem.get("title", ""),
        "poemBy": " · ".join(filter(None, (poem.get("dynasty"), poem.get("author")))),
        "poemText": "\n".join(poem_lines.paragraphs(poem.get("title", ""), poem.get("lines") or [])), "poemNote": ctx.get("note", ""),
        "customTitle": custom.get("title", ""), "customText": "\n".join(custom.get("lines") or []),
        "todoCount": len(todos),
    }
    history = ctx.get("historyToday") or ctx.get("history") or {}
    values.update(historyDate=history.get("date", ""), historyTitle=history.get("title", "历史上的今天"),
                  historyText=history.get("description", "刷新后显示当天历史事件"), historySource=history.get("source", ""))
    countdowns = []
    for item in ctx.get("countdowns", []):
        try:
            days = (date.fromisoformat(item["date"]) - now.date()).days
            countdowns.append(f"{item['name']}  {days} 天")
        except (KeyError, TypeError, ValueError):
            continue
    forecast = weather.get("daily3") or []
    lists = {"todos": todos, "poemLines": poem_lines.paragraphs(poem.get("title", ""), poem.get("lines") or []), "customLines": custom.get("lines") or [],
             "weatherForecast": [f"{d['label']} {d['text']}  {d['lo']}~{d['hi']}°" for d in forecast], "countdowns": countdowns}
    return values, lists


def bind(text, values):
    return BIND.sub(lambda m: str(values.get(m[1], ""))[:4000], text)[:12000]


def color(name, weather):
    aqi = weather.get("aqi")
    if name == "aqiInk":
        return R.WHITE if aqi is not None and aqi > 100 else R.BLACK
    if name == "aqiColor":
        return R.WHITE if aqi is None else R.GREEN if aqi <= 50 else R.YELLOW if aqi <= 100 else R.RED
    return COLORS[name]


def write_text(d, node, text, w, h, ink, scale, spacing):
    if any(k in node for k in C.TEXT_KEYS):
        return C.write_text(d,node,text,w,h,ink,scale,spacing,R)
    size = max(18, round(node.get("textSize", 24) * scale))
    while True:
        font = R.font_px("bold" if node.get("bold") else "light", size)
        rows = []
        for paragraph in text.split("\n"):
            rows.extend(R.wrap(d, paragraph, font, w, word_wrap=False) or [""] if node.get("wrap", True) else [paragraph])
        boxes = [font.getbbox(row) for row in rows if row] or [font.getbbox("国Ag")]
        origin_y = -min(0, *(b[1] for b in boxes))
        glyph = max(b[3] for b in boxes) + origin_y
        step = max(glyph, size * node.get("lineHeight", 1.4) * spacing)
        if (not node.get("shrink", True) or size <= 18 or
                (glyph + max(0, len(rows) - 1) * step <= h and all(font.getlength(s) <= w for s in rows))):
            break
        size -= 1
    count = max(0, math.floor((h - glyph) / step) + 1)
    for i, row in enumerate(rows[:count]):
        if font.getlength(row) > w or i == count - 1 and len(rows) > count:
            while row and font.getlength(row + "…") > w:
                row = row[:-1]
            row += "…"
        spare = w - font.getlength(row)
        x = {"left": 0, "center": spare / 2, "right": spare}[node.get("align", "left")]
        d.text((x, origin_y + i * step), row, font=font, fill=ink)


def weather_graph(d, kind, weather, w, h, ink, spacing=1, scale=1):
    if kind == 'weatherHours':
        C.weather_hours(d,weather,w,h,ink,scale,spacing,R)
    else:
        C.forecast(d,{},weather,w,h,ink,scale,spacing,R)


NATIVE = {k: getattr(R, "render_" + ("weather_blocks" if k == "weather2" else k)) for k in KINDS}


def render(template, ctx, scale=1, spacing=1):
    # Native nodes must use this render's settings even in a standalone preview.
    old_scale,old_line=R.scale(),R._LINE
    try:
        R.set_scale(scale*1.1);R.set_line(spacing)
        return _render(template,ctx,scale,spacing)
    finally:
        R.set_scale(old_scale);R.set_line(old_line)


def _render(template, ctx, scale=1, spacing=1):
    image = Image.new("RGB", (528, 792), R.WHITE)
    values, lists = content(ctx)
    weather = ctx.get("weather") or {}
    for original in template["nodes"]:
        n=C.resolve(original,dict(fontScale=scale,lineSpacing=spacing,elementSpacing=ctx.get("elementSpacing",100)/100))
        if n.get("showIf") and not values[n["showIf"]]:
            continue
        x, y, width, height = geometry(n)
        x, y = round(x), round(y)
        w, h = max(1, round(width)), max(1, round(height))
        layer = Image.new("RGBA", (w, h))
        d = ImageDraw.Draw(layer)
        kind = n["type"]
        ink = color(n.get("color", "blue" if kind in ("forecastBars", "weatherHours") else "black"), weather)
        if kind == "rect":
            d.rounded_rectangle((0, 0, w-1, h-1), radius=n.get("radius", 0), fill=color(n.get("fill", "white"), weather),
                                outline=color(n["border"], weather) if "border" in n else None,
                                width=round(n.get("borderWidth", 2)))
        elif kind in ("list", "text"):
            rows = lists.get(n.get("source"), [])[:80]
            if n.get("numbered"):
                rows = [f"{i}. {row}" for i, row in enumerate(rows, 1)]
            value = bind(n.get("text", ""), values) if kind == "text" else "\n".join(rows) or bind(n.get("emptyText", ""), values)
            write_text(d, n, value, w, h, ink, scale, spacing)
        elif kind == "weatherIcon":
            R._wx_icon(d, 0, 0, min(w, h), weather.get("code"))
        elif kind in ("forecastBars", "weatherHours"):
            if kind=="forecastBars" and any(k in n for k in C.CHART_KEYS):C.forecast(d,n,weather,w,h,ink,scale,spacing,R)
            else:weather_graph(d, kind, weather, w, h, ink, spacing, scale)
        elif kind == "builtin":
            layer = NATIVE[n["kind"]](ctx).resize((w, h), Image.Resampling.NEAREST)
        else:
            layer = render_block(n, ctx, values, w, h, ink, scale, spacing)
        image.paste(layer, (x, y), layer if layer.mode == "RGBA" else None)
    if "viewport" in template:
        v=template["viewport"];x,y=v.get("x",0),v.get("y",0)
        image=image.transform((528,792),Image.Transform.EXTENT,(x,y,x+v["width"],y+v["height"]),Image.Resampling.NEAREST)
    palette = Image.new("P", (1, 1))
    palette.putpalette([value for rgb in [*COLORS.values(), *([R.WHITE] * 250)] for value in rgb])
    return image.quantize(palette=palette, dither=Image.Dither.NONE).convert("RGB")


def render_block(node, ctx, values, w, h, ink, scale=1, spacing=1):
    # Lay text out inside the node. Rendering a large tile then thumbnailing it
    # cancelled the user's font/spacing changes and clipped multi-line blocks.
    tile=Image.new('RGBA',(w,h));d=ImageDraw.Draw(tile)
    kind=node['blockType'];text=bind(node.get('text',''),values)
    n={'textSize':node.get('textSize',24),'align':'center' if node.get('centered') else 'left'}
    if kind=='rule':d.line((0,h/2,w,h/2),fill=ink,width=2);return tile
    if kind=='qr':
        try:
            import qrcode
        except ImportError:
            write_text(d,n,'缺少二维码组件',w,h,ink,scale,spacing)
            return tile
        qr=qrcode.QRCode(border=4,box_size=1);qr.add_data(text or 'https://github.com/shidaifufen');qr.make(fit=True)
        code=qr.make_image(fill_color=R.BLACK,back_color=R.WHITE).convert('RGB')
        side=code.width*int(min(w,h)/code.width)
        if side:tile.paste(code.resize((side,side),Image.Resampling.NEAREST),((w-side)//2,(h-side)//2))
        return tile
    if kind=='title':n.update(bold=True,textSize=node.get('textSize',30));text=text or ctx.get('title') or '土豆片'
    elif kind=='bigdate':text=f"{ctx['now'].day:02d}  {ctx['now'].month}月 {R.WEEKDAYS[ctx['now'].weekday()]}";n['textSize']=node.get('textSize',54)
    elif kind=='weather':text=f"{values['weatherTemp']}° {values['weatherText']}\n{values['weatherCity']} {values['weatherLow']}~{values['weatherHigh']}°"
    elif kind=='todos':text='\n'.join('· '+str(t) for t in ctx.get('todos',[]) if t) or '今天还没有安排'
    elif kind=='quote':text='“'+values['quote']+'”'+('\n— '+values['quoteBy'] if values['quoteBy'] else '')
    elif kind=='poem':text=values['poemTitle']+'\n'+values['poemText']
    elif kind=='countdown':text='\n'.join(content(ctx)[1]['countdowns'])
    elif kind=='dots':
        passed=ctx['now'].timetuple().tm_yday;total=365+calendar.isleap(ctx['now'].year)
        for i in range(52):
            x=(i+.5)*w/52;radius=min(3,w/156)
            d.ellipse((x-radius,1,x+radius,1+radius*2),fill=ink if i<52*passed/total else None,outline=ink)
        text=f'已过 {passed}/{total} 天'
        label=Image.new('RGBA',(w,max(1,h-12)));write_text(ImageDraw.Draw(label),n,text,w,max(1,h-12),ink,scale,spacing);tile.paste(label,(0,12),label)
        return tile
    write_text(d,n,text,w,h,ink,scale,spacing)
    return tile


def png(image):
    output = BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()
