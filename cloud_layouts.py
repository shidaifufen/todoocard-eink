"""Read the public official scene catalogue; no credentials or automatic application."""
import re
import time
import urllib.request
from pathlib import Path
from urllib.parse import urljoin
import json
import layout_pack as LP

BASE = 'https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/scenes/'
_cache = {}

def parse_catalog(text):
    try:
        source = json.loads(text)
    except (TypeError, json.JSONDecodeError):
        source = None
    if isinstance(source, dict) and source.get('catalogVersion') == 1:
        result = []
        seen = set()
        for category in source.get('categories', []):
            if not isinstance(category, dict):
                continue
            for branch in category.get('branches', []):
                if not isinstance(branch, dict):
                    continue
                for version in branch.get('versions', []):
                    if not isinstance(version, dict):
                        continue
                    if str(version.get('url', '')).startswith('builtin://'):
                        continue
                    url = LP.github_url(version.get('url', ''))
                    if not url.startswith('https://raw.githubusercontent.com/shidaifufen/todoocard-eink/') or '/layouts/' not in url or url in seen:
                        continue
                    seen.add(url)
                    result.append({
                        'name': branch.get('title', branch.get('id', '看板')),
                        'title': branch.get('title', branch.get('id', '看板')),
                        'kind': branch.get('kind', ''),
                        'group': category.get('title', branch.get('group', '')),
                        'category': category.get('id', ''),
                        'categoryTitle': category.get('title', ''),
                        'description': branch.get('description', ''),
                        'branch': branch.get('id', ''),
                        'branchTitle': branch.get('title', ''),
                        'version': version.get('id', ''),
                        'versionName': version.get('name', version.get('id', '')),
                        'url': url,
                    })
        return result
    result = []
    seen = set()
    for line in text.splitlines():
        found = re.match(r'\s*\|\s*\[([^\]]+)\]\(([^)]+\.json)\)\s*\|\s*(.*?)\s*\|\s*$', line)
        if not found:
            continue
        name, path, description = found.groups()
        url = LP.github_url(urljoin(BASE, path))
        if not url.startswith(BASE.removesuffix('scenes/')) or '/layouts/boards/' in url or url in seen:
            continue
        seen.add(url)
        result.append(dict(name=name, url=url, description=description.replace('|', ' · ')))
    return result

def catalog(force=False):
    if _cache.get('at', 0) > time.monotonic() - 1200 and not force:
        return _cache['value']
    try:
        address = BASE.removesuffix('scenes/')+'catalog.json' + ('?refresh='+str(time.time_ns()) if force else '')
        request = urllib.request.Request(address, headers={'User-Agent':'TodooCard-Catalog','Cache-Control':'no-cache'})
        with urllib.request.build_opener(LP.GitHubRedirect()).open(request, timeout=6) as response:
            raw = response.read(256*1024+1)
        if len(raw)>256*1024:
            raise ValueError('云端目录过大')
        items = parse_catalog(raw.decode('utf-8-sig'))
        if not items:
            raise ValueError('云端目录没有可用版式')
        value = dict(ok=True, items=items, cached=False)
        _cache.update(at=time.monotonic(), value=value)
        return value
    except (OSError, ValueError) as error:
        items = (_cache.get('value') or {}).get('items')
        if not items:
            local = Path(__file__).parent/'web/online/catalog.json'
            items = parse_catalog(local.read_text('utf-8')) if local.exists() else []
        if not items:
            items = json.loads((Path(__file__).parent/'web/online/cloud-layouts.json').read_text('utf-8'))
        return dict(ok=True, items=items, cached=True, notice='显示本地目录，实时看板需联网。')
