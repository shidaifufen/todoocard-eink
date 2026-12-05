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
