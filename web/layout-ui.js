export const presets = [
  ['安卓原版样式 · 跨端测试', 'android-original'],
  ['中国内地假日倒数', 'scenes/live-holidays'], ['香港假日倒数', 'scenes/live-holidays-hk'],
  ['晨间简报', 'daily-brief'], ['出门天气', 'weather-field'], ['天气色卡', 'weather-tiles'],
  ['专注清单', 'focus-list'], ['诗词日历', 'verse-almanac'],
  ['蓝色天气', 'weather-blue'], ['一句＋天气', 'quote-weather'], ['默认版式', 'default'],
];

const presetURL = 'https://github.com/shidaifufen/todoocard-eink/blob/main/layouts/';
const catalogURL = 'https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/catalog.json';
const sourceAliases = new Map([
  ['https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/weather-tiles.json', 'https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/scenes/online-weather-tiles.json'],
  ['https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/weather-field.json', 'https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/scenes/online-weather-field.json'],
  ['https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/daily-brief.json', 'https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/scenes/online-daily-brief.json'],
]);
const names = { summary: '每日总结', quote: '每日一句', todo: '今日待办', progress: '时间进度',
  calendar: '月历', weather: '天气看板', weather2: '色块天气', countdown: '倒计时', poem: '每日诗词', custom: '自定义卡片' };
const builtinKinds = Object.keys(names);

function installStyles() {
  if (document.getElementById('layout-compare-styles')) return;
  const style = document.createElement('style');
  style.id = 'layout-compare-styles';
  style.textContent = `
    #layoutSettings .layout-catalog{display:block;min-width:0;margin:0;padding:0;border:0}
    #layoutSettings .layout-catalog>legend{padding:0;font-size:14px;font-weight:650;color:var(--text,var(--fg,#e9eaee))}
    #layoutSettings .layout-catalog label{display:grid;gap:6px;margin:10px 0;color:var(--sub);font-size:12px}
    #layoutSettings .layout-catalog select{width:100%;min-width:0;margin:0}
    #layoutSettings .layout-directory{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:11px;background:var(--panel2,var(--card,#1c1e24))}
    #layoutSettings .layout-directory>div{min-width:0}
    #layoutSettings .layout-directory strong,#layoutSettings .layout-directory a{display:block}
    #layoutSettings .layout-directory strong{font-size:12px;color:var(--text,var(--fg,#e9eaee))}
    #layoutSettings .layout-directory a{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--sub);font:11px/1.5 ui-monospace,Menlo,monospace}
    #layoutSettings .layout-branch-picker{margin:14px 0 10px}
    #layoutSettings .layout-branch-strip{display:flex;flex-wrap:wrap;gap:8px;padding:7px 1px 3px}
    #layoutSettings .layout-branch-chip{flex:0 1 auto;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #layoutSettings .layout-branch-chip.active{border-color:var(--accent);background:var(--accent);color:#fff}
    #layoutSettings .layout-local-state{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:12px 0;padding:10px 13px;border-left:3px solid var(--ok,#38c98a);border-radius:8px;background:var(--panel2,var(--card,#1c1e24))}
    #layoutSettings .layout-local-state strong{font-size:13px;color:var(--text,var(--fg,#e9eaee))}
    #layoutSettings .layout-local-state small{color:var(--sub);font-size:11px;overflow-wrap:anywhere}
    #layoutSettings .layout-version-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(190px,100%),1fr));gap:12px;margin-top:8px}
    #layoutSettings .layout-version-card{display:flex;flex-direction:column;min-width:0;width:100%;padding:8px;text-align:left;white-space:normal;border:1px solid var(--line);border-radius:12px;background:var(--panel,var(--card,#171a21));color:var(--text,var(--fg,#e9eaee))}
    #layoutSettings .layout-version-card[aria-pressed=true]{border:2px solid var(--accent);padding:7px;box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 12%,transparent)}
    #layoutSettings .layout-version-card[data-local-current=true]{border-color:var(--ok,#38c98a)}
    #layoutSettings .layout-version-card[aria-pressed=true][data-local-current=true]{border-color:var(--accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--ok,#38c98a) 35%,transparent)}
    #layoutSettings .layout-version-art{display:flex;justify-content:center;align-items:center;overflow:hidden;width:100%;aspect-ratio:2/3;border:1px solid var(--line);border-radius:8px;background:#fff}
    #layoutSettings .layout-version-art img{display:block;width:100%;height:100%;object-fit:contain;background:#fff}
    #layoutSettings .layout-version-loading{padding:18px 8px;color:var(--sub);font-size:12px;text-align:center}
    #layoutSettings .layout-version-meta{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:5px 8px;min-width:0;padding:8px 2px 2px}
    #layoutSettings .layout-version-meta strong{min-width:0;overflow-wrap:anywhere;font-size:12px;line-height:1.45}
    #layoutSettings .layout-version-meta small{grid-column:1 / -1;color:var(--sub);font-size:11px;line-height:1.45}
    #layoutSettings .layout-version-badge{padding:3px 7px;border:1px solid var(--line);border-radius:999px;color:var(--sub);font-size:10px;line-height:1.4;white-space:nowrap}
    #layoutSettings .layout-version-card[data-local-current=true] .layout-version-badge{border-color:color-mix(in srgb,var(--ok,#38c98a) 60%,var(--line));color:var(--ok,#38c98a)}
    #layoutSettings .layout-version-card.layout-local-only{cursor:default}
    #layoutSettings .layout-candidate-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
    #layoutSettings .layout-status{min-height:1.5em;margin:7px 0 0;color:var(--sub);font-size:12px}
    #layoutSettings .layout-advanced{margin:16px 0 0;border-top:1px solid var(--line);padding-top:10px}
    #layoutSettings .layout-advanced>summary{cursor:pointer;color:var(--sub);font-size:12px}
    #layoutSettings [data-layout-options] label{display:block;margin:10px 0;color:var(--sub);font-size:12px}
    #layoutSettings [data-layout-options] label input,#layoutSettings [data-layout-options] label select{margin-left:6px}
    #layoutSettings [data-layout-selected]{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
    #layoutSettings [data-layout-selected][hidden]{display:none}
    #layoutSettings [data-layout-selected]>label{display:flex;align-items:center;gap:7px;padding:7px 10px;border:1px solid var(--line);border-radius:9px;background:var(--panel2,var(--card,#1c1e24))}
    #layoutSettings .layout-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
    #layoutSettings .layout-actions>button{flex:0 1 auto}
    @media(max-width:520px){
      #layoutSettings .layout-version-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
      #layoutSettings .layout-version-card{padding:6px}
      #layoutSettings .layout-version-card[aria-pressed=true]{padding:5px}
      #layoutSettings .layout-version-badge{white-space:normal;text-align:center}
      #layoutSettings .layout-directory a{max-width:65vw}
    }
  `;
  document.head.append(style);
}

export function mountLayouts(root, adapter) {
  installStyles();
  root.innerHTML = [
    '<fieldset class="layout-catalog"><legend>版式目录与版本对比</legend>',
    '<div class="layout-directory"><div><strong>完整样式目录 · 含内置版、分支与版本</strong><a data-layout-catalog-url target="_blank" rel="noopener"></a></div><button type="button" data-layout-catalog-refresh>刷新目录</button></div>',
    '<label>卡片类型<select data-layout-category><option value="">正在读取完整目录…</option></select></label>',
    '<div class="layout-branch-picker"><span class="hint">样式分支</span><div class="layout-branch-strip" data-layout-branch-list role="group" aria-label="样式分支"></div></div>',
    '<div class="layout-local-state"><strong data-layout-local-label>本地在用</strong><small data-layout-local-origin></small></div>',
    '<div class="layout-version-picker"><span class="hint">此分支的全部版本 · 点卡片预览</span><div class="layout-version-grid" data-layout-version-grid aria-label="此分支全部版本"></div></div>',
    '<div data-layout-selected hidden></div><div data-layout-options></div>',
    '<div class="layout-candidate-actions"><button type="button" data-layout-add>添加为独立模板</button><button type="button" data-layout-apply class="primary">应用所选版本</button></div>',
    '<p data-layout-catalog-status class="layout-status" role="status"></p></fieldset>',
    '<details class="layout-advanced"><summary>导入与版式管理</summary>',
    '<p data-layout-active class="hint"></p>',
    '<label>GitHub JSON 链接<input data-layout-link type="url" placeholder="公开版式 JSON 文件链接"></label>',
    '<label>示例版式<select data-layout-preset><option value="">选择一个示例</option></select></label>',
    '<div class="layout-actions"><button type="button" data-layout-refresh>重新获取本地订阅</button><button type="button" data-layout-check>检查订阅更新</button><button type="button" data-layout-fetch>预览链接</button><button type="button" data-layout-file-button>导入 JSON</button><input data-layout-file type="file" accept=".json,application/json" hidden></div>',
    '<div class="layout-actions"><button type="button" data-layout-export>导出版式</button><button type="button" data-layout-undo>撤销</button><button type="button" data-layout-reset>恢复内置</button></div>',
    '<div data-layout-history></div><p data-layout-status class="layout-status" role="status"></p></details>',
  ].join('');

  const historyElement = document.getElementById('layoutHistory');
  if (historyElement) root.querySelector('[data-layout-history]').append(historyElement);
  const $ = name => root.querySelector('[data-layout-' + name + ']');
  const link = $('link'), status = $('status');
  const addOption = (select, title, value) => select.add(new Option(title, value));
  $('catalog-url').href = catalogURL;
  $('catalog-url').textContent = catalogURL;
  $('add').hidden = typeof adapter.add !== 'function';

  let current = {};
  let pending = null;
  let original = null;
  let renderPreview = null;
  let stagedOrigin = '';
  let selectedBranch = null;
  let selectedVersion = null;
  let candidateKind = '';
  let busy = false;
  let galleryRevision = 0;
  let edits = {};
  let catalogState = { categories: [] };
  const packCache = new Map();
  const currentKind = () => adapter.currentKind?.() || Object.keys(current.active?.templates || {})[0] || 'summary';
  const branchEntries = () => catalogState.categories.flatMap(category => category.branches.map(branch => ({ category, branch })));
  const canonicalSource = url => sourceAliases.get(url) || url;
  const sameSource = (left, right) => !!left && !!right && canonicalSource(left) === canonicalSource(right);
  const branchForURL = url => branchEntries().find(({ branch }) => branch.versions.some(version => sameSource(version.url, url)));
  const versionForURL = url => branchEntries().flatMap(({ category, branch }) => branch.versions.map(version => ({ category, branch, version }))).find(item => sameSource(item.version.url, url));
  const selectedKind = () => pending ? candidateKind : selectedBranch?.branch.kind || currentKind();

  let lastLink;
  try { lastLink = localStorage.getItem('todoocard-layout-link'); } catch {}
  link.value = lastLink || presetURL + 'daily-brief.json';
  for (const [title, file] of presets) addOption($('preset'), title, file);

  function builtinTemplate(kind) {
    return { name: names[kind] || kind, nodes: [{ type: 'builtin', kind, x: 0, y: 0, width: 528, height: 792 }] };
  }

  function localTemplate(kind) {
    return current.active?.templates?.[kind] || builtinTemplate(kind);
  }

  function appendBuiltins(state) {
    const categories = [...(state.categories || [])];
    for (const kind of builtinKinds) {
      let category = categories.find(item => item.branches.some(branch => branch.kind === kind));
      if (!category) {
        category = { id: kind, title: names[kind], branches: [] };
        categories.push(category);
      }
      const id = 'builtin-' + kind;
      if (category.branches.some(branch => branch.id === id)) continue;
      category.branches.push({
        id,
        title: names[kind] + ' · 内置版',
        kind,
        description: '本机客户端内置布局',
        versions: [{ id: 'builtin', name: '本机内置版', url: 'builtin://' + kind }],
      });
    }
    return { ...state, categories };
  }

  function normalizeCatalog(state) {
    if (Array.isArray(state.categories)) return appendBuiltins(state);
    const categories = new Map();
    for (const item of state.items || []) {
      const categoryId = item.category || item.group || 'official';
      let category = categories.get(categoryId);
      if (!category) categories.set(categoryId, category = { id: categoryId, title: item.categoryTitle || item.group || '官方看板', branches: [] });
      const branchId = item.branch || item.url;
      let branch = category.branches.find(entry => entry.id === branchId);
      if (!branch) category.branches.push(branch = { id: branchId, title: item.branchTitle || item.name, kind: item.kind, description: item.description, versions: [] });
      branch.versions.push({ id: item.version || 'current', name: item.versionName || '当前版本', url: item.url });
    }
    return appendBuiltins({ ...state, categories: [...categories.values()] });
  }

  function localOrigin(kind) {
    return current.origins?.[kind] || '';
  }

  function isLocalVersion(branch, version) {
    const origin = localOrigin(branch.kind);
    if (origin && sameSource(version.url, origin)) return true;
    return version.url === 'builtin://' + branch.kind && !origin && !current.active?.templates?.[branch.kind];
  }

  function localLabel(kind) {
    const origin = localOrigin(kind);
    const match = versionForURL(origin);
    const title = match ? `${match.branch.title} · ${match.version.name}`
      : origin ? '本地版式 · 自定义订阅'
        : current.active?.templates?.[kind] ? '本地版式 · 未订阅' : '本机内置版';
    $('local-label').textContent = `本地在用 · ${title}`;
    $('local-origin').textContent = origin || '当前卡片没有单独的云端订阅链接';
  }

  function selectedBranchFor(kind) {
    const origin = localOrigin(kind);
    const fromOrigin = branchForURL(origin);
    if (fromOrigin?.branch.kind === kind) return fromOrigin;
    const category = catalogState.categories.find(item => item.branches.some(branch => branch.id === 'builtin-' + kind));
    const branch = category?.branches.find(item => item.id === 'builtin-' + kind);
    return category && branch ? { category, branch } : null;
  }

  function renderBranchChips(preferredId = '') {
    const category = catalogState.categories.find(item => item.id === $('category').value);
    const strip = $('branch-list');
    strip.replaceChildren();
    if (!category) {
      selectedBranch = null;
      $('version-grid').replaceChildren();
      return;
    }
    const preferred = category.branches.find(branch => branch.id === preferredId)
      || category.branches.find(branch => branch.kind === currentKind() && localOrigin(branch.kind))
      || category.branches.find(branch => branch.id === 'builtin-' + currentKind())
      || category.branches[0];
    selectedBranch = preferred ? { category, branch: preferred } : null;
    for (const branch of category.branches) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'layout-branch-chip';
      button.textContent = branch.title;
      button.setAttribute('aria-pressed', String(branch === preferred));
      if (branch === preferred) button.classList.add('active');
      button.disabled = busy;
      button.onclick = () => {
        clearCandidate();
        selectedBranch = { category, branch };
        for (const item of strip.querySelectorAll('.layout-branch-chip')) {
          const selected = item === button;
          item.classList.toggle('active', selected);
          item.setAttribute('aria-pressed', String(selected));
        }
        renderVersionCards(branch);
        $('catalog-status').textContent = `已选择${branch.title}。下方展示此分支全部版本，当前实用版本会标注“本地在用”。`;
      };
      strip.append(button);
    }
    if (preferred) {
      localLabel(preferred.kind);
      renderVersionCards(preferred);
    }
  }

  function fillCategories() {
    const select = $('category');
    select.replaceChildren(new Option('选择卡片类型', ''));
    for (const category of catalogState.categories) addOption(select, category.title, category.id);
    const preferred = selectedBranchFor(currentKind());
    const category = preferred?.category
      || catalogState.categories.find(item => item.branches.some(branch => branch.id === 'builtin-' + currentKind()))
      || catalogState.categories[0];
    if (category) {
      select.value = category.id;
      renderBranchChips(preferred?.branch.id || '');
    }
  }

  async function cachedPack(branch, version) {
    if (version.url.startsWith('builtin://')) {
      return { schemaVersion: 1, name: branch.title, templates: { [branch.kind]: builtinTemplate(branch.kind) } };
    }
    let pack = packCache.get(version.url);
    if (!pack) {
      pack = await adapter.fetch(version.url);
      packCache.set(version.url, pack);
    }
    return pack;
  }

  async function appendPreview(art, branch, version, localInUse, revision) {
    try {
      let pack;
      let render;
      if (pending && selectedVersion?.url === version.url && candidateKind === branch.kind && renderPreview?.[branch.kind]) {
        pack = pending;
        render = renderPreview[branch.kind];
      } else {
        pack = localInUse ? { schemaVersion: 1, name: '本地在用', templates: { [branch.kind]: localTemplate(branch.kind) } }
          : await cachedPack(branch, version);
        if (!pack.templates?.[branch.kind]) throw new Error('此版式中没有对应卡片');
        render = await adapter.preview(pack, branch.kind);
      }
      if (revision !== galleryRevision) return;
      const image = render();
      image.alt = `${branch.title} · ${version.name}`;
      art.replaceChildren(image);
    } catch (error) {
      if (revision !== galleryRevision) return;
      const fallback = document.createElement('div');
      fallback.className = 'layout-version-loading';
      fallback.textContent = error.message || '暂不可预览';
      art.replaceChildren(fallback);
    }
  }

  async function renderVersionCards(branch) {
    const revision = ++galleryRevision;
    const grid = $('version-grid');
    grid.replaceChildren();
    if (!branch) return;

    const versions = branch.versions || [];
    const knownLocal = versions.some(version => isLocalVersion(branch, version));
    const jobs = [];
    if (!knownLocal) {
      const card = document.createElement('article');
      card.className = 'layout-version-card layout-local-only';
      card.dataset.localCurrent = 'true';
      const art = document.createElement('div');
      art.className = 'layout-version-art';
      art.append(Object.assign(document.createElement('div'), { className: 'layout-version-loading', textContent: '正在绘制本地卡面' }));
      const meta = document.createElement('div');
      meta.className = 'layout-version-meta';
      const title = document.createElement('strong');
      title.textContent = '本地在用 · 当前本地版';
      const badge = document.createElement('span');
      badge.className = 'layout-version-badge';
      badge.textContent = '本地在用';
      const detail = document.createElement('small');
      detail.textContent = localOrigin(branch.kind) || '本地导入或已微调';
      meta.append(title, badge, detail);
      card.append(art, meta);
      grid.append(card);
      jobs.push((async () => {
        try {
          const pack = { schemaVersion: 1, name: '本地在用', templates: { [branch.kind]: localTemplate(branch.kind) } };
          const render = await adapter.preview(pack, branch.kind);
          if (revision !== galleryRevision) return;
          const image = render();
          image.alt = '本地在用的版式';
          art.replaceChildren(image);
        } catch (error) {
          if (revision === galleryRevision) art.textContent = error.message || '本地卡面预览失败';
        }
      })());
    }

    for (const version of versions) {
      const localInUse = isLocalVersion(branch, version);
      const candidateSelected = pending && selectedVersion?.url === version.url && candidateKind === branch.kind;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'layout-version-card';
      card.dataset.url = version.url;
      card.dataset.localCurrent = String(localInUse);
      card.setAttribute('aria-pressed', String(!!candidateSelected));
      card.disabled = busy;
      const art = document.createElement('div');
      art.className = 'layout-version-art';
      art.append(Object.assign(document.createElement('div'), { className: 'layout-version-loading', textContent: '正在绘制卡面' }));
      const meta = document.createElement('div');
      meta.className = 'layout-version-meta';
      const title = document.createElement('strong');
      title.textContent = version.name;
      const badge = document.createElement('span');
      badge.className = 'layout-version-badge';
      badge.textContent = localInUse ? '本地在用' : '可选版本';
      const detail = document.createElement('small');
      detail.textContent = branch.description || branch.title;
      meta.append(title, badge, detail);
      card.append(art, meta);
      card.onclick = () => loadCatalogVersion(branch, version);
      grid.append(card);
      jobs.push(appendPreview(art, branch, version, localInUse, revision));
    }

    const hasCandidateCard = versions.some(version => sameSource(version.url, stagedOrigin) && candidateKind === branch.kind);
    if (pending && candidateKind === branch.kind && !hasCandidateCard) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'layout-version-card';
      card.setAttribute('aria-pressed', 'true');
      const art = document.createElement('div');
      art.className = 'layout-version-art';
      const meta = document.createElement('div');
      meta.className = 'layout-version-meta';
      const title = document.createElement('strong');
      title.textContent = pending.name || names[branch.kind] || branch.kind;
      const badge = document.createElement('span');
      badge.className = 'layout-version-badge';
      badge.textContent = '待应用';
      const detail = document.createElement('small');
      detail.textContent = stagedOrigin || '本地文件导入';
      meta.append(title, badge, detail);
      card.append(art, meta);
      grid.prepend(card);
      const render = renderPreview?.[branch.kind];
      if (render) {
        const image = render();
        image.alt = '待应用候选版式';
        art.append(image);
      }
    }
    await Promise.all(jobs);
  }

  function buttons() {
    for (const element of root.querySelectorAll('button,input,select')) element.disabled = busy;
    $('catalog-refresh').disabled = busy;
    $('apply').disabled = busy || !pending;
    $('add').disabled = busy || !pending || typeof adapter.add !== 'function';
    $('undo').disabled = busy || !Object.hasOwn(current, 'previous');
    $('reset').disabled = busy || !current.active;
    $('export').disabled = busy || !current.active;
    $('refresh').disabled = busy || !localOrigin(selectedKind());
  }

  async function run(message, operation) {
    if (busy) return;
    busy = true;
    buttons();
    status.textContent = message;
    try {
      await operation();
    } catch (error) {
      console.error('看板预览操作失败', error);
      status.textContent = error.message || String(error);
    } finally {
      busy = false;
      buttons();
      for (const button of $('branch-list').querySelectorAll('button')) button.disabled = false;
      for (const button of $('version-grid').querySelectorAll('button')) button.disabled = false;
      if (selectedBranch) localLabel(selectedBranch.branch.kind);
    }
  }

  function clearCandidate() {
    pending = null;
    original = null;
    renderPreview = null;
    stagedOrigin = '';
    selectedVersion = null;
    candidateKind = '';
    edits = {};
    $('options').replaceChildren();
    $('selected').replaceChildren();
    $('selected').hidden = true;
    buttons();
  }

  async function stage(pack, origin = '', preferredKind = '') {
    pending = pack;
    original = structuredClone(pack);
    stagedOrigin = origin;
    edits = {};
    const kinds = Object.keys(pack.templates);
    candidateKind = kinds.includes(preferredKind) ? preferredKind : kinds[0];
    selectedVersion = versionForURL(origin)?.version || null;
    $('selected').replaceChildren();
    $('selected').hidden = kinds.length < 2;
    for (const [key, template] of Object.entries(pack.templates)) {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = key;
      checkbox.checked = true;
      label.append(checkbox, document.createTextNode(template.name || names[key] || key));
      $('selected').append(label);
    }
    const previews = {};
    for (const key of kinds) previews[key] = await adapter.preview(pack, key);
    renderPreview = previews;
    const match = branchForURL(origin);
    if (match) {
      $('category').value = match.category.id;
      renderBranchChips(match.branch.id);
    }
    if (selectedBranch) await renderVersionCards(selectedBranch.branch);
    showOptions();
    buttons();
    status.textContent = selectedVersion
      ? `已载入${selectedVersion.name}。卡面已在下方对应版本中选中，可直接比较并应用。`
      : '候选版式已载入下方卡片，可检查后应用到本地';
  }

  async function loadCatalogVersion(branch, version) {
    if (busy) return;
    selectedBranch = { category: catalogState.categories.find(item => item.branches.includes(branch)), branch };
    await run(`正在读取${version.name}…`, async () => {
      const pack = await cachedPack(branch, version);
      if (!pack.templates?.[branch.kind]) throw new Error(`此版本没有${names[branch.kind] || branch.kind}模板`);
      await stage(pack, version.url, branch.kind);
    });
  }

  async function refreshCatalog(force = false) {
    $('category').disabled = true;
    try {
      catalogState = normalizeCatalog(await adapter.catalog(force));
      fillCategories();
      const count = catalogState.categories.reduce((total, category) => total + category.branches.length, 0);
      $('catalog-status').textContent = `已读取 ${count} 个样式分支，包含本机内置布局。`;
    } catch (error) {
      $('catalog-status').textContent = error.message || '读取云端目录失败';
    } finally {
      $('category').disabled = busy;
      buttons();
    }
  }

  $('catalog-refresh').onclick = () => refreshCatalog(true);
  $('category').onchange = () => {
    clearCandidate();
    renderBranchChips();
  };

  function showOptions() {
    const key = candidateKind;
    const base = original?.templates?.[key];
    const box = $('options');
    box.replaceChildren();
    if (!base?.nodes) return;
    const titleIndex = base.nodes.findIndex(node => node.type === 'text' && node.bold && node.text && !node.text.includes('{{'));
    const styleFields = ['fill', 'color', 'border'];
    const hasBlue = base.nodes.some(node => styleFields.some(field => node[field] === 'blue'));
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
      label.textContent = labelText;
      const input = document.createElement(type === 'select' ? 'select' : 'input');
      if (type !== 'select') input.type = type;
      label.append(input);
      form.append(label);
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
    const numbering = hasList ? add('列表编号', 'checkbox') : null;
    if (numbering) numbering.checked = config.numbering ?? base.nodes.some(node => node.type === 'list' && node.numbered);
    const toggles = groups.map(([label]) => {
      const input = add(label, 'checkbox');
      input.checked = config.shown?.[label] ?? true;
      return [label, input];
    });
    const update = document.createElement('button');
    update.type = 'button';
    update.textContent = '更新所选卡片';
    form.append(update);
    update.onclick = () => run('正在更新所选卡片预览…', async () => {
      const shown = Object.fromEntries(toggles.map(([label, input]) => [label, input.checked]));
      const nodes = base.nodes.flatMap((node, index) => {
        if (groups.some(([label, match]) => !shown[label] && match(node))) return [];
        const changed = { ...node };
        if (index === titleIndex && title?.value.trim()) changed.text = title.value.trim();
        if (accent) for (const field of styleFields) if (node[field] === 'blue') changed[field] = accent.value;
        if (numbering && node.type === 'list') changed.numbered = numbering.checked;
        return [changed];
      });
      const candidate = { ...pending, templates: { ...pending.templates, [key]: { ...base, nodes } } };
      const parsed = await adapter.parse(JSON.stringify(candidate));
      const next = await adapter.preview(parsed, key);
      pending = candidate;
      edits[key] = { title: title?.value, accent: accent?.value, shown, numbering: numbering?.checked };
      renderPreview[key] = next;
      await renderVersionCards(selectedBranch?.branch);
      status.textContent = '所选版本预览已更新，应用后才会写入本地';
    });
  }

  function selectedPack() {
    const keys = [...$('selected').querySelectorAll('input:checked')].map(input => input.value);
    if (!keys.length) throw new Error('请至少选择一个模板');
    return { ...pending, templates: Object.fromEntries(keys.map(key => [key, pending.templates[key]])) };
  }

  $('apply').onclick = () => run('正在应用所选版本…', async () => {
    const kind = candidateKind;
    current = await adapter.update('apply', selectedPack(), stagedOrigin);
    clearCandidate();
    await adapter.changed(kind);
    fillCategories();
    status.textContent = '已应用到本地预览、手动推送和定时任务';
  });

  $('add').onclick = () => run('正在添加独立模板…', async () => {
    const pack = selectedPack();
    const ids = await adapter.add(pack, Object.keys(pack.templates), stagedOrigin);
    clearCandidate();
    status.textContent = `已添加 ${ids.length} 个独立模板，可在模板管理排序、编辑或加入计划`;
  });

  $('refresh').onclick = () => {
    const origin = localOrigin(selectedKind());
    if (!origin) return;
    link.value = origin;
    fetchLink([selectedKind()]);
  };
  $('check').onclick = () => adapter.checkUpdates?.();
  $('fetch').onclick = () => fetchLink();
  $('preset').onchange = () => {
    const file = $('preset').value;
    if (file) { link.value = presetURL + file + '.json'; fetchLink(); }
  };
  $('file-button').onclick = () => $('file').click();
  $('file').onchange = () => run('正在读取版式文件…', async () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (!file) return;
    if (file.size > 256 * 1024) throw new Error('版式包不能超过 256 KB');
    await stage(await adapter.parse(await file.text()));
  });

  function fetchLink(onlyKinds) {
    return run('正在获取并预览版式…', async () => {
      const requested = link.value.trim();
      let pack = await adapter.fetch(requested);
      if (Array.isArray(onlyKinds)) {
        const templates = Object.fromEntries(onlyKinds.filter(key => pack.templates[key]).map(key => [key, pack.templates[key]]));
        if (!Object.keys(templates).length) throw new Error('来源文件不含所选卡片类型，请选择包含该类型的 JSON');
        pack = { ...pack, templates };
      }
      await stage(pack, requested, selectedKind());
      try { localStorage.setItem('todoocard-layout-link', requested); } catch {}
    });
  }

  root.addEventListener('layout-fetch', event => {
    const origin = event.detail?.url || localOrigin(selectedKind());
    if (origin) link.value = origin;
    fetchLink(origin ? [selectedKind()] : undefined);
  });

  $('export').onclick = () => {
    const data = new Blob([JSON.stringify(current.active, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(data);
    Object.assign(document.createElement('a'), { href: url, download: 'todocard-layouts.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  for (const action of ['undo', 'reset']) {
    $(action).onclick = () => run('正在恢复版式…', async () => {
      current = await adapter.update(action);
      clearCandidate();
      await adapter.changed();
      fillCategories();
      status.textContent = action === 'reset' ? '已恢复内置版式' : '已撤销到上一版';
    });
  }

  return run('正在读取本地版式…', async () => {
    current = await adapter.read();
    $('active').textContent = current.active ? `${current.active.name || '已应用版式'} · ${Object.keys(current.active.templates).map(key => names[key] || key).join('、')}` : '正在使用本机内置版式';
    await refreshCatalog();
    status.textContent = '';
  });
}
