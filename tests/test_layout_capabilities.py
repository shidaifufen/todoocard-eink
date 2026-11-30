import json
import unittest
from pathlib import Path
from datetime import datetime
import layout_pack as L
import layout_capabilities as C

class CapabilitiesTest(unittest.TestCase):
    def pack(self,node,**kwargs):
        return L.parse(json.dumps(dict(schemaVersion=1,templates=dict(custom=dict(nodes=[node])),**kwargs)).encode())
    def test_validation_and_defaults(self):
        n=dict(type='rect',x=10,y=100,width=100,height=100,adjustments=dict(y=dict(elementSpacing=100),height=dict(elementSpacing=-100)))
        self.assertEqual(C.resolve(n,dict(elementSpacing=1.4))['y'],140)
        self.assertEqual(self.pack(n)['requires'],['layout-adjustments'])
        invalid=[dict(type='text',baseline=-1),dict(type='text',minTextSize=60,maxTextSize=20),dict(type='text',overflow='execute'),
                 dict(type='rect',adjustments=dict(y=dict(script='alert(1)'))),dict(type='rect',y=700,height=90,adjustments=dict(y=dict(elementSpacing=700)))]
        for node in invalid:
            with self.assertRaises(ValueError):self.pack(node)
        with self.assertRaises(ValueError):self.pack(dict(type='rect'),requires=['new-widget'])
        with self.assertRaises(ValueError):C.validate(dict(baseline=float('inf')))
        self.assertEqual(C.resolve(dict(type='rect'),{}),dict(type='rect',x=0,y=0,width=528,height=792))
    def test_weather_render_and_roundtrip(self):
        root=Path(__file__).resolve().parents[1]
        for name in ['default.json','weather-blocks.json','weather-blue.json']:
            pack=L.parse((root/'layouts'/name).read_bytes())
            self.assertEqual(pack,L.parse(json.dumps(pack).encode()))
        ctx=dict(now=datetime(2026,12,1),weather=dict(city='合肥',temp=11,text='晴',lo=6,hi=24,aqi=66,source='腾讯天气',
                 daily3=[dict(label='12-01',text='晴',lo=9,hi=23)]))
        for scale in [1,1.3,1.5]:
            img=L.render(pack['templates']['weather2'],ctx,scale=scale)
            self.assertEqual(img.size,(528,792));self.assertEqual(img.getpixel((527,0)),L.R.YELLOW)
            self.assertGreater(sum(p==L.R.BLACK for p in img.crop((18,100,240,240)).getdata()),100)

if __name__=='__main__':unittest.main()
