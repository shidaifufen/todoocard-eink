import json, sys, unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
from PIL import Image
import image_tone
import online_scene
import re
from aiohttp.test_utils import TestClient, TestServer
import server

class AdaptiveTests(unittest.TestCase):
    def test_browser_fixture_matches_python(self):
        cases=json.loads(Path('android/app/src/test/resources/adaptive-tone-policy.json').read_text())
        for row in cases:
            width,height=row['width'],row['height'];kind=row['kind'];pixels=[]
            for y in range(height):
                for x in range(width):
                    rgb=(15+x,12+y,9+(x+y)%20) if kind=='dark' else (220+x,218+y,216+(x+y)%32) if kind=='bright' else (x*8,)*3 if kind=='gray' else ((250,)*3 if x<28 and y<20 else (12,)*3) if kind=='graphic' else (x*8,y*10,(x+y)%32*8)
                    pixels.append((*rgb,0 if kind=='transparent' else 255))
            source=Image.new('RGBA',(width,height));source.putdata(pixels)
            result=image_tone.adaptive_settings(source);result.pop('adaptive');result.pop('protectDetails',None);result.pop('panelVibrance',None)
            self.assertEqual(row['expected'],result,kind)
    def test_config_and_worker_keep_mode_without_tinting_the_whole_card(self):
        self.assertTrue(image_tone.settings({'adaptive':True})['adaptive'])
        self.assertNotIn('adaptive',image_tone.settings({'adaptive':'true'}))
        source=Image.new('RGB',(40,40),(35,45,50))
        self.assertEqual(image_tone.tune(source,{'adaptive':True}).tobytes(),image_tone.tune(source,image_tone.adaptive_settings(source)).tobytes())
        captured=[]
        with patch.object(online_scene,'draw_provider',side_effect=lambda kind,p:captured.append(online_scene._art_tone.get()) or source):
            online_scene.draw('online_music',tone={'adaptive':True})
        self.assertEqual([{'adaptive':True}],captured)

class PanelVibranceTests(unittest.TestCase):
    def test_pixels_match_browser_and_frozen_parameters_survive_reload(self):
        rows=json.loads(Path('android/app/src/test/resources/panel-vibrance.json').read_text())
        tone={**image_tone.NEUTRAL,'panelVibrance':True}
        self.assertTrue(image_tone.settings(tone)['panelVibrance'])
        for row in rows:
            image=Image.new('RGB',(1,1),tuple(row['rgb']))
            output=image_tone.tune(image,tone).getpixel((0,0))
            self.assertTrue(all(abs(a-b)<=1 for a,b in zip(output,row['expected'])),(row,output))

class ModuleDeliveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_every_online_module_is_served_and_allowed_in_android(self):
        kotlin=Path('android/app/src/main/java/com/shidaifufen/todocard/OnlineScene.kt').read_text(encoding='utf8')
        async with TestClient(TestServer(server.build_app(None))) as client:
            for file in Path('web/online').glob('*.js'):
                route='/online/'+file.name
                response=await client.get(route)
                self.assertEqual(200,response.status,route)
                self.assertIn('javascript',response.headers['Content-Type'],route)
                self.assertIn('"'+route+'"',kotlin,route)
                for relative in re.findall(r"\bfrom\s+['\"](\./[^'\"]+)['\"]",file.read_text(encoding='utf8')):
                    self.assertTrue((file.parent/relative).is_file(),relative)
            for year in [2026,2027]:
                self.assertEqual(200,(await client.get('/online/holidays-cn/'+str(year)+'.json')).status)

if __name__=='__main__':unittest.main()
