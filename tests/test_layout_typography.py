"""Regression checks for individual layout nodes, not whole-card pixel changes."""
import copy
from datetime import datetime
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from PIL import Image, ImageDraw
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import layout_pack as LP
import card_render as R

class LayoutTypographyTests(unittest.TestCase):
    def context(self):
        return {'now':datetime(2026,12,12,10,44),'weather':{
            'city':'深圳','temp':19,'text':'阴','lo':14,'hi':21,
            'daily3':[{'label':a,'text':b,'lo':c,'hi':d} for a,b,c,d in
                [('今天','雨',14,21),('明天','雷雨',17,25),('后天','晴',13,22)]],
            'hourly':[{'t':f'{i}:00','temp':t} for i,t in [(9,18),(12,21),(15,25),(18,22),(21,20),(23,19)]]},
            'todos':['整理资料','完成检查','准备明天'],
            'custom':{'title':'检查','lines':['第一行','第二行','第三行']},
            'countdowns':[{'name':'元旦','date':'2027-01-01'},{'name':'开学','date':'2027-02-01'}],
            'quote':{'text':'把今天过好。\n认真生活。','from':'测试'},
            'poem':{'title':'静夜思','lines':['床前明月光','疑是地上霜']}}

    def capture(self,node,scale=1,spacing=1,ctx=None):
        records=[];real=ImageDraw.ImageDraw.text
        def draw(d,xy,text,*args,**kw):
            if str(text).strip():
                records.append(dict(text=str(text),font=kw['font'].size,xy=xy,
                    box=d.textbbox(xy,text,font=kw['font'],anchor=kw.get('anchor'))))
            return real(d,xy,text,*args,**kw)
        with patch.object(ImageDraw.ImageDraw,'text',draw):
            img=LP.render({'nodes':[{**node,'x':0,'y':0}]},ctx or self.context(),scale,spacing)
        return records,img

    def assert_bounds(self,records,w,h):
        for i,a in enumerate(records):
            b=a['box']
            self.assertGreaterEqual(b[0],-.5,a)
            self.assertGreaterEqual(b[1],-.5,a)
            self.assertLessEqual(b[2],w+.5,a)
            self.assertLessEqual(b[3],h+.5,a)
            for prior in records[:i]:
                p=prior['box']
                self.assertFalse(min(b[2],p[2])-max(b[0],p[0])>1 and min(b[3],p[3])-max(b[1],p[1])>1,(a,prior))

    def test_legacy_100px_forecast_font_and_row_gap_change(self):
        n=dict(type='forecastBars',width=480,height=100)
        small,_=self.capture(n,.8,1);large,_=self.capture(n,1.5,1)
        self.assertGreater(large[0]['font'],small[0]['font'])
        compact,_=self.capture(n,1,.8);spaced,_=self.capture(n,1,1.5)
        self.assertGreater(spaced[2]['xy'][1]-spaced[0]['xy'][1],compact[2]['xy'][1]-compact[0]['xy'][1]+5)
        # User screenshot settings: global135% × template145%, 115% ×135%.
        actual,_=self.capture(n,1.35*1.45/1.1,1.15*1.35)
        self.assertGreater(actual[0]['font'],19)
        self.assertEqual([r['text'] for r in actual if '~' in r['text']],['14~21°','17~25°','13~22°'])
        self.assert_bounds(actual,480,100)

    def test_legacy_and_v2_charts_never_overlap_or_clip(self):
        for h in (79,94,100,103,125,220):
            for extended in ({},{'textSize':20,'firstBaseline':21,'rowGap':29,'minTextSize':18}):
                for scale,line in ((.64,.6),(1,1),(1.5,1.35),(1.86,1.8)):
                    with self.subTest(h=h,extended=extended,scale=scale,line=line):
                        n=dict(type='forecastBars',width=436,height=h,**extended)
                        r,_=self.capture(n,scale,line)
                        self.assertEqual(len([x for x in r if '~' in x['text']]),3)
                        self.assert_bounds(r,436,h)

    def test_long_labels_and_extreme_temperatures_fit_the_node(self):
        ctx=self.context()
        for i,d in enumerate(ctx['weather']['daily3']):d.update(text='强雷阵雨转暴雨有大风',lo=-120.5+i,hi=100.8+i)
        for scale in (.8,1,1.86):
            r,_=self.capture(dict(type='forecastBars',width=436,height=100),scale,1.6,ctx)
            self.assert_bounds(r,436,100)
            self.assertTrue(all('°' in x['text'] for x in r if '~' in x['text']))

    def test_hour_chart_labels_use_font_scale_and_spacing(self):
        n=dict(type='weatherHours',width=464,height=164)
        small,_=self.capture(n,.8,1);large,_=self.capture(n,1.5,1)
        self.assertGreater(large[1]['font'],small[1]['font'])
        compact,_=self.capture(n,1,.8);spaced,_=self.capture(n,1,1.5)
        self.assertNotEqual(compact[1]['xy'],spaced[1]['xy'])
        for h in (121,122,136,164):
            for scale,line in ((.64,.6),(1,1),(1.5,1.35),(1.86,1.8)):
                with self.subTest(h=h,scale=scale,line=line):
                    r,_=self.capture({**n,'height':h},scale,line)
                    self.assertEqual(len(r),13)
                    self.assert_bounds(r,464,h)

    def test_blocks_follow_spacing_without_thumbnail_cancelling_it(self):
        for kind in ('text','todos','quote','poem','countdown','weather'):
            n=dict(type='block',blockType=kind,width=464,height=400,text='第一行\n第二行\n第三行')
            with self.subTest(kind=kind):
                a,_=self.capture(n,1,.8);b,_=self.capture(n,1,1.5)
                self.assertGreater(len(a),1);self.assertGreater(len(b),1)
                self.assertGreater(b[1]['xy'][1]-b[0]['xy'][1],a[1]['xy'][1]-a[0]['xy'][1])
                c,_=self.capture(n,1.5,1)
                self.assertGreater(c[0]['font'],a[0]['font'])
                self.assert_bounds(c,464,400)

    def test_builtin_uses_explicit_arguments_and_restores_native_state(self):
        n=dict(type='builtin',kind='weather',width=528,height=792)
        R.set_scale(.64);R.set_line(.6)
        a,_=self.capture(n,.8,.8);b,_=self.capture(n,1.5,1.5)
        self.assertGreater(max(r['font'] for r in b),max(r['font'] for r in a))
        self.assertEqual(R.scale(),.64);self.assertEqual(R._LINE,.6)
        R.set_scale(1);R.set_line(1)

    def test_native_custom_todo_block_spacing_and_forecast_sections(self):
        ctx=self.context();ctx['custom']={'blocks':[{'type':'todos'}]}
        n=dict(type='builtin',kind='custom',width=528,height=792)
        a,_=self.capture(n,1,.8,ctx);b,_=self.capture(n,1,1.5,ctx)
        a=[r for r in a if r['text'].startswith('· ')];b=[r for r in b if r['text'].startswith('· ')]
        self.assertEqual(len(a),3);self.assertEqual(len(b),3)
        self.assertGreater(b[1]['xy'][1]-b[0]['xy'][1],a[1]['xy'][1]-a[0]['xy'][1])
        n['kind']='weather2'
        a,_=self.capture(n,.8,.8);b,_=self.capture(n,1.5,1.5)
        af=next(r for r in a if r['text']=='今天');bf=next(r for r in b if r['text']=='今天')
        self.assertGreater(bf['font'],af['font'])
        raina=next(r for r in a if r['text']=='雷雨');rainb=next(r for r in b if r['text']=='雷雨')
        self.assertGreater(rainb['xy'][1]-bf['xy'][1],raina['xy'][1]-af['xy'][1])

    def test_large_percentage_ink_never_loses_its_top_pixels(self):
        for scale in (.8,1,1.5,1.78):
            n=dict(type='text',width=466,height=168,text='94%',textSize=132,bold=True)
            records,_=self.capture(n,scale,1)
            self.assert_bounds(records,466,168)

    def test_text_and_list_nodes_apply_font_and_line_settings(self):
        for style in ({},{'lineGap':35,'baseline':30}):
            for kind in ('text','list'):
                n=dict(type=kind,width=464,height=400,text='第一行\n第二行\n第三行',source='todos',**style)
                a,_=self.capture(n,1,.8);b,_=self.capture(n,1,1.5);c,_=self.capture(n,1.5,1)
                self.assertGreater(b[1]['xy'][1]-b[0]['xy'][1],a[1]['xy'][1]-a[0]['xy'][1])
                self.assertGreater(c[0]['font'],a[0]['font'])
                self.assert_bounds(b,464,400)

if __name__=='__main__':unittest.main()
