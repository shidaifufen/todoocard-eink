"""Validate persisted editor parameters without baking them into the original asset."""
import math

TONE_LIMITS = {
    'brightness':(100,65,145),'contrast':(100,60,160),'saturation':(100,0,200),
    'shadows':(0,0,100),'snap':(0,0,100),'hue':(0,-180,180),
    'exposure':(0,-2,2),'gamma':(1,.5,2),'sharpness':(0,0,1),
}


def validate_tone(value):
    if not isinstance(value,dict):
        raise ValueError('调色参数无效')
    result={}
    for key,(default,low,high) in TONE_LIMITS.items():
        number=float(value.get(key,default))
        if not math.isfinite(number):raise ValueError('调色参数必须是有限数值')
        result[key]=max(low,min(high,number))
    for key in ('adaptive','protectDetails','panelVibrance'):
        if key in value:result[key]=bool(value[key])
    if value.get('reason'):result['reason']=str(value['reason'])[:100]
    return result
