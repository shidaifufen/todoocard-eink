import {readFile,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parsePack} from '../miniprogram/shared/layout-pack.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const checkOnly=process.argv.includes('--check');
const urlRoot='https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/';
const types={weather:'天气',summary:'每日总结',todo:'待办',countdown:'倒计时',calendar:'月历',progress:'进度',quote:'每日一句',poem:'诗词',news:'实时资讯',learning:'学习',custom:'自定义',restore:'恢复版式'};
const categories=Object.entries(types).map(([id,title])=>({id,title,branches:[]}));
const snapshots={};
const addresses=new Set();
const families=new Map();
const markdown=await readFile(path.join(root,'layouts/scenes/README.md'),'utf8');
const files=await readdir(path.join(root,'layouts/scenes'));
const familySpecs={
  weather:{
    dashboard:{id:'weather-dashboard',title:'天气看板',description:'较大气温、趋势和气象数据展示'},
    blocks:{id:'color-block-weather',title:'色块天气',description:'满版色块、天气分区和空气质量信息'},
    info:{id:'weather-info',title:'气象信息',description:'空气、日出日落、湿度和天气详情'},
  },
  summary:{id:'daily-summary',title:'每日总结',description:'日期、天气、待办、进度和每日内容'},
  todo:{id:'todo-list',title:'待办清单',description:'待办列表和日程清单的不同排版'},
  countdown:{id:'countdown-list',title:'倒计时清单',description:'期限、纪念日和倒计时列表'},
  calendar:{id:'calendar',title:'月历',description:'不同月历排版'},
  progress:{id:'progress-cards',title:'进度卡',description:'年度点阵和进度信息排版'},
  quote:{id:'daily-quote',title:'每日一句',description:'引文、歌词、便笺和天气等不同版式'},
  poem:{id:'daily-poem',title:'每日诗词',description:'诗笺、诗词日签和诗词日历等不同版式'},
};
const builtinKinds={summary:'每日总结',quote:'每日一句',todo:'今日待办',progress:'时间进度',calendar:'月历',weather:'天气看板',weather2:'色块天气',countdown:'倒计时',poem:'每日诗词',custom:'自定义卡片'};

function categoryFor(kind,stem) {
  if(stem==='restore-poem-weather')return 'restore';
  if(kind==='weather2')return 'weather';
  if(stem.startsWith('live-')||stem==='online-history-note')return 'news';
  if(['english-phrase','idiom-notebook','developer-note','question-card'].includes(stem))return 'learning';
  return kind;
}
function familyFor(category,kind,stem) {
  if(category==='weather') {
    if(['online-air-sun-dashboard','online-day-night'].includes(stem))return familySpecs.weather.info;
    if(kind==='weather2')return familySpecs.weather.blocks;
    return familySpecs.weather.dashboard;
  }
  return familySpecs[category]||null;
}
function familyBranch(category,spec,kind) {
  const key=category.id+'\0'+spec.id;
  let branch=families.get(key);
  if(!branch) {
    branch={id:spec.id,title:spec.title,kind,description:spec.description,versions:[]};
    families.set(key,branch);
    category.branches.push(branch);
  }
  return branch;
}
function versionName(branchTitle,name) {
  if(/^经典版\s*·\s*v\d+$/u.test(name||''))return `${branchTitle} · ${name}`;
  return name;
}
async function load(file) {
  return parsePack(await readFile(path.join(root,'layouts',file),'utf8'));
}

for(const line of markdown.split('\n')) {
  const match=line.match(/^\|\s*\[([^\]]+)\]\(((?:\.\.\/)?[a-z0-9-]+\.json)\)\s*\|\s*(.*?)\s*\|\s*$/);
  if(!match)continue;
  const [,title,reference,description]=match;
  const file=path.posix.join('scenes',reference);
  const stem=path.posix.basename(file,'.json');
  if(addresses.has(file)||/-v\d+$/.test(stem))continue;
  addresses.add(file);
  const pack=await load(file);
  const kind=Object.keys(pack.templates)[0];
  const category=categories.find(item=>item.id===categoryFor(kind,stem));
  if(!category)throw Error(file+' 未指定分类');
  const branchTitle=title;
  const family=familyFor(category.id,kind,stem);
  const branch=family?familyBranch(category,family,kind):{id:stem,title,kind,description:description.split('|').pop().trim(),versions:[]};
  if(!family)category.branches.push(branch);
  const live=stem.startsWith('live-');
  const versionStem=stem==='online-weather-field'?'weather-dashboard':stem;
  const revisions=files.filter(name=>name.slice(0,name.lastIndexOf('-'))===versionStem&&/-v(?:[2-9]|[1-9]\d+)\.json$/.test(name));
  for(const filename of revisions) {
    const id=filename.match(/-(v\d+)\.json$/)[1];
    const next=await load('scenes/'+filename);
    if(Object.keys(next.templates).join()!==kind)throw Error(filename+' 模板类型不一致');
    const url=urlRoot+'scenes/'+filename;
    branch.versions.push({id,name:versionName(branchTitle,next.name),url});
    snapshots[url]=next;
  }
  const url=urlRoot+file;
  branch.versions.push({id:live?'live':'v1',name:live?'实时更新':versionName(branchTitle,'经典版 · v1'),url});
  if(!live)snapshots[url]=pack;
}

for(const [kind,title] of Object.entries(builtinKinds)) {
  const category=categories.find(item=>item.branches.some(branch=>branch.kind===kind))||categories.find(item=>item.id===kind);
  if(!category)throw Error(kind+' 内置版未指定分类');
  const family=familyFor(category.id,kind,'builtin-'+kind);
  const branch=family?category.branches.find(item=>item.id===family.id):null;
  if(branch)branch.versions.push({id:'builtin',name:'本机内置版',url:'builtin://'+kind});
  else category.branches.push({id:'builtin-'+kind,title:title+' · 内置版',kind,description:'本机客户端内置布局',versions:[{id:'builtin',name:'本机内置版',url:'builtin://'+kind}]});
}

for(const category of categories)for(const branch of category.branches) {
  const rank=version=>{
    const match=String(version.id).match(/^v(\d+)$/);
    return match?Number(match[1]):version.id==='live'?-1:version.id==='builtin'?-2:-3;
  };
  branch.versions.sort((a,b)=>rank(b)-rank(a));
}

const catalog={catalogVersion:1,categories:categories.filter(category=>category.branches.length)};
const branches=catalog.categories.flatMap(category=>category.branches);
const versions=branches.flatMap(branch=>branch.versions);
if(new Set(versions.map(version=>version.url)).size!==versions.length)throw Error('重复的版式地址');
if(new Set(branches.map(branch=>branch.id)).size!==branches.length)throw Error('重复的分支标识');
const included=new Set(versions.map(version=>path.basename(version.url)));
for(const file of files)if(/-v\d+\.json$/.test(file)&&!included.has(file))throw Error(file+' 缺少样式分支');
const json=JSON.stringify(catalog,null,2)+'\n';
const compact=JSON.stringify(snapshots);
const outputs={
  'layouts/catalog.json':json,
  'web/online/catalog.json':json,
  'web/online/layout-snapshots.json':compact+'\n',
  'miniprogram/cloudfunctions/todocardContent/catalog.json':json,
  'miniprogram/lib/bundled-layouts.js':'// Generated by tools/build-layout-catalog.mjs\nexport const catalog = '+JSON.stringify(catalog)+';\nexport const snapshots = '+compact+';\n',
};
for(const [name,content] of Object.entries(outputs)) {
  const destination=path.join(root,name);
  if(checkOnly) {
    if(await readFile(destination,'utf8')!==content)throw Error(name+' 需要重新生成');
  } else await writeFile(destination,content);
}
console.log({categories:catalog.categories.length,branches:branches.length,versions:versions.length,static:Object.keys(snapshots).length});
