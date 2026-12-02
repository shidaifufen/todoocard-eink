"""Public ACG wallpaper sources; preserve the returned original without adding a text strip."""
import re
from urllib.parse import urlsplit,parse_qs
from io import BytesIO
from PIL import Image,ImageOps

def image_url(address):
    try:u=urlsplit(address)
    except (TypeError,ValueError):return ''
    if u.scheme!='https' or u.username or u.password or u.port:return ''
    if u.hostname=='image.baidu.com' and u.path=='/search/down':return image_url(parse_qs(u.query).get('url',[''])[0])
    loli=(u.hostname or '').startswith('eo-img.') and re.fullmatch(r'/i/(pe|pc|pp)/[\w.-]+\.(webp|png|jpe?g)',u.path,re.I)
    sakura=re.fullmatch(r'tva[xr][1-4]\.sinaimg\.cn',u.hostname or '') and re.fullmatch(r'/large/[\w.-]+\.(jpe?g|png)',u.path,re.I)
    return 'https://eo-img.loliapi.com'+u.path if loli else address if sakura else ''

def render(provider,feed,read,tone):
    from image_tone import tune,panel_preview,adaptive_settings
    address={'loli_portrait':'https://www.loliapi.com/acg/pe/?type=json','loli_landscape':'https://www.loliapi.com/acg/pc/?type=json','sakura':'https://www.dmoe.cc/random.php?return=json'}[provider]
    reply=feed(address);url=image_url(reply.get('url') or reply.get('imgurl'))
    if not url:raise ValueError('图片接口返回了无效图片地址')
    with Image.open(BytesIO(read(url,12*1024*1024)))as source:
        if source.width*source.height>40_000_000:raise ValueError('图片分辨率过大')
        image=ImageOps.fit(ImageOps.exif_transpose(source).convert('RGB'),(528,792),Image.Resampling.LANCZOS)
    applied=adaptive_settings(image) if tone.get('adaptive') else tone
    result=panel_preview(tune(image,applied));result.info['tone_applied']=applied
    return result
