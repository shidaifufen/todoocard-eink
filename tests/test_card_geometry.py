"""Rendered glyph geometry checks: real fonts, long content and extreme tuning."""
import copy
from datetime import datetime
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from PIL import ImageDraw
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import card_render as R

class GeometryTests(unittest.TestCase):
    def tearDown(self):
        R.set_scale(1);R.set_line(1)

    def context(self):
        return {'now':datetime(2026,8,31,21,38),
            'weather':{'city':'深圳市南山区科技园','temp':-12,'text':'雷阵雨转多云','hi':26,'lo':18,'feels':-15,'hum':78,'aqi':138,
                'hourly':[{'t':f'{i}:00','temp':18,'text':'雷阵雨转阴'} for i in (9,12,15,18)],
                'daily3':[{'label':n,'lo':18,'hi':27,'text':'雷阵雨转多云'} for n in ('今天','明天','后天')]},
            'todos':['准备项目验收材料，逐项检查接口和页面上的所有交互行为']*6,
            'quote':{'text':'生活的意义在于不断地探索和发现，在平凡的日子里认真完成每一件小事。'*3,'from':'一位认真生活的普通人'},
            'poem':{'title':'水调歌头·明月几时有','author':'苏轼','lines':['明月几时有？把酒问青天。不知天上宫阙，今夕是何年。']*4},
            'poem_full':True,'note':'表达对亲人的思念与人生的理解。'*6,
            'countdowns':[{'date':'2026-12-31','name':'年度复盘与生活观察的长期计划'}]*5,
            'energy':[{'port':p,'wh':128.5,'peak':120} for p in ('C1','C2','C3','A')],
            'energy_today':[{'port':p,'wh':87.3,'count':3} for p in ('C1','C2','C3','A')],
            'ai':{'prompt':'长提示词与 a very long English prompt '*12},
            'custom':{'title':'我的日常计划与生活观察','blocks':[{'type':'title','text':'每一天都值得认真对待，给自己一点时间'},{'type':'bigdate'},{'type':'weather'},{'type':'todos'},{'type':'quote'},{'type':'text','text':'清晰的层次与合理的留白。'*5}]}}

    def test_native_text_stays_inside_card_and_never_overlaps(self):
        draw_text=ImageDraw.ImageDraw.text
        kinds=('summary','weather','weather_blocks','todo','quote','poem','calendar','progress','countdown','energy','custom','ai')
        for scale,line in ((.8,.6),(1,1),(1.5,1.35),(1.86,1.8)):
            for kind in kinds:
                boxes=[]
                def capture(d,xy,text,*args,**kwargs):
                    if str(text).strip():
                        b=d.textbbox(xy,text,font=kwargs.get('font'),anchor=kwargs.get('anchor'))
                        boxes.append((b,text))
                    return draw_text(d,xy,text,*args,**kwargs)
                with self.subTest(kind=kind,scale=scale,line=line):
                    R.set_scale(scale);R.set_line(line)
                    with patch.object(ImageDraw.ImageDraw,'text',capture):
                        img=getattr(R,'render_'+kind)(copy.deepcopy(self.context()))
                    self.assertEqual(img.size,(528,792))
                    for i,(a,txt) in enumerate(boxes):
                        self.assertGreaterEqual(a[0],R.M-1,txt)
                        self.assertLessEqual(a[2],528-R.M+1,txt)
                        self.assertGreaterEqual(a[1],20,txt)
                        self.assertLessEqual(a[3],776,txt)
                        for b,other in boxes[:i]:
                            overlap_x=min(a[2],b[2])-max(a[0],b[0])
                            overlap_y=min(a[3],b[3])-max(a[1],b[1])
                            self.assertFalse(overlap_x>1 and overlap_y>1,f'{txt!r} overlaps {other!r}: {a} / {b}')

    def test_line_spacing_changes_every_native_text_layout(self):
        from PIL import ImageChops
        ctx=self.context()
        for kind in ('summary','weather','weather_blocks','todo','quote','poem','calendar','progress','countdown','energy','custom'):
            with self.subTest(kind=kind):
                R.set_scale(1);R.set_line(.8);compact=getattr(R,'render_'+kind)(copy.deepcopy(ctx))
                R.set_line(1.5);spacious=getattr(R,'render_'+kind)(copy.deepcopy(ctx))
                self.assertIsNotNone(ImageChops.difference(compact,spacious).getbbox(),'行距无实际变化')

    def test_cloud_explicit_line_gap_and_forecast_row_gap_respond(self):
        import layout_pack as LP
        from PIL import ImageChops
        templates=[{'nodes':[{'type':'text','x':30,'y':30,'width':450,'height':500,'textSize':24,'lineGap':36,'text':'第一行\n第二行\n第三行'}]},
            {'nodes':[{'type':'forecastBars','x':30,'y':30,'width':450,'height':220,'rowGap':60,'firstBaseline':28}]}]
        for template in templates:
            compact=LP.render(template,self.context(),1,.8)
            spacious=LP.render(template,self.context(),1,1.5)
            self.assertIsNotNone(ImageChops.difference(compact,spacious).getbbox())

    def test_wrap_preserves_breaks_and_bounds_long_latin_tokens(self):
        d=ImageDraw.Draw(R.new_canvas());f=R.font_px('light',26)
        lines=R.wrap(d,'alpha beta\nhttps://example.com/abcdefghijklmnopqrstuvwxyz0123456789',f,130)
        self.assertTrue(lines[0].startswith('alpha'))
        self.assertTrue(any('https' in x for x in lines))
        self.assertTrue(all(d.textlength(x,font=f)<=130 for x in lines))
        quoted=R.wrap(d,'“人们把自己不能理解的状态称之为疯狂。”',f,130)
        self.assertTrue(all(not x.startswith(('。','”')) for x in quoted))
        self.assertEqual(''.join(quoted),'“人们把自己不能理解的状态称之为疯狂。”')

    def test_invalid_scale_resets_without_retaining_previous_value(self):
        R.set_scale(1.5);R.set_scale(None);self.assertEqual(R.scale(),1)
