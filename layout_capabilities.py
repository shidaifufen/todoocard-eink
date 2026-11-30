"""Portable opt-in layout extensions, shared contract with Kotlin and Canvas engines."""
import itertools
import math

FEATURES = {'text-v2', 'chart-v2', 'layout-adjustments', 'viewport'}
TEXT_KEYS = 'baseline verticalAlign overflow minTextSize maxTextSize fontFamily lineGap'.split()
CHART_KEYS = 'textSize minTextSize maxTextSize firstBaseline rowGap barHeight labelFraction'.split()
BOUNDS = dict(x=(0,527),y=(0,791),width=(1,528),height=(1,792),textSize=(10,160),minTextSize=(10,240),maxTextSize=(10,240),
              baseline=(0,792),lineGap=(1,792),firstBaseline=(0,792),rowGap=(1,792),barHeight=(1,80),labelFraction=(.1,.8))
SETTINGS = dict(fontScale=(.8,1.5),lineSpacing=(.8,1.6),elementSpacing=(.7,1.4))
def check(ok, message):
    if not ok: raise ValueError(message)
def keys(n, allowed): check(isinstance(n,dict) and n.keys()<=set(allowed), '版式扩展包含未知字段')
def number(n,k,b):
    if k in n: check(type(n[k]) in (int,float) and math.isfinite(n[k]) and b[0]<=n[k]<=b[1], k+' 数值无效或越界')
def clamp(v,lo,hi): return max(lo,min(hi,v))
def validate_viewport(t):
    if 'viewport' not in t:return
    v=t['viewport']; keys(v,['x','y','width','height']);check('width' in v and 'height' in v,'viewport 缺少尺寸')
    for k in ['x','y','width','height']:number(v,k,BOUNDS[k])
    check(v.get('x',0)+v['width']<=528 and v.get('y',0)+v['height']<=792,'viewport 超出画布')
def resolve(n,values):
    n=dict(n);n.setdefault('x',0);n.setdefault('y',0);n.setdefault('width',528-n['x']);n.setdefault('height',792-n['y'])
    for target,rule in n.get('adjustments',{}).items():
        value=n[target]+sum(rule.get(k,0)*(clamp(values.get(k,1),*r)-1) for k,r in SETTINGS.items())
        n[target]=clamp(value,rule.get('min',-math.inf),rule.get('max',math.inf))
    return n
def validate(n):
    for k,r in BOUNDS.items():number(n,k,r)
    for k,choices in dict(verticalAlign=['top','center','bottom'],overflow=['clip','shrink','ellipsis'],fontFamily=['sans','mono']).items():
        if k in n:check(n[k] in choices,k+' 取值无效')
    check(n.get('minTextSize',10)<=n.get('maxTextSize',240),'最小字号不能大于最大字号')
    if 'adjustments' not in n:return
    keys(n['adjustments'],BOUNDS)
    for target,rule in n['adjustments'].items():
        check(target in n or target in ['x','y','width','height'],'调整字段缺少原值');keys(rule,[*SETTINGS,'min','max'])
        for k in SETTINGS:number(rule,k,(-792,792))
        for k in ['min','max']:number(rule,k,BOUNDS[target])
        check(rule.get('min',BOUNDS[target][0])<=rule.get('max',BOUNDS[target][1]),'调整范围无效')
    for values in itertools.product(*SETTINGS.values()):
        r=resolve(n,dict(zip(SETTINGS,values)))
        for k,b in BOUNDS.items():number(r,k,b)
        check(r['x']+r['width']<=528.01 and r['y']+r['height']<=792.01,'调整后的元素超出画布')
        check(r.get('minTextSize',10)<=r.get('maxTextSize',240),'调整后的字号范围无效')
def required(template):
    f={'viewport'} if 'viewport' in template else set()
    for n in template['nodes']:
        if 'adjustments' in n:f.add('layout-adjustments')
        if n['type'] in ('text','list') and any(k in n for k in TEXT_KEYS):f.add('text-v2')
        if n['type']=='forecastBars' and any(k in n for k in CHART_KEYS):f.add('chart-v2')
    return f
def write_text(d,n,text,w,h,ink,scale,spacing,R):
    from PIL import ImageFont
    minimum=n.get('minTextSize',10);mode=n.get('overflow','clip' if n.get('shrink') is False else 'shrink')
    size=clamp(n.get('textSize',24)*clamp(scale,.8,1.5),minimum,n.get('maxTextSize',240))
    while True:
        font=R.font_px('bold' if n.get('bold') else 'light',round(size))
        if n.get('fontFamily')=='mono':
            for name in ['C:/Windows/Fonts/consolab.ttf' if n.get('bold') else 'C:/Windows/Fonts/consola.ttf','DejaVuSansMono.ttf']:
                try:font=ImageFont.truetype(name,round(size));break
                except OSError:continue
        ascent,descent=font.getmetrics()
        step=n['lineGap']*clamp(spacing,.8,1.6) if 'lineGap' in n else max(ascent+descent,size*n.get('lineHeight',1.4)*clamp(spacing,.8,1.6))
        rows=[]
        for paragraph in text.split('\n'):
            rows.extend((R.wrap(d,paragraph,font,w,word_wrap=False) or ['']) if n.get('wrap',True) else [paragraph])
        first=n.get('baseline',ascent)
        fits=all(font.getlength(row)<=w for row in rows) and first+(len(rows)-1)*step+descent<=h and ('baseline' not in n or first-ascent>=0)
        if mode!='shrink' or size<=minimum or fits:break
        size=max(minimum,size-1)
    extent=ascent+descent+(len(rows)-1)*step
    baseline=n.get('baseline',ascent+max(0,h-extent)*dict(top=0,center=.5,bottom=1)[n.get('verticalAlign','top')])
    count=max(0,math.floor((h-baseline-(0 if mode=='clip' else descent))/step)+1)
    for i,row in enumerate(rows[:count]):
        if mode!='clip' and (font.getlength(row)>w or i==count-1 and len(rows)>count):
            while row and font.getlength(row+'…')>w:row=row[:-1]
            row=row+'…' if font.getlength('…')<=w else ''
        x=dict(left=0,center=(w-font.getlength(row))/2,right=w-font.getlength(row))[n.get('align','left')]
        d.text((x,baseline+i*step),row,font=font,fill=ink,anchor='ls')
def forecast(d,n,weather,w,h,ink,scale,spacing,R):
    size=clamp(n.get('textSize',20)*clamp(scale,.8,1.5),n.get('minTextSize',18),n.get('maxTextSize',240))
    font=R.font_px('bold',round(size));first=n.get('firstBaseline',max(18,20*scale));gap=max(1,min(n.get('rowGap',max(22,27*spacing)),(h-first-5)/2))
    days=[v for v in weather.get('daily3',[]) if v.get('lo') is not None and v.get('hi') is not None][:3]
    if not days:d.text((0,first),'刷新天气后显示三天预报',font=font,fill=R.BLACK,anchor='ls');return
    lo=min(v['lo'] for v in days);hi=max(v['hi'] for v in days);span=max(1,hi-lo)
    values=[f"{v['lo']}~{v['hi']}°" for v in days];value_width=max(font.getlength(v) for v in values)
    label_width=w*n.get('labelFraction',.39);start=label_width+9;value_start=w-value_width;bar_width=max(6,value_start-start-12)
    for i,v in enumerate(days):
        y=first+i*gap;label=f"{v['label']} {v['text']}"
        while len(label)>1 and font.getlength(label)>label_width:label=label[:-1]
        d.text((0,y),label,font=font,fill=R.BLACK,anchor='ls');d.text((value_start,y),values[i],font=font,fill=R.BLACK,anchor='ls')
        a=start+(v['lo']-lo)*(bar_width-5)/span;b=start+(v['hi']-lo)*(bar_width-5)/span
        d.rectangle((a,y-3-n.get('barHeight',9),max(a+5,b),y-3),fill=ink)
