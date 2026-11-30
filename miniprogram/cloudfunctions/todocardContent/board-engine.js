const {isIP}=require('node:net');
const invalidKey = /^(?:__proto__|prototype|constructor)$/;
const fieldKey = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const copy = value => JSON.parse(JSON.stringify(value));
function object(value) {return value && typeof value==='object' && !Array.isArray(value);}
function only(value, keys) {if(!object(value)||Object.keys(value).some(k=>!keys.split(' ').includes(k)))throw Error('配置含未知字段');}
function validate(manifest) {
  only(manifest,'boardVersion name fields feeds template');
  if(!manifest || manifest.boardVersion!==1 || typeof manifest.name!=='string' || manifest.name.length>60)
    throw Error('需要 boardVersion 1 的联网看板配置');
  const fields=manifest.fields || {};
  if(!object(fields))throw Error('自定义字段无效');
  only(manifest.template,'name sources nodes viewport');
  if(Object.keys(fields).length>30 || !manifest.template?.nodes?.length || manifest.template.nodes.length>96) throw Error('字段或元素过多');
  for(const [key,field] of Object.entries(fields)) {
    only(field,'label type default');
    if(field.default!==undefined&&!['string','number'].includes(typeof field.default))throw Error('默认值需为文字或数字');
    if(!fieldKey.test(key)||invalidKey.test(key)||!['text','number'].includes(field.type||'text'))throw Error('自定义字段无效');
    if(String(field.default??'').length>4000 || String(field.label||key).length>80)throw Error('字段内容过长');
  }
  if(!Array.isArray(manifest.feeds||[]) || (manifest.feeds||[]).length>3)throw Error('最多支持三个联网资料源');
  for(const feed of manifest.feeds||[]) {
    only(feed,'name url bindings ttlMinutes');
    if(!object(feed.bindings)||Object.keys(feed.bindings).length>30)throw Error('接口字段映射无效');
    if(feed.ttlMinutes!==undefined&&(!Number.isFinite(feed.ttlMinutes)||feed.ttlMinutes<0||feed.ttlMinutes>1440))throw Error('缓存时长需为0～1440分钟');
    const url=new URL(feed.url);
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||isIP(url.hostname.replace(/^\[|\]$/g,''))||/^(localhost|.*\.(local|internal|localhost))$/i.test(url.hostname))throw Error('资料源必须为公开 HTTPS JSON 接口');
    for(const [key,path] of Object.entries(feed.bindings||{}))
      if(!Object.hasOwn(fields,key)||typeof path!=='string'||path.length>180||!path.split('.').every(p=>/^[A-Za-z0-9_-]+$/.test(p)&&!invalidKey.test(p)))throw Error('接口字段映射无效');
  }
  return manifest;
}
function extract(value,path) {
  for(const key of path.split('.')) {if(value==null || !Object.hasOwn(Object(value),key))return undefined;value=value[key];}
  return value;
}
async function resolveBoard(manifest,input,fetchJSON) {
  validate(manifest);
  const values={};
  for(const [key,field] of Object.entries(manifest.fields||{})) {
    const value=Object.hasOwn(input||{},key)?input[key]:field.default??'';
    if(!['string','number'].includes(typeof value)||String(value).length>4000)throw Error('字段内容无效');
    if(field.type==='number'&&String(value)!==''&&!Number.isFinite(Number(value)))throw Error((field.label||key)+'需要填写数字');
    values[key]=String(value);
  }
  const errors=[];
  await Promise.all((manifest.feeds||[]).map(async feed=>{
    try {
      const reply=await fetchJSON(feed.url,feed);
      for(const [key,path] of Object.entries(feed.bindings||{})) {
        const value=extract(reply,path);
        if(value===undefined || value===null)continue;
        if(!['string','number'].includes(typeof value))throw Error('字段路径需要指向文字或数字');
        if(manifest.fields[key].type==='number'&&!Number.isFinite(Number(value)))throw Error('接口数字无效');
        values[key]=String(value).slice(0,4000);
      }
    } catch(error) {errors.push((feed.name||new URL(feed.url).hostname)+': '+error.message);}
  }));
  const bind=text=>typeof text==='string'?text.replace(/\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g,(all,key)=>
    Object.hasOwn(values,key)?values[key].replaceAll('{{','｛｛'):all):text;
  const template=copy(manifest.template);
  template.nodes=template.nodes.filter(node=>!node.showIf||!Object.hasOwn(values,node.showIf)||Boolean(values[node.showIf]));
  for(const node of template.nodes) {
    if(node.type==='text')node.text=bind(node.text);
    if(node.emptyText)node.emptyText=bind(node.emptyText);
    if(node.showIf && Object.hasOwn(values,node.showIf))delete node.showIf;
  }
  return {pack:{schemaVersion:1,name:manifest.name,templates:{custom:template}},values,errors,updatedAt:Date.now()};
}
module.exports={validate,resolveBoard};
