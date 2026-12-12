"""Real glyph bounds for information lists, including the reported holiday rows."""
import unittest
from unittest.mock import patch
from PIL import ImageDraw
import card_render as R
import online_scene as S

HOLIDAYS=[('元旦 · 3天','01-01 · 20天后'),('春节 · 9天','02-05 · 55天后'),('清明节 · 3天','04-03 · 112天后'),('劳动节 · 5天','05-01 · 140天后')]
CASES={
 'holidays':('还有 20 天','中国内地',HOLIDAYS,'Timor · 已公布假期'),
 'rates':('1 USD','国际汇率',[(x,y) for x,y in [('CNY','7.284958'),('HKD','7.782341'),('JPY','158.3456'),('KRW','1460.1234')]],'公开汇率 · 基准 USD'),
 'earthquake':('M 7.8','阿拉斯加附近海域 · Aleutian Islands', [('时间 UTC','2026-12-11 23:59'),('深度','123.4 km')],'USGS · 近一周重要地震'),
 'television':('The Extraordinary Long Television Show','剧情 · 科幻 · 动作',[('首播','2026-12-12'),('状态','制作中 / In Development'),('平台','British Broadcasting Corporation International'),('评分','9.9 / 10')],'TVmaze · CC BY-SA')}

class InformationGeometry(unittest.TestCase):
 def tearDown(self):R.set_scale(1);R.set_line(1)
 def capture(self,mode,scale,line,args=None):
  R.set_scale(scale);R.set_line(line);boxes=[];real=ImageDraw.ImageDraw.text
  def record(d,xy,text,*a,**kw):
   if str(text).strip():boxes.append((d.textbbox(xy,text,font=kw.get('font'),anchor=kw.get('anchor')),text,kw['font'].size))
   return real(d,xy,text,*a,**kw)
  with patch.object(ImageDraw.ImageDraw,'text',record):img=S.information_card(mode,*(args or CASES[mode]))
  return img,boxes
 def test_information_rows_stay_in_bounds_without_overlap(self):
  for mode in CASES:
   for scale,line in ((.8,.6),(1,1),(1.35,1.15),(1.86,1.8)):
    with self.subTest(mode=mode,scale=scale,line=line):
     img,boxes=self.capture(mode,scale,line);self.assertEqual(img.size,(528,792))
     for i,(b,text,_) in enumerate(boxes):
      self.assertGreaterEqual(b[0],27,text);self.assertLessEqual(b[2],501,text)
      self.assertGreaterEqual(b[1],20,text);self.assertLessEqual(b[3],780,text)
      for c,other,_ in boxes[:i]:
       self.assertFalse(min(b[2],c[2])-max(b[0],c[0])>1 and min(b[3],c[3])-max(b[1],c[1])>1,f'{text} overlaps {other}: {b}, {c}')
 def test_holiday_semantic_fields_are_complete_single_lines(self):
  for scale,line in ((.8,.6),(1,1),(1.35,1.15),(1.86,1.8)):
   _,boxes=self.capture('holidays',scale,line);texts=[t for _,t,_ in boxes]
   for name,value in HOLIDAYS:
    self.assertIn(name.split(' · ')[0],texts)
    self.assertIn(value.split(' · ')[1].replace('天后',' 天后'),texts)
   self.assertIn('04-03  ·  放假3天',texts)
  args=('还有 20 天','中国内地',[('中秋节与国庆节 · 8天','10-01 · 293天后')],'已公布假期')
  _,boxes=self.capture('holidays',1.86,1.8,args);self.assertIn('中秋节与国庆节',[t for _,t,_ in boxes])
  self.assertEqual(S.holiday_row('12-25','圣诞节'),('圣诞节','12-25',''))
 def test_body_fonts_and_row_positions_respond_to_controls(self):
  for mode in CASES:
   with self.subTest(mode=mode):
    _,small=self.capture(mode,.8,1);_,large=self.capture(mode,1.86,1)
    small=[r for r in small if 250<r[0][1]<736];large=[r for r in large if 250<r[0][1]<736]
    self.assertNotEqual([r[2] for r in small],[r[2] for r in large],'Body font size did not change')
    _,compact=self.capture(mode,1,.6);_,spacious=self.capture(mode,1,1.8)
    self.assertNotEqual([r[0] for r in compact if 250<r[0][1]<736],[r[0] for r in spacious if 250<r[0][1]<736],'Body spacing did not change')
