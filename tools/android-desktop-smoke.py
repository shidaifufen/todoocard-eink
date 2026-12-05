"""Exercise launcher menu and favorites entry on the signed APK in an emulator."""
from pathlib import Path
import subprocess, time, xml.etree.ElementTree as ET, re
out=Path('package-proof');out.mkdir(exist_ok=True)
def adb(*args):return subprocess.check_output(['adb',*args])
def ui():
 adb('shell','uiautomator','dump','/sdcard/desktop-proof.xml')
 return ET.fromstring(adb('shell','cat','/sdcard/desktop-proof.xml'))
def text(root):return ' '.join(n.get('text','') for n in root.iter('node'))
width,height=map(int,re.findall(r'(\d+)x(\d+)',adb('shell','wm','size').decode())[-1])
adb('shell','am','start','-W','-n','com.shidaifufen.todocard/.QuickPushActivity','-a','com.shidaifufen.todocard.QUICK_MENU')
time.sleep(2)
root=ui();assert '快捷推送' in text(root) and '随机推一张' in text(root)
(out/'quick-menu.png').write_bytes(adb('exec-out','screencap','-p'))
adb('shell','am','start','-W','-n','com.shidaifufen.todocard/.MainActivity','-a','com.shidaifufen.todocard.OPEN_PLANS')
time.sleep(2)
for attempt in range(8):
 root=ui()
 node=next((n for n in root.iter('node') if n.get('text')=='收藏的卡片'),None)
 if node is not None:
  x1,y1,x2,y2=map(int,re.findall(r'\d+',node.get('bounds')))
  adb('shell','input','tap',str((x1+x2)//2),str((y1+y2)//2));break
 adb('shell','input','swipe',str(width//2),str(int(height*.78)),str(width//2),str(int(height*.25)),'300');time.sleep(.5)
else:
 (out/'favorites-failed.png').write_bytes(adb('exec-out','screencap','-p'))
 (out/'favorites-failed.xml').write_bytes(ET.tostring(root,encoding='utf-8'))
 raise AssertionError('Favorites entry missing')
time.sleep(1)
root=ui();assert '还没有收藏' in text(root)
(out/'favorites-empty.png').write_bytes(adb('exec-out','screencap','-p'))
log=adb('logcat','-d').decode(errors='replace')
assert 'FATAL EXCEPTION' not in log
print('Launcher quick menu and favorites entry verified')

# Seed an isolated emulator history entry to inspect the actual shipped dialog.
import json, struct, zlib, tempfile, xml.sax.saxutils
w,h=528,792
raw=b''.join(b'\x00'+bytes([235,240,238])*w for _ in range(h))
def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b'')
name='a'*64+'.png'
record=[dict(ts=int(time.time()*1000),template='photo',ok=True,seconds=5,msg='原图重推 · 推送成功 · 已收到显影确认',snapshot=name)]
xml='<?xml version="1.0" encoding="utf-8"?><map><string name="hist">'+xml.sax.saxutils.escape(json.dumps(record,ensure_ascii=False))+'</string></map>'
with tempfile.TemporaryDirectory() as temp:
 path=Path(temp);(path/name).write_bytes(png);(path/'plan.xml').write_text(xml,encoding='utf-8')
 adb('shell','am','force-stop','com.shidaifufen.todocard')
 adb('push',str(path/name),'/data/local/tmp/'+name);adb('push',str(path/'plan.xml'),'/data/local/tmp/plan.xml')
 adb('shell','mkdir','-p','/data/user/0/com.shidaifufen.todocard/files/sent-cards')
 adb('shell','cp','/data/local/tmp/'+name,'/data/user/0/com.shidaifufen.todocard/files/sent-cards/'+name)
 adb('shell','cp','/data/local/tmp/plan.xml','/data/user/0/com.shidaifufen.todocard/shared_prefs/plan.xml')
 adb('shell','chmod','-R','777','/data/user/0/com.shidaifufen.todocard')
 adb('shell','am','start','-W','-n','com.shidaifufen.todocard/.MainActivity','-a','com.shidaifufen.todocard.OPEN_PLANS')
 time.sleep(2)
 for attempt in range(8):
  root=ui();node=next((n for n in root.iter('node') if '查看图片' in n.get('text','')),None)
  if node is not None:
   x1,y1,x2,y2=map(int,re.findall(r'\d+',node.get('bounds')))
   adb('shell','input','tap',str((x1+x2)//2),str((y1+y2)//2));break
  adb('shell','input','swipe',str(width//2),str(int(height*.78)),str(width//2),str(int(height*.25)),'300');time.sleep(.5)
 else:raise AssertionError('Seed history not visible')
 time.sleep(1);root=ui()
 assert all(label in text(root) for label in ['收藏卡片','再次编辑','关闭','重推原图'])
 (out/'sent-card-actions.png').write_bytes(adb('exec-out','screencap','-p'))
 (out/'sent-card-actions.xml').write_bytes(ET.tostring(root,encoding='utf-8'))
 print('Actual sent-card action dialog verified')
