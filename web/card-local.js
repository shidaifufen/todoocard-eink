// Local Web parity: stable cards, immutable history and independent favourites.
function escapeHTML(value){return String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
const editorDrafts = new Map();
let renderedCardKey = null;
const builtinEditor = renderEditor;
const builtinSwitchPanel = switchPanel;
function rememberEditor(){
  if(panel !== 'tpl' || !renderedCardKey) return;
  const values = [...$('editor').querySelectorAll('input,textarea,select')].filter(x=>x.id).map(x=>[x.id,x.value,x.checked]);
  editorDrafts.set(renderedCardKey,{values, custom: CUSTOM ? JSON.parse(JSON.stringify(CUSTOM)):null});
}
switchPanel = function(p){
  rememberEditor();builtinSwitchPanel(p);if(p==='tplmanage')tplManageLoad();
  if(p==='history' || p==='fav')load({poll:true}).then(()=>{
    if(panel===p){if(p==='history')renderHistory(STATE.history||[]);else renderFav();}
  }).catch(e=>toast('记录刷新失败：'+e.message));
};
renderEditor = function(){
  const item = STATE.library?.[currentTpl];
  if(!item) {
    if(currentTpl==='online')window.useDefaultOnline?.();builtinEditor();
    if(IMAGE_TEMPLATES.has(currentTpl)){
      const button=document.createElement('button');button.className='primary';button.textContent='编辑当前这张';
      button.onclick=()=>editCurrentImage(currentTpl);$('editor').append(button);
      if(currentTpl.startsWith('online_'))$('editor').querySelector('.hint').textContent='可将当前原素材载入完整编辑器；修改保存为独立模板，随机计划继续使用此入口。';
    }
  } else renderLocalEditor(item);
  renderedCardKey = currentTpl;
  const draft=editorDrafts.get(currentTpl);
  if(draft){
    for(const [id,value,checked] of draft.values){const el=$(id);if(el){el.value=value;el.checked=checked;}}
    if(draft.custom && $('c_blocks')){CUSTOM=draft.custom;drawBlocks();}
  }
};
function localHeader(item){
  const header=document.createElement('div');
  header.innerHTML=`<label class="f">模板名称</label><input id="localName" value="${escapeHTML(item.name)}"><div class="hint">独立模板 · 内容与计划绑定此模板 ID</div>`;
  $('editor').prepend(header);
}
function renderLocalEditor(item,forceOnline=false){
  $('tplSend').disabled=false;$('tplFresh').hidden=item.type==='image';
  $('imageTone').hidden=true;$('onlineEditor').hidden=true;$('editor').hidden=false;
  if(item.type==='online'){
    $('editor').innerHTML='<div class="hint">独立在线编辑副本，保留原封面、文字、歌词、主题和调色参数。</div>';
    $('onlineEditor').hidden=false;$('tplFresh').hidden=true;
    window.editOnlineSnapshot?.(item,currentTpl,forceOnline);localHeader(item);
    const save=document.createElement('button');save.textContent='保存名称';save.onclick=()=>saveLocalEditor();$('editor').append(save);
    const versions=document.createElement('div');versions.innerHTML='<button onclick="showLocalVersions()">版本历史</button><div id="localVersions"></div>';$('editor').append(versions);return;
  }
  if(item.type==='image'){
    $('editor').innerHTML='<p class="hint">原图、构图与调色在图片编辑器里调整，修改后保存到这张独立模板。</p><div class="btnrow"><button id="localPhotoEdit" class="primary">编辑原图与调色</button><button onclick="showLocalVersions()">版本历史</button></div><div id="localVersions"></div>';
    $('localPhotoEdit').onclick=()=>restorePhotoEditor(item,currentTpl);return;
  }
  if(item.type==='custom'){
    renderBlockEditor(item.settings?.custom || {title:item.name,accent:'red',blocks:[]});
    localHeader(item);
    const versions=document.createElement('div');versions.innerHTML='<button onclick="showLocalVersions()">版本历史</button><div id="localVersions"></div>';$('editor').append(versions);return;
  }
  const template=item.template;
  $('editor').innerHTML=`<div id="localFields"></div><details><summary>高级版式设置</summary><label class="f">内容设置（JSON；仅作用于此模板）</label>
    <textarea id="localSettings" rows="9" spellcheck="false"></textarea>
    ${template?'<label class="f">版式（JSON）</label><textarea id="localTemplate" rows="12" spellcheck="false"></textarea>':''}
    ${item.data?'<label class="f">当时的数据（可修改文字）</label><textarea id="localData" rows="8" spellcheck="false"></textarea>':''}
    ${item.type==='image'?'<div class="hint">此模板保留原始像素。照片可恢复原图与裁切调色参数；在线成品卡可编辑图像。</div><button id="localPhotoEdit">编辑图像</button>':''}
    </details><div class="btnrow"><button class="primary" onclick="saveLocalEditor()">保存并预览</button><button onclick="showLocalVersions()">版本历史</button></div><div id="localVersions"></div>`;
  $('localSettings').value=JSON.stringify(item.settings||{},null,2);
  if(template)$('localTemplate').value=JSON.stringify(template,null,2);
  if(item.data)$('localData').value=JSON.stringify(item.data,null,2);
  if($('localPhotoEdit'))$('localPhotoEdit').onclick=()=>restorePhotoEditor(item);
  localHeader(item);mountLocalFields(item);
  if(item.type==='layout'){
    const label=document.createElement('label');label.className='f';label.textContent='此卡云端版式来源（GitHub JSON 文件）';
    const input=document.createElement('input');input.type='url';input.id='localOrigin';input.value=item.origin||'';input.placeholder='https://github.com/…/blob/main/layouts/….json';
    const button=document.createElement('button');button.textContent='获取此卡云端新版并预览';button.onclick=()=>checkLocalUpdate(currentTpl,input.value.trim());
    $('editor').append(label,input,button);
  }
}
async function saveLocalEditor(custom){
  const key=currentTpl,item=structuredClone(STATE.library[key]);
  try{
    item.name=$('localName').value.trim();
    if(item.type==='layout')item.origin=$('localOrigin').value.trim();
    if(custom)item.settings={...item.settings,custom};
    else if(item.type!=='online'){
      item.settings=JSON.parse($('localSettings').value);
      if($('localTemplate'))item.template=JSON.parse($('localTemplate').value);
      if($('localData'))item.data=JSON.parse($('localData').value);
    }
    const r=await postJSON('/api/card/library',item.type==='online'?{action:'rename',id:key,name:item.name}:{id:key,item});
    if(!r.ok)throw Error(r.error);
    editorDrafts.delete(key);STATE=r.card;TPL_LABEL=STATE.templates;renderNav();
    $('tplTitle').textContent=item.name;renderEditor();appendTplTuning();toast('已保存');preview(key,false);return true;
  }catch(e){toast('保存失败：'+e.message);return false;}
}
const saveBuiltinCustom=saveCustom;
saveCustom=async function(){
  if(!STATE.library?.[currentTpl])return saveBuiltinCustom();
  CUSTOM.title=$('c_title').value.trim()||'我的卡片';CUSTOM.accent=$('c_accent').value;
  await saveLocalEditor(CUSTOM);
};
async function newLocalCard(){
  const r=await postJSON('/api/card/library',{item:{name:'新建自定义卡片',type:'custom',settings:{custom:{title:'我的卡片',accent:'red',blocks:[{type:'title',text:'写下标题'},{type:'text',text:'写下想显示的内容'}]}}}});
  if(!r.ok)return toast(r.error);
  STATE=r.card;TPL_LABEL=STATE.templates;currentTpl=r.ids[0];renderNav();switchPanel('tpl');
}
function editLocalCard(key){currentTpl=key;switchPanel('tpl');}
async function duplicateLocalCard(key){
  const r=await postJSON('/api/card/library',{action:'duplicate',id:key});
  if(!r.ok)return toast(r.error);STATE=r.card;TPL_LABEL=STATE.templates;renderNav();tplManageLoad();toast('已复制为独立模板');
}
async function deleteLocalCard(key){
  if(!confirm('删除此独立模板？被计划引用的模板需先解除引用，也可直接隐藏。'))return;
  const r=await postJSON('/api/card/library',{action:'delete',id:key});
  if(!r.ok)return toast(r.error);STATE=r.card;TPL_LABEL=STATE.templates;editorDrafts.delete(key);renderNav();tplManageLoad();
}
function showLocalVersions(){
  const key=currentTpl,box=$('localVersions'),items=STATE.library[key]?.versions||[];
  box.replaceChildren();
  if(!items.length){box.textContent='还没有修改版本（每张模板最多保留 24 版）';return;}
  [...items].reverse().forEach(v=>{
    const row=document.createElement('div');row.className='btnrow';
    row.append(document.createTextNode(fmtTime(v.ts)));
    const btn=document.createElement('button');btn.textContent=v.item.type==='online'?'恢复此版':'载入此版（保存后生效）';
    btn.onclick=async()=>{
      editorDrafts.delete(key);
      if(['image','online'].includes(v.item.type)){
        const r=await postJSON('/api/card/library',{id:key,item:v.item});if(!r.ok)return toast(r.error);
        STATE=r.card;TPL_LABEL=STATE.templates;renderNav();$('tplTitle').textContent=TPL_LABEL[key];renderLocalEditor(STATE.library[key],true);appendTplTuning();preview(key);toast('已恢复旧版，原版仍保留在版本历史中');
      }else{renderLocalEditor({...v.item,versions:items});appendTplTuning();toast('已载入旧版，保存后生效');}
    };
    row.append(btn);box.append(row);
  });
}
function historyURL(h,favorite=false){return `${API}/api/card/history/img?id=${encodeURIComponent(h.id)}${favorite?'&favorite=1':''}`;}
function clearHistoryFilters(){for(const id of ['histSearch','histDate','histKind'])$(id).value='';$('histResult').value='all';renderHistory(STATE.history||[]);}
renderHistory=function(list){
  const box=$('history');if(!box)return;
  const select=$('histKind'),selected=select.value;
  const kinds=[...new Set(list.map(h=>h.kind))];select.replaceChildren(new Option('全部模板',''));
  kinds.forEach(k=>select.add(new Option(TPL_LABEL[k]||k,k)));select.value=kinds.includes(selected)?selected:'';
  const q=$('histSearch').value.trim().toLocaleLowerCase(),status=$('histResult').value,date=$('histDate').value;
  const filtered=list.filter(h=>{
    const dateText=new Date(h.ts*1000).toLocaleDateString('sv-SE');
    return (!q||[h.file,h.message,TPL_LABEL[h.kind],h.kind].join(' ').toLocaleLowerCase().includes(q))&&
      (!select.value||h.kind===select.value)&&(!date||date===dateText)&&
      (status==='all'||(status==='ok'?h.ok:!h.ok));
  }).slice().sort((a,b)=>Number(b.ts||0)-Number(a.ts||0));
  $('histCount').textContent=`显示 ${filtered.length} / ${list.length} 条`;
  box.replaceChildren();
  if(!filtered.length){const empty=document.createElement('p');empty.className='hint';empty.textContent=list.length?'没有匹配的记录':'还没有发送记录';box.append(empty);}
  filtered.forEach(h=>box.append(historyRow(h)));
  if(document.activeElement!==$('histKeep'))$('histKeep').value=STATE.history_keep||100;
  const bytes=STATE.history_size||0;$('histSize').textContent=bytes<1048576?`${Math.round(bytes/1024)} KB`:`${(bytes/1048576).toFixed(1)} MB`;
};
function historyRow(h,favorite=false){
  const row=document.createElement('div');row.className='hist';
  if(h.replayable){const img=document.createElement('img');img.src=historyURL(h,favorite);img.alt='当时发送的卡片';img.className='hist-thumb';img.onclick=()=>openImgView(img.src);row.append(img);}
  else {const placeholder=document.createElement('div');placeholder.className='hist-thumb hist-placeholder';placeholder.textContent='◫';row.append(placeholder);}
  const body=document.createElement('div');body.className='hist-body';
  const title=document.createElement('div');title.className='hist-title';title.append(document.createTextNode(TPL_LABEL[h.kind]||h.kind||'卡片'));
  const mark=document.createElement('span');mark.className='hist-status '+(h.ok?'ok':'bad');mark.textContent=h.ok?'发送成功':'发送失败';title.append(mark);
  const time=document.createElement('div');time.className='hist-time';time.textContent=fmtTime(h.ts);
  const text=document.createElement('div');text.className='hist-detail';text.textContent=[h.file,h.message].filter(Boolean).join(' · ');
  body.append(title,time,text);
  const actions=document.createElement('div');actions.className='hist-actions';
  for(const [label,action,enabled] of [['重推当时画面','replay',h.replayable],['编辑副本','edit',h.editable],favorite?['取消收藏','remove',true]:['收藏','favorite',h.replayable]]){
    const btn=document.createElement('button');btn.textContent=label;btn.disabled=!enabled;
    if(!enabled)btn.title=action==='edit'?'旧记录未保存原始编辑数据':'原图已缺失';
    btn.onclick=()=>historyAction(h.id,action,favorite);actions.append(btn);
  }
  body.append(actions);row.append(body);return row;
}
async function historyAction(id,action,favorite=false){
  const r=await postJSON('/api/card/history/action',{id,action,favorite});
  if(!r.ok)return toast(r.error||'操作失败');
  if(action==='edit'){
    await load({poll:true});currentTpl=r.id;switchPanel('tpl');
    const item=STATE.library[r.id];if(item?.type==='image')restorePhotoEditor(item,r.id);
  }else{toast(action==='replay'?'已开始发送当时画面':action==='remove'?'已取消收藏':'已独立保存到收藏');await load({poll:true});if(panel==='fav')renderFav();}
}
const photoFavorites=renderFav;
renderFav=async function(){
  await photoFavorites();
  const box=$('favGrid'),saved=STATE.saved_cards||[];
  if(saved.length && !(STATE.fav||[]).length)box.replaceChildren();
  for(const h of saved){const row=historyRow(h,true);row.style.gridColumn='1 / -1';box.append(row);}
};
async function photoOriginalData(){
  // Keep the imported file bytes, including EXIF; canvas serialization drops metadata.
  let blob=PE.originalFile;
  if(!blob && PE.originalAsset){
    const response=await fetch('/api/card/asset?name='+encodeURIComponent(PE.originalAsset));
    if(!response.ok)throw Error('原始照片读取失败');
    blob=await response.blob();
  }
  if(blob)return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('原始照片读取失败'));reader.readAsDataURL(blob);});
  const cv=document.createElement('canvas');cv.width=PE.img.naturalWidth||PE.img.width;cv.height=PE.img.naturalHeight||PE.img.height;
  cv.getContext('2d').drawImage(PE.img,0,0);return cv.toDataURL('image/png');
}
async function editCurrentImage(kind){
  try{
    toast('正在载入当前原素材…');const r=await postJSON('/api/card/scene/edit',{kind});
    if(!r.ok)throw Error(r.error);STATE=r.card;TPL_LABEL=STATE.templates;currentTpl=r.id;renderNav();switchPanel('tpl');
    if(STATE.library[r.id].type==='image')restorePhotoEditor(STATE.library[r.id],r.id);
  }catch(e){toast('无法进入编辑：'+e.message);}
}
function restorePhotoEditor(item,key=currentTpl){
  switchPanel('photoedit');peBind();
  const ticket=PE.restoreTicket=(PE.restoreTicket||0)+1;
  const img=new Image();
  img.onload=()=>{
    if(ticket!==PE.restoreTicket)return;
    PE.key=STATE.library[key]?.type==='image'?key:null;
    PE.originalFile=null;PE.originalAsset=item.original||item.image;
    PE.originalAvailable=!!item.original&&item.original_available!==false;PE.img=img;PE.legacy=null;
    const editor=item.editor||{};
    Object.assign(PE,{zoom:1,dx:0,dy:0,fit:false},Object.fromEntries(['zoom','dx','dy','fit'].filter(k=>k in editor).map(k=>[k,editor[k]])));
    if(editor.version===2){PE.tone={...window.peToneKit.neutral,...editor.tone};PE.legacy=editor.legacy;}
    else if(['br','ct','sa'].some(k=>k in editor)){
      PE.legacy={br:editor.br||0,ct:editor.ct??1,sa:editor.sa??1};PE.tone={...window.peToneKit.neutral};
    }else PE.tone={...window.peToneKit.neutral,...(PE.originalAvailable?item.settings?.image_tone:{})};
    peReflectTone?.(PE.tone,false);peSyncCrop();$('peName').value=item.name||'照片编辑';
    peShowOriginal(img.src,PE.originalAvailable);peDraw();$('peStatus').textContent=PE.legacy?'已恢复旧版构图与滤镜；选择调色预设或滑动参数后改用新版调色。':PE.originalAvailable?'已恢复原素材、构图与调色参数；修改后可保存或推送':'已载入历史发送成品，可继续裁切调色；未保存的原素材无法恢复';
  };
  img.onerror=()=>{
    if(item.original&&item.image&&item.original!==item.image){
      restorePhotoEditor({...item,original:null,original_available:false,editor:{},settings:{}},key);
      $('peStatus').textContent='原素材已缺失，改用当时发送的成品继续编辑';
    }else toast('历史素材读取失败');
  };
  img.src='/api/card/asset?name='+encodeURIComponent(item.original||item.image);
}
function mountLocalFields(item){
  const box=$('localFields');if(!box || item.type==='image')return;
  function field(label,value,update,{multiline=false,type='text'}={}){
    const wrap=document.createElement('label');wrap.className='f';wrap.textContent=label;
    const input=document.createElement(multiline?'textarea':'input');input.id='lf_'+box.children.length;
    if(multiline)input.rows=5;else {input.type=type;if(type==='number')input.step='any';}
    input.value=value??'';input.oninput=()=>update(input.value);wrap.append(input);box.append(wrap);
  }
  const settings=()=>JSON.parse($('localSettings').value);
  const put=(key,value)=>{$('localSettings').value=JSON.stringify({...settings(),[key]:value},null,2);};
  field('字号倍率',item.settings?.scale||1.1,v=>put('scale',Math.max(.8,Math.min(1.55,+v||1.1))),{type:'number'});
  field('行距倍率',item.settings?.line_gap||1,v=>put('line_gap',Math.max(.6,Math.min(1.8,+v||1))),{type:'number'});
  if(['todo','summary','custom'].includes(item.kind))field('待办（每行一条）',(item.settings?.todos||[]).join('\n'),v=>put('todos',v.split('\n').filter(x=>x.trim())),{multiline:true});
  if(['weather','weather2','summary'].includes(item.kind)){
    const w=item.settings?.weather||{};
    for(const [key,label] of [['name','城市'],['lat','纬度'],['lon','经度']])field(label,w[key],v=>put('weather',{...settings().weather,enabled:true,[key]:key==='name'?v:Number(v)}),{type:key==='name'?'text':'number'});
  }
  if(item.data?.daily_quote){
    field('卡片上的句子',item.data.daily_quote.text,v=>{const d=JSON.parse($('localData').value);d.daily_quote.text=v;$('localData').value=JSON.stringify(d,null,2);},{multiline:true});
  }
  if(item.data?.daily_poem){
    for(const [key,label] of [['title','诗词标题'],['author','作者'],['lines','诗词正文']])field(label,key==='lines'?(item.data.daily_poem.lines||[]).join('\n'):item.data.daily_poem[key],v=>{const d=JSON.parse($('localData').value);d.daily_poem[key]=key==='lines'?v.split('\n'):v;$('localData').value=JSON.stringify(d,null,2);},{multiline:key==='lines'});
    field('赏析',item.settings?.poem_note||'',v=>put('poem_note',v),{multiline:true});
  }
  for(const [index,node] of (item.template?.nodes||[]).entries()){
    if(node.type==='text' && node.text && !node.text.includes('{{'))field('版式文字 '+(index+1),node.text,v=>{const t=JSON.parse($('localTemplate').value);t.nodes[index].text=v;$('localTemplate').value=JSON.stringify(t,null,2);},{multiline:node.text.includes('\n')});
  }
}
function canonicalLayout(value){
  if(Array.isArray(value))return value.map(canonicalLayout);
  if(value && typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonicalLayout(value[k])]));
  return value;
}
async function checkLocalUpdate(key,origin){
  const item=STATE.library[key];toast('正在获取此卡的来源版式…');
  origin=origin||item.origin;
  if(!origin)return toast('请先填写 GitHub JSON 文件链接');
  let url;
  try{
    const response=await fetch('/api/card/layouts?action=fetch',{method:'POST',body:origin});
    const pack=await response.json();if(!response.ok)throw Error(pack.error);
    if(!pack.templates?.[item.kind])throw Error('来源已移除此卡类型，保留当前版式');
    if(JSON.stringify(canonicalLayout(pack.templates[item.kind]))===JSON.stringify(canonicalLayout(item.template)) && origin===item.origin)return toast('此卡版式已是最新');
    const preview=await fetch('/api/card/layouts?action=preview&kind='+encodeURIComponent(item.kind)+'&card='+encodeURIComponent(key),{method:'POST',body:JSON.stringify(pack)});
    if(!preview.ok)throw Error((await preview.json()).error);
    url=URL.createObjectURL(await preview.blob());
    const mask=document.createElement('div');mask.style.cssText='position:fixed;inset:0;background:#0009;z-index:1000;display:grid;place-items:center;padding:20px';
    const content=document.createElement('div');content.className='card';content.style.cssText='max-height:90vh;overflow:auto;max-width:450px;padding:20px;background:var(--panel,#fff)';
    const title=document.createElement('h3');title.textContent='此卡有新版式';
    const note=document.createElement('p');note.textContent='确认后仅更新这张卡，原版保存在版本历史中；计划继续引用同一卡片。';
    const img=document.createElement('img');img.src=url;img.alt='新版式预览';img.style.cssText='display:block;width:220px;max-width:100%;margin:10px auto';
    const apply=document.createElement('button');apply.className='primary';apply.textContent='确认更新此卡';
    const cancel=document.createElement('button');cancel.textContent='保留当前版式';
    const close=()=>{mask.remove();URL.revokeObjectURL(url);};cancel.onclick=close;
    apply.onclick=async()=>{apply.disabled=true;const r=await postJSON('/api/card/library',{id:key,item:{...item,origin,template:pack.templates[item.kind]}});if(!r.ok){apply.disabled=false;return toast(r.error);}editorDrafts.delete(key);STATE=r.card;close();if(currentTpl===key){renderEditor();appendTplTuning();preview(key);}toast('此卡版式已更新，可从版本历史恢复');};
    content.append(title,note,img,apply,cancel);mask.append(content);document.body.append(mask);
  }catch(e){if(url)URL.revokeObjectURL(url);toast('检查失败：'+e.message);}
}
