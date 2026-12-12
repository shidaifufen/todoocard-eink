"""Regression tests use isolated storage and a fake BLE sender; never touch real devices."""
import asyncio
import base64
import copy
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import card


def pack():
    return {'schemaVersion':1,'name':'测试包','templates':{
        'quote':{'name':'句子','nodes':[{'type':'text','x':20,'y':30,'width':480,'height':200,'textSize':30,'text':'测试 {{quote}}'}]},
        'todo':{'name':'清单','nodes':[{'type':'list','x':20,'y':30,'width':480,'height':500,'textSize':24,'source':'todos'}]}}}


class CardTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        (self.root/'base').mkdir()
        self.svc=card.init_service(self.root/'base',self.root/'data')
        self.svc.daily_quote=lambda **kw:{'text':'发送时的句子','from':'测试'}
        self.svc.daily_poem=lambda **kw:{'title':'静夜思','author':'李白','content':['床前明月光','疑是地上霜','举头望明月','低头思故乡']}
        self.svc.poem_note=lambda p:'赏析测试'
        self.svc.weather_data=lambda:{'city':'北京','temp':20,'hi':23,'lo':12,'text':'晴','forecast':[],'hours':[]}
        self.svc.charging_stats=lambda *a,**kw:{}
        self.svc._send_blocking=lambda *a,**kw:{'ok':True,'seconds':1,'output':'ok'}
        self.svc.cfg['ai']={'api_key':'test-secret-not-for-snapshot','model':'test'}
        self.svc.cfg['poem_ai']={'api_key':'another-test-secret'}
        self.client=TestClient(TestServer(web.Application()))
        for method,path,handler in card.make_routes():self.client.app.router.add_route(method,path,handler)
        await self.client.start_server()

    async def asyncTearDown(self):
        await self.client.close()
        self.tmp.cleanup()

    def custom(self,title='第一张'):
        return self.svc.save_library({'item':{'name':title,'type':'custom','settings':{'custom':{'title':title,'blocks':[{'type':'text','text':title}]}}}})[0]

    async def test_photo_metadata_band_rules_and_independent_scale(self):
        from datetime import datetime
        from PIL import ImageDraw
        import card_render as R
        photo=self.root/'photo.jpg';Image.new('RGB',(528,792),(120,80,50)).save(photo)
        texts=[];original=ImageDraw.ImageDraw.text
        def capture(d,xy,text,*a,**kw):
            texts.append((str(text),kw['font'].size,d.textbbox(xy,text,font=kw['font'],anchor=kw.get('anchor'))))
            return original(d,xy,text,*a,**kw)
        self.svc.cfg.update(image_tone={'adaptive':False},photo_overlay=True,photo_fields={'textScale':.85})
        with patch.object(self.svc,'_photo_exif',return_value={'camera':'真实相机'}), patch.object(self.svc,'weather_on',side_effect=AssertionError('must not query weather')), patch.object(ImageDraw.ImageDraw,'text',capture), patch.object(card.image_tone,'panel_preview',side_effect=lambda x:x):
            self.svc.compose_photo(photo)
            self.assertEqual([t[0] for t in texts],['真实相机'])
            self.assertNotIn('2026',' '.join(t[0] for t in texts))
            size=texts[0][1];texts.clear();R.set_scale(1.8);R.set_line(1.8)
            self.svc.compose_photo(photo);self.assertEqual(texts[0][1],size)
            texts.clear();self.svc.cfg['photo_fields']={'textScale':1.5}
            self.svc.compose_photo(photo);self.assertGreater(texts[0][1],size)
            self.assertTrue(all(b[0]>=R.M and b[2]<=528-R.M and b[3]<792 for _,_,b in texts))
        R.set_scale(1);R.set_line(1)
        self.svc.cfg['photo_fields']={k:False for k in ('date','time','camera','params','location')}
        with patch.object(self.svc,'_photo_exif',return_value={'taken':datetime(2020,1,2,3,4),'camera':'相机'}), patch.object(card.image_tone,'panel_preview',side_effect=AssertionError('no visible band')):
            self.svc.compose_photo(photo)
        self.svc.save_cfg({'photo_fields':{'textScale':float('nan'),'location':False}})
        self.assertEqual(self.svc.cfg['photo_fields']['textScale'],.85)
        self.assertFalse(self.svc.cfg['photo_fields']['location'])

    async def test_exif_product_names_digits_and_location_notes(self):
        import photo_metadata as P
        from PIL import Image
        img=Image.new('RGB',(100,100));exif=Image.Exif()
        exif[271]='HONOR';exif[272]='ABR-LX1';exif[36868]='2020:01:02 03:04:05'
        exif[41989]=24;exif[33434]=1/125;exif[33437]=1.8;exif[34855]=100;exif[42036]='Real lens'
        path=self.root/'exif.jpg';img.save(path,exif=exif)
        meta=P.read_exif(path)
        self.assertEqual(meta['taken'].year,2020);self.assertEqual(meta['shutter'],'1/125s')
        self.assertEqual(meta['lens'],'Real lens');self.assertEqual(meta['focal'],'24mm 等效')
        self.assertTrue(meta['camera'].startswith('荣耀 '));self.assertEqual(P.camera_name('unknown','unknown abc'),'unknown abc')
        Path(str(path)+'.location').write_text('手工拍摄地点')
        self.assertEqual(P.place_name(path,(0,0),lambda *a:'其他城市'),'手工拍摄地点')

    async def test_online_text_tuning_keeps_same_content_and_applies_spacing(self):
        import online_scene as O, card_render as R
        content={'pinyin':'ce shi','explanation':'这是需要多行排版的成语释义。'*4,'example':'认真完成手中的每一件小事。'*3}
        def draw(*a,**kw):return O.text_card('idiom','认真生活',content)
        self.svc.cfg.update(scale=1.1,line_gap=.8)
        with patch.object(O,'draw',side_effect=draw) as fetch:
            first,_=self.svc.build_card('online_idiom',consume=False);before=first.read_bytes()
            self.svc.cfg['line_gap']=1.5
            second,_=self.svc.build_card('online_idiom',consume=False)
            self.assertNotEqual(before,second.read_bytes());self.assertEqual(fetch.call_count,1)
            self.svc.build_card('online_idiom',consume=False,fresh=True);self.assertEqual(fetch.call_count,2)
        R.set_scale(1);R.set_line(1)

    async def test_scheduling_random_and_safe_read_endpoints(self):
        self.svc.save_cfg({'schedule':[{'time':'23:59','kind':'todo','enabled':False}],
            'intervals':[{'id':'regression','kind':'quote','every_min':60,'start':'07:00','end':'22:00','days':'all','enabled':False}]})
        self.svc.set_random_config({'enabled':False,'kinds':['quote','todo']})
        for route in ('/api/card','/api/card/layouts','/api/card/layout/history','/api/card/timeline','/api/card/random','/api/card/fav/list'):
            response=await self.client.get(route)
            self.assertEqual(response.status,200,route)
        restored=card.CardService(self.root/'base',self.root/'data')
        self.assertFalse(restored.cfg['schedule'][0]['enabled']);self.assertFalse(restored.random_config()['enabled'])
        self.assertEqual(set(restored.random_config()['kinds']),{'quote','todo'})
        self.assertFalse(self.svc.history)

    async def test_manual_photo_retains_original_exif_and_correct_asset_type(self):
        from io import BytesIO
        import photo_metadata as P
        exif=Image.Exif();exif[36867]='2021:06:18 14:35:00';exif[271]='HONOR';exif[272]='ABR-LX1'
        raw=BytesIO();Image.new('RGB',(800,600),'blue').save(raw,format='JPEG',exif=exif)
        edited=BytesIO();Image.new('RGB',(528,792),'white').save(edited,format='PNG')
        response=await self.client.post('/api/card/photo/manual',json={'image':base64.b64encode(edited.getvalue()).decode(),'original':base64.b64encode(raw.getvalue()).decode(),'push':True})
        self.assertEqual(response.status,200)
        for _ in range(50):
            if self.svc.history:break
            await asyncio.sleep(.01)
        source=self.svc.history[-1]['source'];asset=self.svc.asset_path(source['original'])
        self.assertEqual(asset.suffix,'.jpg');self.assertEqual(asset.read_bytes(),raw.getvalue())
        self.assertEqual(P.read_exif(asset)['taken'].year,2021)
        restored=self.svc.edit_history(self.svc.history[-1]);self.assertEqual(self.svc.library[restored]['original'],source['original'])

    async def test_online_tone_keeps_source_and_send_uses_preview(self):
        import online_scene,image_tone
        def scene(*args,**kwargs):
            image=Image.new('RGB',(528,792),(210,70,35))
            image.info.update(tone_source={'mode':'acg','artwork':image.copy()},tone_applied=image_tone.settings({}))
            return image
        self.svc.cfg['image_tone']=image_tone.settings({})
        with patch.object(online_scene,'draw',side_effect=scene) as draw:
            first,_=self.svc.build_card('online_acg',consume=False);before=first.read_bytes()
            self.svc.cfg['image_tone']=image_tone.settings({'saturation':0})
            second,_=self.svc.build_card('online_acg',consume=False);after=second.read_bytes()
            self.assertNotEqual(before,after);self.assertEqual(draw.call_count,1)
            sent=[]
            self.svc._send_blocking=lambda path,*args: sent.append(Path(path).read_bytes()) or {'ok':True}
            self.assertTrue((await self.svc.send('online_acg'))['ok']);self.assertEqual(sent,[after])
            self.assertEqual(draw.call_count,1);self.assertNotIn('online_acg',self.svc._online_preview_pins)
            self.svc.build_card('online_acg',consume=False)
            self.svc.build_card('online_acg',consume=False,fresh=True)
            self.assertEqual(draw.call_count,3)

    async def test_cover_retone_preserves_caption_without_refetch(self):
        from io import BytesIO
        import online_scene,image_tone
        raw=BytesIO();Image.new('RGB',(300,450),(200,80,40)).save(raw,format='PNG')
        with patch.object(online_scene,'read',return_value=raw.getvalue()) as read:
            original=online_scene.art_card('movie','测试海报 (2026)',{},'https://example.com/cover.png')
            toned=online_scene.retone(original,image_tone.settings({'saturation':0}));self.assertEqual(read.call_count,1)
        self.assertEqual(original.crop((0,686,528,792)).tobytes(),toned.crop((0,686,528,792)).tobytes())
        self.assertNotEqual(original.crop((0,0,528,580)).tobytes(),toned.crop((0,0,528,580)).tobytes())

    async def test_cloud_origins_survive_selected_apply_restart_and_undo(self):
        url='https://github.com/shidaifufen/todoocard-eink/blob/main/layouts/default.json'
        other='https://github.com/shidaifufen/todoocard-eink/blob/main/layouts/android-original.json'
        self.svc.update_layouts('apply',pack(),url)
        quote=copy.deepcopy(pack()['templates']['quote']);quote['name']='安卓原版'
        selected={'schemaVersion':1,'name':'安卓测试','templates':{'quote':quote}}
        self.svc.update_layouts('apply',selected,other);state=copy.deepcopy(self.svc.layout_state)
        self.assertEqual(state['active']['templates']['todo'],pack()['templates']['todo'])
        self.assertTrue(state['origins']['quote'].endswith('/android-original.json'))
        self.assertTrue(state['origins']['todo'].endswith('/default.json'))
        restored=card.CardService(self.root/'base',self.root/'data');self.assertEqual(restored.layout_state,state)
        restored.update_layouts('undo');self.assertEqual(restored.layout_state['active'],pack())
        self.assertEqual(len(set(restored.layout_state['origins'].values())),1)
        restored.rollback_layout(1);self.assertEqual(restored.layout_state['active'],pack())
        before=copy.deepcopy(restored.layout_state)
        with self.assertRaises(ValueError):restored.update_layouts('apply',selected,'https://example.com/not-github.json')
        self.assertEqual(restored.layout_state,before)

    async def test_cloud_fetch_preview_and_failure_do_not_apply(self):
        self.svc.update_layouts('apply',pack());before=self.svc.layout_path.read_bytes()
        with patch.object(card.LP,'download',return_value=pack()):
            r=await self.client.post('/api/card/layouts?action=fetch',data='https://github.com/a/b/blob/main/pack.json');self.assertEqual(r.status,200)
            preview=await self.client.post('/api/card/layouts?action=preview&kind=quote',json=await r.json());self.assertEqual(preview.status,200)
        with patch.object(card.LP,'download',side_effect=OSError('offline')):
            r=await self.client.post('/api/card/layouts?action=fetch',data='https://github.com/a/b/blob/main/pack.json');self.assertEqual(r.status,400)
        self.assertEqual(self.svc.layout_path.read_bytes(),before)

    async def test_cloud_download_bypasses_raw_cdn_cache_without_changing_origin(self):
        from io import BytesIO
        from urllib.parse import urlsplit,parse_qs
        from unittest.mock import Mock
        opener=Mock();opener.open.side_effect=lambda request,timeout:BytesIO(json.dumps(pack()).encode())
        url='https://github.com/shidaifufen/todoocard-eink/blob/main/layouts/default.json'
        with patch.object(card.LP.urllib.request,'build_opener',return_value=opener):
            self.assertEqual(card.LP.download(url),pack())
            self.assertEqual(card.LP.download(url),pack())
        requested=[call.args[0].full_url for call in opener.open.call_args_list]
        self.assertNotEqual(requested[0],requested[1])
        self.assertTrue(all('refresh' in parse_qs(urlsplit(address).query) for address in requested))
        self.assertNotIn('?',card.LP.github_url(url))

    async def test_cloud_catalog_file_links_and_offline_fallback(self):
        import cloud_layouts
        rows=cloud_layouts.parse_catalog('| [天气](online-weather-field.json) | 动态天气 |\n| [目录](../README.md) | 文档 |\n| [仅小程序支持的作者源](../boards/community-note.json) | 字段表单 |')
        self.assertEqual(len(rows),1);self.assertTrue(rows[0]['url'].endswith('/scenes/online-weather-field.json'))
        with patch.object(cloud_layouts.urllib.request,'build_opener',side_effect=OSError('offline')):
            response=await self.client.get('/api/card/layout/catalog?fresh=1')
        result=await response.json();self.assertEqual(response.status,200)
        self.assertTrue(result['cached']);self.assertGreater(len(result['items']),20)

    async def test_independent_cards_persist_and_plan_references(self):
        a,b=self.custom(),self.custom('第二张')
        self.svc.save_cfg({'tpl_order':[b,a],'tpl_hidden':[a], 'schedule':[{'time':'23:58','kind':a,'enabled':False}], 'intervals':[{'kinds':[a,b]}]})
        self.svc.set_random_config({'kinds':[a,b]})
        self.assertEqual(self.svc.cfg['schedule'][0]['kind'],a)
        self.assertFalse(self.svc.cfg['schedule'][0]['enabled'])
        restored=card.CardService(self.root/'base',self.root/'data')
        self.assertEqual(restored.cfg['tpl_order'],[b,a])
        self.assertIn(a,restored.library)
        with self.assertRaisesRegex(ValueError,'计划'):self.svc.save_library({'action':'delete','id':a})
        self.assertEqual(self.svc.interval_kinds({'kinds':['card:missing']}),['card:missing'])
        self.svc.save_cfg({'schedule':[{'time':'23:59','kind':'card:missing'}]})
        self.assertEqual(self.svc.cfg['schedule'][0]['kind'],'card:missing')
        with self.assertRaises(ValueError):self.svc.build_card('card:missing')

    async def test_missing_photo_fallback_renders_long_message(self):
        result=self.svc.render_placeholder('还没有可用的照片\n请先添加照片文件夹，或打开壁纸功能。'*12)
        with Image.open(result) as image:
            self.assertEqual(image.size,(528,792))
            self.assertNotEqual(image.getpixel((34,730)),(255,255,255))

    async def test_import_pack_creates_independent_stable_cards(self):
        ids=self.svc.save_library({'action':'import','pack':pack(),'kinds':['quote','todo']})
        self.assertEqual(len(ids),2)
        self.assertFalse(self.svc.layout_state)
        image,_=self.svc.build_card(ids[0])
        with Image.open(image) as rendered:self.assertEqual(rendered.size,(528,792))
        original=copy.deepcopy(self.svc.library[ids[0]])
        item=copy.deepcopy(original);item['name']='修改后的名字'
        self.svc.save_library({'id':ids[0],'item':item})
        self.assertEqual(self.svc.library[ids[0]]['versions'][0]['item']['name'],original['name'])
        self.assertEqual(set(self.svc.library),set(ids))

    async def test_exact_replay_and_edit_do_not_mutate_defaults(self):
        key=self.custom('原始内容')
        result=await self.svc.send(key)
        self.assertTrue(result['ok'])
        entry=self.svc.history[-1]
        original=self.svc.history_image(entry).read_bytes()
        item=copy.deepcopy(self.svc.library[key]);item['settings']['custom']['title']='已改全局';self.svc.save_library({'id':key,'item':item})
        edited=self.svc.edit_history(entry)
        self.assertEqual(self.svc.library[edited]['settings']['custom']['title'],'原始内容')
        self.assertEqual(self.svc.library[key]['settings']['custom']['title'],'已改全局')
        sent=[]
        self.svc._send_blocking=lambda image,*args: sent.append(Path(image).read_bytes()) or {'ok':True}
        response=await self.client.post('/api/card/history/action',json={'id':entry['id'],'action':'replay'})
        self.assertEqual(response.status,200)
        for _ in range(100):
            if sent:break
            await asyncio.sleep(.01)
        self.assertEqual(sent,[original])
        self.assertNotIn('test-secret',json.dumps(entry['source']))

    async def test_favorites_keep_distinct_sources_even_when_pixels_match(self):
        image=self.root/'same.png';Image.new('RGB',(528,792),'white').save(image)
        first={'id':'first','kind':'custom','img':self.svc.keep_history_image(image),
            'source':{'name':'第一份编辑源','type':'custom','settings':{'custom':{'title':'第一份'}}}}
        second={**copy.deepcopy(first),'id':'second','source':{'name':'另一份编辑源','type':'custom','settings':{'custom':{'title':'第二份'}}}}
        self.svc.favorite_history(first);self.svc.favorite_history(second);self.svc.favorite_history(first)
        self.assertEqual(len(self.svc.saved_cards),2)
        self.assertEqual({h['source_history_id'] for h in self.svc.saved_cards},{'first','second'})
        self.assertEqual({h['source']['name'] for h in self.svc.saved_cards},{'第一份编辑源','另一份编辑源'})

    async def test_favorite_and_source_survive_history_pruning(self):
        key=self.custom()
        await self.svc.send(key)
        first=copy.deepcopy(self.svc.history[-1]);self.svc.favorite_history(first)
        original=self.svc.history_image(self.svc.saved_cards[0]).read_bytes()
        self.svc.cfg['history_keep']=10
        for i in range(12):self.svc._add_history({'ts':i,'kind':'custom','ok':False})
        self.assertEqual(len(self.svc.history),10)
        self.assertEqual(self.svc.history_image(self.svc.saved_cards[0]).read_bytes(),original)
        self.assertIn('settings',self.svc.saved_cards[0]['source'])
        self.assertIn(self.svc.edit_history(self.svc.saved_cards[0]),self.svc.library)

    async def test_legacy_history_has_honest_capabilities_and_safe_paths(self):
        folder=self.svc.base/'history';folder.mkdir()
        Image.new('RGB',(528,792),'white').save(folder/'1_custom.png')
        self.svc.history=[{'ts':1,'kind':'custom','ok':True}]
        public=self.svc.history_public(self.svc.history)[0]
        self.assertTrue(public['replayable']);self.assertTrue(public['editable'])
        self.svc._add_history({'ts':2,'kind':'custom','ok':False})
        self.assertTrue((folder/'1_custom.png').exists())
        key=self.svc.edit_history(self.svc.history[0])
        self.assertFalse(self.svc.library[key]['original_available'])
        self.assertNotIn('original',self.svc.library[key])
        response=await self.client.get('/api/card/history/img?name=../card.py')
        self.assertEqual(response.status,404)
        response=await self.client.get('/api/card/asset?name=../card.json');self.assertEqual(response.status,404)

    async def test_legacy_identity_survives_index_changes(self):
        first={'ts':1,'kind':'custom','ok':False}
        target={'ts':2,'kind':'custom','ok':False}
        self.svc.history=[first,target]
        identity=self.svc.history_public(self.svc.history)[1]['id']
        self.svc.history.pop(0)
        self.assertIs(self.svc.history_item(identity),target)
        self.svc.history.clear()
        with self.assertRaises(ValueError):self.svc.history_item(identity)

    async def test_history_captures_rendered_data_and_generated_poem_note(self):
        await self.svc.send('poem')
        source=self.svc.history[-1]['source']
        self.assertEqual(source['settings']['poem_note'],'赏析测试')
        self.assertEqual(source['data']['daily_quote']['text'],'发送时的句子')
        self.assertEqual(source['data']['daily_poem']['title'],'静夜思')
        self.svc.daily_quote=lambda **kw:{'text':'今天的句子'}
        edited=self.svc.edit_history(self.svc.history[-1])
        self.assertEqual(self.svc.library[edited]['data']['daily_quote']['text'],'发送时的句子')

    async def test_failed_send_retry_preserves_image_and_source(self):
        self.svc._send_blocking=lambda *args:{'ok':False,'output':'connection timed out'}
        key=self.custom();await self.svc.send(key)
        queued=self.svc.cfg['outbox'][0]
        self.assertTrue(queued['asset']);self.assertTrue(queued['source'])
        self.assertTrue(self.svc.asset_path(queued['asset']).exists())
        self.assertTrue(self.svc.history_public(self.svc.history)[-1]['replayable'])

    async def test_manual_photo_roundtrip_preserves_modes_and_original(self):
        self.svc.cfg['photo_mode']='sequential'
        file=self.root/'source.png';Image.new('RGB',(528,792),'red').save(file)
        data='data:image/png;base64,'+base64.b64encode(file.read_bytes()).decode()
        params={'zoom':1.5,'dx':-.3,'dy':.2,'br':5,'ct':1.2,'sa':.8}
        response=await self.client.post('/api/card/photo/manual',json={'image':data,'original':data,'editor':params,'push':True})
        self.assertEqual(response.status,200)
        for _ in range(100):
            if self.svc.history:break
            await asyncio.sleep(.01)
        self.assertEqual(self.svc.cfg['photo_mode'],'sequential')
        entry=self.svc.history[-1];self.assertEqual(entry['source']['editor'],params)
        self.assertEqual(self.svc.asset_path(entry['source']['original']).read_bytes(),file.read_bytes())
        self.assertEqual(self.svc.history_image(entry).read_bytes(),file.read_bytes())

    async def test_online_source_and_pixels_are_paired(self):
        file=self.root/'source.png';Image.new('RGB',(528,792),'white').save(file)
        editor={'version':1,'kind':'music','item':{'title':'原来的音乐'},'artwork':'','verses':['原词'],'anchor':0,'end':0,'theme':'red'}
        response=await self.client.post('/api/card/online',json={'image':'data:image/png;base64,'+base64.b64encode(file.read_bytes()).decode(),'editor':editor})
        self.assertEqual(response.status,200)
        await self.svc.send('online')
        self.assertEqual(self.svc.history[-1]['source']['editor'],editor)
        key=self.svc.edit_history(self.svc.history[-1])
        self.assertEqual(self.svc.library[key]['type'],'online')
        path,_=self.svc.build_card(key);self.assertEqual(path.read_bytes(),self.svc.history_image(self.svc.history[-1]).read_bytes())

    async def test_online_rename_preserves_latest_source(self):
        key=self.custom()
        self.svc.library[key].update(type='online',image='asset.png',editor={'query':'最新编辑'})
        self.svc.save_library({'action':'rename','id':key,'name':'在线卡新名'})
        self.assertEqual(self.svc.library[key]['editor'],{'query':'最新编辑'})
        self.assertEqual(self.svc.library[key]['name'],'在线卡新名')

    async def test_busy_and_validation_errors(self):
        self.svc._busy=True
        response=await self.client.post('/api/card/send',json={'kind':'custom'});self.assertEqual(response.status,409)
        response=await self.client.post('/api/card/random/now',json={});self.assertEqual(response.status,409)
        self.svc._busy=False
        response=await self.client.post('/api/card/config',json={'schedule':[{'time':'25:00','kind':'custom'}]});self.assertEqual(response.status,400)
        response=await self.client.post('/api/card/preview?kind=card:missing');self.assertEqual(response.status,405)
        response=await self.client.get('/api/card/preview?kind=card:missing');self.assertEqual(response.status,404)
        with self.assertRaises(ValueError):self.svc.rollback_layout(99)

    async def test_secrets_preserved_but_not_returned_or_snapshotted(self):
        self.svc.save_cfg({'ai':{'model':'new'},'poem_ai':{'api_key':'','model':'new'}})
        self.assertEqual(self.svc.cfg['ai']['api_key'],'test-secret-not-for-snapshot')
        self.assertEqual(self.svc.cfg['poem_ai']['api_key'],'another-test-secret')
        status=self.svc.status()
        self.assertNotIn('another-test-secret',json.dumps(status))
        self.assertNotIn('test-secret',json.dumps(self.svc.capture_source('custom')))

    async def test_all_builtin_dispatches_and_native_fonts(self):
        import card_render as R
        photo=self.root/'photo.png';Image.new('RGB',(800,600),'red').save(photo)
        self.svc._scan_photos=lambda:[str(photo)]
        self.svc.bing_wallpaper=lambda *a:photo
        self.svc.poem_note=lambda p:''
        self.svc.ai_image=lambda *a,**kw:photo
        self.svc.cfg['ai_last']={'path':str(photo)}
        self.svc.cards_dir.mkdir(exist_ok=True)
        Image.new('RGB',(528,792),'white').save(self.svc.cards_dir/'online.png')
        with patch.object(card.online_scene,'draw',return_value=Image.new('RGB',(528,792),'white')):
            for kind in card.TEMPLATES:
                with self.subTest(kind=kind):
                    image,label=self.svc.build_card(kind,consume=False)
                    with Image.open(image) as rendered:self.assertEqual(rendered.size,(528,792))
                    self.assertTrue(label)
        for scale in (.8,1,1.5):
            R.set_scale(scale)
            self.assertGreaterEqual(R.font('light',8).size,18)
            self.assertGreaterEqual(R.font_px('light',8).size,18)
        # Previously this small weather slot could loop forever after introducing the font floor.
        self.svc.weather_data=lambda:{'city':'深圳','text':'很长很长的天气描述'*8,'temp':30,'hi':34,'lo':25,'forecast':[],'hours':[]}
        self.svc.build_card('summary')

    async def test_library_owns_settings_and_history_preserves_effective_tuning(self):
        self.svc.cfg['todos']=['原来的待办'];self.svc.cfg['scale']=1.2
        key=self.custom()
        self.svc.cfg['todos']=['后来的全局待办']
        self.assertEqual(self.svc.library[key]['settings']['todos'],['原来的待办'])
        self.svc.cfg['tpl_scale']={key:1.2}
        await self.svc.send(key)
        source=self.svc.history[-1]['source']
        self.assertAlmostEqual(source['settings']['scale'],1.44)
        restored=self.svc.edit_history(self.svc.history[-1])
        self.assertAlmostEqual(self.svc.library[restored]['settings']['scale'],1.44)

    async def test_busy_favorite_cannot_change_pinned_photo(self):
        original=self.root/'original.png';Image.new('RGB',(528,792),'white').save(original)
        self.svc._photo_pin='existing-photo';self.svc._busy=True
        response=await self.client.post('/api/card/fav/push',json={'path':str(original)})
        self.assertEqual(response.status,409)
        self.assertEqual(self.svc._photo_pin,'existing-photo')

    async def test_single_card_layout_preview_does_not_apply(self):
        key=self.svc.save_library({'action':'import','pack':pack(),'kinds':['quote']})[0]
        old=copy.deepcopy(self.svc.library[key])
        response=await self.client.post('/api/card/layouts?action=preview&kind=quote&card='+key,data=json.dumps(pack()).encode())
        self.assertEqual(response.status,200)
        self.assertEqual(self.svc.library[key],old)

    async def test_poem_punctuation_and_stanzas(self):
        import poem_lines as P
        source=['床前明月光，疑是地上霜。举头望明月，低头思故乡。','', '长句，保留标点。']
        rows=P.paragraphs('静夜思',source)
        self.assertEqual(rows,['床前明月光，疑是地上霜。','举头望明月，低头思故乡。','','长句，保留标点。'])
        wrapped=P.wrap('一二三四五，六七八九十。',6,len)
        self.assertEqual(''.join(wrapped),'一二三四五，六七八九十。')
        self.assertTrue(all(len(x)<=6 for x in wrapped))
        verses=['床前明月光，疑是地上霜。举头望明月，低头思故乡。']*2
        self.assertEqual(P.paragraphs('测试二首',verses).count(''),1)

if __name__=='__main__':unittest.main()
