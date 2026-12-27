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
    minimum=max(18,n.get('minTextSize',18));mode=n.get('overflow','clip' if n.get('shrink') is False else 'shrink')
    size=clamp(n.get('textSize',24)*scale,minimum,max(minimum,n.get('maxTextSize',240)))
    while True:
        font=R.font_px('bold' if n.get('bold') else 'light',round(size))
        if n.get('fontFamily')=='mono':
            for name in ['C:/Windows/Fonts/consolab.ttf' if n.get('bold') else 'C:/Windows/Fonts/consola.ttf','DejaVuSansMono.ttf']:
                try:font=ImageFont.truetype(name,round(size));break
                except OSError:continue
        ascent,descent=font.getmetrics()
        step=max(font.getbbox('国Ag')[3]-font.getbbox('国Ag')[1]+3,n['lineGap']*spacing) if 'lineGap' in n else max(ascent+descent,size*n.get('lineHeight',1.4)*spacing)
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
def chart_font(n, scale, R, weight='light'):
    # Schema adjustment bounds describe geometry, not the user's combined type size.
    minimum=max(18,n.get('minTextSize',18))
    maximum=max(minimum,n.get('maxTextSize',240))
    return R.font_px(weight,round(clamp(n.get('textSize',20)*scale,minimum,maximum)))


def ellipsis(text,font,width):
    if font.getlength(text)<=width:return text
    while text and font.getlength(text+'…')>width:text=text[:-1]
    return text+'…' if font.getlength('…')<=width else ''


def forecast(d,n,weather,w,h,ink,scale,spacing,R):
    """One measured path for legacy and chart-v2 packs, including dense 79px nodes."""
    days=[v for v in weather.get('daily3',[]) if v.get('lo') is not None and v.get('hi') is not None][:3]
    labels=[f"{v.get('label','')} {v.get('text','')}" for v in days]
    values=[f"{v['lo']}~{v['hi']}°" for v in days]
    extended=any(k in n for k in CHART_KEYS)
    weight='bold' if extended else 'light'
    font=chart_font(n,scale,R,weight)
    if not days:
        text=ellipsis('刷新天气后显示三天预报',font,w)
        if font.getbbox(text,anchor='lt')[3]<=h:d.text((0,0),text,font=font,fill=R.BLACK,anchor='lt')
        return
    count=len(days)
    minimum=max(18,n.get('minTextSize',18))
    # Keep all temperatures intact. Labels may elide; leave room for a real bar.
    while True:
        boxes=[font.getbbox(t,anchor='ls') for t in labels+values+['国Ag']]
        top=max(-b[1] for b in boxes);bottom=max(b[3] for b in boxes);glyph=top+bottom
        value_width=max(font.getlength(t) for t in values)
        if font.size<=minimum or (count*glyph+max(0,count-1)*3<=h and value_width<=w*.47):break
        font=R.font_px(weight,max(minimum,font.size-1))
    # A node too short even for the minimum font displays the rows that fit.
    count=min(count,max(0,int((h+3)//(glyph+3))))
    if not count:return
    days,labels,values=days[:count],labels[:count],values[:count]
    first=clamp(n.get('firstBaseline',top),top,max(top,h-bottom-max(0,count-1)*(glyph+3)))
    desired=n['rowGap'] if 'rowGap' in n.get('adjustments', {}) else n.get('rowGap',h/(count+.65))*spacing
    gap=clamp(desired,glyph+3,(h-first-bottom)/max(1,count-1)) if count>1 else 0
    value_start=w-value_width
    label_width=min(w*n.get('labelFraction',.39),max(0,value_start-42))
    start=label_width+9;bar_width=max(0,value_start-start-12)
    lo=min(v['lo'] for v in days);hi=max(v['hi'] for v in days);span=max(1,hi-lo)
    bar_height=min(n.get('barHeight',9),max(1,glyph-4))
    for i,v in enumerate(days):
        y=first+i*gap
        d.text((0,y),ellipsis(labels[i],font,label_width),font=font,fill=R.BLACK,anchor='ls')
        d.text((value_start,y),values[i],font=font,fill=R.BLACK,anchor='ls')
        if bar_width>=5:
            a=start+(v['lo']-lo)*(bar_width-5)/span;b=start+(v['hi']-lo)*(bar_width-5)/span
            center=y+(bottom-top)/2
            d.rounded_rectangle((a,center-bar_height/2,max(a+5,b),center+bar_height/2),radius=min(3,bar_height/2),fill=ink)


def weather_hours(d,weather,w,h,ink,scale,spacing,R):
    hours=[v for v in weather.get('hourly',[]) if v.get('temp') is not None][:6]
    font=chart_font({},scale,R)
    if not hours:
        text=ellipsis('刷新天气后显示温度趋势',font,w)
        if font.getbbox(text,anchor='lt')[3]<=h:d.text((0,0),text,font=font,fill=R.BLACK,anchor='lt')
        return
    cell=w/len(hours)
    temps=[f"{v['temp']}°" for v in hours];times=[str(v.get('t','')) for v in hours]
    # Reserve three complete text rows and a chart band. Fit to the column too.
    while True:
        boxes=[font.getbbox(t,anchor='ls') for t in ['国Ag','未来时段 · 温度趋势',*temps,*times]]
        top=max(-b[1] for b in boxes);bottom=max(b[3] for b in boxes);glyph=top+bottom
        if font.size<=18 or (3*glyph+16<=h and max(font.getlength(t) for t in temps+times)<=cell-6):break
        font=R.font_px('light',font.size-1)
    if 3*glyph+8>h:
        text=ellipsis('图表空间不足',font,w)
        if glyph<=h:d.text((0,0),text,font=font,fill=R.BLACK,anchor='lt')
        return
    d.text((0,top),ellipsis('未来时段 · 温度趋势',font,w),font=font,fill=R.BLACK,anchor='ls')
    lo=min(v['temp'] for v in hours)-2;hi=max(v['temp'] for v in hours)+2
    base_gap=min(8,max(3,(h-3*glyph-8)/5.4))
    gap=min(max(3,base_gap*spacing),max(3,(h-3*glyph-8)/3))
    # Spacing changes both the title/chart separation and the time-axis position.
    floor=h-glyph-gap
    ceiling=glyph*2+gap+5
    span=max(0,floor-ceiling)
    points=[((i+.5)*cell,ceiling+span*(1-(v['temp']-lo)/(hi-lo))) for i,v in enumerate(hours)]
    if len(points)>1:d.line(points,fill=ink,width=2)
    for i,((x,y),v) in enumerate(zip(points,hours)):
        d.ellipse((x-3,y-3,x+3,y+3),fill=R.RED)
        text=ellipsis(temps[i],font,cell-6)
        d.text((x,y-gap-bottom),text,font=font,fill=R.BLACK,anchor='ms')
        d.text((x,h-bottom),ellipsis(times[i],font,cell-6),font=font,fill=R.BLACK,anchor='ms')
