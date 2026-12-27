export const presets = [
  ['安卓原版样式 · 跨端测试', 'android-original'],
  ['中国内地假日倒数', 'scenes/live-holidays'], ['香港假日倒数', 'scenes/live-holidays-hk'],
  ['晨间简报', 'daily-brief'], ['出门天气', 'weather-field'], ['天气色卡', 'weather-tiles'],
  ['专注清单', 'focus-list'], ['诗词日历', 'verse-almanac'],
  ['蓝色天气', 'weather-blue'], ['一句＋天气', 'quote-weather'], ['默认版式', 'default'],
];
const presetURL = 'https://github.com/shidaifufen/todoocard-eink/blob/main/layouts/';
const names = { summary: '每日总结', quote: '每日一句', todo: '今日待办', progress: '时间进度',
  calendar: '月历', weather: '天气看板', weather2: '色块天气', countdown: '倒计时', poem: '每日诗词', custom: '自定义卡片' };

export function mountLayouts(root, adapter) {
  root.innerHTML = [
    '<details open><summary>看板版式包</summary>',
    '<p data-layout-active class="hint"></p>',
    '<label>GitHub 链接<input data-layout-link type="url" placeholder="公开 GitHub JSON 文件链接"></label>',
    '<label>示例版式<select data-layout-preset><option value="">选一个版式预览</option></select></label>',
    '<fieldset class="layout-catalog"><legend>官方看板目录</legend>',
    '<label>卡片类型<select data-layout-category><option value="">正在读取官方目录…</option></select></label>',
    '<label>样式分支<select data-layout-branch disabled><option value="">先选择卡片类型</option></select></label>',
    '<label>版本<select data-layout-version disabled><option value="">先选择样式分支</option></select></label>',
    '</fieldset>',
    '<button type="button" data-layout-catalog-refresh>刷新官方看板目录</button>',
    '<p data-layout-catalog-status class="hint" role="status"></p>',
    '<label>已订阅的云端版式<select data-layout-origin><option value="">选择来源后检查更新</option></select></label>',
    '<div class="row"><button type="button" data-layout-refresh>获取云端最新版并预览</button></div>',
    '<div class="row" style="flex-wrap:wrap;gap:6px">',
    '<button type="button" data-layout-fetch>获取并预览</button>',
    '<button type="button" data-layout-file-button>导入 JSON 文件</button>',
    '<input data-layout-file type="file" accept=".json,application/json" hidden>',
    '</div>',
    '<div class="row" style="flex-wrap:wrap;gap:6px;margin-top:6px">',
    '<button type="button" data-layout-export>导出已应用版式</button>',
    '<button type="button" data-layout-undo>撤销</button>',
    '<button type="button" data-layout-reset>恢复内置</button>',
    '</div><p data-layout-status class="hint" role="status"></p>',
    '<div data-layout-preview hidden><h4 data-layout-name></h4>',
    '<div data-layout-selected></div>',
    '<label>预览卡片<select data-layout-kind></select></label>',
    '<div class="row"><button type="button" data-layout-before>查看当前</button><button type="button" data-layout-after>查看新版</button></div>',
    '<figure data-layout-image style="margin:10px auto;max-width:260px"></figure>',
    '<div data-layout-options></div>',
    '<div class="row"><button type="button" data-layout-add>添加为独立模板</button>',
    '<button type="button" data-layout-apply>替换所选内置版式</button>',
    '<button type="button" data-layout-cancel>取消预览</button></div></div></details>',
  ].join('');
  const $ = name => root.querySelector('[data-layout-' + name + ']');
  $('add').hidden = typeof adapter.add !== 'function';
  const link = $('link'), status = $('status'), preview = $('preview'), kind = $('kind'), image = $('image');
  const addOption = (select, title, value) => select.add(new Option(title, value));
  let current = {}, pending, original, busy = false, renderPreview;
  let stagedOrigin = '';
  let lastLink;
  try { lastLink = localStorage.getItem('todoocard-layout-link'); } catch {}
  link.value = lastLink || presetURL + 'daily-brief.json';
  for (const [title, file] of presets) addOption($('preset'), title, file);
  let catalogState = {categories: []};
  function fillCatalog() {
    const category=$('category'), branch=$('branch'), version=$('version');
    category.replaceChildren(new Option('选择卡片类型', ''));
    for (const item of catalogState.categories || []) addOption(category, item.title, item.id);
    branch.replaceChildren(new Option('先选择卡片类型', ''));
    version.replaceChildren(new Option('先选择样式分支', ''));
    branch.disabled=true;
    version.disabled=true;
  }
  function fillBranches() {
    const category=catalogState.categories?.find(item=>item.id===$('category').value);
    const branch=$('branch');
    const version=$('version');
    branch.replaceChildren(new Option(category ? '选择样式分支' : '先选择卡片类型', ''));
    for(const item of category?.branches || []) addOption(branch,item.title,item.id);
    version.replaceChildren(new Option('先选择样式分支',''));
    version.disabled=true;
    branch.disabled=!category;
  }
  function fillVersions() {
    const category=catalogState.categories?.find(item=>item.id===$('category').value);
    const branch=category?.branches.find(item=>item.id===$('branch').value);
    const version=$('version');
    version.replaceChildren(new Option(branch ? '选择版本' : '先选择样式分支',''));
    for(const item of branch?.versions || []) addOption(version,item.name,item.url);
    version.disabled=!branch;
  }
  async function refreshCatalog(force = false) {
    $('category').disabled = true;
    try {
      const state = await adapter.catalog(force);
      catalogState = state;
      if (!catalogState.categories && state.items) {
        const categories=new Map();
        for(const item of state.items) {
          const categoryId=item.category||item.group||'official';
          let category=categories.get(categoryId);
          if(!category)categories.set(categoryId,category={id:categoryId,title:item.categoryTitle||item.group||'官方看板',branches:[]});
          const branchId=item.branch||item.url;
          let branch=category.branches.find(value=>value.id===branchId);
          if(!branch)category.branches.push(branch={id:branchId,title:item.branchTitle||item.name,kind:item.kind,description:item.description,versions:[]});
          branch.versions.push({id:item.version||'current',name:item.versionName||'当前版本',url:item.url});
        }
        catalogState={categories:[...categories.values()]};
      }
      fillCatalog();
      for (const category of catalogState.categories) {
        const branch = category.branches.find(item => item.versions.some(v => v.url === link.value));
        if (!branch) continue;
        $('category').value = category.id;
        fillBranches();
        $('branch').value = branch.id;
        fillVersions();
        $('version').value = link.value;
        break;
      }
      const count=catalogState.categories.reduce((n,c)=>n+c.branches.length,0);
      $('catalog-status').textContent = state.notice || `已读取 ${count} 个样式分支，可固定版本后预览。`;
    } catch (error) {$('catalog-status').textContent = error.message;}
    finally {$('category').disabled = busy;}
  }
  $('catalog-refresh').onclick = () => refreshCatalog(true);
  $('category').onchange = () => fillBranches();
  $('branch').onchange = () => fillVersions();
  $('version').onchange = () => {if ($('version').value) {link.value = $('version').value;fetchLink();}};
  refreshCatalog();

  function buttons() {
    for (const element of root.querySelectorAll('button,input,select')) element.disabled = busy;
    $('branch').disabled = busy || !$('category').value;
    $('version').disabled = busy || !$('branch').value;
    $('undo').disabled = busy || !Object.hasOwn(current, 'previous');
    $('reset').disabled = busy || !current.active;
    $('export').disabled = busy || !current.active;
    $('apply').disabled = busy || !pending || !renderPreview;
    $('add').disabled = busy || !pending || !renderPreview;
    $('refresh').disabled = busy || !Object.keys(current.origins || {}).length;
    $('before').disabled = busy || !renderPreview;
    $('after').disabled = busy || !renderPreview;
  }

  function show(state) {
    current = state;
    const last = $('origin').value;
    $('origin').replaceChildren(new Option('选择来源后检查更新', ''));
    for (const [url, keys] of Object.entries(Object.entries(state.origins || {}).reduce((map, [key,url]) => {
      (map[url] ||= []).push(names[key] || key); return map;
    }, {}))) addOption($('origin'), keys.join('、') + ' · ' + url.split('/').pop(), url);
    if ([...$('origin').options].some(x => x.value === last)) $('origin').value = last;
    $('active').textContent = state.active ?
      (state.active.name || '导入的版式') + ' · ' + Object.keys(state.active.templates).map(k => names[k]).join('、') : '正在使用内置版式';
    buttons();
  }

  async function run(message, operation) {
    if (busy) return;
    busy = true;
    buttons();
    status.textContent = message;
    try {
      await operation();
    } catch (error) {
      status.textContent = error.message || String(error);
    } finally {
      busy = false;
      buttons();
    }
  }

  function clearPreview() {
    pending = null;
    stagedOrigin = '';
    original = null;
    edits = {};
    renderPreview = null;
    preview.hidden = true;
    image.replaceChildren();
    $('options').replaceChildren();
  }

  async function stage(pack) {
    clearPreview();
    pending = pack;
    original = structuredClone(pack);
    $('name').textContent = pack.name || '导入的版式';
    kind.replaceChildren();
    for (const [key, template] of Object.entries(pack.templates)) addOption(kind, template.name || names[key], key);
    $('selected').replaceChildren();
    for (const [key, template] of Object.entries(pack.templates)) {
      const label = document.createElement('label'); label.style.marginRight='12px';
      const cb = document.createElement('input'); cb.type='checkbox'; cb.value=key; cb.checked=true;
      label.append(cb, document.createTextNode(template.name || names[key] || key));
      $('selected').append(label);
    }
    const previews = {};
    for (const key of Object.keys(pack.templates)) previews[key] = await adapter.preview(pack, key);
    renderPreview = previews;
    showPreview();
    showOptions();
    preview.hidden = false;
    status.textContent = '预览已生成，确认后应用';
  }

  function showPreview() {
    const element = renderPreview[kind.value]();
    element.style.cssText = 'display:block;width:100%;height:auto;margin:auto;background:white';
    image.replaceChildren(element);
    buttons();
  }
  $('before').onclick = () => run('正在生成当前版式…', async () => {
    const template = current.active?.templates?.[kind.value] || {name:names[kind.value],nodes:[{type:'builtin',kind:kind.value,x:0,y:0,width:528,height:792}]};
    const pack = {schemaVersion:1, name:'当前版式', templates:{[kind.value]:template}};
    const element = (await adapter.preview(pack, kind.value))();
    element.style.cssText = 'display:block;width:100%;height:auto;margin:auto;background:white';
    image.replaceChildren(element); status.textContent = '当前已应用版式';
  });
  $('after').onclick = () => {showPreview();status.textContent='待应用新版；确认后才会更换';};

  function showOptions() {
    const key = kind.value;
    const base = original.templates[key];
    const box = $('options');
    box.replaceChildren();
    const titleIndex = base.nodes.findIndex(node => node.type === 'text' && node.bold && node.text && !node.text.includes('{{'));
    const nodeStyleKeys = ['fill', 'color', 'border'];
    const hasBlue = base.nodes.some(node => nodeStyleKeys.some(field => node[field] === 'blue'));
    const hasList = base.nodes.some(node => node.type === 'list');
    const groups = [
      ['小时趋势', node => node.type === 'weatherHours'],
      ['三天预报', node => node.type === 'forecastBars'],
      ['底部引文', node => node.type === 'text' && /\{\{quote(?:By)?\}\}/.test(node.text || '')],
      ['诗词赏析', node => node.type === 'text' && (node.showIf === 'poemNote' || (node.text || '').includes('{{poemNote}}'))],
    ].filter(([, match]) => base.nodes.some(match));
    if (titleIndex < 0 && !hasBlue && !hasList && !groups.length) return;

    const form = document.createElement('div');
    box.append(form);
    const add = (labelText, type) => {
      const label = document.createElement('label');
      label.style.display = 'block';
      label.textContent = labelText;
      const input = document.createElement(type === 'select' ? 'select' : 'input');
      if (type !== 'select') input.type = type;
      label.append(input); form.append(label);
      return input;
    };
    const config = edits[key] || {};
    const title = titleIndex < 0 ? null : add('卡面标题', 'text');
    if (title) { title.maxLength = 48; title.value = config.title ?? base.nodes[titleIndex].text; }
    const accent = hasBlue ? add('强调色', 'select') : null;
    if (accent) {
      for (const [label, value] of [['蓝色', 'blue'], ['红色', 'red'], ['黑色', 'black']]) addOption(accent, label, value);
      accent.value = config.accent || 'blue';
    }
    const numbering = hasList ? add('列表编号 ', 'checkbox') : null;
    if (numbering) numbering.checked = config.numbering ?? base.nodes.some(node => node.type === 'list' && node.numbered);
    const toggles = groups.map(([label]) => {
      const input = add(label + ' ', 'checkbox');
      input.checked = config.shown?.[label] ?? true;
      return [label, input];
    });
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = '更新预览';
    form.append(button);
    button.onclick = () => run('正在生成预览…', async () => {
      const shown = Object.fromEntries(toggles.map(([label, input]) => [label, input.checked]));
      const nodes = base.nodes.flatMap((node, i) => {
        if (groups.some(([label, match]) => !shown[label] && match(node))) return [];
        const changed = { ...node };
        if (i === titleIndex && title?.value.trim()) changed.text = title.value.trim();
        if (accent) for (const field of nodeStyleKeys) if (node[field] === 'blue') changed[field] = accent.value;
        if (numbering && node.type === 'list') changed.numbered = numbering.checked;
        return [changed];
      });
      const candidate = { ...pending, templates: { ...pending.templates, [key]: { ...base, nodes } } };
      const next = await adapter.preview(await adapter.parse(JSON.stringify(candidate)), key);
      pending = candidate;
      edits[key] = { title: title?.value, accent: accent?.value, shown, numbering: numbering?.checked };
      renderPreview[key] = next;
      showPreview();
      status.textContent = '预览已更新，确认后应用';
    });
  }

  let edits = {};

  function fetchLink(onlyKinds) {
    return run('正在获取并预览版式…', async () => {
      clearPreview();
      const requested = link.value.trim();
      let pack = await adapter.fetch(requested);
      if (Array.isArray(onlyKinds)) {
        const templates = Object.fromEntries(onlyKinds.filter(key => pack.templates[key]).map(key => [key,pack.templates[key]]));
        if (!Object.keys(templates).length) throw Error('来源文件不含已订阅的卡片，请重新选择来源');
        pack = {...pack,templates};
      }
      await stage(pack);
      stagedOrigin = requested;
      try { localStorage.setItem('todoocard-layout-link', requested); } catch {}
    });
  }
  $('preset').onchange = () => {
    const file = $('preset').value;
    if (file) { link.value = presetURL + file + '.json'; fetchLink(); }
  };
  $('fetch').onclick = fetchLink;
  $('refresh').onclick = () => {
    const origin = $('origin').value || [...$('origin').options].find(x => x.value)?.value;
    if (origin) {link.value = origin;fetchLink(Object.keys(current.origins).filter(key=>current.origins[key]===origin));}
  };
  root.addEventListener('layout-fetch', event => {
    const subscribed = $('origin').value || [...$('origin').options].find(x => x.value)?.value;
    if (event.detail?.url || subscribed) link.value = event.detail?.url || subscribed;
    const origin = event.detail?.url || subscribed;
    const keys = Object.keys(current.origins || {}).filter(key=>current.origins[key]===origin);
    fetchLink(keys.length ? keys : undefined);
  });
  $('file-button').onclick = () => $('file').click();
  $('file').onchange = () => run('正在读取并预览版式…', async () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (!file) return;
    clearPreview();
    if (file.size > 256 * 1024) throw new Error('版式包不能超过 256 KB');
    await stage(await adapter.parse(await file.text()));
  });
  kind.onchange = () => { showPreview(); showOptions(); };
  $('cancel').onclick = () => { clearPreview(); buttons(); status.textContent = ''; };
  function selectedPack() {
    const keys = [...$('selected').querySelectorAll('input:checked')].map(x=>x.value);
    if (!keys.length) throw Error('请至少选择一个模板');
    return {...pending, templates:Object.fromEntries(keys.map(k=>[k,pending.templates[k]]))};
  }
  $('add').onclick = () => run('正在添加独立模板…', async () => {
    const pack = selectedPack();
    const ids = await adapter.add(pack, Object.keys(pack.templates), stagedOrigin);
    clearPreview();
    status.textContent = `已添加 ${ids.length} 个独立模板，可在模板管理排序、编辑或加入计划`;
  });
  for (const action of ['apply' , 'undo', 'reset']) {
    $(action).onclick = () => run('正在保存版式…', async () => {
      const selected = action === 'apply' ? kind.value : undefined;
      const state = await adapter.update(action, action === 'apply' ? selectedPack() : pending, action === 'apply' ? stagedOrigin : '');
      show(state);
      clearPreview();
      await adapter.changed(selected);
      status.textContent = action === 'reset' ? '已恢复内置版式' : action === 'undo' ? '已恢复上一版' : '已应用到预览、手动推送和定时任务';
    });
  }
  $('export').onclick = () => {
    const data = new Blob([JSON.stringify(current.active, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(data);
    Object.assign(document.createElement('a'), { href: url, download: 'todocard-layouts.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return run('正在读取当前版式…', async () => { show(await adapter.read()); status.textContent = ''; });
}
