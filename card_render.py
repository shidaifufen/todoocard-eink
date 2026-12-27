"""土豆片卡片渲染器（528×792 六色）—— 模板集合。

全部用**精确调色板色**作画：六色墨水屏只有 黑/白/黄/红/蓝/绿 六个值，
文字/色块用准确 RGB 时，上游的 Floyd–Steinberg 误差为 0，不会被抖动糊掉；
只有照片需要真正的抖动。

设计取向（参考「技能」那套卡片）：白底、黑色标题条、大量留白、
一个主数字撑场面、其余信息用小字和细线分层——墨水屏上层次靠留白和字重，
不靠灰色（没有灰）。
"""
from __future__ import annotations
import poem_lines

from datetime import date, datetime

CARD_W, CARD_H = 528, 792
BLACK = (0, 0, 0)
WHITE = (255, 255, 255)
YELLOW = (255, 255, 0)
RED = (255, 0, 0)
BLUE = (0, 0, 255)
GREEN = (0, 255, 0)

WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
WEEKDAYS_SHORT = ["一", "二", "三", "四", "五", "六", "日"]

FONTS = {
    "bold": [
        # macOS
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
        # Windows
        "C:/Windows/Fonts/msyhbd.ttc",
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        # Linux
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    ],
    "light": [
        "/System/Library/Fonts/STHeiti Light.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/Supplemental/Songti.ttc",
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        "C:/Windows/Fonts/simsun.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    ],
    "num": [
        "/System/Library/Fonts/HelveticaNeue.ttc",
        "/System/Library/Fonts/Avenir Next.ttc",
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/SFNS.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ],
}


#: 全局字号缩放（0.64~1.86）。只缩放字体，不改边距——用户要的是"字更大"，
#: 而不是"把整张卡放大"。所有字体都走 font()，所以一个变量就能整体调。
BASE_FONT = 1.1      # 字号整体基准（比上一版大 10%）
_SCALE = 1.0
_LINE = 1.0          # 行内行距系数（由 card.py 按 line_gap 传入）


def set_scale(v: float):
    global _SCALE
    try:
        _SCALE = max(0.64, min(1.86, float(v)))
    except (TypeError, ValueError):
        _SCALE = 1.0


def set_line(v: float):
    global _LINE
    try:
        _LINE = max(0.6, min(1.8, float(v)))
    except (TypeError, ValueError):
        _LINE = 1.0


def scale() -> float:
    return _SCALE


def font(kind: str, size: int):
    from PIL import ImageFont
    size = max(18, int(round(size * BASE_FONT * _SCALE)))
    for path in FONTS.get(kind, FONTS["light"]):
        try:
            from pathlib import Path
            if Path(path).exists():
                return ImageFont.truetype(path, size)
        except Exception:
            continue
    return ImageFont.load_default()


def font_px(kind: str, px: int):
    """按绝对像素建字体（不再乘缩放系数），诗词用它保证"字号真的跟着滑杆走"。"""
    from PIL import ImageFont
    from pathlib import Path as _P
    px = max(18, int(px))
    for path in FONTS.get(kind, FONTS["light"]):
        try:
            if _P(path).exists():
                return ImageFont.truetype(path, px)
        except Exception:
            continue
    return ImageFont.load_default()


def new_canvas(bg=WHITE):
    from PIL import Image
    return Image.new("RGB", (CARD_W, CARD_H), bg)


def _right_text(d, text, y, size, weight="light", color=BLACK, margin=None):
    """右对齐画一行字：量宽和绘制复用同一个字体对象，避免量小画大导致溢出右边界。"""
    f = font(weight, size)
    x = CARD_W - (M if margin is None else margin) - text_width(d, text, f)
    d.text((x, y), text, font=f, fill=color)
    return x


def text_width(d, text, f) -> float:
    return d.textlength(text, font=f)


def wrap(d, text, f, max_w: int, word_wrap: bool | None = None) -> list[str]:
    """Measure every line, including long URLs and explicit paragraph breaks."""
    import re
    lines = []
    for para in str(text).split("\n"):
        cur = ""
        # Keep sentence endings and closing quotes with the preceding character.
        # Otherwise a short quote can leave a lone ” on its own line.
        for token in re.findall(r"(?:[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*|.)[，。！？；：、…）》」』】”’]*", para):
            if cur and text_width(d, cur + token, f) > max_w:
                lines.append(cur.rstrip()); cur = ""
            for ch in token:
                if cur and text_width(d, cur + ch, f) > max_w:
                    lines.append(cur.rstrip()); cur = ""
                cur += ch
        lines.append(cur.rstrip())
    return lines or [""]


def _right_font(text: str, size: int):
    """右侧文字可能是中文（周五/个口），拉丁字体没有汉字会渲染成方框。"""
    has_cjk = any(ord(ch) > 127 for ch in str(text))
    return font("bold" if has_cjk else "num", size)


def header(d, title: str, sub: str = "", right: str = "", h: int = 92):
    d.rectangle([0, 0, CARD_W, h], fill=BLACK)
    d.text((30, 20), title, font=font("bold", 36), fill=WHITE)
    if sub:
        d.text((30, 62), sub, font=font("light", 17), fill=WHITE)
    if right:
        f = _right_font(right, 30)
        w = text_width(d, right, f)
        d.text((CARD_W - 30 - w, 28), right, font=f, fill=WHITE)


def section(d, y: int, title: str, right: str = "") -> int:
    d.text((30, y), title, font=font("bold", 21), fill=BLACK)
    tw = text_width(d, title, font("bold", 21))
    right_w = 0
    if right:
        rf = _right_font(right, 20)
        right_w = text_width(d, right, rf)
        d.text((CARD_W - 30 - right_w, y), right, font=rf, fill=BLACK)
    d.line([30 + tw + 12, y + 13, CARD_W - 30 - (right_w + 12 if right else 0), y + 13],
           fill=BLACK, width=2)
    return y + 36


def bar(d, x: int, y: int, w: int, h: int, pct: float, color=BLACK, filled=True):
    pct = max(0.0, min(1.0, pct))
    d.rectangle([x, y, x + w, y + h], outline=BLACK, width=2)
    if filled and pct > 0:
        d.rectangle([x + 2, y + 2, x + 2 + int((w - 4) * pct), y + h - 2], fill=color)


def footer(d, left: str = "", right: str = ""):
    y = CARD_H - 46
    d.line([30, y - 18, CARD_W - 30, y - 18], fill=BLACK, width=2)
    if left:
        d.text((30, y), left, font=font("light", 19), fill=BLACK)
    if right:
        w = text_width(d, right, font("light", 15))
        d.text((CARD_W - 30 - w, y), right, font=font("light", 19), fill=BLACK)


# ─────────────── 混合风格：色块（Aicher）+ 网格（Müller-Brockmann）+ 点阵 ───────────────
# 三条规矩：
#  1) 白底，颜色只出现在"几何块 / 圆点 / 数字"上，单卡最多 3 种颜色；
#  2) 所有元素对齐 12 栏网格（边距 28、栏宽 39.3），标题永远在左上角红方块右侧；
#  3) 数据用点阵/条形表达，文字只留必要信息。

M = 34                      # 外边距（安全边界，真机边框会吃掉 2~3mm）
GRID_W = CARD_W - M * 2     # 472
COL = GRID_W / 12           # 39.33


def _col_x(n):              # 第 n 栏的左边
    return M + n * COL


def _rule(d, y, x0=M, x1=CARD_W - M, w=2, color=BLACK):
    d.line([x0, y, x1, y], fill=color, width=w)


def _head(d, title, meta="", color=RED):
    d.rectangle([M, 34, M + 13, 47], fill=color)
    d.text((M + 24, 20), title, font=font("bold", 30), fill=BLACK)
    if meta:
        mw = text_width(d, meta, _right_font(meta, 16))
        d.text((CARD_W - M - mw, 32), meta, font=_right_font(meta, 16), fill=BLACK)


def _num(d, x, y, value, size, color=BLACK, unit="", unit_size=None, unit_color=None):
    f = font("num", size)
    d.text((x, y), value, font=f, fill=color)
    w = text_width(d, value, f)
    if unit:
        uf = font("num", unit_size or int(size * 0.42))
        d.text((x + w + 3, y + int(size * 0.22)), unit, font=uf, fill=unit_color or color)
        w += text_width(d, unit, uf) + 3
    return x + w


def _circle(d, cx, cy, r, color=BLACK, outline=False, width=3):
    box = [cx - r, cy - r, cx + r, cy + r]
    if outline:
        d.ellipse(box, outline=color, width=width)
    else:
        d.ellipse(box, fill=color)


def _bar(d, x, y, w, h, pct, color=RED, bg_outline=True):
    if bg_outline:
        d.rectangle([x, y, x + w, y + h], outline=BLACK, width=3)
    inner = max(0, int((w - 6) * max(0, min(1, pct))))
    if inner:
        d.rectangle([x + 3, y + 3, x + 3 + inner, y + h - 3], fill=color)


def _aqi_label(aqi):
    try:
        a = int(aqi)
    except (TypeError, ValueError):
        return "未知", BLACK
    if a <= 50:
        return "优", GREEN
    if a <= 100:
        return "良", YELLOW
    if a <= 150:
        return "轻度污染", RED
    if a <= 200:
        return "中度污染", RED
    return "重度污染", RED


def _aqi_advice(aqi):
    try:
        a = int(aqi)
    except (TypeError, ValueError):
        return ""
    if a <= 50:
        return "空气很好，适合户外"
    if a <= 100:
        return "可以正常活动"
    if a <= 150:
        return "敏感人群减少户外"
    return "建议关窗"


def _wx_icon(d, x: int, y: int, size: int, code):
    """天气图标：实心色块 + 粗黑描边，墨水屏上才看得清。"""
    import math
    try:
        c = int(code)
    except (TypeError, ValueError):
        c = 0
    cx, cy, r = x + size // 2, y + size // 2, size // 5

    def _cloud_icon(ccx, ccy, sz, fill=BLACK):
        rr = sz // 6
        for dx, dy in ((-rr, 0), (0, -rr), (rr, 0)):
            d.ellipse([ccx + dx - rr, ccy + dy - rr, ccx + dx + rr, ccy + dy + rr], fill=fill)
        d.rectangle([ccx - rr, ccy, ccx + rr, ccy + rr], fill=fill)

    if c in (0, 1):
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=YELLOW, outline=BLACK, width=5)
        for i in range(8):
            a = math.pi * i / 4
            d.line([cx + math.cos(a) * (r + 9), cy + math.sin(a) * (r + 9),
                    cx + math.cos(a) * (r + 24), cy + math.sin(a) * (r + 24)], fill=BLACK, width=6)
    elif c in (2, 3):
        d.ellipse([cx - r - 8, cy - r - 10, cx + r - 4, cy + r - 6], fill=YELLOW, outline=BLACK, width=4)
        _cloud_icon(cx - 2, cy + 8, size)
    elif c in (45, 48):
        for i in range(3):
            yy = cy - r + i * r
            d.line([cx - r * 2, yy, cx + r * 2, yy], fill=BLACK, width=6)
    else:
        _cloud_icon(cx, cy - r // 2, size)
        for i in range(3):
            xx = cx - r + i * r
            d.line([xx, cy + r // 2, xx - 4, cy + r + r // 2], fill=BLUE, width=5)


# ── 每日总结 ──

def _text_plan(d, text, w, h, size=24, weight="light", max_lines=None, min_px=18, scale=None, line=None):
    start = max(min_px, round(size * BASE_FONT * (_SCALE if scale is None else scale)))
    for px in range(start, min_px-1, -1):
        f = font_px(weight, px)
        lines = wrap(d, text, f, w)
        heights = [max(1, d.textbbox((0, 0), t or "国", font=f, anchor="lt")[3]) for t in lines]
        step = max(max(heights) + 5, round(px * 1.30 * (_LINE if line is None else line)))
        capacity = max(1, int((h - max(heights)) // step) + 1)
        if max_lines is not None: capacity = min(capacity, max_lines)
        if len(lines) <= capacity and max(heights) <= h and all(text_width(d, t, f) <= w for t in lines): break
    clipped = len(lines) > capacity
    lines = lines[:capacity]
    if clipped:
        last = lines[-1].rstrip()
        while last and text_width(d, last + "…", f) > w: last = last[:-1]
        lines[-1] = last + "…"
    if max(heights[:len(lines)]) > h:
        return f, [], step, 0, True
    height = (len(lines)-1)*step + max(heights[:len(lines)])
    return f, lines, step, height, clipped


def _box(d, text, x, y, w, h, size=24, weight="light", color=BLACK,
         align="left", valign="top", max_lines=None, min_px=18, scale=None, line=None):
    if not str(text) or w <= 0 or h < 18: return 0
    f, lines, step, height, _ = _text_plan(d, str(text), w, h, size, weight, max_lines, min_px, scale, line)
    yy = y + (max(0, h-height)/2 if valign == "center" else 0)
    for ln in lines:
        tw = text_width(d, ln, f)
        xx = x + ((w-tw)/2 if align == "center" else w-tw if align == "right" else 0)
        d.text((xx, yy), ln, font=f, fill=color, anchor="lt")
        yy += step
    return height


def _page(title, meta="", accent=RED):
    from PIL import ImageDraw
    img = new_canvas(); d = ImageDraw.Draw(img)
    d.rectangle([M, 35, M+11, 46], fill=accent)
    _box(d, title, M+24, 28, GRID_W-24, 43, 29, "bold", max_lines=1)
    if meta: _box(d, meta, M, 82, GRID_W, 28, 17, max_lines=1)
    _rule(d, Y_RULE)
    return img, d


def _foot(d, left, right="土豆片"):
    _rule(d, Y_FOOT_RULE)
    rw = min(180, GRID_W*.4) if right else 0
    _box(d, left, M, 748, GRID_W-rw-12, 24, 15, max_lines=1)
    if right: _box(d, right, CARD_W-M-rw, 748, rw, 24, 15, align="right", max_lines=1)


def _todo_rows(d, todos, top, bottom, size=25, numbered=True):
    items = [str(t) for t in todos if t]
    if not items:
        _box(d, "今天还没有安排", M, top+16, GRID_W, 40, 23)
        return
    gap = max(7, round(18 * _LINE))
    available = bottom-top
    # Compact short lists; dense lists keep enough height to wrap safely.
    h = min((available-gap*(len(items)-1))/len(items), max(54, 80*_LINE))
    for i, item in enumerate(items):
        y = top+i*(h+gap)
        d.rectangle([M, y+3, M+20, y+23], outline=BLACK, width=2)
        _box(d, item, M+36, y, GRID_W-36, h, size, max_lines=3)
        if i < len(items)-1: _rule(d, y+h+7, x0=M+36)


def _weather_stats(d, w, y, h=80):
    for i, (label, val, color) in enumerate([
        ("最高", w.get('hi'), RED), ("最低", w.get('lo'), BLUE), ("体感", w.get('feels'), BLACK)]):
        x = M+i*GRID_W/3
        _box(d, label, x+4, y, GRID_W/3-12, 26, 18)
        _box(d, "—" if val is None else f"{val:.0f}°", x+4, y+min(45,max(28,36*_LINE)), GRID_W/3-12, h-min(45,max(28,36*_LINE)), 29, "num", color)


def render_summary(ctx: dict):
    now=ctx['now']; w=ctx.get('weather') or {}; q=ctx.get('quote') or {}
    img,d=_page("每日总结", f"{now:%Y/%m/%d}  {WEEKDAYS[now.weekday()]}")
    _box(d, f"{now.day:02d}", M, 150, 205, 106, 92, "num", RED)
    _box(d, f"{now.month}月", M+4, 272, 180, 30, 21)
    _box(d, "—" if w.get('temp') is None else f"{w['temp']:.0f}°C", 270, 158, 224, 72, 58, "num")
    _box(d, w.get('text') or '天气暂无数据', 270, 244, 224, 32, 22, "bold", max_lines=1)
    _box(d, w.get('city') or '', 270, 279, 224, 26, 17, max_lines=1)
    d.rectangle([M, 316, CARD_W-M, 322], fill=YELLOW)
    todos=[t for t in ctx.get('todos',[]) if t][:4]
    _box(d, f"今日待办  /  {len(todos)} 项", M, 345, GRID_W, 30, 21, "bold")
    _todo_rows(d,todos,388,617,24)
    _rule(d,638)
    _box(d, '“'+(q.get('text') or '把今天过好。')+'”', M, 658, GRID_W, 56, 20, max_lines=2)
    _foot(d, "今天也在认真生活")
    return img


# ── 天气 ──
def render_weather(ctx: dict):
    w=ctx.get('weather') or {};now=ctx['now']
    img,d=_page('今日天气',w.get('city') or now.strftime('%m/%d'))
    if w.get('temp') is None:
        _box(d,'天气暂时无法获取',M,250,GRID_W,80,32,'bold');_foot(d,'稍后再试');return img
    _box(d,f"{w['temp']:.0f}°",M,150,GRID_W-112,150,126,'num')
    _wx_icon(d,CARD_W-M-85,174,80,w.get('code'))
    _box(d,w.get('text') or '',M,314,GRID_W,47,32,'bold',max_lines=1)
    _rule(d,380)
    _weather_stats(d,w,400,82)
    _rule(d,503,w=2)
    _box(d,'未来几小时',M,525,GRID_W,26,19,'bold')
    hours=(w.get('hourly') or [])[:4]
    for i,hour in enumerate(hours):
        cw=GRID_W/max(1,len(hours));x=M+i*cw
        _box(d,hour.get('t') or '',x,574,cw-8,25,16,'num',align='center',max_lines=1)
        t=hour.get('temp');_box(d,'—' if t is None else f'{t:.0f}°',x,574+min(43,max(29,35*_LINE)),cw-8,38,27,'num',BLUE,align='center')
        _box(d,hour.get('text') or '',x,574+min(96,max(71,87*_LINE)),cw-8,45,17,align='center',max_lines=2)
    aq=w.get('aqi');label,_=_aqi_label(aq) if aq is not None else ('暂无数据',BLACK)
    _foot(d,f'AQI {aq} · {label}' if aq is not None else '空气质量暂无数据','天气')
    return img


# ── 时间进度 ──
def render_progress(ctx: dict):
    from datetime import timedelta
    now=ctx['now'];start=datetime(now.year,1,1);end=datetime(now.year+1,1,1)
    total=(end-start).days;passed=(now-start).days+1;pct=passed/total
    img,d=_page('时间进度',str(now.year))
    _box(d,f'{pct*100:.0f}%',M,153,GRID_W,132,106,'num',RED)
    _box(d,f'已过 {passed} / {total} 天',M,302,GRID_W,33,21)
    cols=32;gap=(GRID_W-12)/(cols-1)
    for i in range(total):
        cx=M+6+(i%cols)*gap;cy=365+(i//cols)*min(gap, max(10, gap*_LINE))
        _circle(d,cx,cy,4.8,RED if i<passed else BLACK,outline=i>=passed,width=1)
    import calendar
    mp=(now.day-1+now.hour/24)/calendar.monthrange(now.year,now.month)[1]
    wp=(now.weekday()+now.hour/24)/7;dp=(now.hour*60+now.minute)/1440
    for j,(label,p,color) in enumerate([('本月',mp,GREEN),('本周',wp,BLUE),('今天',dp,RED)]):
        y=556+j*min(66, max(35, 51*_LINE))
        _box(d,label,M,y,90,30,19,'bold');_box(d,f'{p*100:.0f}%',M+88,y,85,30,19,'num',align='right')
        _bar(d,M+190,y+3,GRID_W-190,22,p,color)
    _foot(d,f'今年还剩 {(end-now).days} 天')
    return img


# ── 今日待办 ──
def render_todo(ctx: dict):
    now=ctx['now']; items=[t for t in ctx.get('todos',[]) if t][:6]
    img,d=_page('今日待办', f"{now:%m/%d}  {WEEKDAYS[now.weekday()]}  ·  {len(items)} 件")
    d.rectangle([M, 139, M+64, 145],fill=YELLOW)
    _todo_rows(d,items,169,701,27)
    if not items:
        for y in range(270,680,80):
            d.rectangle([M,y,M+20,y+20],outline=BLACK,width=2)
            _rule(d,y+22,x0=M+40,w=1)
    _foot(d,'勾掉一件算一件',now.strftime('%H:%M'))
    return img


# ── 每日一句 ──
def render_quote(ctx: dict):
    now=ctx['now'];q=ctx.get('quote') or {}
    img,d=_page('每日一句',now.strftime('%Y/%m/%d'))
    d.rectangle([M,184,M+6,602],fill=RED)
    _box(d,q.get('text') or '把今天过好。',M+28,184,GRID_W-28,418,39,'bold',valign='center')
    _box(d,'— '+str(q.get('from') or '佚名'),M+28,644,GRID_W-28,52,18,align='right',max_lines=2)
    _foot(d,'每日一句')
    return img


def render_poem(ctx: dict):
    p=ctx.get('poem') or {};title=p.get('title') or '今日诗词'
    author=' · '.join(str(p[k]) for k in ('dynasty','author') if p.get(k))
    img,d=_page(title,author)
    raw=poem_lines.paragraphs(title,p.get('lines') or ['今天也要好好生活。'])
    body='\n'.join(raw)
    note=str(ctx.get('note') or '').strip()
    bottom=546 if note else 700
    _box(d,body,M,154,GRID_W,bottom-154,30,'bold',valign='center',min_px=18 if ctx.get('poem_full') else 28)
    if note:
        _rule(d,568,w=1)
        _box(d,'赏析',M,587,GRID_W,25,17,'bold',RED)
        _box(d,note,M,625,GRID_W,82,19,max_lines=3)
    _foot(d,'每日诗词')
    return img


# ── 月历（白底 + 红色今天） ──
def render_calendar(ctx: dict):
    import calendar
    now=ctx['now'];img,d=_page(f'{now.year} 年 {now.month} 月',f'第 {now.timetuple().tm_yday} 天')
    cw=GRID_W/7
    for i,wd in enumerate(WEEKDAYS_SHORT):
        _box(d,wd,M+i*cw,153,cw,30,20,'bold',RED if i>=5 else BLACK,align='center')
    weeks=calendar.Calendar().monthdayscalendar(now.year,now.month)
    ch=min(432/len(weeks), max(54, 78*_LINE))
    for j,week in enumerate(weeks):
        for i,day in enumerate(week):
            if not day:continue
            x=M+i*cw;y=202+j*ch
            col=RED if i>=5 else BLACK
            if day==now.day:
                r=min(cw,ch)/2-5;cx=x+cw/2;cy=y+ch/2
                d.ellipse([cx-r,cy-r,cx+r,cy+r],fill=RED);col=WHITE
            _box(d,str(day),x+6,y+8,cw-12,ch-16,28,'num',col,align='center',valign='center',max_lines=1)
    _rule(d,657,w=1)
    left=calendar.monthrange(now.year,now.month)[1]-now.day
    _box(d,f'本月还剩 {left} 天',M,679,GRID_W,30,21,'bold')
    _foot(d,f'{now:%Y/%m/%d}',WEEKDAYS[now.weekday()])
    return img


# ── 倒计时（白底 + 彩色天数） ──
def render_countdown(ctx: dict):
    now=ctx['now'];items=[]
    for item in ctx.get('countdowns') or []:
        try:
            target=datetime.strptime(str(item.get('date')), '%Y-%m-%d').date()
            items.append((abs((target-now.date()).days),(target-now.date()).days,item))
        except (ValueError,TypeError):continue
    items.sort(key=lambda x:x[0]);items=items[:5]
    img,d=_page('倒计时',now.strftime('%Y/%m/%d'))
    if not items:_box(d,'添加一个值得期待的日子',M,280,GRID_W,100,30,'bold')
    rh=min(550/max(1,len(items)), max(110, 150*_LINE))
    for i,(_,days,item) in enumerate(items):
        y=153+i*rh
        _box(d,item.get('name') or '重要日子',M,y,GRID_W-150,36,23,'bold',max_lines=1)
        _box(d,item['date'],CARD_W-M-143,y+3,143,28,16,'num',align='right',max_lines=1)
        offset=min(64,max(42,round(32+16*_LINE)))
        _box(d,str(abs(days)),M,y+offset,GRID_W-135,rh-offset-16,56,'num',[RED,BLUE,BLACK][i%3],max_lines=1)
        _box(d,'就是今天' if days==0 else '天后' if days>0 else '天前',CARD_W-M-115,y+offset+10,115,35,19,align='right')
        if i<len(items)-1:_rule(d,y+rh-12,w=1)
    _foot(d,'每一天都值得期待')
    return img


# ── 充电统计 ──
def render_energy(ctx: dict):
    energy=(ctx.get('energy') or [])[:4];today=(ctx.get('energy_today') or [])[:4]
    img,d=_page('充电统计','昨日用电量 · Wh')
    total=sum(float(x.get('wh') or 0) for x in energy)
    _box(d,f'{total:.1f}',M,151,GRID_W,112,91,'num')
    maxwh=max([float(x.get('wh') or 0) for x in energy]+[1])
    for i,row in enumerate(energy):
        y=294+i*min(64, max(48, 57*_LINE))
        _box(d,f"{row.get('port','')}  {float(row.get('wh') or 0):.1f} Wh",M,y,GRID_W-150,25,19,max_lines=1)
        _box(d,f"峰值 {row.get('peak') or 0} W",CARD_W-M-145,y,145,25,16,align='right',max_lines=1)
        _bar(d,M,y+34,GRID_W,9,float(row.get('wh') or 0)/maxwh,[YELLOW,RED,BLUE,GREEN][i])
    _rule(d,538,w=1)
    _box(d,'今天累计',M,558,160,27,20,'bold')
    _box(d,f"{sum(float(r.get('wh') or 0) for r in today):.1f} Wh",M+165,558,GRID_W-165,27,20,'num',align='right')
    for i,row in enumerate(today):
        _box(d,f"{row.get('port','')}   {float(row.get('wh') or 0):.1f} Wh   {row.get('count') or 0} 次",M,601+i*min(34, max(27, 29*_LINE)),GRID_W,25,18,max_lines=1)
    _foot(d,'数据来自本地充电记录')
    return img


# ── 装饰图标（六色矢量小图，用来补留白） ──
def _icon_sun(d, x, y, s, color=YELLOW):
    import math
    r = s // 5
    cx, cy = x + s // 2, y + s // 2
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)
    for i in range(8):
        a = math.pi * i / 4
        d.line([cx + math.cos(a) * (r + 3), cy + math.sin(a) * (r + 3),
                cx + math.cos(a) * (r + 8), cy + math.sin(a) * (r + 8)], fill=color, width=3)


def _icon_cloud(d, x, y, s, color=BLUE):
    r = s // 6
    cx, cy = x + s // 2, y + s // 2
    for dx, dy, rr in ((-r, 0, r), (0, -r, r), (r, 0, r)):
        d.ellipse([cx + dx - rr, cy + dy - rr, cx + dx + rr, cy + dy + rr], fill=color)
    d.rectangle([cx - r, cy, cx + r, cy + r], fill=color)


def _icon_bolt(d, x, y, s, color=YELLOW):
    d.polygon([(x + s * .55, y), (x + s * .2, y + s * .58), (x + s * .45, y + s * .58),
               (x + s * .35, y + s), (x + s * .8, y + s * .42), (x + s * .52, y + s * .42)],
              fill=color)


def _icon_heart(d, x, y, s, color=RED):
    r = s // 4
    d.ellipse([x + s * .1, y + s * .18, x + s * .5, y + s * .58], fill=color)
    d.ellipse([x + s * .5, y + s * .18, x + s * .9, y + s * .58], fill=color)
    d.polygon([(x + s * .1, y + s * .45), (x + s * .9, y + s * .45), (x + s * .5, y + s * .9)],
              fill=color)


def _icon_cup(d, x, y, s, color=RED):
    # 杯身（梯形）+ 把手 + 托盘
    d.polygon([(x + s * .16, y + s * .34), (x + s * .68, y + s * .34),
               (x + s * .60, y + s * .80), (x + s * .24, y + s * .80)], fill=color)
    d.arc([x + s * .60, y + s * .40, x + s * .92, y + s * .68], start=-80, end=80, fill=color, width=4)
    d.line([x + s * .08, y + s * .88, x + s * .78, y + s * .88], fill=BLACK, width=3)
    for i in range(2):
        d.line([x + s * (.32 + i * .16), y + s * .18, x + s * (.36 + i * .16), y + s * .06],
               fill=BLACK, width=2)


def _icon_book(d, x, y, s, color=BLUE):
    # 摊开的书：左右两页往下收
    d.polygon([(x + s * .10, y + s * .30), (x + s * .48, y + s * .22),
               (x + s * .48, y + s * .80), (x + s * .10, y + s * .86)], fill=color)
    d.polygon([(x + s * .52, y + s * .22), (x + s * .90, y + s * .30),
               (x + s * .90, y + s * .86), (x + s * .52, y + s * .80)], fill=color)
    d.line([x + s * .50, y + s * .20, x + s * .50, y + s * .84], fill=BLACK, width=2)


def _icon_leaf(d, x, y, s, color=GREEN):
    d.ellipse([x + s * .12, y + s * .08, x + s * .88, y + s * .70], fill=color)
    d.line([x + s * .5, y + s * .70, x + s * .5, y + s * .94], fill=BLACK, width=3)


def _icon_smiley(d, x, y, s, color=YELLOW):
    cx, cy, r = x + s // 2, y + s // 2, s // 2 - 2
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color, outline=BLACK, width=2)
    d.ellipse([cx - r // 3, cy - r // 4, cx - r // 3 + 3, cy - r // 4 + 3], fill=BLACK)
    d.ellipse([cx + r // 4, cy - r // 4, cx + r // 4 + 3, cy - r // 4 + 3], fill=BLACK)
    d.arc([cx - r // 2, cy - r // 6, cx + r // 2, cy + r // 2], start=20, end=160, fill=BLACK, width=2)


ICONS = {
    "sun": _icon_sun, "cloud": _icon_cloud, "bolt": _icon_bolt, "heart": _icon_heart,
    "cup": _icon_cup, "book": _icon_book, "leaf": _icon_leaf, "smiley": _icon_smiley,
}


def draw_icon(d, name, x, y, size):
    fn = ICONS.get(name)
    if fn:
        fn(d, x, y, size)


def icon_row(d, y, names, size=34, gap=10, x=None):
    """一排小图标，用来点缀留白。"""
    x = M if x is None else x
    for i, n in enumerate(names):
        draw_icon(d, n, x + i * (size + gap), y, size)


# ── AI 生图 ──
def render_ai(ctx: dict):
    ai = ctx.get("ai") or {}
    prompt = str(ai.get("prompt") or "").strip()
    img_path = ai.get("image")
    if img_path:
        from PIL import Image, ImageDraw
        from image_tone import NEUTRAL, tune
        img = new_canvas(); d = ImageDraw.Draw(img)
        band = 112
        with Image.open(img_path) as source:
            src = source.convert("RGB")
        w0, h0 = src.size
        src = src.crop((0, 0, w0, max(1, int(h0 * .96))))
        img.paste(tune(_cover(src, CARD_W, CARD_H-band), ai.get("tone", NEUTRAL)), (0, 0))
        _rule(d, CARD_H-band, x0=0, x1=CARD_W)
        _box(d, prompt, M, CARD_H-band+12, GRID_W, 52, 19, max_lines=2)
        _box(d, "AI 生图 · 土豆片", M, 754, GRID_W, 23, 15, max_lines=1)
        return img
    img, d = _page("AI 生图", ctx["now"].strftime("%Y/%m/%d"))
    _box(d, "还没有生成图片", M, 171, GRID_W, 58, 30, "bold", max_lines=1)
    _box(d, "在控制台填写提示词，再点击「生成一张」。", M, 251, GRID_W, 65, 21, max_lines=2)
    d.rectangle([M, 350, CARD_W-M, 630], outline=BLACK, width=2)
    _box(d, "提示词", M+18, 370, GRID_W-36, 30, 20, "bold")
    _box(d, prompt or "a quiet desk at night, warm lamp, cinematic", M+18, 425, GRID_W-36, 183, 23)
    _foot(d, "生成后这里会显示图片")
    return img


# ─────────────────────────── 自定义卡片（积木式） ───────────────────────────
# 用户自己排：每个 block 是一个可开关/可排序的积木，竖着往下堆。
# 支持：标题 / 日期大字 / 天气 / 待办 / 一句 / 点阵 / 图片 / 文本 / 分割线
ACCENTS = {"red": RED, "blue": BLUE, "green": GREEN, "black": BLACK, "yellow": YELLOW}


def _draw_block(d, img, blk, ctx, y, width, accent):
    """画一个积木，返回它占的高度。"""
    t = blk.get("type")
    align = blk.get("align") or "left"
    x = M
    w = width
    if t == "title":
        text = blk.get("text") or ctx.get("title") or "土豆片"
        f = font("bold", 30)
        d.rectangle([x, y + 2, x + 10, y + 30], fill=accent)
        d.text((x + 20, y), text, font=f, fill=BLACK)
        return 46
    if t == "bigdate":
        now = ctx["now"]
        f = font("num", 88)
        txt = f"{now.day:02d}"
        d.text((x, y), txt, font=f, fill=accent)
        wd = text_width(d, txt, f)
        d.text((x + wd + 8, y + 44), f"{now.month}月", font=font("bold", 20), fill=BLACK)
        d.text((x + wd + 8, y + 72), WEEKDAYS[now.weekday()], font=font("light", 19), fill=BLACK)
        return int(88 * scale()) + 6
    if t == "weather":
        wdata = ctx.get("weather") or {}
        if wdata.get("temp") is None:
            return 0
        f = font("num", 54)
        s = f"{wdata['temp']:.0f}°"
        d.text((x, y), s, font=f, fill=BLACK)
        ww = text_width(d, s, f)
        d.text((x + ww + 10, y + 10), wdata.get("text", ""), font=font("bold", 20), fill=accent)
        d.text((x + ww + 10, y + 38), f"{wdata.get('city','')} {round(wdata.get('lo',0))}~{round(wdata.get('hi',0))}°",
               font=font("light", 18), fill=BLACK)
        return int(54 * scale()) + 18
    if t == "todos":
        todos = [x_ for x_ in (ctx.get("todos") or []) if x_][:5]
        yy = y
        if not todos:
            d.text((x, yy), "今天还没有安排", font=font("light", 19), fill=BLACK)
            return 34
        for i, item in enumerate(todos):
            _circle(d, x + 10, yy + 12, 10, accent)
            f = font("light", 21)
            lines = wrap(d, item, f, w - 34)[:1]
            d.text((x + 30, yy), lines[0] if lines else item, font=f, fill=BLACK)
            yy += int(34 * _LINE)
        return yy - y + 6
    if t == "quote":
        q = ctx.get("quote") or {}
        f = font("light", 20)
        lines = wrap(d, f"“{q.get('text','')}”", f, w)[:2]
        yy = y
        for ln in lines:
            d.text((x, yy), ln, font=f, fill=BLACK)
            yy += int(40 * _LINE)
        if q.get("from"):
            d.text((x, yy), f"— {q['from']}", font=font("light", 13), fill=accent)
            yy += int(22 * _LINE)
        return yy - y + 4
    if t == "dots":
        now = ctx["now"]
        passed = (now - datetime(now.year, 1, 1)).days + 1
        total = 365 + (1 if now.year % 4 == 0 else 0)
        n = 52
        filled = int(n * passed / total)
        for i in range(n):
            cx = x + i * 8.6
            _circle(d, cx, y + 8, 3.2, accent if i < filled else BLACK,
                    outline=i >= filled, width=1)
        d.text((x, y + 24), f"已过 {passed}/{total} 天", font=font("light", 16), fill=BLACK)
        return 38
    if t == "text":
        f = font(blk.get("weight") or "light", int(blk.get("size") or 20))
        txt = blk.get("text") or ""
        lines = wrap(d, txt, f, w)[:4]
        yy = y
        for ln in lines:
            if align == "center":
                d.text((x + (w - text_width(d, ln, f)) / 2, yy), ln, font=f, fill=BLACK)
            else:
                d.text((x, yy), ln, font=f, fill=BLACK)
            yy += int(f.size * 1.35)
        return yy - y + 4

    if t == "qr":
        # 二维码积木：把链接/文本编成二维码，按六色画成方块
        try:
            import qrcode
        except Exception:
            d.rectangle([x, y, x + 200, y + 200], outline=BLACK, width=2)
            d.text((x + 12, y + 12), "（缺少 qrcode 库）", font=font("light", 14), fill=BLACK)
            return 208
        txt = str(blk.get("text") or "").strip() or "https://github.com/shidaifufen"
        qr = qrcode.QRCode(border=1, box_size=1, error_correction=qrcode.constants.ERROR_CORRECT_M)
        qr.add_data(txt)
        qr.make(fit=True)
        mat = qr.get_matrix()
        n = len(mat)
        size = min(int(w), int(blk.get("height") or 240), 300)
        cell = max(1, size // n)
        size = cell * n
        ox = x + (w - size) // 2
        d.rectangle([ox - 6, y - 6, ox + size + 6, y + size + 6], fill=WHITE, outline=BLACK, width=2)
        for ry, row in enumerate(mat):
            for rx, v in enumerate(row):
                if v:
                    d.rectangle([ox + rx * cell, y + ry * cell,
                                 ox + (rx + 1) * cell - 1, y + (ry + 1) * cell - 1], fill=BLACK)
        return size + 12

    if t == "rule":
        d.line([x, y + 6, x + w, y + 6], fill=BLACK, width=2)
        return 18
    if t == "image":
        src = ctx.get("image_path")
        h = int(blk.get("height") or 260)
        if not src:
            d.rectangle([x, y, x + w, y + h], outline=BLACK, width=1)
            d.text((x + 16, y + 16), "（没有可用图片）", font=font("light", 19), fill=BLACK)
            return h
        from PIL import Image
        try:
            im = Image.open(src).convert("RGB")
            img.paste(_cover(im, int(w), h), (int(x), int(y)))
        except Exception:
            pass
        return h
    return 0


def render_custom(ctx: dict):
    cfg=ctx.get('custom') or {};accent=ACCENTS.get(cfg.get('accent') or 'red',RED)
    blocks=[b for b in cfg.get('blocks',[]) if b.get('on') is not False]
    img,d=_page(cfg.get('title') or '我的卡片',ctx['now'].strftime('%Y/%m/%d'),accent)
    desired={'title':66,'bigdate':112,'weather':85,'todos':160,'quote':114,'dots':61,'text':100,'rule':12,'image':200,'qr':200}
    weights=[]
    for b in blocks:
        t=b.get('type'); h=desired.get(t,55)
        if t in ('image','qr'): h=max(24,min(400,int(b.get('height') or h)))
        elif t=='todos': h=max(36,max(28,40*_LINE)*len([x for x in ctx.get('todos',[]) if x][:5]))
        elif t in ('quote','text','title'):
            text=(ctx.get('quote') or {}).get('text','') if t=='quote' else b.get('text') or cfg.get('title') or ''
            _,_,_,used,_=_text_plan(d,text,GRID_W-(18 if t=='title' else 0),h,28 if t=='title' else 21)
            h=max(36,used+6)
        weights.append(h)
    # Minimum readable rows; excess blocks get an explicit continuation marker.
    shown=[];budget=552
    for b,h in zip(blocks,weights):
        if (len(shown)+1)*46+max(0,len(shown))*10>budget:break
        shown.append((b,h))
    overflow=len(shown)<len(blocks)
    if overflow:budget-=30
    total=sum(h for b,h in shown);gap=round(14*_LINE)
    factor=min(1,(budget-gap*max(0,len(shown)-1))/max(1,total))
    y=151
    for blk,wanted in shown:
        h=wanted*factor;t=blk.get('type');text=blk.get('text') or '';align=blk.get('align') or 'left'
        if t=='title':
            d.rectangle([M,y+2,M+5,y+h-2],fill=accent)
            _box(d,text or ctx.get('title') or '土豆片',M+18,y,GRID_W-18,h,28,'bold',max_lines=2)
        elif t=='bigdate':
            _box(d,f"{ctx['now'].day:02d}",M,y,170,h,78,'num',accent)
            _box(d,f"{ctx['now'].month}月  {WEEKDAYS[ctx['now'].weekday()]}",M+190,y+max(0,(h-30)/2),GRID_W-190,30,21,max_lines=1)
        elif t=='weather':
            w=ctx.get('weather') or {};temp=w.get('temp')
            _box(d,'—' if temp is None else f'{temp:.0f}°',M,y,170,h,50,'num')
            _box(d,(w.get('text') or '')+'\n'+(w.get('city') or ''),M+190,y,GRID_W-190,h,20,max_lines=2)
        elif t=='todos':
            todos=[str(x) for x in ctx.get('todos',[]) if x][:5]
            if not todos:_box(d,'今天还没有安排',M,y,GRID_W,h,21)
            rh=min(h/max(1,len(todos)),max(28,40*_LINE))
            for i,item in enumerate(todos):
                _box(d,'· '+item,M,y+i*rh,GRID_W,rh,21,max_lines=1)
        elif t=='quote':
            q=ctx.get('quote') or {};_box(d,'“'+(q.get('text') or '')+'”',M,y,GRID_W,h,21,max_lines=3)
        elif t=='text':_box(d,text,M,y,GRID_W,h,int(blk.get('size') or 20),blk.get('weight') or 'light',align=align)
        elif t=='rule':_rule(d,y+h/2,w=1)
        elif t=='dots':
            now=ctx['now'];passed=now.timetuple().tm_yday
            for i in range(52):_circle(d,M+4+i*(GRID_W-8)/51,y+5,3,accent if i<52*passed/366 else BLACK,outline=i>=52*passed/366,width=1)
            _box(d,f'已过 {passed} 天',M,y+20,GRID_W,max(18,h-20),17,max_lines=1)
        elif t=='qr':
            try:
                import qrcode
                qr=qrcode.QRCode(border=4,box_size=1);qr.add_data(text or 'https://github.com/shidaifufen');qr.make(fit=True)
                from PIL import Image
                code=qr.make_image(fill_color=BLACK,back_color=WHITE).convert('RGB');n=len(qr.get_matrix());side=n*max(1,int(min(GRID_W,h)/n))
                if side<=h:img.paste(code.resize((side,side),Image.Resampling.NEAREST),(int(M+(GRID_W-side)/2),int(y)))
                else:_box(d,'二维码空间不足，请减少积木',M,y,GRID_W,h,18)
            except ImportError:_box(d,'缺少二维码组件',M,y,GRID_W,h,18)
        elif t=='image':
            from PIL import Image,ImageOps
            try:
                with Image.open(ctx.get('image_path')) as source:photo=ImageOps.fit(source.convert('RGB'),(int(GRID_W),int(h)))
                img.paste(photo,(M,int(y)))
            except (OSError,TypeError,AttributeError):
                d.rectangle([M,y,CARD_W-M,y+h],outline=BLACK,width=1)
                _box(d,'没有可用图片',M+12,y+10,GRID_W-24,max(20,h-20),18)
        y+=h+gap
    if overflow:_box(d,f'… 另有 {len(blocks)-len(shown)} 个积木，请减少内容',M,699,GRID_W,23,17,max_lines=1)
    _foot(d,'自定义卡片')
    return img


def fit_content(img, margin: int = 18, max_scale: float = 1.6, min_scale: float = 1.0):
    """把画好的内容按"非白像素"包围盒整体放大，尽量填满画布。

    元素位置不变、比例不变，只是整体放大——这正是"元素固定时把版面撑满"的做法。
    放大会让笔画变粗，所以先用 2 倍超采样画一遍再缩回来会更锐利；
    这里直接对 528×792 放大，六色抖动后会自然把边缘量化，观感可以接受。
    """
    from PIL import Image
    gray = img.convert("L")
    mask = gray.point(lambda v: 255 if v < 248 else 0)
    bbox = mask.getbbox()
    if not bbox:
        return img
    x0, y0, x1, y1 = bbox
    cw, ch = max(1, x1 - x0), max(1, y1 - y0)
    avail_w, avail_h = CARD_W - margin * 2, CARD_H - margin * 2
    factor = min(avail_w / cw, avail_h / ch)
    factor = max(min_scale, min(max_scale, factor))
    if factor <= 1.01:
        return img
    crop = img.crop(bbox)
    nw, nh = int(cw * factor), int(ch * factor)
    crop = crop.resize((nw, nh), Image.LANCZOS)
    out = Image.new("RGB", (CARD_W, CARD_H), WHITE)
    out.paste(crop, ((CARD_W - nw) // 2, (CARD_H - nh) // 2))
    return out


def distribute_vertical(img, margin: int = 20, max_gap: int = 64, merge: int = 30):
    """把画面按"内容带"均匀铺开，填掉中间的大块留白。

    做法：找出有墨迹的横向条带（相邻行间距 < merge 的合并成一条，避免把
    同一段文字的行距拉开），再把富余高度均摊到条带之间，每条间隙最多 max_gap。
    元素本身一个像素都不缩放，只调整块与块之间的间距——这正是"元素固定、
    靠间距填满画面"的做法。
    """
    from PIL import Image
    gray = img.convert("L")
    w, h = gray.size
    px = gray.load()
    rows = []
    for yy in range(h):
        ink = False
        for xx in range(0, w, 3):
            if px[xx, yy] < 246:
                ink = True
                break
        rows.append(ink)

    bands, start = [], None
    for yy, ink in enumerate(rows):
        if ink and start is None:
            start = yy
        elif not ink and start is not None:
            bands.append((start, yy))
            start = None
    if start is not None:
        bands.append((start, h))
    if not bands:
        return img
    merged = [list(bands[0])]
    for s_, e_ in bands[1:]:
        if s_ - merged[-1][1] < merge:
            merged[-1][1] = e_
        else:
            merged.append([s_, e_])
    if len(merged) < 2:
        return img

    content_h = sum(e - s for s, e in merged)
    avail = h - margin * 2
    if content_h >= avail:
        return img
    gap = (avail - content_h) / (len(merged) - 1)
    gap = min(gap, max_gap)

    out = Image.new("RGB", (w, h), WHITE)
    y = margin
    for s, e in merged:
        out.paste(img.crop((0, s, w, e)), (0, int(y)))
        y += (e - s) + gap
    return out


# ─────────────────────────── 主题：流浪地球（工业 HUD） ───────────────────────────
# 底色黑、字白、警示红、提示黄；加边框刻度、细网格、编号与坐标前缀。
_THEME = "light"


def set_theme(name: str):
    global _THEME
    _THEME = "wo" if str(name).lower() in ("wo", "wandering", "scifi") else "light"


def theme() -> str:
    return _THEME


def tc_fg():
    return WHITE if _THEME == "wo" else BLACK


def tc_bg():
    return BLACK if _THEME == "wo" else WHITE


def tc_accent():
    return RED if _THEME == "wo" else RED


def tc_second():
    return YELLOW


def hud_frame(img):
    """流浪地球式边框：四角刻度 + 顶部编号 + 细网格。只在 wo 主题下调用。"""
    from PIL import ImageDraw
    d = ImageDraw.Draw(img)
    m = 10
    # 外框
    d.rectangle([m, m, CARD_W - m, CARD_H - m], outline=WHITE, width=2)
    # 四角刻度
    L = 34
    for (x, y, dx, dy) in ((m, m, 1, 1), (CARD_W - m, m, -1, 1),
                           (m, CARD_H - m, 1, -1), (CARD_W - m, CARD_H - m, -1, -1)):
        d.line([x, y, x + dx * L, y], fill=YELLOW, width=4)
        d.line([x, y, x, y + dy * L], fill=YELLOW, width=4)
    # 细网格（很淡？六色没有淡色，用稀疏短线代替）
    for i in range(1, 4):
        yy = m + i * (CARD_H - 2 * m) / 4
        for xx in range(m + 40, CARD_W - m - 40, 60):
            d.line([xx, yy, xx + 18, yy], fill=WHITE, width=1)
    return img


def hud_header(d, code: str, title: str, right: str = ""):
    """HUD 风格标题：编号 + 中文标题 + 右侧状态。"""
    d.text((M, 18), code, font=font("num", 12), fill=YELLOW)
    d.text((M, 34), title, font=font("bold", 28), fill=WHITE)
    if right:
        w = text_width(d, right, font("num", 14))
        d.text((CARD_W - M - w, 20), right, font=font("num", 14), fill=WHITE)
    d.line([M, 82, CARD_W - M, 82], fill=WHITE, width=3)
    d.line([M, 74, M + 90, 74], fill=RED, width=6)


def to_dark_hud(img):
    """把浅色卡整体转成「流浪地球」工业风：白底→黑底、黑字→白字、彩色保持。

    逐像素换色而不是简单反相——反相会把红变成青，六色全废。
    """
    from PIL import ImageDraw
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            mx, mn = max(r, g, b), min(r, g, b)
            # 高饱和像素是红/蓝/绿/黄，原样保留；其余按亮度二值化，
            # 否则文字的抗锯齿边缘会留成灰色，在黑底上像"糊了"。
            if mx - mn > 60:
                continue
            px[x, y] = (0, 0, 0) if mx > 140 else (255, 255, 255)
    # 阈值化会把细笔画打出针孔：把白色像素向四邻扩一圈，字就实了
    from PIL import Image as _Im
    from PIL import ImageFilter as _IF
    mask = _Im.new("L", (w, h), 0)
    mp = mask.load()
    for yy in range(h):
        for xx in range(w):
            if px[xx, yy] == (255, 255, 255):
                mp[xx, yy] = 255
    grown = mask.filter(_IF.MaxFilter(3))
    gp = grown.load()
    for yy in range(h):
        for xx in range(w):
            if gp[xx, yy] and px[xx, yy] == (0, 0, 0):
                px[xx, yy] = (255, 255, 255)

    d = ImageDraw.Draw(img)
    m = 10
    d.rectangle([m, m, w - m, h - m], outline=WHITE, width=2)
    L = 36
    for (x, y, dx, dy) in ((m, m, 1, 1), (w - m, m, -1, 1),
                           (m, h - m, 1, -1), (w - m, h - m, -1, -1)):
        d.line([x, y, x + dx * L, y], fill=YELLOW, width=4)
        d.line([x, y, x, y + dy * L], fill=YELLOW, width=4)

    return img


# ── 色块天气（1.0.10 新增模板；这里用现有骨架实现，保持整体风格一致）──
def render_weather_blocks(ctx: dict):
    w=ctx.get('weather') or {};now=ctx['now']
    from PIL import ImageDraw
    img=new_canvas();d=ImageDraw.Draw(img)
    cells = []

    def cell(x, y, width, height, fill=WHITE):
        d.rectangle([x, y, x + width, y + height], fill=fill)
        cells.append((x, y, width, height, BLACK))

    cell(M,28,GRID_W,78)
    _box(d,w.get('city') or '本地天气',M+14,43,GRID_W-180,46,25,'bold',valign='center',max_lines=2)
    cell(CARD_W-M-156,28,156,78,YELLOW)
    _box(d,WEEKDAYS[now.weekday()],CARD_W-M-145,39,134,23,17,'bold',align='center')
    _box(d,w.get('clock') or now.strftime('%H:%M'),CARD_W-M-145,70,134,27,21,'num',align='center')
    split=M+int(GRID_W*.6);rw=CARD_W-M-split
    cell(M,106,split-M,230);cell(split,106,rw,130,RED if (w.get('aqi') or 0)>100 else YELLOW)
    t=w.get('temp');_box(d,'—' if t is None else f'{t:.0f}°',M+14,124,split-M-28,115,88,'num')
    _box(d,w.get('text') or '暂无天气',M+14,253,split-M-28,43,25,'bold',max_lines=2)
    _box(d,f"{w.get('lo','—')}～{w.get('hi','—')}°",M+14,306,split-M-28,23,17,max_lines=1)
    tc=WHITE if (w.get('aqi') or 0)>100 else BLACK
    _box(d,'空气质量 AQI',split+12,118,rw-24,25,16,color=tc,max_lines=1)
    _box(d,str(w.get('aqi') if w.get('aqi') is not None else '—'),split+12,155,rw-24,60,44,'num',tc)
    cell(split,236,rw,100)
    _box(d,f"湿度 {w.get('hum','—')}%",split+12,253,rw-24,27,18,max_lines=1)
    _box(d,f"体感 {w.get('feels','—')}°",split+12,253+min(50,max(32,43*_LINE)),rw-24,27,18,max_lines=1)
    days=(w.get('daily3') or [])[:3];cw=GRID_W/3
    for i in range(3):
        x=M+i*cw;day=days[i] if i<len(days) else {}
        cell(x,336,cw,163)
        _box(d,day.get('label') or ['今天','明天','后天'][i],x+10,353,cw-20,27,18,align='center')
        _box(d,day.get('text') or '暂无预报',x+10,353+min(55,max(33,43*_LINE)),cw-20,52,21,'bold',align='center',max_lines=2)
        _box(d,f"{day.get('lo','—')}~{day.get('hi','—')}°",x+10,464,cw-20,25,18,'num',align='center',max_lines=1)
    cell(M,499,GRID_W/2,110,BLUE);cell(M+GRID_W/2,499,GRID_W/2,110)
    _box(d,'日出 / 日落',M+14,514,GRID_W/2-28,25,18,'bold',WHITE)
    _box(d,f"{w.get('sunrise') or '--'} / {w.get('sunset') or '--'}",M+14,557,GRID_W/2-28,30,23,'num',WHITE,max_lines=1)
    _box(d,'出行建议',M+GRID_W/2+14,514,GRID_W/2-28,25,18,'bold')
    _box(d,_aqi_advice(w.get('aqi') or 0),M+GRID_W/2+14,555,GRID_W/2-28,43,18,max_lines=2)
    cell(M,609,GRID_W,104,YELLOW)
    _box(d,'穿衣参考',M+14,623,GRID_W-28,26,19,'bold')
    advice='气温较低，厚外套与毛衣更合适，注意保暖。' if t is not None and t<18 else '舒适着装，出门前留意天气变化。'
    _box(d,advice,M+14,665,GRID_W-28,38,18,max_lines=2)
    _foot(d,w.get('source') or '天气资料','色块天气')
    # Paint the grid last. Integer coordinates make each shared edge exactly two pixels.
    for x, y, width, height, color in cells:
        left, right = round(x), round(x + width)
        top, bottom = round(y), round(y + height)
        for column in (left, right):
            d.rectangle((column, top, column + 1, bottom + 1), fill=color)
        for row in (top, bottom):
            d.rectangle((left, row, right + 1, row + 1), fill=color)
    return img


def snap_palette(img, keep=None, threshold: int = 60):
    """把像素吸附到六色调色板，白底才不会有抖动出来的彩色噪点。

    - 灰阶像素（R≈G≈B）：按亮度吸附到黑或白，文字边缘因此变锐
    - 彩色像素：距离调色板 <= threshold 时吸附，否则保留（照片的抖动不能抹平）
    - keep: [(x0,y0,x1,y1)] 区域原样保留
    """
    pal = [(0, 0, 0), (255, 255, 255), (255, 255, 0), (255, 0, 0), (0, 0, 255), (0, 255, 0)]
    keep = keep or []
    px = img.load()
    w, h = img.size
    lim = threshold * threshold * 3
    for y in range(h):
        for x in range(w):
            if keep and any(k[0] <= x < k[2] and k[1] <= y < k[3] for k in keep):
                continue
            r, g, b = px[x, y][:3]
            if max(r, g, b) - min(r, g, b) < 42:
                px[x, y] = (0, 0, 0) if (r * 299 + g * 587 + b * 114) // 1000 < 128 else (255, 255, 255)
                continue
            best, bd = None, lim
            for pr, pg, pb in pal:
                dr, dg, db = r - pr, g - pg, b - pb
                dd = dr * dr + dg * dg + db * db
                if dd <= bd:
                    bd, best = dd, (pr, pg, pb)
            if best:
                px[x, y] = best
    return img


def palette_errors(img) -> int:
    """统计不在六色调色板里的像素数（供 tools/check_cards.py 自检）。"""
    pal = {(0, 0, 0), (255, 255, 255), (255, 255, 0), (255, 0, 0), (0, 0, 255), (0, 255, 0)}
    px = img.convert("RGB").load()
    w, h = img.size
    bad = 0
    for y in range(h):
        for x in range(w):
            if px[x, y] not in pal:
                bad += 1
    return bad


# ── 供 tools/check_cards.py 使用的版式常量（与现有骨架一致）──
Y_RULE = 124           # 页眉横线
Y_FOOT_RULE = 730      # 页脚横线
Y_SAFE_BOTTOM = 772    # 安全区下边界


# ── 版式常量（供 card.py 定位用）──
Y_HEAD = 82
Y_META = 52
Y_HERO = 108
Y_BODY = 140
Y_BODY_END = 660
Y_FOOT = 700
Y_FOOT_LINE = 696
FS = 1.0
