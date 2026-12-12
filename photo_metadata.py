"""Android PhotoCard metadata rules; no file-date inference or weather requests."""
from datetime import datetime
from functools import lru_cache
import json
import math
from pathlib import Path
import re


def fields(value=None):
    value = value or {}
    out = {k: value.get(k) is not False for k in ('date', 'time', 'camera', 'params', 'location')}
    try:
        scale = float(value.get('textScale', .85))
        if not math.isfinite(scale): raise ValueError('nonfinite')
    except (TypeError, ValueError): scale = .85
    out['textScale'] = max(.8, min(1.5, scale))
    return out


@lru_cache(maxsize=1)
def models():
    try:
        raw = json.loads((Path(__file__).parent/'web/data/camera-models.json').read_text())['models']
        return {key(brand): {key(model): product for model, product in rows.items()} for brand, rows in raw.items()}
    except (OSError, ValueError, KeyError): return {}


def key(value):
    return ' '.join(str(value or '').strip().split()).upper()


def camera_name(make, model):
    make, model = str(make or '').strip(), str(model or '').strip()
    brand = key(make).removesuffix(' CORPORATION').removesuffix(' CORP.')
    short = model[len(make)+1:] if make and model.startswith(make+' ') else model
    known = models().get(brand, {}).get(key(model)) or models().get(brand, {}).get(key(short))
    if not brand and not known:
        matches = {rows[key(model)] for rows in models().values() if key(model) in rows}
        if len(matches) == 1: known = matches.pop()
    if known:
        return re.sub(r'^荣耀\s*', '荣耀 ', re.sub(r'^HUAWEI\s*', '华为 ', re.sub(r'^HONOR\s*', '荣耀 ', known, flags=re.I), flags=re.I))
    return ' '.join(x for x in (make if not model.lower().startswith(make.lower()) else '', model) if x) or make


def read_exif(path):
    from PIL import Image
    out = {}
    try:
        with Image.open(path) as image:
            exif = image.getexif()
            if not exif: return out
            try: ifd = exif.get_ifd(0x8769) or {}
            except (ValueError, TypeError): ifd = {}
            try: gps = exif.get_ifd(0x8825) or {}
            except (ValueError, TypeError): gps = {}
            def tag(n): return ifd.get(n) or exif.get(n)
            def positive(n):
                try:
                    v = float(tag(n))
                    return v if math.isfinite(v) and v > 0 else None
                except (ValueError, TypeError, ZeroDivisionError): return None
            out['camera'] = camera_name(tag(271), tag(272))
            out['lens'] = str(tag(42036) or '').strip()
            for n in (36867, 36868, 306):
                try:
                    out['taken'] = datetime.strptime(str(tag(n)), '%Y:%m:%d %H:%M:%S')
                    break
                except (ValueError, TypeError): pass
            equivalent, focal = positive(41989), positive(37386)
            if equivalent: out['focal'] = f'{math.floor(equivalent+.5)}mm 等效'
            elif focal: out['focal'] = f'{focal:.1f}'.rstrip('0').rstrip('.')+'mm'
            aperture, exposure, iso = positive(33437), positive(33434), positive(34855)
            if aperture: out['aperture'] = 'f/'+f'{aperture:.1f}'.rstrip('0').rstrip('.')
            if exposure: out['shutter'] = f'1/{math.floor(1/exposure+.5)}s' if .00001<=exposure<=.5 else f'{exposure:.5f}'.rstrip('0').rstrip('.')+'s'
            if iso: out['iso'] = f'ISO {math.floor(iso+.5)}'
            if gps:
                def dms(v):
                    d,m,s = map(float,v)
                    if not all(math.isfinite(x) and x>=0 for x in (d,m,s)) or m>=60 or s>=60: raise ValueError('invalid GPS')
                    return d+m/60+s/3600
                try:
                    lat,lon = dms(gps.get(2)),dms(gps.get(4))
                    if str(gps.get(1,'N')).upper().startswith('S'): lat = -lat
                    if str(gps.get(3,'E')).upper().startswith('W'): lon = -lon
                    if -90<=lat<=90 and -180<=lon<=180: out['gps'] = (lat,lon)
                except (ValueError, TypeError): pass
    except (OSError, ValueError, TypeError, SyntaxError): pass
    return out


def place_name(path, gps, nearest):
    for suffix in ('.location','.place'):
        try:
            p = Path(str(path)+suffix)
            if p.stat().st_size > 4096: continue
            value = p.read_text('utf-8').strip()[:120]
            if value: return value
        except (OSError, UnicodeError): pass
    return nearest(*gps) if gps else ''
