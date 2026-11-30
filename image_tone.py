"""Artwork controls and previews using the existing six-color quantizer."""

from PIL import Image
import math

from payload import PALETTE, _quantize

LIMITS = {"brightness": (65, 145), "contrast": (65, 160), "saturation": (0, 180),
          "shadows": (0, 100), "snap": (0, 100)}
NEUTRAL = {"brightness": 100, "contrast": 100, "saturation": 100, "shadows": 0, "snap": 0}
VIVID = {**NEUTRAL, "brightness": 107, "contrast": 120, "saturation": 130, "snap": 40}
INKS = [row[:3] for row in PALETTE]


def settings(value):
    result = NEUTRAL.copy()
    if isinstance(value, dict):
        if value.get("adaptive") is True:
            result["adaptive"] = True
        for key, (low, high) in LIMITS.items():
            number = value.get(key)
            if isinstance(number, int):
                result[key] = max(low, min(high, number))
    return result


def adaptive_settings(image):
    """Same bounded histogram policy as adaptive-tone.js (no model/service)."""
    source = image.convert("RGBA")
    histogram, bins = [0] * 256, [0] * 512
    stride = max(1, math.ceil(math.sqrt(source.width * source.height / 16384)))
    count = chroma = colorful = white = black = 0
    pixels = source.load()
    for y in range(0, source.height, stride):
        for x in range(0, source.width, stride):
            r, g, b, a = pixels[x, y]
            if a < 128:
                continue
            high, low = max(r, g, b), min(r, g, b)
            spread = high - low
            histogram[math.floor(.299*r + .587*g + .114*b + .5)] += 1
            bins[(r >> 5)*64 + (g >> 5)*8 + (b >> 5)] += 1
            count += 1; chroma += spread; colorful += spread > 35
            white += low >= 236; black += high <= 24
    if not count:
        return {**NEUTRAL, "adaptive": True}
    def percentile(ratio):
        n = 0
        for i, frequency in enumerate(histogram):
            n += frequency
            if n >= max(1, count * ratio):
                return i
        return 255
    def clamp(v, low, high):
        return max(low, min(high, v))
    def rounded(v):
        return math.floor(v + .5)
    p05, median, p95 = (percentile(v) for v in (.05, .5, .95))
    flat = sum(sorted(bins, reverse=True)[:6])/count
    graphic = flat > .83 and (white + black)/count > .45
    grayscale = colorful/count < .025 and chroma/count < 12
    span = p95 - p05
    contrast = 108 if graphic else 102 if span < 15 else rounded(clamp(220/max(span, 1)*100, 104, 126))
    brightness = 101 if graphic else rounded(clamp(100 + (132-median)*.095, 98, 113))
    gain = contrast/100
    if p95 > 220:
        brightness = min(brightness, math.floor(100 + (252-(p95*gain+128*(1-gain)))/2.55))
    brightness = clamp(brightness, 98, 113)
    shadows = 0 if graphic or median > 170 or span < 15 else rounded(clamp((120-median)*.65+(8 if p05 < 30 else 0), 0, 52))
    return dict(brightness=brightness, contrast=contrast,
                saturation=100 if grayscale else rounded(clamp(110+(70-chroma/count)*.28, 106, 132)),
                shadows=shadows, snap=65 if graphic else 24 if grayscale else 16 if span < 45 else 28, adaptive=True)


def tune(image, options):
    if options.get("adaptive"):
        options = adaptive_settings(image)
    if options == NEUTRAL:
        return image
    gain = options["contrast"] / 100
    saturation = options["saturation"] / 100
    offset = 128 * (1 - gain) + (options["brightness"] - 100) * 2.55
    weights = (.299, .587, .114)
    matrix = tuple(coefficient for channel in range(3) for coefficient in (
        *(gain * (weight * (1 - saturation) + (saturation if channel == index else 0))
          for index, weight in enumerate(weights)), offset
    ))
    result = image.convert("RGB", matrix)
    snap = options["snap"]
    shadows = options.get("shadows", 0)
    if not snap and not shadows:
        return result
    limit = 3 * (snap * 1.1) ** 2

    def finish_pixel(pixel):
        r, g, b = pixel
        luma = .299 * r + .587 * g + .114 * b
        if shadows:
            luminance = luma / 255
            lift = shadows * 2.55 * luminance * (1 - luminance) ** 3
            pixel = r, g, b = tuple(min(255, round(channel + lift)) for channel in pixel)
            luma += lift
        if not snap:
            return pixel
        if max(pixel) - min(pixel) < snap * .45:
            if luma <= snap * .8:
                return INKS[0]
            if luma >= 255 - snap * .8:
                return INKS[1]
        best_distance = limit
        for ink in INKS:
            distance = (r - ink[0]) ** 2 + (g - ink[1]) ** 2 + (b - ink[2]) ** 2
            if distance < best_distance:
                pixel, best_distance = ink, distance
        return pixel

    result.putdata([finish_pixel(pixel) for pixel in result.getdata()])
    return result


def panel_preview(image):
    packed = _quantize(image.convert("RGB"))
    lookup = {code: (r, g, b) for r, g, b, code in PALETTE}
    preview = Image.new("RGB", image.size)
    preview.putdata([lookup[code] for byte in packed for code in (byte >> 4, byte & 15)][:image.width * image.height])
    return preview


def finish_scene(image, bounds):
    if bounds:
        x, y, width, height = bounds
        art = image.crop((x, y, x + width, y + height))
        image.paste(panel_preview(art), (x, y))
    return image
