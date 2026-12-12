"""Exercise original → edit → save → history → edit with an isolated fake sender."""
import asyncio
import base64
import copy
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from PIL import Image
import card
import image_tone
import online_scene
import unittest
import test_card_local as fixture


def png(image):
    out=BytesIO();image.save(out,format='PNG');return out.getvalue()


def url(raw):return 'data:image/png;base64,'+base64.b64encode(raw).decode()


class PhotoRoundTrip(unittest.IsolatedAsyncioTestCase):
    asyncSetUp=fixture.CardTests.asyncSetUp
    asyncTearDown=fixture.CardTests.asyncTearDown

    async def test_saved_photo_restores_original_full_tone_and_versions_without_touching_history(self):
        original=png(Image.new('RGB',(1200,700),(160,80,30)))
        pixels=png(Image.new('RGB',(528,792),'red'))
        editor={'version':2,'zoom':1.6,'dx':.4,'dy':-.2,'fit':True,
                'tone':{'brightness':108,'contrast':125,'saturation':142,'shadows':35,'snap':45,
                        'hue':20,'exposure':.25,'gamma':1.2,'sharpness':.3},'legacy':None}
        body={'image':url(pixels),'original':url(original),'editor':editor,'name':'完整调色','push':False}
        response=await self.client.post('/api/card/photo/manual',json=body);self.assertEqual(response.status,200)
        key=(await response.json())['id'];first=copy.deepcopy(self.svc.library[key])
        self.assertEqual(self.svc.asset_path(first['original']).read_bytes(),original)
        self.assertEqual(first['editor']['tone'],editor['tone'])
        self.assertFalse(self.svc.history)
        await self.svc.send(key)
        history=copy.deepcopy(self.svc.history)
        draft=self.svc.edit_history(history[-1]);body.update(card=draft,name='再次编辑')
        body['editor']['tone']['saturation']=0
        self.assertEqual((await self.client.post('/api/card/photo/manual',json=body)).status,200)
        self.assertEqual(self.svc.history,history)
        self.assertEqual(self.svc.library[key],first)
        self.assertEqual(self.svc.library[draft]['editor']['tone']['saturation'],0)
        self.assertEqual(self.svc.library[draft]['versions'][0]['item']['editor']['tone']['saturation'],142)
        version=self.svc.library[draft]['versions'][0]['item']
        self.svc.save_library({'id':draft,'item':version})
        self.assertEqual(self.svc.library[draft]['editor']['tone']['saturation'],142)

    async def test_six_color_preview_matches_saved_pixels(self):
        from payload import PALETTE
        pixels=png(Image.linear_gradient('L').resize((528,792)).convert('RGB'))
        response=await self.client.post('/api/card/photo/preview',data=pixels,headers={'Content-Type':'image/png'})
        self.assertEqual(response.status,200);preview=await response.read()
        body={'image':url(pixels),'original':url(pixels),'editor':{'version':2,'tone':{}},'push':False}
        result=await (await self.client.post('/api/card/photo/manual',json=body)).json()
        self.assertEqual(self.svc.asset_path(self.svc.library[result['id']]['image']).read_bytes(),preview)
        with Image.open(BytesIO(preview)) as image:self.assertTrue(set(image.getdata())<={row[:3] for row in PALETTE})

    async def test_legacy_pixels_open_editable_without_claiming_original(self):
        path=self.root/'old.png';path.write_bytes(png(Image.new('RGB',(528,792),'blue')))
        row={'kind':'photo','ok':True,'ts':1,'img':self.svc.keep_history_image(path)}
        self.svc.history=[row]
        self.assertTrue(self.svc.history_public([row])[0]['editable'])
        key=self.svc.edit_history(row);item=self.svc.library[key]
        self.assertFalse(item['original_available']);self.assertNotIn('original',item)
        self.assertEqual(self.svc.asset_path(item['image']).read_bytes(),path.read_bytes())
        self.assertNotIn('source',row)

    async def test_invalid_target_and_nonfinite_parameters_do_not_create_cards(self):
        data=url(png(Image.new('RGB',(528,792),'white')))
        for extra in [{'card':'card:'+'f'*32},{'editor':{'version':2,'tone':{'gamma':float('nan')}}}]:
            response=await self.client.post('/api/card/photo/manual',json={'image':data,**extra})
            self.assertEqual(response.status,400)
        self.assertFalse(self.svc.library);self.assertFalse(self.svc.history)

    async def test_random_cover_preserves_original_and_enters_rich_editor_without_refetch(self):
        raw=png(Image.new('RGB',(900,600),(200,90,30)))
        with patch.object(online_scene,'read',return_value=raw) as read:
            scene=online_scene.art_card('music','测试歌曲',{'im:artist':{'label':'原歌手'}},'https://example.com/cover.png')
            with patch.object(online_scene,'draw',return_value=scene) as draw:
                self.svc.build_card('online_music',consume=False)
                response=await self.client.post('/api/card/scene/edit',json={'kind':'online_music'})
                self.assertEqual(response.status,200);key=(await response.json())['id']
                item=self.svc.library[key];self.assertEqual(item['type'],'online')
                editor=item['editor'];self.assertEqual(editor['item']['title'],'测试歌曲')
                self.assertEqual(editor['item']['by'],'原歌手')
                asset=editor['artwork'].split('name=')[-1]
                self.assertEqual(self.svc.asset_path(asset).read_bytes(),raw)
                self.assertEqual(draw.call_count,1);self.assertEqual(read.call_count,1)
                await self.svc.send('online_music')
                self.assertEqual(self.svc.history[-1]['source']['editor']['artwork'],editor['artwork'])
                restored=self.svc.edit_history(self.svc.history[-1])
                self.assertEqual(self.svc.library[restored]['type'],'online')

    async def test_acg_keeps_full_uncropped_original(self):
        import acg_art
        raw=png(Image.new('RGB',(1400,600),'red'))
        scene=acg_art.render('loli_landscape',lambda _: {'url':'https://eo-img.loliapi.com/i/pc/test.png'},lambda *_:raw,dict(image_tone.NEUTRAL))
        retuned=online_scene.retone(scene,image_tone.settings({'saturation':0}))
        editor=self.svc.retain_online_editor(retuned.info['editor_source'])
        asset=editor['artwork'].split('name=')[-1]
        self.assertEqual(self.svc.asset_path(asset).read_bytes(),raw)
        self.assertEqual(editor['tone']['saturation'],0)

    async def test_online_image_versions_restore_the_paired_editor_and_pixels(self):
        first=png(Image.new('RGB',(528,792),'red'));second=png(Image.new('RGB',(528,792),'blue'))
        source={'name':'在线','type':'online','kind':'online','editor':{'version':1,'query':'第一版'},'settings':{}}
        path=self.root/'first.png';path.write_bytes(first);source['image']=self.svc.retain_asset(path)
        key=self.svc.save_rendered_card(source)
        editor={'version':1,'kind':'music','item':{'title':'第二版'},'artwork':''}
        result=await self.client.post('/api/card/online?card='+key,json={'image':url(second),'editor':editor})
        self.assertEqual(result.status,200)
        version=self.svc.library[key]['versions'][0]['item']
        self.svc.save_library({'id':key,'item':version})
        self.assertEqual(self.svc.library[key]['editor']['query'],'第一版')
        self.assertEqual(self.svc.asset_path(self.svc.library[key]['image']).read_bytes(),first)

    async def test_advanced_tone_reaches_all_backend_image_sources(self):
        from PIL import ImageDraw
        image=Image.new('RGB',(80,80),(80,110,140));ImageDraw.Draw(image).rectangle((20,20,60,60),fill=(170,100,50))
        for key,value in [('gamma',1.7),('exposure',.7),('hue',80),('sharpness',1),('saturation',195)]:
            tone=image_tone.settings({key:value});self.assertEqual(tone[key],value)
            self.assertNotEqual(image_tone.tune(image,tone).tobytes(),image.tobytes(),key)
