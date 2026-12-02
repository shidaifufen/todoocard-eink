import sys,unittest,json
from pathlib import Path
from io import BytesIO
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import acg_art,online_scene
import image_tone
class ACGTests(unittest.TestCase):
    def test_detail_snapping_keeps_edges_and_flat_background(self):
        source=Image.new('RGB',(12,8))
        source.putdata([(220,32,28)if x<6 else(20,45,219)for y in range(8)for x in range(12)])
        result=image_tone.tune(source,dict(brightness=100,contrast=100,saturation=100,shadows=0,snap=60,protectDetails=True))
        self.assertEqual(result.getpixel((2,4)),(255,0,0))
        self.assertEqual(result.getpixel((5,4)),(220,32,28))
        self.assertEqual(result.getpixel((6,4)),(20,45,219))
    def test_scheduler_uses_new_category_and_preserves_selected_tone(self):
        buffer=BytesIO();Image.new('RGB',(400,600),(160,190,220)).save(buffer,format='PNG')
        seen=[]
        def feed(url):seen.append(url);return {'url':'https://eo-img.loliapi.com/i/pe/img123.webp'}
        result=acg_art.render('loli_portrait',feed,lambda url,limit:buffer.getvalue(),{'brightness':100,'contrast':100,'saturation':100,'shadows':0,'snap':0})
        self.assertEqual(result.size,(528,792));self.assertIn('online_acg',online_scene.CATEGORIES)
        self.assertEqual(seen,['https://www.loliapi.com/acg/pe/?type=json'])
    def test_rejects_unrelated_image_hosts(self):
        for url in ['http://eo-img.loliapi.com/i/pe/img1.webp','https://127.0.0.1/secret','https://unrelated.example/i/pe/img1.webp']:
            self.assertEqual(acg_art.image_url(url),'')
if __name__=='__main__':unittest.main()
