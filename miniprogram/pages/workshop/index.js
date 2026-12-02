import {selectedEditorTool} from '../../lib/image-editor.js';
import {optionsFor,preferredFor,usageText} from '../../shared/providers.js';
import {materialInbox} from '../../lib/materials.js';
import {importPhotoFiles} from '../../lib/photo-import.js';
import {adaptive} from '../../shared/adaptive-tone.js';
import {fetchBoard,isLive,sidebar,moveCard,withDeadline} from '../../lib/boards.js';
import {cloudContent,publicImage} from '../../shared/miniplatform.js';
import * as templates from '../../shared/templates.js';
import {buildPayloads,W,H} from '../../shared/payload.js';
import {fetchPack,parsePack,renderPack,needsWeather} from '../../shared/layout-pack.js';
import {findItems,randomItems,songLyrics,kinds} from '../../shared/sources.js';
import {paint} from '../../shared/render.js';
import {builtinWeather} from '../../shared/builtin-layout.js';
import {analyzeCover,finishGraphics} from '../../shared/tone.js';
import {call,message} from '../../shared/miniplatform.js';
import {scanCards,verify,push} from '../../lib/bluetooth.js';
import {refreshContent,fetchArtwork} from '../../lib/content.js';
import {image,previewFile,remoteImage,drawPhoto,panel,resolveCity,rememberFile} from '../../lib/images.js';
import {cards,cardName,presets,presetTone,imageTone,adjustmentFields,feedKinds,load,save,newCrop,duePlans,stamp,clock} from '../../lib/store.js';

const painters = {
  summary: templates.drawSummary, quote: templates.drawQuote, todo: templates.drawTodo,
  progress: templates.drawProgress, calendar: templates.drawCalendar, countdown: templates.drawCountdown,
  weather: templates.drawWeather, weather2: templates.drawWeather2, poem: templates.drawPoem, custom: templates.drawCustom,
};
const scenes = Object.entries(kinds).map(([id, item]) => ({id, ...item}));
const planCards = [...cards.filter(item => item.id !== 'online'),
  ...scenes.map(item => ({id:'scene:'+item.id,name:'随机'+item.name}))];
const blockTypes = [
  ['title','标题',46], ['bigdate','日期',48], ['weather','天气',55], ['todos','待办',133],
  ['quote','每日一句',112], ['poem','诗词',168], ['dots','年度进度',72],
  ['countdown','倒计时',108], ['text','自定义文字',118], ['qr','二维码',160], ['rule','分隔线',10],
].map(([id,name,height]) => ({id,name,height}));
const blockName = id => blockTypes.find(block => block.id === id).name;
const pickedKinds = selection => Object.fromEntries(selection.map(id => [id, true]));
const freshPlan = () => ({id:'',enabled:true,start:clock(new Date()),end:'22:00',interval:0,days:'all',kinds:['summary']});
const trimLines = input => input.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const lyricRows = lines => lines.map((text,index) => ({text,index}));
const discardFile = path => {
  if (path) wx.getFileSystemManager().removeSavedFile({filePath:path,fail() {}});
};
const photoKinds = ['photo','bing'];

Page({
  data: {
    nav:'cards', cards, sceneKinds:scenes, planCards, presets, adjustmentFields, blockTypes,
    kind:'summary', title:'每日总结', ready:false, busy:false, fetching:false, importingPhotos:false, status:'', progress:0,
    searchCards:'',sorting:false,addingCards:false,cloudManager:false,cloudTab:'catalog',catalog:[],catalogQuery:'',
    fieldEditor:false,boardFields:[],storageInfo:null,providerRows:[],
    drawer:false, editor:false, layoutEditor:false, photoControls:false, historyItem:null,
    artworkBusy:false, editorTools:[], editorTool:'tone',
    scene:'music', sceneTitle:'音乐封面', sceneResults:[], sceneItem:null, lyrics:[], lyricRows:[], lyricStart:-1, lyricEnd:-1,
    lyricMode:'cover', query:'', devices:[], scanning:false, scanEmpty:false, scanStatus:'', scanPermission:false, crop:newCrop(),
    presetId:'natural', previewTone:{}, sixColors:true, edit:{}, planEditor:false, plan:freshPlan(),
    previewPack:null, packKinds:[], packKind:'', refreshable:true,
    captionLabels:[{id:'date',name:'日期'},{id:'time',name:'时间'},{id:'camera',name:'机型'},
      {id:'params',name:'参数'},{id:'location',name:'城市'}],
  },
  onLoad() {
    this.state = load();
    this.renderQueue = Promise.resolve();
    this.seenScene = new Set(this.state.seenScene || []);
    this.sceneSequence = 0;
    this.feedSequence = 0;
    if(!sidebar(this.state,cards,scenes).some(c=>c.id===this.state.kind))this.state.kind=sidebar(this.state,cards,scenes)[0]?.id||'online';
    this.applyView();
    this.setData({
      sceneShortcut:this.state.kind.startsWith('scene:'),isCustomBoard:!!this.board(this.state.kind)?.manifest,kind:this.state.kind, title:this.kindName(this.state.kind), imageKind:photoKinds.includes(this.state.kind),
      refreshable:this.canRefresh(this.state.kind),
      tone:imageTone(this.state,this.state.kind==='online'||this.state.kind.startsWith('scene:')), photo:this.currentPhoto(),
      draftScale:this.state.scale, draftSpacing:this.state.spacing,draftElement:this.state.elementSpacing,draftSnap:this.state.textSnap, sceneFont:this.state.sceneFont || 140,
      previewTone:presetTone(this.state,this.state.photoPreset), presetId:this.state.photoPreset,
      sceneItem:this.state.sceneItem || null, scene:this.state.sceneItem?.kind || 'music',
      sceneTitle:kinds[this.state.sceneItem?.kind || 'music'].name,
      lyrics:this.state.sceneItem?.lyrics || [], lyricRows:lyricRows(this.state.sceneItem?.lyrics || []),
      lyricStart:this.state.sceneItem?.start ?? -1,
      lyricEnd:this.state.sceneItem?.end ?? -1, lyricMode:this.state.sceneItem?.mode || 'cover',
    });
    this.updateProviderRows();
    this.updateImageEditor();
    this.stopMaterials = materialInbox.subscribe(() => this.consumeMaterials());
  },
  onReady() {
    wx.createSelectorQuery().in(this).select('#screen').fields({node:true}).exec(results => {
      this.canvas = results[0]?.node;
      if (!this.canvas) { this.setData({status:'此微信版本暂无法初始化画布'}); return; }
      this.canvas.width=W; this.canvas.height=H;
      this.redraw();
      this.consumeMaterials().then(consumed => { if (!consumed) this.autoRefresh(); });
    });
  },
  onShow() {
    this.visible = true;
    clearInterval(this.timer);
    this.consumeMaterials();
    this.timer = setInterval(() => {
      if (materialInbox.hasPending()) this.consumeMaterials();
      else this.checkSchedule();
    },5000);
  },
  onHide() { this.visible=false; clearInterval(this.timer); },
  onUnload() { this.visible=false; this.unloaded=true; this.stopMaterials?.(); clearInterval(this.timer); clearTimeout(this.drawTimer); this.canvas=null; },

  applyView() {
    const {photos, plans, history, layout, layouts, device, photoPreset, scenePreset, autoLayout, lookupCity,
      city, online, caption, captionSize, captionFields, scale, spacing, layoutLink} = this.state;
    const currentCards=sidebar(this.state,cards,scenes);
    const hiddenChoices=[...cards,...scenes.map(c=>({id:'scene:'+c.id,name:c.name})),...(this.state.boards||[]).map(b=>({id:'board:'+b.id,name:b.pack.name}))];
    const installed=new Set(currentCards.map(c=>c.id));
    this.setData({cards:currentCards.filter(c=>c.name.includes(this.data.searchCards||'')),availableCards:hiddenChoices.filter(c=>!installed.has(c.id)),
      planCards:[...planCards,...(this.state.boards||[]).map(b=>({id:'board:'+b.id,name:b.pack.name}))],photos, plans:plans.slice().sort((a,b) => a.start.localeCompare(b.start)).map(plan => ({
      ...plan,names:plan.kinds.map(id=>this.kindName(id)).join('、'),
    })), history, layoutName:layout?.name || '内置版式', layoutVersions:layouts,
      device, photoPreset,scenePreset,photoAdaptive:!!this.state.photoAdaptive,sceneAdaptive:!!this.state.sceneAdaptive, autoLayout,lookupCity,city,online,caption,captionSize,elementSpacing:this.state.elementSpacing,textSnap:this.state.textSnap,
      captionFields:captionFields || {},scale,spacing, layoutLink});
    this.updateProviderRows();
  },
  commit(patch, updateView = true) {
    if(patch.providerUsage)patch={...patch,providerUsage:{...this.state.providerUsage,...patch.providerUsage}};
    Object.assign(this.state,patch);
    save(this.state);
    if (updateView) this.applyView();
  },
  providerKeys(kind=this.data.kind) {
    if(kind==='online'||kind.startsWith('scene:'))return [this.data.scene];
    if(kind==='summary')return ['weather','quote'];
    const board=this.board(kind);
    if(board)return [...new Set(board.pack.templates[board.kind].sources||[])];
    if(kind==='weather2'||kind==='custom'&&this.state.customBlocks?.includes('weather'))return ['weather'];
    if(['weather','quote','poem'].includes(kind))return [kind];
    return [];
  },
  updateProviderRows() {
    const names={weather:'天气接口',quote:'句子接口',poem:'诗词接口',history:'历史接口',holidays:'中国内地接口',english:'词条来源'};
    const online=this.data.kind==='online'||this.data.kind.startsWith('scene:');
    const rows=this.providerKeys().filter(key=>!(key==='holidays'&&this.data.query?.trim()&&!/^(中国|中国内地|中国大陆|内地|大陆|cn|china)$/i.test(this.data.query.trim()))).map(key=>{
      const options=optionsFor(key),id=preferredFor(this.state,key),index=Math.max(0,options.findIndex(o=>o.id===id));
      const info=online?this.data.sceneItem?.kind===key?this.data.sceneItem.requestProvider:null:this.state.providerUsage?.[key];
      return {key,label:names[key]||'封面接口',options,index,selectedName:options[index]?.name||'自动选择',used:usageText(info)};
    }).filter(row=>row.options.length>2);
    this.setData({providerRows:rows});
  },
  chooseProvider({detail,currentTarget:{dataset:{key}}}) {
    const selected=optionsFor(key)[Number(detail.value)];if(!selected)return;
    this.sceneSequence++;this.feedSequence++;
    const cached=this.state.sceneCache?.[key];
    this.commit({providerPreferences:{...this.state.providerPreferences,[key]:selected.id},
      updated:{...this.state.updated,[key]:0,...(['weather','quote'].includes(key)?{summary:0}:{})},
      ...(cached?{sceneCache:{...this.state.sceneCache,[key]:{...cached,savedAt:0}}}:{})});
    this.setData({sceneResults:[],status:'首选已设为'+selected.name+'；刷新时生效，失败会自动尝试备用接口'});
  },
  providerNotice(kind,scene) {
    const infos=kind==='online'||kind.startsWith('scene:')?[(scene||this.data.sceneItem)?.requestProvider]:
      this.providerKeys(kind).map(key=>this.state.providerUsage?.[key]);
    return infos.filter(info=>info?.fallback).map(usageText).join(' · ');
  },
  kindName(id) {return id.startsWith('board:')?(this.state.boards||[]).find(b=>b.id===id.slice(6))?.pack.name||'已移除看板':cardName(id);},
  board(id=this.data.kind) {return id.startsWith('board:')?(this.state.boards||[]).find(b=>b.id===id.slice(6)):null;},
  currentPhoto() { if(this.editingPhoto)return this.editingPhoto;return this.state.photos.find(photo => photo.id === this.state.photoId) || null; },
  canRefresh(kind) {
    const board=this.board(kind);
    if(board)return !!board.manifest||isLive(board.origin)||!!board.pack.templates[board.kind]?.sources?.length;
    if(kind.startsWith('scene:'))return true;
    const template=this.state.layout?.templates[kind];
    if (kind === 'custom' && this.state.customBlocks?.includes('weather')) return true;
    return feedKinds.includes(kind) || (template && needsWeather(template)) || false;
  },
  imageCard(kind) { return kind === 'photo' ? this.currentPhoto() : this.state.artwork?.[kind]; },
  async artworkAction() {
    const kind=this.data.kind;
    if (kind !== 'bing' || this.data.artworkBusy || this.data.busy) return;
    this.setData({artworkBusy:true});
    try {
      const item=await fetchArtwork(kind);
      const previous=this.state.artwork?.[kind];
      this.commit({artwork:{...this.state.artwork,[kind]:item}},false);
      if(this.state.history.some(h=>h.source?.photo?.path===previous?.path)) {}
      else if (previous) discardFile(previous.path);
      this.setData({status:item.credit || '壁纸已更新',crop:newCrop()});
      this.redraw();
    } catch (error) { this.setData({status:message(error)}); }
    finally { this.setData({artworkBusy:false}); }
  },
  async autoRefresh() {
    if (!this.state.online || !this.canRefresh(this.data.kind)) return;
    if(this.board())return this.refresh(true);
    if(this.data.kind.startsWith('scene:')){const saved=this.state.sceneCache?.[this.data.kind.slice(6)];if(!saved||Date.now()-(saved.savedAt||0)>1200000)return this.refresh(true);return;}
    const key = this.feedKind(this.data.kind);
    const ttl = ['quote','poem'].includes(key) ? 86400000 : 1200000;
    if (Date.now() - (this.state.updated?.[key] || 0) > ttl) await this.refresh(true);
  },
  feedKind(kind) { return feedKinds.includes(kind) ? kind : 'weather'; },
  async refresh(quiet = false) {
    const board=this.board();
    if(board) {
      if(this.data.fetching)return;
      this.setData({fetching:true});
      try {await this.updateBoard(board);this.redraw();this.setData({status:'已刷新云端看板'});}
      catch(error){this.setData({status:'更新失败，保留上次内容：'+message(error)});}
      finally{this.setData({fetching:false});}return;
    }
    if(this.data.kind.startsWith('scene:'))return this.randomScene();
    if (this.data.fetching || this.data.busy || !this.canRefresh(this.data.kind)) return;
    const key = this.feedKind(this.data.kind);
    const originalCity = this.state.city;
    const requestId = ++this.feedSequence;
    this.setData({fetching:true});
    try {
      const patch = await refreshContent(key,this.state);
      if (requestId === this.feedSequence && this.state.city === originalCity) {
        this.commit({...patch,updated:{...this.state.updated,[key]:Date.now()}});
        this.redraw();
        if (!quiet) this.setData({status:['内容已更新',this.providerNotice(this.data.kind)].filter(Boolean).join(' · ')});
      }
    } catch (error) {
      if (!quiet) this.setData({status:message(error) + ' · 保留现有内容'});
    } finally { this.setData({fetching:false}); }
  },
  refreshNow() { return this.refresh(); },
  navTo({currentTarget:{dataset:{id}}}) {
    if (id === this.data.nav) return;
    this.setData({nav:id,drawer:false,historyItem:null,...(!this.data.busy && {status:''})}, () => {
      wx.pageScrollTo({scrollTop:0,duration:0});
      if (id === 'cards' || id === 'settings') this.redraw();
    });
    if(id==='settings')this.storageUsage();
    if (id === 'settings' && this.state.autoLayout && !this.checkedLayout) {
      this.checkedLayout = true;
      this.checkLayout(null,true);
    }
  },
  cardSearch({detail}) {this.setData({searchCards:detail.value});this.applyView();},
  toggleSort() {this.setData({sorting:!this.data.sorting,searchCards:''});this.applyView();},
  async removeCard({currentTarget:{dataset:{id}}}) {
    if(this.data.sorting||this.data.busy)return;
    const answer=await call('showModal',{title:'移除「'+this.kindName(id)+'」？',content:'仅从侧栏移除，内容与计划保留，可从添加卡片恢复。'});
    if(!answer.confirm)return;
    this.commit({hiddenCards:[...new Set([...(this.state.hiddenCards||[]),id])]});
    if(this.data.kind===id)this.openKind(sidebar(this.state,cards,scenes)[0]?.id||'online');
  },
  toggleAddCards(){this.setData({addingCards:!this.data.addingCards});this.applyView();},
  addCard({currentTarget:{dataset:{id}}}) {
    this.commit({hiddenCards:(this.state.hiddenCards||[]).filter(k=>k!==id),
      sceneShortcuts:id.startsWith('scene:')?[...new Set([...(this.state.sceneShortcuts||[]),id])]:this.state.sceneShortcuts,
      cardOrder:[...sidebar(this.state,cards,scenes).map(c=>c.id),id]});
  },
  dragCardStart({currentTarget:{dataset:{id}},touches}) {
    if(!this.data.sorting)return;
    this.sortDrag={id,y:touches[0].clientY};this.setData({draggingCard:true});
    wx.createSelectorQuery().in(this).selectAll('.drawer-card').boundingClientRect(rows=>{this.sortRows=rows;}).exec();
    wx.vibrateShort?.({type:'light',fail(){}});
  },
  dragCardMove({touches}) {
    if(!this.sortDrag||!this.sortRows)return;
    const target=this.sortRows.find(r=>touches[0].clientY>=r.top&&touches[0].clientY<r.bottom);
    if(!target)return;
    const index=this.sortRows.indexOf(target),keys=sidebar(this.state,cards,scenes).map(c=>c.id);
    const moved=moveCard(keys,this.sortDrag.id,keys[index]);
    this.commit({cardOrder:moved});
  },
  dragCardEnd(){this.sortDrag=null;this.sortRows=null;this.setData({draggingCard:false});},
  async openCloud(){this.setData({cloudManager:true,drawer:false});if(this.data.catalog.length)return;await this.refreshCatalog();},
  closeCloud(){this.setData({cloudManager:false});},
  async refreshCatalog(){
    this.setData({catalogLoading:true});
    try {const rows=await cloudContent('catalog');this.catalog=rows;this.filterCatalog();}
    catch(error){this.setData({status:message(error)});}
    finally{this.setData({catalogLoading:false});}
  },
  catalogInput({detail}){this.setData({catalogQuery:detail.value});this.filterCatalog();},
  filterCatalog(){const q=this.data.catalogQuery||'';this.setData({catalog:(this.catalog||[]).filter(c=>(c.title+c.group+c.description).includes(q))});},
  async chooseCloud({currentTarget:{dataset:{url}}}){return this.importBoardLink(url);},
  async importBoardLink(url=this.state.layoutLink) {
    if(typeof url!=='string')url=this.state.layoutLink;
    if(this.data.catalogLoading)return;
    this.setData({catalogLoading:true});
    try {const result=await fetchBoard(url);this.pendingBoard=result;await this.openPreview(result.pack);this.setData({nav:'settings',cloudManager:false,pendingIndependent:true,status:result.errors?.length?'资料暂未更新，预览默认值：'+result.errors.join(' · '):''});}
    catch(error){this.setData({status:message(error)});}
    finally{this.setData({catalogLoading:false});}
  },
  async addBoard(result) {
    const existing=(this.state.boards||[]).find(b=>result.origin&&b.origin===result.origin);
    const id=existing?.id||Date.now().toString(36);
    const board={...result,id,kind:Object.keys(result.pack.templates)[0]};
    this.commit({boards:[...(this.state.boards||[]).filter(b=>b.id!==id),board],hiddenCards:(this.state.hiddenCards||[]).filter(k=>k!=='board:'+id)});
    this.pendingBoard=null;this.setData({previewPack:null,pendingIndependent:false,cloudManager:false});
    this.openKind('board:'+id);
  },
  async updateBoard(board, {commit=true}={}) {
    let resolved=board; const patch={};
    if(board.origin&&(isLive(board.origin)||board.manifest)) {
      const next=await fetchBoard(board.origin,this.state.boardValues?.[board.id]||{});
      if(next.errors?.length)throw Error(next.errors.join(' · '));
      resolved={...board,...next};
    } else if(board.manifest) {
      const next=await cloudContent('board',{manifest:board.manifest,values:this.state.boardValues?.[board.id]||{}});
      if(next.errors?.length)throw Error(next.errors.join(' · '));
      resolved={...board,...next};
    }
    const current=resolved;
    for(const source of current.pack.templates[current.kind].sources||[]) {
      if(['weather','quote','poem','history'].includes(source)){const next=await refreshContent(source,this.state);Object.assign(patch,{...next,providerUsage:{...patch.providerUsage,...next.providerUsage}});}
    }
    const result={...patch,boards:this.state.boards.map(b=>b.id===board.id?resolved:b)};
    if(commit)this.commit(result);return result;
  },
  editBoardFields() {
    const board=this.board();if(!board?.manifest)return;
    this.setData({fieldEditor:true,boardFields:Object.entries(board.manifest.fields||{}).map(([id,f])=>({
      id,label:f.label||id,type:f.type||'text',readonly:(board.manifest.feeds||[]).some(feed=>Object.prototype.hasOwnProperty.call(feed.bindings||{},id)),value:this.state.boardValues?.[board.id]?.[id]??board.values?.[id]??f.default??''
    }))});
  },
  boardFieldInput({detail,currentTarget:{dataset:{id}}}){this.setData({boardFields:this.data.boardFields.map(f=>f.id===id?{...f,value:detail.value}:f)});},
  closeFields(){this.setData({fieldEditor:false});},
  async saveFields() {
    const board=this.board();const values=Object.fromEntries(this.data.boardFields.filter(f=>!f.readonly).map(f=>[f.id,f.value]));
    this.commit({boardValues:{...this.state.boardValues,[board.id]:values}});
    this.setData({fieldEditor:false});await this.refresh();
  },
  historySource(kind,options={}) {
    const applied=options.appliedTone||options.tone||this.data.tone;
    const tone=applied?{...applied,adaptive:false}:applied;
    if(photoKinds.includes(kind))return {type:'photo',photo:options.photo||this.imageCard(kind),crop:options.scheduled?newCrop():this.data.crop,tone};
    if(kind==='online'||kind.startsWith('scene:'))return {type:'scene',item:options.scene||this.state.sceneItem,
      tone,theme:this.state.sceneTheme,ink:this.state.sceneInk,font:this.data.sceneFont};
    const content=this.cardSnapshot(this.state);
    return {type:'card',kind,content,board:this.board(kind)};
  },
  cardSnapshot(state) {
    const keys='weather hourly quote quoteBy poem poemNote todos custom countdowns historyToday scale spacing elementSpacing textSnap'.split(' ');
    return JSON.parse(JSON.stringify(Object.fromEntries(keys.filter(k=>state[k]!==undefined).map(k=>[k,state[k]]))));
  },
  async editHistory() {
    const item=this.data.historyItem,source=item?.source;
    this.setData({historyItem:null});
    if(source?.type==='photo'&&source.photo?.path){
      this.editingPhoto=source.photo;this.openKind('photo',{refresh:false});
      this.setData({tone:source.tone,crop:source.crop,photoControls:true,status:'已引用原照片与裁切、调色参数'});this.redraw();
    } else if(source?.type==='scene'&&source.item) {
      const scene=source.item;this.commit({sceneTheme:source.theme,sceneInk:source.ink,sceneFont:source.font},false);
      this.openKind('online',{refresh:false});this.commit({sceneItem:scene},false);
      this.setData({scene:scene.kind,sceneTitle:kinds[scene.kind].name,sceneItem:scene,lyrics:scene.lyrics||[],lyricRows:lyricRows(scene.lyrics||[]),
        lyricMode:scene.mode||'cover',lyricStart:scene.start??-1,lyricEnd:scene.end??-1,tone:source.tone,sceneFont:source.font,status:'已恢复原封面、歌词与调色参数'});
      this.redraw();
    } else if(source?.type==='card') {
      this.commit(this.cardSnapshot(source.content));
      if(source.board)this.commit({boards:[...(this.state.boards||[]).filter(b=>b.id!==source.board.id),source.board]});
      this.openKind(source.kind,{refresh:false});this.setData({status:'已恢复当次内容，联网更新暂停以便编辑'});this.editing();
    } else if(item?.path) {
      this.editingPhoto={id:'history',path:item.path,meta:{}};
      this.openKind('photo');this.setData({crop:newCrop(),photoControls:true,status:'旧记录未保存原素材，使用当次卡面编辑'});this.redraw();
    }
  },
  async storageUsage(){
    const files=await call('getSavedFileList').catch(()=>({fileList:[]}));
    const bytes=(files.fileList||[]).reduce((n,f)=>n+f.size,0);
    this.setData({storageInfo:{bytes:(bytes/1024/1024).toFixed(2),history:this.state.history.length,photos:this.state.photos.length}});
  },
  async clearHistory(){
    const answer=await call('showModal',{title:'清空发送历史？',content:'删除发送记录和卡面快照，保留相册原照片、看板与计划。'});
    if(!answer.confirm)return;
    const keep=new Set(this.state.photos.map(p=>p.path));
    for(const entry of this.state.history)if(!keep.has(entry.path))discardFile(entry.path);
    this.commit({history:[]});this.storageUsage();
  },

  keepOpen() {},
  toggleDrawer() { this.setData({drawer:!this.data.drawer}); },
  selectKind({currentTarget:{dataset:{id}}}) { if(!this.data.sorting)this.openKind(id); },
  openKind(id,{refresh=true}={}) {
    if (id === 'ai') return;
    this.feedSequence++;this.sceneSequence++;this.setData({sceneLoading:false});
    if(id!=='photo')this.editingPhoto=null;
    this.commit({kind:id},false);
    this.setData({nav:'cards',drawer:false,kind:id,title:this.kindName(id),refreshable:this.canRefresh(id),editor:false,photoControls:false,
      ...(!this.data.busy && {status:''}),
      imageKind:photoKinds.includes(id),sceneShortcut:id.startsWith('scene:'),isCustomBoard:!!this.board(id)?.manifest,
      draftScale:this.state.scale,draftSpacing:this.state.spacing,draftElement:this.state.elementSpacing,draftSnap:this.state.textSnap,
      tone:imageTone(this.state,id==='online'||id.startsWith('scene:')),toneNote:''},
    () => wx.pageScrollTo({scrollTop:0,duration:0}));
    if(id.startsWith('scene:')) {
      const category=id.slice(6),saved=this.state.sceneCache?.[category];
      this.setData({scene:category,sceneTitle:kinds[category].name,sceneItem:saved||null,lyrics:saved?.lyrics||[],lyricRows:lyricRows(saved?.lyrics||[]),lyricMode:saved?.mode||'cover',lyricStart:saved?.start??-1,lyricEnd:saved?.end??-1});
    }
    this.updateProviderRows();
    this.updateImageEditor();
    this.redraw();
    if(refresh)this.autoRefresh();
  },
  queueRender(operation) {
    const work = this.renderQueue.catch(() => {}).then(() => {
      if (!this.canvas) throw new Error('画布正在准备');
      return operation();
    });
    this.renderQueue = work;
    return work;
  },
  redraw(live = false) {
    if (live && this.drawTimer) return;
    clearTimeout(this.drawTimer);
    const {nav,previewPack,presetEditor}=this.data;
    if (!this.canvas || this.data.busy || (nav !== 'cards' && !(nav === 'settings' && (previewPack || presetEditor)))) return;
    this.drawTimer=setTimeout(() => {
      this.drawTimer=null;
      if (this.data.busy) return;
      if (this.previewQueued) { this.previewDirty=true; return; }
      this.previewQueued=true;
      this.queueRender(() => this.draw(this.data.kind,{pack:this.data.previewPack})).then(() => {
        this.setData({ready:true});
      }).catch(error => this.setData({ready:true,status:message(error)})).finally(() => {
        this.previewQueued=false;
        if (this.previewDirty && !this.unloaded) { this.previewDirty=false; this.redraw(true); }
      });
    },live ? 70 : 100);
  },
  async draw(kind, options = {}) {
    const board=this.board(kind);
    if(board&&!options.pack) {options={...options,boardPack:board.pack};kind=board.kind;}
    const canvas=this.canvas;
    const ctx=canvas.getContext('2d');
    ctx.save();
    try {
      ctx.fillStyle='#fff'; ctx.fillRect(0,0,W,H);
      const pack=options.pack;
      if (pack && this.data.nav === 'settings') kind=this.data.packKind;
      if (!options.scheduled && this.data.nav === 'settings' && !pack && this.data.presetEditor) {
        const photo=this.currentPhoto() || {path:'/assets/sample.jpg',meta:{}};
        const {bitmap,renderPhoto}=await this.photoBitmap(photo);
        drawPhoto(canvas,bitmap,renderPhoto,{crop:newCrop(),tone:this.data.previewTone,caption:false,captionSize:100},true);
      } else if (photoKinds.includes(kind)) {
        const photo=options.photo || this.imageCard(kind);
        if (!photo) return this.drawEmpty(ctx,kind === 'photo' ? '选一张照片开始' : kind === 'bing' ? '获取今日壁纸' : '填写提示词生成图片');
        const {bitmap,renderPhoto}=await this.photoBitmap(photo);
        const appliedTone=drawPhoto(canvas,bitmap,renderPhoto,{
          crop:options.scheduled ? newCrop() : this.data.crop,
          tone:options.tone || (options.scheduled ? imageTone(this.state) : this.data.tone),
          caption:kind === 'photo' && this.state.caption,captionSize:this.state.captionSize,captionFields:this.state.captionFields,
        },this.data.sixColors || !!options.scheduled);
        options.appliedTone=appliedTone;
        if (!options.scheduled) this.showAppliedTone(appliedTone);
      } else if (kind === 'online' || kind.startsWith('scene:')) {
        const item=options.scene || this.data.sceneItem;
        if (!item) return this.drawEmpty(ctx,'搜索或抽一张在线卡片');
        const sceneKind=item.kind || this.data.scene;
        this.decodedPhoto=null;
        if (this.artworkUrl !== (item.artwork || '')) {
          this.artwork=null;
          this.coverTheme=null;
          this.artworkUrl=null;
          if(item.artwork&&!item.localArtwork) {
            const path=await publicImage(item.artwork).catch(error=>item.artworkFallback?publicImage(item.artworkFallback):Promise.reject(error));
            item.localArtwork=await rememberFile(path);
            if(!options.scheduled && this.data.sceneItem?.id===item.id && this.data.scene===sceneKind){this.setData({sceneItem:{...item}});this.saveScene();}
          }
          this.artwork=item.localArtwork?await image(canvas,item.localArtwork):null;
          this.artworkUrl = item.artwork || '';
          if (this.artwork && wx.createOffscreenCanvas) {
            try { this.coverTheme=analyzeCover(this.artwork,wx.createOffscreenCanvas({type:'2d',width:128,height:128})); }
            catch { /* The cover is still usable without automatic color analysis. */ }
          }
        }
        const lyrics=options.scheduled ? [] : this.data.lyrics.slice(
          Math.min(this.data.lyricStart,this.data.lyricEnd), Math.max(this.data.lyricStart,this.data.lyricEnd)+1,
        );
        const selected=(!options.scheduled && this.data.lyricStart >= 0) ? lyrics : [];
        const art=this.artwork;
        const auto=this.coverTheme;
        const tone=options.scheduled ? imageTone(this.state,true) : this.data.tone;
        const mode=options.scheduled ? 'cover' : this.data.lyricMode;
        const style=mode === 'coverLine' ? 'single' : mode;
        const manualTheme=this.state.sceneTheme;
        const theme=manualTheme && manualTheme !== 'auto' ? manualTheme : auto?.color || '#000';
        const {imageBounds,appliedTone}=paint(canvas,sceneKind,item,art,style === 'single' ? selected.slice(0,1) : selected,
          tone,style,{theme,ink:this.state.sceneInk || 'auto',crop:auto?.crop,
            fontScale:(options.scheduled ? this.state.sceneFont || 140 : this.data.sceneFont || 140)/100,
            autoFont:this.data.sceneAutoFont !== false});
        if (imageBounds && (options.scheduled || this.data.sixColors)) panel(canvas,imageBounds);
        options.appliedTone=appliedTone;
        if (!options.scheduled) this.showAppliedTone(appliedTone);
      } else {
        this.decodedPhoto=null;
        this.artwork=null;
        this.artworkUrl=null;
        this.coverTheme=null;
        const state={...this.state,elementSpacing:options.scheduled?this.state.elementSpacing:this.data.draftElement,now:new Date()};
        const scale=(options.scheduled ? state.scale : this.data.draftScale) / 100;
        const spacing=(options.scheduled ? state.spacing : this.data.draftSpacing) / 100;
        const template=(options.boardPack || pack || state.layout)?.templates[kind] || builtinWeather[kind] ||
          (kind === 'custom' ? this.customLayout(state) : null);
        templates.setLayout(scale,spacing);
        if (template) renderPack(ctx,template,state,{scale,spacing});
        else (painters[kind] || painters.summary)(ctx,state);
        finishGraphics(ctx,undefined,options.scheduled?this.state.textSnap:this.data.draftSnap??this.state.textSnap);
      }
    } finally { ctx.restore(); }
  },
  async photoBitmap(photo) {
    this.artwork=null;
    this.artworkUrl=null;
    this.coverTheme=null;
    if (this.decodedPhoto?.path !== photo.path) {
      this.decodedPhoto=null;
      const file=await previewFile(photo.path);
      this.decodedPhoto={path:photo.path,bitmap:await image(this.canvas,file.path),orientation:file.orientation};
    }
    const {bitmap,orientation}=this.decodedPhoto;
    return {bitmap,renderPhoto:orientation ? {...photo,meta:{...photo.meta,orientation}} : photo};
  },
  drawEmpty(ctx,label) {
    ctx.fillStyle='#172921'; ctx.font='700 24px sans-serif'; ctx.textAlign='center';
    ctx.fillText(label,W/2,H/2);
  },

  customLayout(state) {
    if (!state.customBlocks?.length) return null;
    let y=26;
    const blocks=state.customBlocks.map(id => blockTypes.find(block => block.id===id));
    const total=blocks.reduce((sum,block) => sum+block.height,0);
    const available=740-10*(blocks.length-1);
    const scale=Math.min(1,available/total);
    return {nodes:blocks.map(block => {
      const height=Math.floor(block.height*scale);
      const node={type:'block',blockType:block.id,x:32,y,width:464,height,
        textSize:block.id === 'title' ? 32 : 22,
        ...(block.id === 'text' ? {text:'{{customText}}'} : {}),
        ...(block.id === 'qr' ? {text:state.custom?.qr,centered:true} : {}),
      };
      y+=height+10;
      return node;
    })};
  },

  editing() {
    const state=this.state;
    this.setData({editor:!this.data.editor,edit:{
      city:state.city,quote:state.quote,quoteBy:state.quoteBy,todos:state.todos.join('\n'),
      countdowns:state.countdowns.map(item=>item.name+'，'+item.date).join('\n'),
      title:state.poem.title,author:state.poem.author,dynasty:state.poem.dynasty,
      lines:state.poem.lines.join('\n'),note:state.poemNote,customTitle:state.custom.title,
      customLines:state.custom.lines.join('\n'),qr:state.custom.qr,
      blocks:(state.customBlocks || []).map(id=>({id,name:blockName(id)})),
    }});
  },
  editInput({detail,currentTarget:{dataset:{key}}}) { this.setData({['edit.'+key]:detail.value}); },
  editBlock({currentTarget:{dataset:{id,index,action}}}) {
    const blocks=this.data.edit.blocks.slice();
    if (action === 'add') {
      if (blocks.length >= 8) { wx.showToast({title:'最多添加 8 个组件',icon:'none'}); return; }
      blocks.push({id,name:blockName(id)});
    } else if (action === 'remove') blocks.splice(index,1);
    else {
      const target=index+(action === 'up' ? -1 : 1);
      if (target < 0 || target >= blocks.length) return;
      [blocks[index],blocks[target]]=[blocks[target],blocks[index]];
    }
    this.setData({'edit.blocks':blocks});
  },
  saveEdit() {
    const e=this.data.edit;
    const countdowns=trimLines(e.countdowns).flatMap(line => {
      const [name,date]=line.split(/[,，]/).map(part=>part.trim());
      return name && /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? [{name,date}] : [];
    });
    this.commit({city:e.city.trim() || this.state.city,quote:e.quote.trim(),quoteBy:e.quoteBy.trim(),
      todos:trimLines(e.todos),countdowns,poem:{title:e.title,author:e.author,dynasty:e.dynasty,lines:trimLines(e.lines)},
      poemNote:e.note,custom:{title:e.customTitle,lines:trimLines(e.customLines),qr:e.qr.trim()},
      customBlocks:e.blocks.map(block=>block.id)});
    this.setData({editor:false,refreshable:this.canRefresh(this.data.kind)});
    this.redraw();
  },
  toggleLayout() { this.setData({layoutEditor:!this.data.layoutEditor}); },
  updateImageEditor() { this.setData(selectedEditorTool(this.data)); },
  selectEditorTool({currentTarget:{dataset:{id}}}) {
    if (!this.data.editorTools.some(tool=>tool.id===id)) return;
    this.setData({editorTool:id});
  },
  togglePhoto() {
    const open=!this.data.photoControls;
    this.setData({photoControls:open,...selectedEditorTool(this.data)}, () => {
      if (open) wx.pageScrollTo({scrollTop:0,duration:0});
    });
  },
  changeLayout({detail,currentTarget:{dataset:{key}}}) {
    this.setData({[key]:detail.value});
    const globalKey={draftScale:'scale',draftSpacing:'spacing',draftElement:'elementSpacing',draftSnap:'textSnap',sceneFont:'sceneFont'}[key];
    if(globalKey)this.commit({[globalKey]:detail.value},false);
    this.redraw();
  },
  async addPhotos() {
    if (this.data.busy || this.data.importingPhotos) return;
    try {
      const result=await call('chooseMedia',{count:9, mediaType:['image'],sourceType:['album','camera'],sizeType:['original']});
      await this.importPhotos(result.tempFiles);
    } catch (error) {
      if (!/cancel/i.test(message(error))) this.setData({status:message(error)});
    }
  },
  async chatPhotos() {
    if (this.data.busy || this.data.importingPhotos) return;
    try {
      const result=await call('chooseMessageFile',{count:9,type:'image'});
      await this.importPhotos(result.tempFiles,{chat:true});
    } catch(error) { if (!/cancel/i.test(message(error))) this.setData({status:message(error)}); }
  },
  async consumeMaterials() {
    if (!this.visible || !this.canvas || this.data.busy || this.data.scanning ||
        this.data.importingPhotos || this.planRunning || this.consumingMaterials) return false;
    this.consumingMaterials=true;
    let consumed=false;
    try {
      while (this.visible && !this.unloaded && materialInbox.hasPending()) {
        const batch=materialInbox.take();
        consumed=true;
        if (!batch.files.length) { this.setData({status:'未收到可编辑的图片，请在聊天图片中选择用土豆片打开'}); continue; }
        await this.importPhotos(batch.files,{chat:true,skipped:batch.skipped});
      }
    } finally { this.consumingMaterials=false; }
    return consumed;
  },
  async importPhotos(files,{chat=false,skipped=0}={}) {
    if (this.data.busy || this.data.importingPhotos) return;
    this.setData({importingPhotos:true,status:chat?'正在接收聊天图片…':'正在导入图片…'});
    let added=[];
    try {
      const result=await importPhotoFiles(files,this.state.photos);
      added=result.added;
      if (this.unloaded) { added.forEach(photo=>discardFile(photo.path)); return; }
      if (!added.length) { this.setData({status:result.errors.join('；') || '未收到图片'}); return; }
      this.commit({photos:result.photos});
      added=[]; // Files are now owned by the saved album.
      this.editingPhoto=null;
      this.setData({previewPack:null,presetEditor:false,cloudManager:false,fieldEditor:false,planEditor:false,historyItem:null});
      this.showPhoto(chat?result.added[0]:result.added[result.added.length-1],true);
      const notices=[chat?'已接收'+result.added.length+'张聊天图片，可裁切调色后推送':'已添加'+result.added.length+'张图片'];
      if (result.added.length>1 && chat) notices.push('其余图片可在相册切换');
      if (skipped) notices.push('已跳过'+skipped+'项重复或不支持的素材');
      notices.push(...result.errors);
      this.setData({photoControls:chat || this.data.photoControls,status:notices.join(' · ')});
      this.redraw();
    } catch(error) {
      added.forEach(photo=>discardFile(photo.path));
      if (!this.unloaded) this.setData({status:'图片导入失败：'+message(error)});
    } finally { if (!this.unloaded) this.setData({importingPhotos:false}); }
  },
  choosePhoto({currentTarget:{dataset:{id}}}) {
    this.editingPhoto=null;
    const photo=this.state.photos.find(entry=>entry.id === id);
    if (photo) this.showPhoto(photo,true);
  },
  showPhoto(photo, open) {
    this.commit({photoId:photo.id});
    this.setData({photo,crop:newCrop()});
    if (open) this.openKind('photo');
    this.redraw();
    if (photo.meta?.coordinates && !photo.meta.city && this.state.lookupCity && !this.locationBusy?.has(photo.id)) {
      this.locationBusy ||= new Set();
      this.locationBusy.add(photo.id);
      resolveCity(photo.meta).then(city => {
        const images=this.state.photos;
        if (!city || !images.some(entry => entry.id === photo.id)) return;
        const updated={...photo,meta:{...photo.meta,city}};
        this.commit({photos:images.map(entry=>entry.id === photo.id ? updated : entry)});
        if (this.state.photoId === photo.id) {
          this.setData({photo:updated});
          this.redraw();
        }
      }).catch(()=>{}).finally(()=>this.locationBusy.delete(photo.id));
    }
  },
  drawPhotoRandom() {
    const candidates=this.state.photos.filter(photo=>photo.id !== this.state.photoId);
    const photos=candidates.length ? candidates : this.state.photos;
    if (!photos.length) { this.setData({status:'先添加照片再抽取'}); return; }
    this.showPhoto(photos[Math.floor(Math.random()*photos.length)],true);
  },
  async removePhoto({currentTarget:{dataset:{id}}}) {
    if (this.data.busy || this.data.importingPhotos) return;
    const answer=await call('showModal',{title:'移除照片',content:'将从小程序相册移除这一张。'});
    if (!answer.confirm) return;
    const old=this.state.photos.find(item=>item.id === id);
    const photos=this.state.photos.filter(item=>item.id !== id);
    const photoId=this.state.photoId === id ? photos[0]?.id || '' : this.state.photoId;
    this.commit({photos,photoId});
    if(!this.state.history.some(h=>h.source?.photo?.path===old?.path))discardFile(old?.path);
    this.setData({photo:this.currentPhoto()});
    this.redraw();
  },
  changeCrop({detail,currentTarget:{dataset:{id}}}, live = false) {
    this.setData({['crop.'+id]:detail.value});
    this.redraw(live);
  },
  cropChanging(event) { this.changeCrop(event,true); },
  touchPhotoStart({touches}) {
    if (this.data.photoControls && this.data.editorTool !== 'crop') return;
    if (!this.data.imageKind || !this.imageCard(this.data.kind) || !touches.length) return;
    this.dragPhoto={crop:{...this.data.crop},x:touches[0].x,y:touches[0].y,
      distance:touches.length > 1 ? Math.hypot(touches[0].x-touches[1].x,touches[0].y-touches[1].y) : 0};
  },
  touchPhotoMove({touches}) {
    const drag=this.dragPhoto;
    if (!drag || !touches.length || this.data.busy) return;
    if (touches.length > 1 && drag.distance > 0) {
      const distance=Math.hypot(touches[0].x-touches[1].x,touches[0].y-touches[1].y);
      this.setData({'crop.zoom':Math.min(400,Math.max(100,Math.round(drag.crop.zoom*distance/drag.distance)))});
    } else if (!drag.distance) {
      const clamp=value=>Math.min(100,Math.max(-100,value));
      this.setData({'crop.x':clamp(drag.crop.x+touches[0].x-drag.x),'crop.y':clamp(drag.crop.y+touches[0].y-drag.y)});
    }
    this.redraw();
  },
  touchPhotoEnd() { this.dragPhoto=null; },
  toneChange({detail,currentTarget:{dataset:{id}}}, live = false) {
    if (this.data.nav === 'settings') {
      this.setData({['previewTone.'+id]:detail.value});
    } else this.setData({['tone.'+id]:detail.value,'tone.adaptive':false,toneNote:'已转为手动微调'});
    this.redraw(live);
  },
  toneChanging(event) { this.toneChange(event,true); },
  useTone({currentTarget:{dataset:{id}}}) {
    this.setData({tone:presetTone(this.state,id),toneNote:''});
    this.redraw();
  },
  autoTone() {
    if (this.data.busy || this.data.importingPhotos) return;
    this.setData({tone:{...adaptive},toneNote:'正在分析原图…'});
    this.redraw();
  },
  showAppliedTone(tone) {
    if (!tone?.adaptive || !this.data.tone.adaptive) return;
    if (JSON.stringify(tone)!==JSON.stringify(this.data.tone)) this.setData({tone,toneNote:'自适应 · '+tone.reason+'，滑动参数可手动微调'});
  },
  switchSix({detail}) { this.setData({sixColors:detail.value}); this.redraw(); },

  selectScene({currentTarget:{dataset:{id}}}) {
    if(this.data.sceneShortcut){this.openKind('scene:'+id);return;}
    this.sceneSequence++;
    const saved=this.state.sceneCache?.[id];
    this.setData({scene:id,sceneTitle:kinds[id].name,sceneResults:[],sceneItem:saved||null,lyrics:saved?.lyrics||[],lyricRows:lyricRows(saved?.lyrics||[]),lyricStart:saved?.start??-1,lyricEnd:saved?.end??-1,lyricMode:saved?.mode||'cover',query:'',status:'',
      tone:imageTone(this.state,true),toneNote:'',sceneLoading:false});
    this.updateProviderRows();this.updateImageEditor();this.redraw();
  },
  queryInput({detail}) { this.setData({query:detail.value});this.updateProviderRows(); },
  searchScene() { return this.loadSceneResults(false); },
  randomScene() { return this.loadSceneResults(true); },
  async pickScene(kind, items) {
    if (!items.length) throw new Error('该类别暂无结果');
    const unused=items.filter(item=>!this.seenScene.has(item.id));
    if (!unused.length) for (const item of items) this.seenScene.delete(item.id);
    const pool=unused.length ? unused : items;
    const item=pool[Math.floor(Math.random()*pool.length)];
    this.seenScene.add(item.id);
    this.commit({seenScene:[...this.seenScene].slice(-240)},false);
    return {...item,kind};
  },
  async loadSceneResults(random) {
    const seq=++this.sceneSequence;
    const kind=this.data.scene;
    this.setData({sceneLoading:true,status:''});
    try {
      const items=await withDeadline(random ? randomItems(kind,preferredFor(this.state,kind)) : findItems(kind,this.data.query,preferredFor(this.state,kind)),18000);
      if (seq !== this.sceneSequence) return;
      if (random || kinds[kind].action) {const item=await this.pickScene(kind,items);if(seq===this.sceneSequence)this.showScene(item);}
      else this.setData({sceneResults:items.slice(0,30),status:items.length ? (items[0]?.requestProvider?.fallback?usageText(items[0].requestProvider):'') : '未找到相关结果'});
    } catch (error) { if (seq === this.sceneSequence) this.setData({status:message(error)}); }
    finally { if (seq === this.sceneSequence) this.setData({sceneLoading:false}); }
  },
  chooseScene({currentTarget:{dataset:{index}}}) {
    const item=this.data.sceneResults[index];
    if (item) this.showScene({...item,kind:this.data.scene});
  },
  showScene(item) {
    this.setData({sceneItem:item,sceneResults:[],lyrics:[],lyricRows:[],lyricMode:'cover',lyricStart:-1,lyricEnd:-1,status:item.requestProvider?.fallback?usageText(item.requestProvider):''});
    this.updateProviderRows();this.saveScene();
    this.redraw();
  },
  saveScene() {
    if (!this.data.sceneItem) return;
    const sceneItem={...this.data.sceneItem,savedAt:Date.now(),lyrics:this.data.lyrics,mode:this.data.lyricMode,start:this.data.lyricStart,end:this.data.lyricEnd};
    this.commit({sceneItem,sceneCache:{...this.state.sceneCache,[this.data.scene]:sceneItem}},false);
  },
  async lyricStyle({currentTarget:{dataset:{id}}}) {
    this.setData({lyricMode:id,lyricStart:-1,lyricEnd:-1});
    this.saveScene();
    this.redraw();
    if (id === 'cover' || this.data.lyrics.length || this.data.lyricLoading) return;
    const item=this.data.sceneItem;
    this.setData({lyricLoading:true});
    try {
      const lyrics=await songLyrics(item);
      if (item.id === this.data.sceneItem?.id) {
        this.setData({lyrics,lyricRows:lyricRows(lyrics),status:lyrics.length ? '' : '这首歌暂无歌词'});
        this.saveScene();
      }
    } catch (error) { this.setData({status:message(error)}); }
    finally { this.setData({lyricLoading:false}); }
  },
  chooseLyric({currentTarget:{dataset:{index}}}) {
    const single=this.data.lyricMode === 'coverLine';
    if (single || !this.data.pickingEnd) this.setData({lyricStart:index,lyricEnd:index,pickingEnd:!single});
    else this.setData({lyricEnd:index,pickingEnd:false});
    this.saveScene();
    this.redraw();
  },
  sceneColor({currentTarget:{dataset:{id}}}) { this.commit({sceneTheme:id}); this.redraw(); },
  sceneInk({currentTarget:{dataset:{id}}}) { this.commit({sceneInk:id}); this.redraw(); },
  sceneFontMode({detail}) { this.setData({sceneAutoFont:detail.value}); this.redraw(); },

  async discover(includeAll) {
    if (this.data.scanning || this.data.busy) return;
    this.setData({scanning:true,devices:[],scanEmpty:false,scanPermission:false,status:'',scanStatus:'正在查找卡片…'});
    try {
      const devices=await scanCards(items=>this.setData({devices:items}),includeAll);
      this.setData({scanEmpty:!devices.length,scanStatus:devices.length ? '选择要推送的卡片' : '暂未找到设备。请唤醒卡片或查找所有设备。'});
    } catch (error) {
      this.setData({scanStatus:message(error),scanPermission:!!error.canOpenMiniProgramSettings});
    }
    finally { this.setData({scanning:false}); }
  },
  scan() { return this.discover(false); },
  scanAll() { return this.discover(true); },
  scanAfterSettings({detail}) {
    if (detail.authSetting?.['scope.bluetooth']) return this.scan();
  },
  selectDevice({currentTarget:{dataset:{id}}}) {
    if (this.data.busy) return;
    const selected=this.data.devices.find(device=>device.id === id);
    if (selected) {
      this.commit({device:selected});
      this.setData({scanStatus:''});
    }
  },
  async pair() {
    if (!this.state.device || this.data.scanning || this.data.busy) return;
    this.setData({busy:true,status:'正在验证连接，请留意系统配对提示'});
    try {
      const result=await verify(this.state.device,status=>this.setData({status}));
      this.setData({status:'连接验证通过 · 电量 '+result.battery+'%'});
    } catch (error) { this.setData({status:message(error)}); }
    finally { this.setData({busy:false}); }
  },
  snapshot() {
    return call('canvasToTempFilePath',{canvas:this.canvas,width:W,height:H,destWidth:W,destHeight:H})
      .then(result=>rememberFile(result.tempFilePath)).catch(()=>'');
  },
  send() { return this.sendKind(this.data.kind); },
  async sendKind(kind, options = {}) {
    if (this.data.busy || this.data.scanning || this.data.artworkBusy || this.data.importingPhotos) return;
    if (!this.state.device) { this.setData({nav:'settings',status:'请先扫描并选择墨水屏'}); return; }
    if (photoKinds.includes(kind) && !options.photo && !this.imageCard(kind) && !options.replay && !(options.scheduled && kind === 'bing')) {
      this.setData({status:'请先准备图片'}); return;
    }
    if (kind === 'online' && !this.data.sceneItem && !options.replay) {
      this.setData({status:'请先搜索或抽取一张在线卡片'}); return;
    }
    this.setData({busy:true,progress:0,status:'正在准备卡片…'});
    clearTimeout(this.drawTimer);
    let path='', confirmed=false, detail;
    try {
      if (wx.setKeepScreenOn) wx.setKeepScreenOn({keepScreenOn:true,fail() {}});
      if(!options.prepared&&this.board(kind)&&options.scheduled)await this.updateBoard(this.board(kind));
      if (!options.prepared && options.scheduled && this.state.online && this.canRefresh(kind)&&!this.board(kind)) {
        await refreshContent(this.feedKind(kind),this.state,{strict:true}).then(patch=>this.commit(patch));
      }
      if (kind.startsWith('scene:') && !options.scene && !options.replay) {
        const category=kind.slice(6);
        options.scene=await this.pickScene(category,await randomItems(category,preferredFor(this.state,category)));
      }
      if (options.scheduled && kind === 'bing' && !options.replay) {
        options.photo=await fetchArtwork(kind,this.state).catch(() => this.imageCard(kind));
        if (!options.photo) throw new Error('壁纸暂时不可用');
      }
      const payload=await this.queueRender(async () => {
        if (options.replay) {
          const bitmap=await image(this.canvas,options.replay);
          this.canvas.getContext('2d').drawImage(bitmap,0,0,W,H);
        } else await this.draw(kind,options);
        path=await this.snapshot();
        return buildPayloads(this.canvas.getContext('2d').getImageData(0,0,W,H)).payload;
      });
      if (options.scheduled && !this.visible) throw new Error('小程序已离开前台，未启动蓝牙推送');
      const result=await push(this.state.device,payload,status=>this.setData({status}),
        progress=>this.setData({progress:Math.round(progress*100)}));
      confirmed=result.acked;
      detail=[confirmed ? '已收到显影确认' : '数据已写入，等待显影超时',this.providerNotice(kind,options.scene)].filter(Boolean).join(' · ');
    } catch (error) { detail=message(error); }
    finally {
      if (wx.setKeepScreenOn) wx.setKeepScreenOn({keepScreenOn:false,fail() {}});
      const history=[{id:String(Date.now()),time:stamp(new Date())+' '+clock(new Date()),kind,
        title:this.kindName(kind),path,confirmed,detail,source:options.replay?options.source:(options.source || this.historySource(kind,options))},...this.state.history];
      const expired=history.splice(18);
      try { this.commit({history}); expired.forEach(item=>discardFile(item.path)); }
      finally {
        this.setData({busy:false,status:detail || '发送已结束'});
        this.redraw();
      }
    }
  },
  showHistory({currentTarget:{dataset:{id}}}) {
    this.setData({historyItem:this.state.history.find(item=>item.id === id)});
  },
  closeHistory() { this.setData({historyItem:null}); },
  resend() {
    const item=this.data.historyItem;
    if (item?.path) this.sendKind(item.kind,{replay:item.path,source:item.source});
  },

  addPlan() {
    const plan=freshPlan();
    this.setData({planEditor:true,plan:{...plan,kindsMap:pickedKinds(plan.kinds)}});
  },
  editPlan({currentTarget:{dataset:{id}}}) {
    const plan=this.state.plans.find(item=>item.id===id);
    this.setData({planEditor:true,plan:{...plan,kindsMap:pickedKinds(plan.kinds)}});
  },
  planInput({detail,currentTarget:{dataset:{key}}}) {
    this.setData({['plan.'+key]:key==='interval' ? Number(detail.value) : detail.value});
  },
  planDay({currentTarget:{dataset:{id}}}) { this.setData({'plan.days':id}); },
  planType({currentTarget:{dataset:{id}}}) { this.setData({'plan.interval':id==='interval' ? 60 : 0}); },
  planKinds({detail}) { this.setData({'plan.kinds':detail.value,'plan.kindsMap':pickedKinds(detail.value)}); },
  closePlan() { this.setData({planEditor:false}); },
  savePlan() {
    const {kindsMap,...plan}=this.data.plan;
    if (!plan.kinds.length) { this.setData({status:'请至少选一张卡片'}); return; }
    const item={...plan,id:plan.id || String(Date.now()),interval:plan.interval ? Math.max(5,Math.min(1440,plan.interval)) : 0};
    this.commit({plans:[...this.state.plans.filter(entry=>entry.id!==item.id),item]});
    this.closePlan();
  },
  async removePlan() {
    const answer=await call('showModal',{title:'删除该计划'});
    if (!answer.confirm) return;
    this.commit({plans:this.state.plans.filter(entry=>entry.id!==this.data.plan.id)});
    this.closePlan();
  },
  async checkSchedule() {
    if (!this.visible || !this.canvas || this.data.busy || this.data.importingPhotos || this.consumingMaterials || !this.state.device ||
        this.data.scanning || this.data.artworkBusy || this.planRunning) return;
    const now=new Date();
    const plans=duePlans(this.state.plans,now);
    if (!plans.length) return;
    this.planRunning=true;
    try {
      for (const plan of plans) {
        if (!this.visible || this.data.busy) break;
        this.commit({plans:this.state.plans.map(entry=>entry.id===plan.id?{...entry,last:stamp(now)+' '+clock(now)}:entry)});
        const planDeadline=Date.now()+55000;
        const kind=plan.kinds[Math.floor(Math.random()*plan.kinds.length)];
        const options={scheduled:true};
        let selected=kind;
        if(plan.kinds.length>1) {
          const candidates=[kind,...plan.kinds.filter(k=>k!==kind).sort(()=>Math.random()-.5)];
          let ready=false;
          for(const candidate of candidates) {
            if(!this.visible||Date.now()>=planDeadline)break;
            const started=Date.now();
            try {
              const patch=await withDeadline((async()=>{
                if(candidate.startsWith('scene:'))return {scene:await this.pickScene(candidate.slice(6),await randomItems(candidate.slice(6),preferredFor(this.state,candidate.slice(6))))};
                if(this.board(candidate))return {content:await this.updateBoard(this.board(candidate),{commit:false})};
                if(this.state.online&&this.canRefresh(candidate))return {content:await refreshContent(this.feedKind(candidate),this.state,{strict:true})};
                return {};
              })(),Math.min(15000,Math.max(1,planDeadline-Date.now())));
              if(!this.visible)break;
              if(patch.content)this.commit(patch.content);
              if(patch.scene)options.scene=patch.scene;
              selected=candidate;options.prepared=true;ready=true;break;
            } catch(error) {
              this.commit({history:[{id:Date.now()+'-fetch',time:stamp(now)+' '+clock(now),kind:candidate,title:this.kindName(candidate),confirmed:false,
                detail:'获取失败：'+message(error)+' · '+Math.round((Date.now()-started)/1000)+'秒 · 换另一张'},...this.state.history].slice(0,30)});
            }
          }
          if(!ready)continue;
        }
        if (selected==='photo' && this.state.photos.length) {
          const pool=this.state.photos.filter(photo=>photo.id!==this.state.lastScheduledPhoto);
          options.photo=pool.length ? pool[Math.floor(Math.random()*pool.length)] : this.state.photos[0];
        }
        this.commit({plans:this.state.plans.map(entry=>entry.id===plan.id ? {...entry,last:stamp(now)+' '+clock(now)} : entry),
          lastScheduledPhoto:options.photo?.id || this.state.lastScheduledPhoto});
        await this.sendKind(selected,options);
      }
    } finally { this.planRunning=false; }
  },
  settingsInput({detail,currentTarget:{dataset:{key}}}) {
    const value=detail.value;
    this.commit({[key]:value});
    if (key === 'layoutLink') this.setData({layoutUpdate:null});
  },
  setCaptionField({detail,currentTarget:{dataset:{id}}}) {
    this.commit({captionFields:{...this.state.captionFields,[id]:detail.value}});
    this.redraw();
  },
  showPreset({currentTarget:{dataset:{id}}}) {
    this.setData({presetEditor:true, previewPack:null, presetId:id,previewTone:presetTone(this.state,id)});
    this.redraw();
    wx.pageScrollTo({scrollTop:0,duration:200});
  },
  savePreset() {
    this.commit({presets:{...this.state.presets,[this.data.presetId]:this.data.previewTone}});
    this.setData({status:'已保存 '+presets.find(item=>item.id===this.data.presetId).name+' 预设'});
  },
  resetPreset() {
    const others={...this.state.presets};
    delete others[this.data.presetId];
    this.commit({presets:others});
    this.setData({previewTone:presetTone(this.state,this.data.presetId),status:'已恢复该预设'});
    this.redraw();
  },
  defaultPreset({currentTarget:{dataset:{key}}}) {
    this.savePreset();
    this.commit({[key]:this.data.presetId});
  },
  async checkLayout(_, quiet = false) {
    if (this.data.layoutLoading) return;
    this.setData({layoutLoading:true});
    try {
      const pack=await fetchPack(this.state.layoutLink);
      const current=this.state.layout;
      if (current && Object.entries(pack.templates).every(([key,value]) =>
        JSON.stringify(current.templates[key]) === JSON.stringify(value))) {
        this.setData({layoutUpdate:null});
        if (!quiet) this.setData({status:'当前版式已是最新'});
      } else this.setData({layoutUpdate:pack,status:quiet ? this.data.status : '发现更新，可先预览'});
    } catch (error) { if (!quiet) this.setData({status:message(error)}); }
    finally { this.setData({layoutLoading:false}); }
  },
  async importLayout() {
    try {
      const result=await call('chooseMessageFile',{count:1,type:'file',extension:['json']});
      const source=wx.getFileSystemManager().readFileSync(result.tempFiles[0].path,'utf8');
      const data=JSON.parse(source);
      if(data.boardVersion===1) {const result=await cloudContent('board',{manifest:data});result.pack=parsePack(JSON.stringify(result.pack));this.pendingBoard={...result,manifest:data,origin:''};this.openPreview(result.pack);this.setData({pendingIndependent:true,status:result.errors?.join(' · ')||''});return;}
      await this.openPreview(parsePack(source));
    } catch (error) { if (!/cancel/i.test(message(error))) this.setData({status:message(error)}); }
  },
  previewUpdate() { if (this.data.layoutUpdate) return this.openPreview(this.data.layoutUpdate); },
  previewVersion({currentTarget:{dataset:{index}}}) {
    const entry=this.state.layouts[index];
    if (entry) return this.openPreview(entry.pack,true,entry.builtin);
  },
  openPreview(pack, restoring = false, restoreBuiltin = false) {
    const kinds=Object.keys(pack.templates).map(id=>({id,name:cardName(id)}));
    this.setData({previewPack:pack,packKinds:kinds,packKind:kinds[0].id,presetEditor:false,restoring,restoreBuiltin});
    this.redraw();
    wx.pageScrollTo({scrollTop:0,duration:200});
  },
  choosePackCard({currentTarget:{dataset:{id}}}) { this.setData({packKind:id}); this.redraw(); },
  closePreview() { this.pendingBoard=null;this.setData({previewPack:null,pendingIndependent:false}); this.redraw(); },
  async applyPack() {
    const preview=this.data.previewPack;
    if(this.data.pendingIndependent&&this.pendingBoard)return this.addBoard(this.pendingBoard);
    const layouts=this.state.layouts.slice();
    const current=this.state.layout || {name:'内置版式',templates:{summary:null}};
    layouts.unshift({at:stamp(new Date())+' '+clock(new Date()),pack:current,builtin:!this.state.layout});
    const layout=this.data.restoring ? (this.data.restoreBuiltin ? null : preview)
      : {...preview,templates:{...this.state.layout?.templates,...preview.templates}};
    this.commit({layout,layouts:layouts.slice(0,12)});
    this.setData({previewPack:null,layoutUpdate:null,status:'版式已应用',refreshable:this.canRefresh(this.data.kind)});
    this.redraw();
  },
});
