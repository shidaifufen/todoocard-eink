export function categoriesFor(rows) {
  const groups=new Map();
  for(const row of rows||[]) {
    if(!row.category || !row.categoryTitle)continue;
    if(!groups.has(row.category))groups.set(row.category,{id:row.category,title:row.categoryTitle});
  }
  return [...groups.values()];
}

export function branchesFor(rows,category) {
  const groups=new Map();
  for(const row of rows||[]) {
    if(row.category!==category || !row.branch)continue;
    if(!groups.has(row.branch))groups.set(row.branch,{id:row.branch,title:row.branchTitle||row.branch});
  }
  return [...groups.values()];
}

export function versionsFor(rows,category,branch) {
  return (rows||[]).filter(row=>row.category===category && row.branch===branch && row.url);
}

const families = {
  weather: [
    {id:'weather-dashboard',title:'天气看板',description:'较大气温、趋势和气象数据展示',branches:['weather-dashboard','online-commute-forecast','android-original-weather','online-weather-blue-weather','builtin-weather']},
    {id:'color-block-weather',title:'色块天气',description:'满版色块、天气分区和空气质量信息',branches:['color-block-weather','online-weather-tiles','online-weather-blue-weather2','android-original-weather2','builtin-weather2']},
    {id:'weather-info',title:'气象信息',description:'空气、日出日落、湿度和天气详情',branches:['weather-info','online-air-sun-dashboard','online-day-night']},
  ],
  summary: [{id:'daily-summary',title:'每日总结',description:'日期、天气、待办、进度和每日内容',branches:['daily-summary','online-daily-brief','online-desk-agenda','android-original-summary','builtin-summary']}],
  todo: [{id:'todo-list',title:'待办清单',description:'待办列表和日程清单的不同排版',branches:['todo-list','habit-checklist','weekly-overview','household-memo','focus-list','android-original-todo','builtin-todo']}],
  countdown: [{id:'countdown-list',title:'倒计时清单',description:'期限、纪念日和倒计时列表',branches:['countdown-list','deadline-board','anniversary-list','android-original-countdown','builtin-countdown']}],
  calendar: [{id:'calendar',title:'月历',description:'不同月历排版',branches:['calendar','monthly-desk-calendar','builtin-calendar']}],
  progress: [{id:'progress-cards',title:'进度卡',description:'年度点阵和进度信息排版',branches:['progress-cards','year-dot-grid','milestone','builtin-progress']}],
  quote: [{id:'daily-quote',title:'每日一句',description:'引文、歌词、便笺和天气等不同版式',branches:['daily-quote','online-quote-weather','online-minimal-quote','online-reading-clipping','online-lyric-poster','online-letter-note','android-original-quote','builtin-quote']}],
  poem: [{id:'daily-poem',title:'每日诗词',description:'诗笺、诗词日签和诗词日历等不同版式',branches:['daily-poem','online-poem-classic','online-poetry-folio','online-ink-poem','online-verse-almanac','verse-almanac','android-original-poem','builtin-poem']}],
};

export function mergeSimilarBranches(catalog) {
  const categories=(catalog?.categories||[]).map(category=>{
    const specs=families[category.id]||[];
    if(!specs.length)return category;
    const bySource=new Map(specs.flatMap(spec=>spec.branches.map(id=>[id,spec])));
    const merged=new Map();
    const branches=[];
    for(const branch of category.branches||[]) {
      const spec=bySource.get(branch.id);
      if(!spec) {branches.push(branch);continue;}
      let target=merged.get(spec.id);
      if(!target) {
        target={id:spec.id,title:spec.title,kind:branch.kind,description:spec.description,versions:[]};
        merged.set(spec.id,target);
        branches.push(target);
      }
      for(const version of branch.versions||[]) {
        if(target.versions.some(item=>item.url===version.url))continue;
        const builtin=String(version.url||'').startsWith('builtin://');
        const generic=/^经典版\s*·\s*v\d+$/u.test(version.name||'');
        target.versions.push({...version,name:builtin?'本机内置版':generic?`${branch.title} · ${version.name}`:version.name});
      }
    }
    return {...category,branches};
  });
  return {...catalog,categories};
}

export function flattenCatalog(catalog) {
  return mergeSimilarBranches(catalog).categories.flatMap(category => category.branches.flatMap(branch =>
    branch.versions.filter(version => !String(version.url || '').startsWith('builtin://')).map(version => ({
      title:branch.title, kind:branch.kind, category:category.id, categoryTitle:category.title,
      branch:branch.id, branchTitle:branch.title, version:version.id, versionName:version.name,
      url:version.url, group:category.title, description:branch.description || category.title + ' · ' + branch.title,
    }))));
}

export function mergeFlatCatalog(rows) {
  const categories=new Map();
  for(const row of rows||[]) {
    if(!row?.category || !row.branch || !row.url || String(row.url).startsWith('builtin://'))continue;
    let category=categories.get(row.category);
    if(!category)categories.set(row.category,category={id:row.category,title:row.categoryTitle||row.group||row.category,branches:[]});
    let branch=category.branches.find(item=>item.id===row.branch);
    if(!branch)category.branches.push(branch={id:row.branch,title:row.branchTitle||row.title,kind:row.kind,description:row.description,versions:[]});
    branch.versions.push({id:row.version||'current',name:row.versionName||'当前版本',url:row.url});
  }
  return flattenCatalog({catalogVersion:1,categories:[...categories.values()]});
}

export function catalogChoices(rows, query, selected = {}) {
  const keyword = query.trim().toLowerCase();
  const matches = rows.filter(row => [row.title,row.group,row.description,row.versionName,row.version]
    .join(' ').toLowerCase().includes(keyword));
  const categories = categoriesFor(matches);
  const categoryIndex = Math.max(0, categories.findIndex(item => item.id === selected.category));
  const category = categories[categoryIndex]?.id;
  const branches = branchesFor(matches, category);
  const branchIndex = Math.max(0, branches.findIndex(item => item.id === selected.branch));
  const branch = branches[branchIndex]?.id;
  const versions = versionsFor(matches, category, branch);
  const versionIndex = Math.max(0, versions.findIndex(item => item.url === selected.url));
  return {categories,categoryIndex,branches,branchIndex,versions,versionIndex,selected:versions[versionIndex] || null};
}
