"""Stable local cards and immutable sent-card sources. No credentials in snapshots."""
import copy
import hashlib
import json
import os
import shutil
import tempfile
import time
import uuid
from pathlib import Path

import layout_pack as LP

SETTINGS = ('custom', 'todos', 'countdowns', 'weather', 'poem_note', 'poem_full',
            'scale', 'line_gap', 'fill', 'theme', 'auto_fit', 'photo_fields',
            'photo_overlay', 'image_tone', 'api_preferences')


def atomic_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
        try:
            json.dump(value, f, ensure_ascii=False, indent=2)
            f.close()
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


def read_json(path, fallback):
    try:
        return json.loads(Path(path).read_text('utf-8'))
    except (OSError, ValueError):
        return copy.deepcopy(fallback)


class CardLibrary:
    def init_library(self):
        self.library_path = self.data_dir / 'card_library.json'
        self.library = read_json(self.library_path, {})
        self.saved_path = self.data_dir / 'card_favorites.json'
        self.saved_cards = read_json(self.saved_path, [])
        self._library_lock = __import__('threading').RLock()

    def template_labels(self):
        from card import TEMPLATES
        return {**TEMPLATES, **{k: v['name'] for k, v in self.library.items()}}

    def interval_kinds(self, job):
        kinds = job.get('kinds')
        if not isinstance(kinds, list):
            kinds = [job.get('kind', 'photo')]
        # Retain missing IDs in saved plans; execution must fail explicitly.
        return list(dict.fromkeys(k for k in kinds if isinstance(k, str) and k))

    def save_library(self, body):
        action = body.get('action', 'save')
        if action not in ('save', 'import', 'delete', 'duplicate', 'rename'):
            raise ValueError('未知模板操作')
        with self._library_lock:
            updated = copy.deepcopy(self.library)
            if action == 'import':
                pack = LP.parse(json.dumps(body.get('pack'), ensure_ascii=False).encode())
                kinds = body.get('kinds')
                if not kinds or any(k not in pack['templates'] for k in kinds):
                    raise ValueError('请选择版式包中的模板')
                ids = []
                for kind in dict.fromkeys(kinds):
                    key = 'card:' + uuid.uuid4().hex
                    updated[key] = {'name': pack['name'] + ' × ' + pack['templates'][kind].get('name', kind),
                                    'type': 'layout', 'kind': kind, 'template': pack['templates'][kind],
                                    'pack_name': pack['name'], 'settings': {k: copy.deepcopy(self.cfg[k]) for k in SETTINGS if k in self.cfg}, 'versions': [],
                                    'origin': LP.github_url(body['origin']) if body.get('origin') else ''}
                    ids.append(key)
            else:
                key = body.get('id') or 'card:' + uuid.uuid4().hex
                import re
                if not re.fullmatch(r'card:[a-f0-9]{32}', key):
                    raise ValueError('模板 ID 无效')
                if body.get('id') and key not in updated:
                    raise ValueError('模板已不存在')
                if action in ('delete', 'duplicate') and key not in updated:
                    raise ValueError('模板已不存在')
                if action == 'delete':
                    if any(x.get('kind') == key for x in self.cfg.get('schedule', [])) or any(
                        key in self.interval_kinds(x) for x in self.cfg.get('intervals', [])
                    ) or key in self.random_config().get('kinds', []):
                        raise ValueError('此模板仍被计划或随机刷新引用，请先修改计划；也可隐藏模板')
                    del updated[key]
                elif action == 'rename':
                    if key not in updated:
                        raise ValueError('模板已不存在')
                    name = str(body.get('name') or '').strip()[:80]
                    if not name:
                        raise ValueError('请填写模板名称')
                    updated[key]['name'] = name
                elif action == 'duplicate':
                    item = copy.deepcopy(updated[key])
                    key = 'card:' + uuid.uuid4().hex
                    item['name'] += ' 副本'
                    item['versions'] = []
                    updated[key] = item
                else:
                    old = updated.get(key)
                    item = copy.deepcopy(body.get('item') or {})
                    if item.get('type') not in ('custom', 'layout', 'native', 'image', 'online'):
                        raise ValueError('无效的模板类型')
                    item['name'] = str(item.get('name') or '').strip()[:80]
                    if not item['name']:
                        raise ValueError('请填写模板名称')
                    item['settings'] = {**({k: copy.deepcopy(self.cfg[k]) for k in SETTINGS if k in self.cfg} if not old else old.get('settings', {})), **{k: v for k, v in (item.get('settings') or {}).items() if k in SETTINGS}}
                    if item['type'] == 'custom':
                        item['kind'] = 'custom'
                        cc = item['settings'].get('custom') or {}
                        if not isinstance(cc.get('blocks', []), list) or len(cc.get('blocks', [])) > 40:
                            raise ValueError('积木数量不能超过 40')
                    elif item['type'] == 'layout':
                        item['origin'] = LP.github_url(item['origin']) if item.get('origin') else ''
                        kind = item['kind']
                        pack = LP.parse(json.dumps({'schemaVersion': 1, 'name': item['name'],
                                                    'templates': {kind: item['template']}}, ensure_ascii=False).encode())
                        item['template'] = pack['templates'][kind]
                    elif item['type'] == 'native':
                        from card import TEMPLATES
                        if item.get('kind') not in TEMPLATES:
                            raise ValueError('原模板不存在')
                    elif not old or item.get('image') not in [old.get('image'), *[v['item'].get('image') for v in old.get('versions', [])]]:
                        raise ValueError('图片模板只能从历史创建')
                    versions = copy.deepcopy((old or {}).get('versions', []))
                    if old:
                        versions.append({'ts': int(time.time()), 'item': {k: v for k, v in old.items() if k != 'versions'}})
                    item['versions'] = versions[-24:]
                    updated[key] = item
                ids = [key]
            atomic_json(self.library_path, updated)
            self.library = updated
            return ids

    def save_rendered_card(self, source, key=None):
        """Save an editable image and its pixels together, retaining previous versions."""
        with self._library_lock:
            updated = copy.deepcopy(self.library)
            old = updated.get(key) if key else None
            if key and (not old or old.get('type') != source.get('type')):
                raise ValueError('图片模板已不存在或类型不匹配')
            key = key or 'card:' + uuid.uuid4().hex
            item = {**(old or {}), **copy.deepcopy(source)}
            versions = copy.deepcopy((old or {}).get('versions', []))
            previous = {k: v for k, v in (old or {}).items() if k != 'versions'}
            if old and previous != {k: v for k, v in item.items() if k != 'versions'}:
                versions.append({'ts': int(time.time()), 'item': previous})
            item['versions'] = versions[-24:]
            updated[key] = item
            atomic_json(self.library_path, updated)
            self.library = updated
            return key

    def retain_online_editor(self, editor):
        """Store one immutable original asset instead of repeating base64 in each version."""
        result=copy.deepcopy(editor)
        artwork=result.get('artwork') or ''
        if artwork.startswith('data:'):
            import base64
            from io import BytesIO
            from PIL import Image
            raw=base64.b64decode(artwork.split(',')[-1],validate=True)
            with Image.open(BytesIO(raw)) as image:
                if image.width*image.height>40_000_000:raise ValueError('图片分辨率过大')
                suffix={'JPEG':'.jpg','PNG':'.png','WEBP':'.webp'}.get(image.format,'.img')
                image.verify()
            with tempfile.TemporaryDirectory(dir=self.data_dir) as temporary:
                path=Path(temporary)/('original'+suffix);path.write_bytes(raw)
                asset=self.retain_asset(path)
            result['artwork']='/api/card/asset?name='+asset
            if (result.get('item') or {}).get('artwork','').startswith('data:'):
                result['item']['artwork']=result['artwork']
        return result

    def render_library(self, key, fresh=False, output=None):
        if key not in self.library:
            raise ValueError('模板已删除，计划仍指向原模板：' + key)
        item = self.library[key]
        target = output or self.cards_dir / (key.replace(':', '_') + '.png')
        if item['type'] in ('image', 'online'):
            shutil.copy2(self.asset_path(item['image']), target)
            return target, item['name']
        clone = copy.copy(self)
        clone.cfg = copy.deepcopy(self.cfg)
        clone.cfg.update(copy.deepcopy(item.get('settings') or {}))
        kind = item.get('kind', 'custom')
        clone.cfg['tpl_scale'] = {kind: (self.cfg.get('tpl_scale') or {}).get(key, 1)}
        clone.cfg['tpl_line'] = {kind: (self.cfg.get('tpl_line') or {}).get(key, 1)}
        clone.layout_state = {'active': {'templates': {kind: item['template']}}} if item.get('template') else {}
        for name, value in (item.get('data') or {}).items():
            if name in ('daily_quote', 'daily_poem', 'weather_data'):
                setattr(clone, name, lambda *a, _v=copy.deepcopy(value), **kw: _v)
        if item.get('original'):
            clone._custom_image_override = str(self.asset_path(item['original']))
        image, _ = clone.build_card(kind, consume=False, fresh=fresh, output=target)
        self._built_library_key = key
        snapshot = clone.capture_source(kind)
        self._built_library_source = {**copy.deepcopy(item), 'settings': snapshot['settings'],
                                      'data': {**snapshot.get('data', {}), **copy.deepcopy(item.get('data') or {})}}
        if snapshot.get('original'):
            self._built_library_source['original'] = snapshot['original']
        if Path(image) != target:
            shutil.copy2(image, target)
        return target, item['name']

    def prepare_send(self, kind):
        # Capture pixels and editable state in the same render transaction.
        from card import _RENDER_LOCK
        with _RENDER_LOCK:
            clone = copy.copy(self)
            for field in ('cfg', 'library', 'layout_state', '_quote_cache', '_poem_cache', '_wx_cache'):
                setattr(clone, field, copy.deepcopy(getattr(self, field)))
            image, label = clone.build_card(kind, True)
            self._sent_online_pin = clone._online_preview_pins.get(kind)
            source = clone.capture_source(kind)
            if kind == 'photo':
                self._photo_pin = getattr(clone, '_photo_pin', None)
            name = self.keep_history_image(image)
            return self.base / 'history' / name, label, source

    def retain_asset(self, path):
        path = Path(path)
        raw = path.read_bytes()
        folder = self.data_dir / 'card_assets'
        folder.mkdir(exist_ok=True)
        name = hashlib.sha256(raw).hexdigest() + path.suffix.lower()
        dest = folder / name
        if not dest.exists():
            with tempfile.NamedTemporaryFile(dir=folder, delete=False) as f:
                tmp = Path(f.name)
                try:
                    f.write(raw); f.close(); os.replace(tmp, dest)
                finally:
                    tmp.unlink(missing_ok=True)
        return name

    def asset_path(self, name):
        if not name or Path(name).name != name:
            raise ValueError('无效素材路径')
        p = self.data_dir / 'card_assets' / name
        if not p.is_file():
            raise ValueError('原始素材已不存在')
        return p

    def capture_source(self, kind):
        if kind in self.library:
            return {k: copy.deepcopy(v) for k, v in (self._built_library_source if getattr(self, '_built_library_key', None) == kind else self.library[kind]).items() if k != 'versions'}
        if kind.startswith('card:'):
            raise ValueError('模板已删除：' + kind)
        settings = {k: copy.deepcopy(self.cfg[k]) for k in SETTINGS if k in self.cfg}
        settings['scale'] = float(settings.get('scale', 1.1)) * float((self.cfg.get('tpl_scale') or {}).get(kind, 1))
        settings['line_gap'] = float(settings.get('line_gap', 1)) * float((self.cfg.get('tpl_line') or {}).get(kind, 1))
        source = {'name': self.template_labels().get(kind, kind), 'type': 'native', 'kind': kind, 'settings': settings}
        template = (self.layout_state.get('active') or {}).get('templates', {}).get(kind)
        if template:
            source.update(type='layout', template=copy.deepcopy(template))
        source['data'] = {name: copy.deepcopy(cache['data']) for name, cache in (
            ('daily_quote', self._quote_cache), ('daily_poem', self._poem_cache), ('weather_data', self._wx_cache)) if cache.get('data')}
        data = getattr(self, '_render_data', {})
        for field, name in (('quote', 'daily_quote'), ('poem', 'daily_poem'), ('weather', 'weather_data')):
            if field in data:
                source['data'][name] = copy.deepcopy(data[field])
        if 'note' in data:
            source['settings']['poem_note'] = data['note']
        if kind == 'custom' and any(b.get('type') == 'image' for b in settings.get('custom', {}).get('blocks', [])):
            original = getattr(self, '_custom_image_source', None)
            if original and Path(original).is_file():
                source['original'] = self.retain_asset(original)
        pin = getattr(self, '_photo_pin', None) if kind == 'photo' else None
        if pin and Path(pin).is_file():
            source.update(type='image', original=self.retain_asset(pin), editor={}, image='')
        if data.get('online_editor'):
            return {'name': source['name'], 'type': 'online', 'kind': kind, 'editor': self.retain_online_editor(data['online_editor']), 'settings': {}}
        if kind in ('bing', 'ai'):
            original = data.get('original_image') or (data.get('ai') or {}).get('image')
            if original and Path(original).is_file():
                source.update(type='image',original=self.retain_asset(original),editor={})
        if kind == 'online':
            saved = read_json(self.data_dir / 'online_source.json', None)
            if saved:
                return {'name': '在线场景', 'type': 'online', 'kind': kind, 'editor': saved, 'settings': {}}
        if kind in ('online', 'ai', 'bing') or kind.startswith('online_'):
            source['type'] = 'image'
        return source

    @staticmethod
    def history_identity(row):
        if row.get('id'):
            return str(row['id'])
        raw = json.dumps(row, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()
        return 'legacy:' + hashlib.sha256(raw).hexdigest()

    def history_item(self, identity, favorite=False):
        rows = self.saved_cards if favorite else self.history
        for i, h in enumerate(rows):
            if self.history_identity(h) == identity:
                return h
        raise ValueError('记录不存在，请刷新列表')

    def history_image(self, item):
        name = item.get('img') or f"{item.get('ts')}_{item.get('kind')}.png"
        if Path(name).name != name:
            raise ValueError('无效图片路径')
        path = self.base / 'history' / name
        if item.get('asset'):
            path = self.asset_path(item['asset'])
        if not path.is_file():
            raise ValueError('这条旧记录的原图已缺失，无法精确重推')
        return path

    def history_public(self, rows):
        result = []
        for i, row in enumerate(rows):
            item = {k: v for k, v in row.items() if k != 'source'}
            item['id'] = self.history_identity(row)
            item['editable'] = bool(row.get('source'))
            try:
                self.history_image(row)
                item['replayable'] = True
                item['editable'] = True
            except ValueError:
                item['replayable'] = False
            result.append(item)
        return result

    def keep_history_image(self, image):
        raw = Path(image).read_bytes()
        folder = self.base / 'history'; folder.mkdir(exist_ok=True)
        name = hashlib.sha256(raw).hexdigest()[:32] + '.png'
        target = folder / name
        if not target.exists():
            shutil.copy2(image, target)
        return name

    def save_sent_history(self, entry):
        entry.setdefault('id', uuid.uuid4().hex)
        self.history.append(entry)
        self.history = self.history[-max(10, min(2000, int(self.cfg.get('history_keep', 100)))):]
        atomic_json(self.hist_path, self.history)
        referenced = {h.get('img') or f"{h.get('ts')}_{h.get('kind')}.png" for h in self.history}
        # Queued replays and independent favourites retain their own immutable assets.
        folder = self.base / 'history'
        for p in folder.glob('*.png'):
            if p.name not in referenced:
                p.unlink(missing_ok=True)

    def favorite_history(self, item):
        image = self.retain_asset(self.history_image(item))
        source_id = self.history_identity(item)
        if any(x.get('source_history_id') == source_id for x in self.saved_cards):
            return
        saved = copy.deepcopy(item)
        saved.update(id=uuid.uuid4().hex, asset=image, saved_ts=int(time.time()), source_history_id=source_id)
        self.saved_cards.append(saved)
        atomic_json(self.saved_path, self.saved_cards)

    def edit_history(self, item):
        source = copy.deepcopy(item.get('source'))
        if not source:
            try:
                self.history_image(item)
            except ValueError:
                raise ValueError('旧记录未保存原始编辑数据，发送成品也已缺失')
            source={'name':self.template_labels().get(item.get('kind'),'历史图片'),'type':'image',
                    'kind':item.get('kind','photo'),'settings':{},'editor':{},'original_available':False}
        key = 'card:' + uuid.uuid4().hex
        source['name'] = (source.get('name') or '历史卡片') + ' · 编辑副本'
        if source.get('type') in ('image', 'online'):
            source['image'] = self.retain_asset(self.history_image(item))
        source['versions'] = []
        with self._library_lock:
            updated = {**self.library, key: source}
            atomic_json(self.library_path, updated)
            self.library = updated
        return key
