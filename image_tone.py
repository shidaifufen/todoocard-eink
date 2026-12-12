"""Artwork controls and previews using the existing six-color quantizer."""

from PIL import Image, ImageFilter
import math

from payload import PALETTE, _quantize

LIMITS = {"brightness": (65, 145), "contrast": (60, 160), "saturation": (0, 200),
          "shadows": (0, 100), "snap": (0, 100)}
NEUTRAL = {"brightness": 100, "contrast": 100, "saturation": 100, "shadows": 0, "snap": 0}
VIVID = {**NEUTRAL, "brightness": 107, "contrast": 120, "saturation": 130, "snap": 40}
INKS = [row[:3] for row in PALETTE]


def settings(value):
    result = NEUTRAL.copy()
    if isinstance(value, dict):
        if value.get("adaptive") is True:
            result["adaptive"] = True
        if value.get("protectDetails") is True:
            result["protectDetails"] = True
        if value.get("panelVibrance") is True:
            result["panelVibrance"] = True
        for key, (low, high) in LIMITS.items():
            number = value.get(key)
            if isinstance(number, int):
                result[key] = max(low, min(high, number))
        for key, (default, low, high) in {'hue':(0,-180,180),'exposure':(0,-2,2),'gamma':(1,.5,2),'sharpness':(0,0,1)}.items():
            number = value.get(key)
            if isinstance(number,(float,int)) and math.isfinite(number):
                result[key] = max(low,min(high,number))
    return result


def adaptive_settings(image):
    """Adaptive v2: classify artwork and protect highlights/shadows using current pixels."""
    source=image.convert('RGBA');hist=[0]*256;bins=[0]*512;samples=[]
    stride=max(1,math.ceil(math.sqrt(source.width*source.height/16384)))
    chroma=colorful=white=black=dark=pastel=0;pixels=source.load()
    for y in range(0,source.height,stride):
        for x in range(0,source.width,stride):
            r,g,b,a=pixels[x,y]
            if a<128:continue
            hi,lo=max(r,g,b),min(r,g,b);spread=hi-lo;luma=.299*r+.587*g+.114*b
            samples.append((r,g,b,luma,spread));hist[math.floor(luma+.5)]+=1;bins[(r>>5)*64+(g>>5)*8+(b>>5)]+=1
            chroma+=spread;colorful+=spread>35;white+=lo>=236;black+=hi<=24;dark+=luma<55
            pastel+=luma>165 and 18<=spread<100
    count=len(samples)
    if not count:return {**NEUTRAL,'adaptive':True}
    def percentile(ratio):
        n=0
        for i,frequency in enumerate(hist):
            n+=frequency
            if n>=max(1,count*ratio):return i
        return 255
    def clamp(v,lo,hi):return max(lo,min(hi,v))
    def rnd(v):return math.floor(v+.5)
    p05,median,p95=(percentile(v)for v in (.05,.5,.95));span=p95-p05;mean=chroma/count
    flat=sum(sorted(bins,reverse=True)[:6])/count
    graphic=flat>.83 and (white+black)/count>.45;gray=colorful/count<.025 and mean<12
    pale=not gray and not graphic and (pastel/count>.5 or median>175 and mean<75)
    illustration=not gray and not graphic and not pale and flat>.50 and colorful/count>.15 and median>=85 and dark/count<=.42
    low_light=not graphic and not pale and not illustration and (median<85 or dark/count>.42)
    if graphic:brightness,contrast,saturation,shadows,snap=100,112,(100 if gray else 135),0,72
    elif gray:brightness,contrast,saturation,shadows,snap=(104 if median<85 else 100),rnd(clamp(220/max(span,1)*100,108,126)),100,(30 if median<85 else 0),30
    elif pale:brightness,contrast,saturation,shadows,snap=94,128,152,0,24
    elif illustration:brightness,contrast,saturation,shadows,snap=100,126,148,(16 if median<95 else 0),52
    elif low_light:brightness,contrast,saturation,shadows,snap=107,112,142,rnd(clamp((100-median)*.5+22,24,48)),26
    else:brightness,contrast,saturation,shadows,snap=(99 if median>170 else 102),rnd(clamp(225/max(span,1)*100,116,128)),142,(16 if p05<35 else 0),36
    if not gray:saturation=rnd(clamp(saturation+(55-mean)*.15,112,170 if pale else 156))
    if not graphic and p95>235:brightness=min(brightness,100)
    for _ in range(3):
        highlights=shadows_lost=0;gain=contrast/100;offset=128*(1-gain)+(brightness-100)*2.55
        for r,g,b,luma,spread in samples:
            c=[clamp((luma+(v-luma)*saturation/100)*gain+offset,0,255)for v in (r,g,b)]
            v=(.299*c[0]+.587*c[1]+.114*c[2])/255;lift=shadows*2.55*v*(1-v)**3
            highlights+=spread>18 and luma<240 and min(c)+lift>245
            shadows_lost+=luma>65 and max(c)+lift<14
        if highlights/count>.025:brightness=max(90,brightness-2)
        if shadows_lost/count>.04:contrast=max(108,contrast-5)
        if highlights/count<=.025 and shadows_lost/count<=.04:break
    return dict(brightness=brightness,contrast=contrast,saturation=saturation,shadows=shadows,snap=snap,adaptive=True,protectDetails=True,panelVibrance=not gray and not graphic)


def tune(image, options):
    if options.get("adaptive"):
        options = adaptive_settings(image)
    if options == NEUTRAL:
        return image
    gain = options["contrast"] / 100 * 2 ** options.get('exposure', 0)
    saturation = options["saturation"] / 100
    offset = 128 * (1 - options['contrast']/100) + (options["brightness"] - 100) * 2.55
    weights = (.299, .587, .114)
    sat = [[weight*(1-saturation)+(saturation if row==col else 0) for col,weight in enumerate(weights)] for row in range(3)]
    angle=math.radians(options.get('hue',0));c=math.cos(angle);q=math.sin(angle);h=1-c
    hue=[[.213*h+c-.213*q,.715*h-.715*q,.072*h+.928*q],
         [.213*h+.143*q,.715*h+c+.140*q,.072*h-.283*q],
         [.213*h-.787*q,.715*h+.715*q,.072*h+c+.072*q]]
    matrix=tuple(coefficient for row in range(3) for coefficient in (
        *(gain*sum(hue[row][k]*sat[k][col] for k in range(3)) for col in range(3)),offset))
    result = image.convert("RGB", matrix)
    gamma=options.get('gamma',1)
    if gamma != 1:
        result=result.point([round(255*(v/255)**(1/gamma)) for v in range(256)]*3)
    sharpness=options.get('sharpness',0)
    if sharpness:
        result=result.filter(ImageFilter.Kernel((3,3),[0,-sharpness/4,0,-sharpness/4,1+sharpness,-sharpness/4,0,-sharpness/4,0],scale=1))
    snap = options["snap"]
    shadows = options.get("shadows", 0)
    panel_vibrance = options.get("panelVibrance", False)
    if not snap and not shadows and not panel_vibrance:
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
        if panel_vibrance:
            high, spread = max(pixel), max(pixel) - min(pixel)
            factor = 1 + .45 * min(1, spread / 24) * max(0, min(1, (224 - spread) / 128)) * max(0, min(1, (luma - 55) / 100))
            pixel = r, g, b = tuple(max(0, min(255, round(high - (high - c) * factor))) for c in pixel)
            luma = .299*r + .587*g + .114*b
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

    if options.get("protectDetails") and snap:
        # First finish shadows without snapping, then inspect that immutable image.
        saved_snap=snap
        snap=0
        pixels=[finish_pixel(pixel) for pixel in result.getdata()]
        output=[];width,height=result.size
        for index,pixel in enumerate(pixels):
            x=index%width;edge=0
            for neighbor in (index-1 if x else -1,index+1 if x<width-1 else -1,index-width if index>=width else -1,index+width if index+width<len(pixels) else -1):
                if neighbor>=0:edge=max(edge,max(abs(pixel[c]-pixels[neighbor][c]) for c in range(3)))
            snap=saved_snap*max(.25,1-max(0,edge-12)/100)
            limit=3*(snap*1.1)**2
            # Shadow lift has already been applied.
            saved_shadows=shadows;shadows=0
            saved_vibrance=panel_vibrance;panel_vibrance=False
            output.append(finish_pixel(pixel));shadows=saved_shadows;panel_vibrance=saved_vibrance
        result.putdata(output)
    else:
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
