"""Start the built executable with disposable storage and verify offline editing APIs."""
import base64
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from PIL import Image

exe=Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(prefix='todoocard-package-') as folder:
 env={**os.environ,'PORT':'18219','TODOOCARD_DATA_DIR':str(Path(folder)/'data')}
 with (Path(folder)/'app.log').open('w+') as log:
  child=subprocess.Popen([str(exe)],cwd=exe.parent,env=env,stdout=log,stderr=subprocess.STDOUT)
  try:
   for attempt in range(60):
    try:
     with urllib.request.urlopen('http://127.0.0.1:18219/api/card/templates',timeout=2) as response:templates=json.load(response)
     break
    except (OSError,ValueError):
     if child.poll() is not None:raise RuntimeError('Packaged app exited early')
     time.sleep(.5)
   else:raise RuntimeError('Packaged app did not start')
   assert templates['templates']['summary']
   for path in ('card.html','card-local.js','photo-editor.js','layout-ui.js','online/provider-catalog.json','online/providers.js','online/adaptive-tone.js','online/tone.js','online/ui.js','online/render.js','online/controls.css','online/cloud-layouts.json','data/camera-models.json'):
    with urllib.request.urlopen('http://127.0.0.1:18219/'+path,timeout=5) as response:assert response.status==200 and response.read(),path
   out=BytesIO();Image.new('RGB',(528,792),'red').save(out,format='PNG');raw=out.getvalue()
   request=urllib.request.Request('http://127.0.0.1:18219/api/card/photo/preview',data=raw,headers={'Content-Type':'image/png'})
   with urllib.request.urlopen(request,timeout=20) as response:assert Image.open(BytesIO(response.read())).size==(528,792)
   image='data:image/png;base64,'+base64.b64encode(raw).decode()
   body={'image':image,'original':image,'name':'package smoke','push':False,'editor':{'version':2,'tone':{'gamma':1.2,'hue':15}}}
   request=urllib.request.Request('http://127.0.0.1:18219/api/card/photo/manual',data=json.dumps(body).encode(),headers={'Content-Type':'application/json'})
   with urllib.request.urlopen(request,timeout=20) as response:saved=json.load(response)
   assert saved['ok'] and saved['card']['library'][saved['id']]['editor']['tone']['gamma']==1.2
   assert not saved['card']['history']
   print('Packaged startup, all new assets, six-color preview, original + tone save passed; no BLE sends')
  except BaseException:
   log.flush();log.seek(0);print(log.read());raise
  finally:
   child.terminate()
   try:child.wait(timeout=10)
   except subprocess.TimeoutExpired:child.kill();child.wait()
