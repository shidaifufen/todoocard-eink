import {selectedEditorTool} from '../../lib/image-editor.js';
import {optionsFor,preferredFor,usageText} from '../../shared/providers.js';
import {materialInbox} from '../../lib/materials.js';
import {importPhotoFiles} from '../../lib/photo-import.js';
import {adaptive} from '../../shared/adaptive-tone.js';
import {catalog as bundledCatalog} from '../../lib/bundled-layouts.js';
import {catalogChoices,flattenCatalog,mergeFlatCatalog} from '../../lib/layout-catalog.js';
import {fetchBoard,isLive,boardSources,selectedPack,sidebar,moveCard,withDeadline} from '../../lib/boards.js';
import {cloudContent} from '../../shared/miniplatform.js';
import * as templates from '../../shared/templates.js';
import {buildPayloads,W,H} from '../../shared/payload.js';
import {fetchPack,parsePack,renderPack,needsWeather,githubFile,githubText} from '../../shared/layout-pack.js';
import {findItems,randomItems,songLyrics,kinds} from '../../shared/sources.js';
import {paint} from '../../shared/render.js';
import {builtinWeather} from '../../shared/builtin-layout.js';
import {analyzeCover,finishGraphics} from '../../shared/tone.js';
import {call,message} from '../../shared/miniplatform.js';
import {push} from '../../lib/bluetooth.js';
import {deviceActions,deviceView,friendlyFailure} from './device.js';
import {planActions,planRows,historyRows,freshPlan} from './plans.js';
import {currentTheme,watchTheme} from '../../lib/system-theme.js';
import {refreshContent,fetchArtwork} from '../../lib/content.js';
import {image,previewFile,loadArtwork,drawPhoto,panel,resolveCity,rememberFile} from '../../lib/images.js';
import {cards,cardName,presets,presetTone,imageTone,adjustmentFields,feedKinds,load,save,newCrop,stamp,clock,minimumCardScale} from '../../lib/store.js';

const bundledRows = [
  ...flattenCatalog(bundledCatalog),
  ...bundledCatalog.categories.flatMap(category => category.branches.flatMap(branch =>
    branch.versions.filter(version => String(version.url || '').startsWith('builtin://')).map(version => ({
      title:branch.title,category:category.id,categoryTitle:category.title,
      kind:branch.kind,branch:branch.id,branchTitle:branch.title,version:version.id,versionName:version.name,
      url:version.url,group:category.title,description:branch.description || category.title + ' · ' + branch.title,
    })))),
];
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
const trimLines = input => input.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const lyricRows = lines => lines.map((text,index) => ({text,index}));
const discardFile = path => {
  if (path) wx.getFileSystemManager().removeSavedFile({filePath:path,fail() {}});
};
const photoKinds = ['photo','bing'];
const toneQuickPresets = presets.map(({id,name}) => ({id,name}));
const defaultTonePresets = [{id:'adaptive',name:'自适应'},...toneQuickPresets];
const layoutQuickPresets = [
  {id:'compact',name:'紧凑',description:'短行距 · 紧凑留白',scale:minimumCardScale,spacing:88,elementSpacing:84,textSnap:45},
  {id:'balanced',name:'均衡',description:'字号与留白适中',scale:145,spacing:100,elementSpacing:100,textSnap:45},
  {id:'spacious',name:'舒展',description:'较大字号 · 宽行距',scale:150,spacing:118,elementSpacing:112,textSnap:45},
];
const matchingLayoutPreset = state => layoutQuickPresets.find(preset =>
  preset.scale === state.scale && preset.spacing === state.spacing &&
  preset.elementSpacing === state.elementSpacing && preset.textSnap === state.textSnap)?.id || '';
const musicLayoutPresets = [
  {id:'cover',name:'大封面',description:'只显示封面',font:140,auto:false},
  {id:'coverLine',name:'封面＋一句',description:'突出一句歌词',font:125,auto:false},
  {id:'lyrics',name:'封面＋歌词',description:'歌词自动排满',font:110,auto:true},
];

Page({
  ...deviceActions,
  ...planActions,
  data: {
    tabs:[{id:'cards',name:'卡片'},{id:'photos',name:'相册'},{id:'plans',name:'计划'},{id:'settings',name:'设置'}],
    toneQuickPresets, defaultTonePresets, layoutQuickPresets, musicLayoutPresets,
    link:deviceView(null, 'idle'), systemTheme:'light', pairing:false, connectionHelp:false,
    settingsGroup:'', sourcesOpen:false, sourceSummary:'',
    nav:'cards', cards, sceneKinds:scenes, planCards, presets, adjustmentFields, blockTypes,
    kind:'summary', title:'每日总结', ready:false, busy:false, fetching:false, importingPhotos:false, status:'', progress:0,
    searchCards:'',sorting:false,addingCards:false,cloudManager:false,catalogQuery:'',catalogChoices:{},catalogNotice:'',catalogLoading:false,boardLoading:false,
    fieldEditor:false,boardFields:[],storageInfo:null,providerRows:[],
    drawer:false, editor:false, layoutEditor:false, photoControls:false, historyItem:null,
    artworkBusy:false, editorTools:[], editorTool:'tone',
    scene:'music', sceneTitle:'音乐封面', sceneResults:[], sceneItem:null, lyrics:[], lyricRows:[], lyricStart:-1, lyricEnd:-1,
    lyricMode:'cover', query:'', devices:[], scanning:false, scanEmpty:false, scanStatus:'', scanPermission:false, crop:newCrop(),
    presetId:'natural', previewTone:{}, sixColors:true, edit:{}, planEditor:false, plan:freshPlan(),
    previewPack:null, packKinds:[], packKind:'', previewCatalogSelection:null, refreshable:true, previewLoading:true, previewError:'',
    captionLabels:[{id:'date',name:'日期'},{id:'time',name:'时间'},{id:'camera',name:'机型'},
      {id:'params',name:'参数'},{id:'location',name:'城市'}],
  },
  onLoad() {
    this.updateSystemTheme();
    this.stopTheme = watchTheme(wx, systemTheme => this.setData({systemTheme}));
    this.state = load();
    this.catalogPreviewPaths = new Map();
    this.catalogPreviewGeneration = 0;
    this.packPreviewPaths = new Map();
    this.previewCanvasQueue = Promise.resolve();
    this.catalogPreviewCanvas = null;
    this.packPreviewCanvas = null;
    this.setupDevice();
    this.renderQueue = Promise.resolve();
    this.seenScene = new Set(this.state.seenScene || []);
    this.sceneSequence = 0;
    this.feedSequence = 0;
    const firstCard = sidebar(this.state,cards,scenes)[0]?.id || 'online';
    this.state.kind = firstCard;
    const initialScene = firstCard.startsWith('scene:') ? firstCard.slice(6)
      : this.state.sceneItem?.kind || 'music';
    const initialSceneItem = this.state.sceneCache?.[initialScene] ||
      (this.state.sceneItem?.kind === initialScene ? this.state.sceneItem : null);
    this.applyView();
    this.setData({
      sceneShortcut:this.state.kind.startsWith('scene:'),isCustomBoard:!!this.board(this.state.kind)?.manifest,kind:this.state.kind, title:this.kindName(this.state.kind), imageKind:photoKinds.includes(this.state.kind),
      refreshable:this.canRefresh(this.state.kind),
      tone:imageTone(this.state,this.state.kind==='online'||this.state.kind.startsWith('scene:')), photo:this.currentPhoto(),
      tonePresetId:this.state.kind==='photo' ? this.state.photoPreset : this.state.scenePreset,
      draftScale:this.state.scale, draftSpacing:this.state.spacing,draftElement:this.state.elementSpacing,draftSnap:this.state.textSnap, sceneFont:this.state.sceneFont || 140,
      previewTone:presetTone(this.state,this.state.photoPreset), presetId:this.state.photoPreset,
      sceneItem:initialSceneItem, scene:initialScene,
      sceneTitle:kinds[initialScene].name,
      lyrics:initialSceneItem?.lyrics || [], lyricRows:lyricRows(initialSceneItem?.lyrics || []),
      lyricStart:initialSceneItem?.start ?? -1,
      lyricEnd:initialSceneItem?.end ?? -1, lyricMode:initialSceneItem?.mode || 'cover',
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
      this.catalogPreviewCanvas = wx.createOffscreenCanvas?.({type:'2d',width:W,height:H}) || null;
      this.packPreviewCanvas = wx.createOffscreenCanvas?.({type:'2d',width:W,height:H}) || null;
      this.redraw();
      this.consumeMaterials().then(consumed => { if (!consumed) this.autoRefresh(); });
    });
  },
  onShow() {
    this.visible = true;
    this.updateSystemTheme();
    if (wx.getSystemSetting?.().bluetoothEnabled === false) this.adapterListener({available:false});
    else if (this.bluetoothOff) this.adapterListener({available:true});
    clearInterval(this.timer);
    this.consumeMaterials();
    this.timer = setInterval(() => {
      if (materialInbox.hasPending()) this.consumeMaterials();
      else this.checkSchedule();
    },5000);
  },
  onHide() {
    this.visible=false;
    this.stopScan?.();
    this.pendingSelection=null;
    clearInterval(this.timer);
  },
  onUnload() { this.visible=false; this.unloaded=true; this.releaseDevice(); this.stopTheme?.(); this.stopMaterials?.(); clearInterval(this.timer); clearTimeout(this.drawTimer); clearTimeout(this.previewWatchdog); this.canvas=null; },

  updateSystemTheme() {
    this.setData({systemTheme:currentTheme(wx)});
  },

  applyView() {
    const {photos, plans, history, layout, layouts, device, photoPreset, scenePreset, autoLayout, lookupCity,
      city, online, caption, captionSize, captionFields, scale, spacing, layoutLink} = this.state;
    const currentCards=sidebar(this.state,cards,scenes);
    const hiddenChoices=[...cards,...scenes.map(c=>({id:'scene:'+c.id,name:c.name})),...(this.state.boards||[]).map(b=>({id:'board:'+b.id,name:b.pack.name}))];
    const installed=new Set(currentCards.map(c=>c.id));
    this.setData({cards:currentCards.filter(c=>c.name.includes(this.data.searchCards||'')),availableCards:hiddenChoices.filter(c=>!installed.has(c.id)),
      planCards:[...planCards,...(this.state.boards||[]).map(b=>({id:'board:'+b.id,name:b.pack.name}))],photos, photoId:this.state.photoId, plans:planRows(plans, id => this.kindName(id)),
      enabledPlans:plans.filter(plan => plan.enabled).length, history:historyRows(history), layoutName:layout?.name || '内置版式', layoutVersions:layouts,
      device, photoPreset,scenePreset,photoAdaptive:!!this.state.photoAdaptive,sceneAdaptive:!!this.state.sceneAdaptive, autoLayout,lookupCity,city,online,caption,captionSize,elementSpacing:this.state.elementSpacing,textSnap:this.state.textSnap,
      captionFields:captionFields || {},scale,spacing,layoutPresetId:matchingLayoutPreset(this.state), layoutLink});
    this.updateProviderRows();
  },
  commit(patch, updateView = true) {
    if(patch.providerUsage)patch={...patch,providerUsage:{...this.state.providerUsage,...patch.providerUsage}};
    const next = {...this.state, ...patch};
    save(next);
    this.state = next;
    if (updateView) this.applyView();
  },
  providerKeys(kind=this.data.kind) {
    if(kind==='online'||kind.startsWith('scene:'))return [this.data.scene];
    if(kind==='summary')return ['weather','quote'];
    const board=this.board(kind);
    if(board)return boardSources(board.pack.templates[board.kind]);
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
    const sourceSummary = rows.map(row => row.used.replace(/^当前来源：|^已使用备用接口：/,'').split('（')[0] || row.selectedName);
    this.setData({providerRows:rows, sourceSummary:[...new Set(sourceSummary)].join(' · ')});
  },
  toggleSources() { this.setData({sourcesOpen:!this.data.sourcesOpen}); },
  toggleSettings({currentTarget:{dataset:{id}}}) {
    const open = this.data.settingsGroup === id ? '' : id;
    this.setData({settingsGroup:open, presetEditor:open === 'tone' && this.data.presetEditor});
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
    if(board)return !!board.manifest || !!board.origin || boardSources(board.pack.templates[board.kind]).length > 0;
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
    if (this.data.kind === 'online') return;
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
      if (this.data.fetching) return;
      const sequence = ++this.feedSequence;
      this.setData({fetching:true});
      try {
        const patch = await this.updateBoard(board,{commit:false,refreshLayout:quiet !== true});
        if (sequence !== this.feedSequence) return;
        this.commit(patch);
        this.redraw();
        this.setData({title:this.kindName(this.data.kind),status:quiet === true ? '' : '已刷新云端看板'});
      } catch (error) {
        if (sequence === this.feedSequence) this.setData({status:'更新失败，保留上次内容：'+message(error)});
      } finally {
        if (sequence === this.feedSequence) this.setData({fetching:false});
      }
      return;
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
  navTo({currentTarget:{dataset:{id}}}) { this.goTo(id); },
  goTo(id) {
    if (this.data.busy) return wx.showToast({title:'请等待当前操作完成',icon:'none'});
    if (id === this.data.nav) return wx.pageScrollTo({scrollTop:0,duration:150});
    if (id !== 'settings') {
      this.stopScan?.();
      this.pendingSelection = null;
      this.pendingBoard = null;
    }
    this.setData({nav:id,drawer:false,historyItem:null,previewPack:null,pendingIndependent:false,presetEditor:false,
      ...(id === 'cards' ? {previewLoading:true,previewError:''} : {}),...(!this.data.busy && {status:''})}, () => {
      wx.pageScrollTo({scrollTop:0,duration:0});
      if (id === 'cards' || id === 'settings') this.redraw();
    });
    if (id === 'cards' && this.refreshCity) {
      this.refreshCity = false;
      this.autoRefresh();
    }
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
  openCloud(preferredKind) {
    const shouldLoad=!this.catalogLoaded;
    const board=this.board();
    const kind=typeof preferredKind === 'string' ? preferredKind : board?.kind || this.data.kind;
    const rows=this.catalog || bundledRows;
    const origin=board?.origin || this.state.catalogSelection?.url || (this.state.layout?.templates?.[kind] ? this.state.layoutLink : '');
    const selected=rows.find(row => row.kind === kind && row.url === origin)
      || (!this.state.layout?.templates?.[kind] && rows.find(row => row.kind === kind && row.url === 'builtin://'+kind))
      || rows.find(row => row.kind === kind);
    this.setData({cloudManager:true,drawer:false,boardError:'',boardLink:this.state.layoutLink});
    this.catalog=rows;
    this.filterCatalog(selected || {});
    if (shouldLoad) return this.refreshCatalog();
  },
  closeCloud() {
    this.boardRequest = null;
    this.setData({cloudManager:false,boardLoading:false});
  },
  async refreshCatalog() {
    if (this.data.catalogLoading) return;
    this.setData({catalogLoading:true});
    try {
      const file = githubFile('https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/catalog.json');
      const rows = await withDeadline(githubText(file).then(raw => {
        const directory = JSON.parse(raw);
        if (directory.catalogVersion !== 1) throw Error('目录格式无效');
        return flattenCatalog(directory);
      }).catch(() => cloudContent('catalog')),12000);
      // Older gateways still return flat README rows without version metadata.
      if (!Array.isArray(rows) || !rows.length || !rows.every(row =>
        row?.category && row.categoryTitle && row.branch && row.version && row.url)) {
        throw Error('在线目录尚未提供版本信息');
      }
      const builtins = bundledRows.filter(row => row.url.startsWith('builtin://'));
      this.catalog = [...mergeFlatCatalog(rows),...builtins];
      this.setData({catalogNotice:''});
    } catch (error) {
      this.catalog = this.catalog || bundledRows;
      this.setData({catalogNotice:this.catalog === bundledRows ? '使用内置目录，实时看板需联网' : '更新失败，沿用上次目录'});
    } finally {
      this.filterCatalog();
      this.setData({catalogLoading:false});
      this.catalogLoaded=true;
    }
  },
  catalogInput({detail}) {
    this.setData({catalogQuery:detail.value});
    this.filterCatalog();
  },
  filterCatalog(selection) {
    const current = selection || this.data.catalogChoices?.selected || this.state.catalogSelection || {};
    const choices = catalogChoices(this.catalog,this.data.catalogQuery,current);
    const localOrigins = new Set([
      this.state.layoutLink,
      ...(this.state.boards || []).map(board => board.origin),
      this.state.catalogSelection?.url,
    ].filter(Boolean));
    const usedBoardKinds = new Map((this.state.boards || []).map(board => [board.kind,board.origin]));
    choices.versions = choices.versions.map(version => ({
      ...version,
      previewPath:this.catalogPreviewPaths?.get(version.url) || '',
      previewReady:this.catalogPreviewPaths?.has(version.url) || false,
      local: localOrigins.has(version.url) ||
        (version.url.startsWith('builtin://') && this.data.kind === version.kind && !this.state.layout?.templates?.[version.kind] && !usedBoardKinds.has(version.kind)) ||
        (version.kind && usedBoardKinds.get(version.kind) === version.url),
    }));
    choices.selected = choices.versions.find(version => version.url === current.url) || choices.selected;
    choices.versionIndex = Math.max(0, choices.versions.findIndex(version => version.url === choices.selected?.url));
    this.setData({catalogChoices:choices,boardError:''});
    this.prepareCatalogPreviews(choices.versions);
  },
  renderPreviewFile(template) {
    const canvas=this.packPreviewCanvas || this.catalogPreviewCanvas;
    if (!canvas) return Promise.reject(Error('当前微信版本暂不支持多卡预览'));
    const render=async()=>{
      const ctx=canvas.getContext('2d');
      ctx.save();
      ctx.fillStyle='#fff';
      ctx.fillRect(0,0,W,H);
      renderPack(ctx,template,{...this.state,now:new Date()},{scale:this.state.scale/100,spacing:this.state.spacing/100});
      ctx.restore();
      const result=await call('canvasToTempFilePath',{canvas,width:W,height:H,destWidth:180,destHeight:270});
      return result.tempFilePath;
    };
    const queued=this.previewCanvasQueue.then(render,render);
    this.previewCanvasQueue=queued.catch(()=>{});
    return queued;
  },
  async preparePackPreviews(pack,kinds) {
    if (!this.catalogPreviewCanvas || !kinds.length) {
      this.setData({packKinds:kinds.map(item=>({...item,previewReady:true}))});
      return;
    }
    const generation=(this.packPreviewGeneration||0)+1;
    this.packPreviewGeneration=generation;
    const previews=[];
    for (const item of kinds) {
      const template=pack.templates[item.id];
      const key=JSON.stringify(template);
      let path=this.packPreviewPaths.get(key);
      if (!path) {
        try { path=await this.renderPreviewFile(template); this.packPreviewPaths.set(key,path); }
        catch { this.packPreviewPaths.set(key,''); path=''; }
      }
      const board=this.board(this.data.kind);
      const activeKind=board?.kind || this.data.kind;
      const currentTemplate=board?.kind===item.id ? board.pack.templates[item.id] : this.state.layout?.templates?.[item.id];
      previews.push({...item,previewPath:path||'',previewReady:true,
        current:currentTemplate
          ? JSON.stringify(currentTemplate)===JSON.stringify(template)
          : activeKind===item.id && !this.state.layout?.templates?.[item.id]});
    }
    if (generation!==this.packPreviewGeneration || this.data.previewPack!==pack) return;
    this.setData({packKinds:previews});
  },
  async prepareCatalogPreviews(versions) {
    const canvas=this.catalogPreviewCanvas;
    if (!versions.length) return;
    const generation=++this.catalogPreviewGeneration;
    if (!canvas) {
      const current=this.data.catalogChoices;
      this.setData({catalogChoices:{...current,versions:current.versions.map(version=>({...version,previewReady:true}))}});
      return;
    }
    const missing=versions.filter(version => !this.catalogPreviewPaths.has(version.url));
    for (const version of missing) {
      if (generation !== this.catalogPreviewGeneration) return;
      try {
        const kind=version.kind;
        const board=(this.state.boards||[]).find(item => item.kind===kind && item.origin===version.url);
        const localTemplate=version.local
          ? board?.pack?.templates?.[kind] || this.state.layout?.templates?.[kind]
          : null;
        let template=localTemplate;
        if (!template && version.url.startsWith('builtin://')) {
          template=builtinWeather[kind] || {name:cardName(kind),nodes:[{type:'builtin',kind,x:0,y:0,width:W,height:H}]};
        } else if (!template) {
          const result=await withDeadline(fetchBoard(version.url),20000);
          template=result.pack.templates[kind];
        }
        if (!template) throw Error('此版本没有对应卡片内容');
        this.catalogPreviewPaths.set(version.url,await this.renderPreviewFile(template));
      } catch (error) {
        this.catalogPreviewPaths.set(version.url,'');
      }
    }
    if (generation !== this.catalogPreviewGeneration) return;
    const current=this.data.catalogChoices;
    this.setData({catalogChoices:{...current,versions:current.versions.map(version=>({
      ...version,previewPath:this.catalogPreviewPaths.get(version.url)||'',previewReady:this.catalogPreviewPaths.has(version.url),
    }))}});
  },
  chooseCatalogCategory({detail}) {
    const category = this.data.catalogChoices.categories[Number(detail.value)];
    if (category) this.filterCatalog({category:category.id});
  },
  chooseCatalogBranch({detail}) {
    const {branches,selected} = this.data.catalogChoices;
    const branch = branches[Number(detail.value)];
    if (branch) this.filterCatalog({category:selected.category,branch:branch.id});
  },
  chooseCatalogVersion({detail}) {
    const version = this.data.catalogChoices.versions[Number(detail.value)];
    if (version) this.filterCatalog(version);
  },
  chooseCatalogBranchCard({currentTarget:{dataset:{id}}}) {
    const selected = this.data.catalogChoices.selected;
    if (selected && id) this.filterCatalog({category:selected.category,branch:id});
  },
  chooseCatalogVersionCard({currentTarget:{dataset:{url}}}) {
    const version = this.data.catalogChoices.versions.find(item => item.url === url);
    if (version) this.filterCatalog(version);
  },
  chooseCloud() {
    const selected = this.data.catalogChoices.selected;
    if (selected?.url?.startsWith('builtin://')) {
      wx.showToast({title:'本机内置版已在当前客户端中使用',icon:'none'});
      return;
    }
    if (selected) return this.importBoardLink(selected.url,{catalog: selected});
  },
  boardLinkInput({detail}) { this.setData({boardLink:detail.value,boardError:''}); },
  async importBoardLink(url,{catalog}={}) {
    if (this.data.boardLoading) return;
    const custom = typeof url !== 'string';
    const link = (custom ? this.data.boardLink || '' : url).trim();
    if (!link) return this.setData({boardError:'请粘贴 GitHub JSON 文件链接'});
    const request = {};
    this.boardRequest = request;
    this.setData({boardLoading:true,boardError:''});
    try {
      const result = await withDeadline(fetchBoard(link),20000);
      if (this.boardRequest !== request) return;
      if (catalog?.kind) {
        result.pack = selectedPack(result.pack,catalog.kind);
      }
      if (custom) this.commit({layoutLink:link},false);
      if (!catalog?.kind) this.pendingBoard = result;
      const status = result.bundled ? '网络不可用，预览内置版本' :
        result.errors?.length ? '资料暂未更新，预览默认值：'+result.errors.join(' · ') : '';
      this.setData({nav:'settings',cloudManager:false,pendingIndependent:!catalog?.kind,previewCatalogSelection:catalog || null,status});
      this.openPreview(result.pack,false,false,catalog || null);
    } catch (error) {
      if (this.boardRequest === request) this.setData({boardError:message(error)});
    } finally {
      if (this.boardRequest === request) this.setData({boardLoading:false});
    }
  },
  addBoard(result, kind = this.data.packKind || Object.keys(result.pack.templates)[0]) {
    const rows = this.catalog || bundledRows;
    const selection = rows.find(row => row.url === result.origin);
    const boards = this.state.boards || [];
    const existing = boards.find(board => {
      if (!result.origin || board.kind !== kind) return false;
      if (result.origin === board.origin) return true;
      if (!selection) return false;
      const previous = board.branch ? board : rows.find(row => row.url === board.origin);
      return previous?.category === selection.category && previous.branch === selection.branch;
    });
    let id = existing?.id || Date.now().toString(36);
    if (!existing) while (boards.some(board => board.id === id)) id += '-1';
    const style = selection ? {category:selection.category,branch:selection.branch,version:selection.version} : {};
    const board = {...result,...style,id,kind,pack:selectedPack(result.pack,kind)};
    this.commit({
      boards:existing ? boards.map(item => item.id === id ? board : item) : [...boards,board],
      hiddenCards:(this.state.hiddenCards || []).filter(key => key !== 'board:'+id),
      ...(selection && {catalogSelection:{...style,url:selection.url}}),
    });
    this.pendingBoard = null;
    this.setData({previewPack:null,pendingIndependent:false,cloudManager:false});
    this.openKind('board:'+id);
  },
  async updateBoard(board, {commit=true,refreshLayout=true}={}) {
    const values = this.state.boardValues?.[board.id] || {};
    let resolved = board;
    const patch = {};
    let next;
    if (board.origin && (refreshLayout || isLive(board.origin) || board.manifest)) {
      next = await fetchBoard(board.origin,values,{allowBundled:false});
    } else if (board.manifest) {
      next = await cloudContent('board',{manifest:board.manifest,values});
      next.pack = parsePack(JSON.stringify(next.pack));
    }
    if (next) {
      if (next.errors?.length) throw Error(next.errors.join(' · '));
      resolved = {...board,...next,bundled:false,pack:selectedPack(next.pack,board.kind)};
    }
    for (const source of boardSources(resolved.pack.templates[board.kind])) {
      if (!['weather','quote','poem','history'].includes(source)) continue;
      const content = await refreshContent(source,this.state);
      Object.assign(patch,content,{providerUsage:{...patch.providerUsage,...content.providerUsage}});
    }
    if (this.state.boards.find(item => item.id === board.id) !== board) throw Error('看板已变更，请重试');
    const result = {...patch,boards:this.state.boards.map(item => item.id === board.id ? resolved : item)};
    if (commit) this.commit(result);
    return result;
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
    if(kind==='online'||kind.startsWith('scene:'))return {type:'scene',item:options.scene||this.data.sceneItem||this.state.sceneItem,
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
  selectKind({currentTarget:{dataset:{id}}}) { if(!this.data.sorting && !this.data.busy)this.openKind(id); },
  openKind(id,{refresh=true}={}) {
    if (id === 'ai') return;
    this.feedSequence++;this.sceneSequence++;this.setData({sceneLoading:false,fetching:false});
    if(id!=='photo')this.editingPhoto=null;
    this.pendingBoard=null;
    this.commit({kind:id},false);
    this.setData({nav:'cards',drawer:false,previewPack:null,previewCatalogSelection:null,presetEditor:false,pendingIndependent:false,layoutEditor:false,sourcesOpen:false,previewLoading:true,previewError:'',kind:id,title:this.kindName(id),refreshable:this.canRefresh(id),editor:false,photoControls:false,
      ...(!this.data.busy && {status:''}),
      imageKind:photoKinds.includes(id),sceneShortcut:id.startsWith('scene:'),isCustomBoard:!!this.board(id)?.manifest,
      draftScale:this.state.scale,draftSpacing:this.state.spacing,draftElement:this.state.elementSpacing,draftSnap:this.state.textSnap,
      tone:imageTone(this.state,id==='online'||id.startsWith('scene:')),
      tonePresetId:id==='photo' ? this.state.photoPreset : id==='online'||id.startsWith('scene:') ? this.state.scenePreset : '',toneNote:''},
    () => wx.pageScrollTo({scrollTop:0,duration:0}));
    if(id.startsWith('scene:')) {
      const category=id.slice(6),saved=this.state.sceneCache?.[category];
      this.setData({scene:category,sceneTitle:kinds[category].name,sceneItem:saved||null,lyrics:saved?.lyrics||[],lyricRows:lyricRows(saved?.lyrics||[]),lyricMode:saved?.mode||'cover',lyricStart:saved?.start??-1,lyricEnd:saved?.end??-1});
    } else if (id === 'online') {
      const current=this.data.scene || this.state.sceneItem?.kind || 'music';
      const saved=this.state.sceneCache?.[current] ||
        (this.state.sceneItem?.kind === current ? this.state.sceneItem : null);
      this.setData({scene:current,sceneTitle:kinds[current].name,sceneItem:saved,
        lyrics:saved?.lyrics||[],lyricRows:lyricRows(saved?.lyrics||[]),lyricMode:saved?.mode||'cover',
        lyricStart:saved?.start??-1,lyricEnd:saved?.end??-1});
    }
    this.updateProviderRows();
    this.updateImageEditor();
    this.redraw();
    if(refresh)this.autoRefresh();
  },
  retryPreview() {
    this.setData({previewLoading:true,previewError:''});
    const {kind,scene,sceneItem} = this.data;
    if (!this.data.previewPack && scene === 'acg' && sceneItem && (kind === 'online' || kind === 'scene:acg')) {
      const cached = this.state.sceneCache?.acg;
      if (cached) this.commit({sceneCache:{...this.state.sceneCache,acg:{...cached,savedAt:0}}},false);
      this.artwork = null;
      this.artworkUrl = null;
      this.coverTheme = null;
      return this.randomScene();
    }
    this.redraw();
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
    const generation = (this.renderGeneration || 0) + 1;
    this.renderGeneration = generation;
    clearTimeout(this.previewWatchdog);
    this.previewWatchdog=setTimeout(() => {
      if (generation !== this.renderGeneration || !this.canvas || this.unloaded) return;
      const ctx=this.canvas.getContext('2d');
      ctx.save();
      ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
      this.drawEmpty(ctx,this.data.title+'预览超时，请重试');
      ctx.restore();
      this.setData({ready:true,previewLoading:false,previewError:'内容生成超过 20 秒，可检查网络后重试。'});
    },20000);
    this.drawTimer=setTimeout(() => {
      this.drawTimer=null;
      if (this.data.busy) {
        if (generation === this.renderGeneration) {
          clearTimeout(this.previewWatchdog);
          this.setData({previewLoading:false,previewError:'当前推送正在进行，推送结束后会恢复预览。'});
        }
        return;
      }
      if (this.previewQueued) { this.previewDirty=true; return; }
      this.previewQueued=true;
      const kind=this.data.kind, pack=this.data.previewPack;
      const draw = this.queueRender(() => this.draw(kind,{pack}));
      draw.then(() => {
        if (generation !== this.renderGeneration) return;
        if (!pack && kind === 'online' && !this.data.sceneShortcut && !this.data.sceneItem) {
          this.drawEmpty(this.canvas.getContext('2d'),'搜索或抽一张在线卡片');
        }
        this.setData({ready:true,previewLoading:false,previewError:''});
      }).catch(error => {
        if (generation !== this.renderGeneration || !this.canvas) return;
        const ctx=this.canvas.getContext('2d');
        ctx.save();
        ctx.fillStyle='#fff';
        ctx.fillRect(0,0,W,H);
        this.drawEmpty(ctx,this.data.title+'暂时无法预览');
        ctx.restore();
        this.setData({ready:true,previewLoading:false,previewError:message(error)});
      }).finally(() => {
        if (generation === this.renderGeneration) clearTimeout(this.previewWatchdog);
        this.previewQueued=false;
        if (this.previewDirty && !this.unloaded) {
          this.previewDirty=false;
          this.redraw(true);
        } else if (generation === this.renderGeneration && this.data.previewLoading) {
          this.setData({ready:true,previewLoading:false,previewError:'预览渲染已中断，请重试'});
        }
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
        if (!this.artwork || this.artworkUrl !== (item.artwork || item.localArtwork || '')) {
          this.artwork=null;
          this.coverTheme=null;
          this.artworkUrl=null;
          if (item.artwork || item.localArtwork) {
            const loaded=await loadArtwork(canvas,item);
            this.artwork=loaded.bitmap;
            if (item.localArtwork !== loaded.path) {
              item.localArtwork=loaded.path;
              if (!options.scheduled && this.data.sceneItem?.id===item.id && this.data.scene===sceneKind && this.data.sceneItem.artwork===item.artwork) {
                this.setData({sceneItem:{...this.data.sceneItem,localArtwork:loaded.path}});
                this.saveScene();
              }
            }
          }
          this.artworkUrl = item.artwork || item.localArtwork || '';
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
    this.setData({[key]:detail.value,layoutPresetId:''});
    const globalKey={draftScale:'scale',draftSpacing:'spacing',draftElement:'elementSpacing',draftSnap:'textSnap',sceneFont:'sceneFont'}[key];
    if(globalKey)this.commit({[globalKey]:detail.value});
    this.redraw();
  },
  applyLayoutPreset({currentTarget:{dataset:{id}}}) {
    if (this.data.busy) return;
    const preset=layoutQuickPresets.find(item=>item.id===id);
    if (!preset) return;
    const {scale,spacing,elementSpacing,textSnap}=preset;
    this.commit({scale,spacing,elementSpacing,textSnap});
    this.setData({draftScale:scale,draftSpacing:spacing,draftElement:elementSpacing,draftSnap:textSnap,
      layoutPresetId:id,status:'已应用「'+preset.name+'」排版，可继续微调'});
    this.redraw();
  },
  setDefaultTonePreset({currentTarget:{dataset:{id,target}}}) {
    if (this.data.busy) return;
    const prefix=target==='scene'?'scene':'photo';
    const adaptiveKey=prefix+'Adaptive';
    const presetKey=prefix+'Preset';
    const preset=defaultTonePresets.find(item=>item.id===id);
    if (!preset) return;
    this.commit(id==='adaptive' ? {[adaptiveKey]:true} : {[adaptiveKey]:false,[presetKey]:id});
    this.setData({status:(target==='scene'?'在线图片':'新照片')+'默认已设为「'+preset.name+'」'});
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
    if (photo && !this.data.busy && !this.data.importingPhotos) {
      this.showPhoto(photo,true);
      this.togglePhoto();
    }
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
    this.editingPhoto=null;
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
    } else this.setData({['tone.'+id]:detail.value,'tone.adaptive':false,toneNote:'已转为手动微调',tonePresetId:''});
    this.redraw(live);
  },
  toneChanging(event) { this.toneChange(event,true); },
  useTone({currentTarget:{dataset:{id}}}) {
    this.setData({tone:presetTone(this.state,id),tonePresetId:id,toneNote:''});
    this.redraw();
  },
  autoTone() {
    if (this.data.busy || this.data.importingPhotos) return;
    this.setData({tone:{...adaptive},tonePresetId:'adaptive',toneNote:'正在分析原图…'});
    this.redraw();
  },
  applyMusicLayoutPreset({currentTarget:{dataset:{id}}}) {
    if (this.data.busy) return;
    const preset=musicLayoutPresets.find(item=>item.id===id);
    if (!preset) return;
    this.setData({lyricMode:preset.id,lyricStart:-1,lyricEnd:-1,sceneFont:preset.font,
      sceneAutoFont:preset.auto,status:'已应用「'+preset.name+'」版式，可继续调整'});
    this.commit({sceneFont:preset.font,sceneAutoFont:preset.auto},false);
    this.saveScene();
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
    this.setData({previewLoading:true,previewError:'',scene:id,sceneTitle:kinds[id].name,sceneResults:[],sceneItem:saved||null,lyrics:saved?.lyrics||[],lyricRows:lyricRows(saved?.lyrics||[]),lyricStart:saved?.start??-1,lyricEnd:saved?.end??-1,lyricMode:saved?.mode||'cover',query:'',status:'',
      tone:imageTone(this.state,true),tonePresetId:this.state.scenePreset,toneNote:'',sceneLoading:false});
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
    } catch (error) { if (seq === this.sceneSequence) this.setData({status:message(error),
        ...(this.data.previewLoading && {previewLoading:false,previewError:message(error)})}); }
    finally { if (seq === this.sceneSequence) this.setData({sceneLoading:false}); }
  },
  chooseScene({currentTarget:{dataset:{index}}}) {
    const item=this.data.sceneResults[index];
    if (item) this.showScene({...item,kind:this.data.scene});
  },
  showScene(item) {
    this.setData({previewLoading:true,previewError:'',sceneItem:item,sceneResults:[],lyrics:[],lyricRows:[],lyricMode:'cover',sceneFont:this.state.sceneFont||140,tone:imageTone(this.state,true),tonePresetId:this.state.scenePreset,lyricStart:-1,lyricEnd:-1,status:item.requestProvider?.fallback?usageText(item.requestProvider):''});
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

  snapshot() {
    return call('canvasToTempFilePath',{canvas:this.canvas,width:W,height:H,destWidth:W,destHeight:H})
      .then(result=>rememberFile(result.tempFilePath)).catch(()=>'');
  },
  send() {
    if (!this.state.device || this.data.link.error) return this.openDevice();
    if (this.data.link.phase === 'selected') return this.pair();
    return this.sendKind(this.data.kind);
  },
  async sendKind(kind, options = {}) {
    if (this.data.busy || this.data.scanning || this.data.artworkBusy || this.data.importingPhotos || (this.planRunning && !options.scheduled)) return;
    if (!this.state.device) { this.openDevice(); return; }
    if (photoKinds.includes(kind) && !options.photo && !this.imageCard(kind) && !options.replay && !(options.scheduled && kind === 'bing')) {
      this.setData({status:'请先准备图片'}); return;
    }
    if ((kind === 'online' || kind.startsWith('scene:') && !options.scheduled) && !this.data.sceneItem && !options.replay) {
      this.setData({status:'请先搜索或抽取一张在线卡片'}); return;
    }
    this.setData({busy:true,progress:0,status:'正在准备卡片…'});
    if (kind.startsWith('scene:') && !options.scheduled && !options.replay) options.scene=this.data.sceneItem;
    clearTimeout(this.drawTimer);
    let path='', confirmed=false, detail, outcome='failed', startedBluetooth=false;
    try {
      if (wx.setKeepScreenOn) wx.setKeepScreenOn({keepScreenOn:true,fail() {}});
      if(!options.prepared&&this.board(kind)&&options.scheduled)await this.updateBoard(this.board(kind));
      if (!options.prepared && options.scheduled && this.state.online && this.canRefresh(kind)&&!this.board(kind)) {
        await refreshContent(this.feedKind(kind),this.state,{strict:true}).then(patch=>this.commit(patch));
      }
      if (options.scheduled && kind.startsWith('scene:') && !options.scene && !options.replay) {
        const category=kind.slice(6);
        options.scene=await this.pickScene(category,await randomItems(category,preferredFor(this.state,category)));
      }
      if (options.scheduled && kind === 'bing' && !options.replay) {
        options.photo=await fetchArtwork(kind,this.state).catch(() => this.imageCard(kind));
        if (!options.photo) throw new Error('壁纸暂时不可用');
      }
      const board = this.board(kind);
      const template = board ? board.pack.templates[board.kind] : this.state.layout?.templates?.[kind];
      const requiresWeather = template ? needsWeather(template) : ['weather','weather2','summary'].includes(kind)
        || (kind === 'custom' && this.state.customBlocks?.includes('weather'));
      if (!options.replay && requiresWeather && !Number.isFinite(this.state.weather?.temp)) {
        throw Error('尚未获取有效气温，请先刷新天气');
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
      startedBluetooth = true;
      this.setData({status:''});
      const result = await push(this.state.device, payload, () => {},
        value => this.setData({progress:Math.round(value * 100)}),
        (phase,battery) => this.showPhase(phase,battery));
      confirmed = result.acked;
      outcome = confirmed ? 'sent' : 'uncertain';
      this.recordConnection(outcome);
      detail = [confirmed ? '已收到显影确认' : '数据已写入，等待显影超时',
        this.providerNotice(kind,options.scene)].filter(Boolean).join(' · ');
    } catch (error) {
      detail = startedBluetooth ? friendlyFailure(error) : message(error);
      if (startedBluetooth) {
        this.recordConnection(['transferring','confirming'].includes(this.data.link.phase) ? 'interrupted' : 'failed', detail);
        if (error.canOpenMiniProgramSettings) this.setData({scanPermission:true});
      }
    }
    finally {
      if (wx.setKeepScreenOn) wx.setKeepScreenOn({keepScreenOn:false,fail() {}});
      const history=[{id:String(Date.now()),time:stamp(new Date())+' '+clock(new Date()),kind,
        title:this.kindName(kind),path,confirmed,outcome,detail,source:options.replay?options.source:(options.source || this.historySource(kind,options))},...this.state.history];
      const expired=history.splice(18);
      let status = startedBluetooth && this.data.link.error ? '' : detail || '发送已结束';
      try { this.commit({history}); expired.forEach(item=>discardFile(item.path)); }
      catch { status = '本机存储空间不足，本次历史保存失败。'; }
      finally {
        this.setData({busy:false,progress:0,status});
        this.redraw();
      }
    }
  },
  settingsInput({detail,currentTarget:{dataset:{key}}}) {
    const value=detail.value;
    const draftKeys = {scale:'draftScale', spacing:'draftSpacing', elementSpacing:'draftElement', textSnap:'draftSnap'};
    if (draftKeys[key]) this.setData({[draftKeys[key]]:value});
    const newCity = key === 'city' && value.trim() !== this.state.city;
    if (newCity) this.feedSequence++;
    this.commit({[key]:key === 'city' ? value.trim() || this.state.city : value,
      ...(newCity ? {updated:{...this.state.updated,weather:0,weather2:0,summary:0}} : {})});
    if (newCity) this.refreshCity = true;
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
  openPreview(pack, restoring = false, restoreBuiltin = false, catalogSelection = null) {
    const kinds=Object.keys(pack.templates).map(id=>({id,name:cardName(id)}));
    const independent = this.pendingBoard?.pack === pack;
    if (!independent) this.pendingBoard = null;
    this.setData({previewPack:pack,packKinds:kinds,packKind:kinds[0].id,previewCatalogSelection:catalogSelection,presetEditor:false,restoring,restoreBuiltin,
      pendingIndependent:independent,previewLoading:true,previewError:''});
    this.preparePackPreviews(pack,kinds);
    this.redraw();
    wx.pageScrollTo({scrollTop:0,duration:200});
  },
  choosePackCard({currentTarget:{dataset:{id}}}) { this.setData({packKind:id,previewLoading:true,previewError:''}); this.redraw(); },
  closePreview() { this.pendingBoard=null;this.setData({previewPack:null,pendingIndependent:false,previewCatalogSelection:null}); this.redraw(); },
  async applyPack() {
    const preview=this.data.previewPack;
    if(this.data.pendingIndependent&&this.pendingBoard)return this.addBoard(this.pendingBoard);
    const layouts=this.state.layouts.slice();
    const current=this.state.layout || {name:'内置版式',templates:{summary:null}};
    layouts.unshift({at:stamp(new Date())+' '+clock(new Date()),pack:current,builtin:!this.state.layout});
    const layout=this.data.restoring ? (this.data.restoreBuiltin ? null : preview)
      : {...preview,templates:{...this.state.layout?.templates,...preview.templates}};
    this.commit({layout,layouts:layouts.slice(0,12),...(this.data.previewCatalogSelection ? {catalogSelection:{...this.data.previewCatalogSelection,url:this.data.previewCatalogSelection.url}} : {})});
    const appliedName=this.data.previewCatalogSelection?.branchTitle || preview.name;
    this.setData({previewPack:null,previewCatalogSelection:null,layoutUpdate:null,status:(this.data.previewCatalogSelection ? appliedName+' · '+this.data.previewCatalogSelection.versionName+' 已应用' : '版式已应用'),refreshable:this.canRefresh(this.data.kind)});
    this.redraw();
  },
});
