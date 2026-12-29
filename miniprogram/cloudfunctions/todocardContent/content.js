const {tryProviders}=require('./providers');
const {acgImageURL}=require('./acg');
const {globalWeather}=require('./global-weather');
const https = require('node:https');
const dns = require('node:dns');
const net = require('node:net');
const {domesticWeather}=require('./weather');
const {resolveBoard} = require('./board-engine');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createOnline } = require('./online');
const { gunzipSync } = require('node:zlib');

const KiB = 1024;
const layoutLimit = 256 * KiB;
const coordinates = ['latitude', 'longitude', 'timezone'];
const weatherNetwork = { timeout: 7000, retryNetwork: true };
const sources = {
  'v1.hitokoto.cn/': { keys: ['encode', 'max_length'] },
  'v2.jinrishici.com/one.json': { keys: [], select: reply => ({ data: reply.data }) },
  'geocoding-api.open-meteo.com/v1/search': { ...weatherNetwork, keys: ['name', 'count', 'language'], ttl: 86400 },
  'api.open-meteo.com/v1/forecast': {
    ...weatherNetwork, keys: [...coordinates, 'current', 'hourly', 'daily', 'forecast_days'], ttl: 300,
  },
  'air-quality-api.open-meteo.com/v1/air-quality': { keys: [...coordinates, 'current'], ttl: 600, timeout: 4000 },
  'photon.komoot.io/reverse': { keys: ['lat', 'lon', 'limit'] },
  'itunes.apple.com/search': { keys: ['term', 'country', 'media', 'entity', 'limit'], ttl: 900 },
  'lrclib.net/api/search': { keys: ['track_name', 'artist_name'], ttl: 900 },
  'api.datamuse.com/words': { keys: ['sp', 'md', 'max'], ttl: 900 },
  'www.bing.com/HPImageArchive.aspx': { keys: ['format', 'idx', 'n', 'mkt'], ttl: 300 },
};
const wikiQuery = ['action', 'generator', 'gsrsearch', 'gsrlimit', 'prop', 'pilicense', 'pithumbsize', 'format', 'origin'];
const githubRepo = /^\/[\w.-]+\/[\w.-]+\//;

class ContentError extends Error {}

function asURL(input, base) {
  if (typeof input !== 'string' || input.length > 4096) throw new ContentError('在线内容地址无效');
  let url;
  try { url = new URL(input, base); }
  catch { throw new ContentError('在线内容地址无效'); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) {
    throw new ContentError('在线内容地址无效');
  }
  return url;
}

function sourceFor(url) {
  const { hostname, pathname } = url;
  const known = sources[hostname + pathname];
  if (known) return known;
  if (hostname === 'itunes.apple.com' && /^\/(hk|us)\/rss\/top(songs|movies)\/limit=50\/json$/.test(pathname)) {
    return { keys: [], ttl: 900 };
  }
  if (['en.wikipedia.org', 'zh.wikipedia.org'].includes(hostname) && pathname === '/w/api.php') {
    if (url.searchParams.get('action') !== 'query' || url.searchParams.get('generator') !== 'search') {
      throw new ContentError('仅支持电影搜索');
    }
    return { keys: wikiQuery, ttl: 900 };
  }
  if (hostname === 'raw.githubusercontent.com' && githubRepo.test(pathname)) {
    return { keys: [], limit: layoutLimit, text: true };
  }
  if (hostname === 'api.github.com' && /^\/repos\/[\w.-]+\/[\w.-]+\/contents\/.+/.test(pathname)) {
    return { keys: ['ref'], limit: layoutLimit, text: true, accept: 'application/vnd.github.raw+json' };
  }
  if (hostname === 'api.github.com' && /^\/repos\/[\w.-]+\/[\w.-]+\/releases\/(latest|tags\/[^/]+)$/.test(pathname)) {
    return { keys: [] };
  }
  if (hostname === 'github.com' && /^\/[\w.-]+\/[\w.-]+\/releases\/download\/[^/]+\/[^/]+$/.test(pathname)) {
    return { keys: [], limit: layoutLimit, text: true, redirect: target =>
      ['release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(target.hostname) };
  }
  throw new ContentError('该在线数据源未配置');
}

function mediaAddress(address) {
  if(!address)return '';
  const url=asURL(address);
  if(url.hostname==='todocard.internal'&&url.pathname==='/media/image') return asURL(url.searchParams.get('url')).href;
  if(url.hostname==='wsrv.nl')return asURL(url.searchParams.get('url')).href;
  return url.href;
}
function imageHost({hostname,pathname}) {
  if(acgImageURL("https://"+hostname+pathname)==="https://"+hostname+pathname)return true;
  return (/^is\d+-ssl\.mzstatic\.com$/.test(hostname)&&pathname.startsWith('/image/')) ||
    (hostname==='upload.wikimedia.org'&&pathname.startsWith('/wikipedia/')) ||
    (['www.bing.com','cn.bing.com','th.bing.com'].includes(hostname)&&/^\/th\/?$/.test(pathname)) ||
    (/^p\d+\.music\.126\.net$/.test(hostname)&&/^\/[a-zA-Z0-9_=-]+\/\d+\.jpg$/.test(pathname)) ||
    (/^img\d+\.doubanio\.com$/.test(hostname)&&/^\/view\/(photo|subject)\//.test(pathname)) ||
    (hostname==='img.wmdb.tv'&&pathname.startsWith('/movie/poster/')) ||
    (hostname==='images.metahub.space'&&pathname.startsWith('/poster/')) ||
    (hostname==='static.tvmaze.com'&&pathname.startsWith('/uploads/')) ||
    (hostname==='s4.anilist.co'&&pathname.startsWith('/file/anilistcdn/media/manga/'));
}

function download(url, options, signal) {
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method:options.method || 'GET',
      ...(options.lookup && {lookup:options.lookup}),
      signal,
      headers: { 'User-Agent': 'TodooCard-MiniProgram/1.1 (+https://github.com/shidaifufen/todoocard-eink)', Accept: options.accept || '*/*', ...(options.referer && {Referer:options.referer}), ...(options.method==='POST' && {'Content-Type':'application/json'}) },
    }, response => {
      const { statusCode, headers } = response;
      const { location } = headers;
      if (statusCode >= 300 && statusCode < 400 && location) {
        response.destroy();
        resolve({ location });
        return;
      }
      const fail = error => {
        response.destroy();
        reject(error);
      };
      if (statusCode !== 200) {
        fail(new ContentError('数据源返回 HTTP ' + statusCode));
        return;
      }
      if (Number(headers['content-length']) > options.limit) {
        fail(new ContentError('数据源返回内容过大'));
        return;
      }
      let size = 0;
      const chunks = [];
      response.on('error', reject);
      response.on('data', chunk => {
        size += chunk.length;
        if (size > options.limit) fail(new ContentError('数据源返回内容过大'));
        else chunks.push(chunk);
      });
      response.on('end', () => resolve({
        bytes: Buffer.concat(chunks, size), type: String(headers['content-type'] || '').split(';')[0].trim().toLowerCase(),
      }));
    });
    request.on('error', reject);
    if(options.body) request.write(options.body);
    request.end();
  });
}

async function fetchContent(url, options) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), options.timeout || 8500);
  try {
    for (let hops = 0; hops <= 2; hops++) {
      const result = await download(url, options, abort.signal);
      if (!result.location) return result;
      url = asURL(result.location, url);
      if (!options.redirect?.(url)) throw new ContentError('数据源重定向地址未配置');
    }
    throw new ContentError('数据源重定向次数过多');
  } finally {
    clearTimeout(timeout);
  }
}

function cached(records, key, seconds, query, limit = 48) {
  const current = records.get(key);
  if (current && Date.now() < current.until) return current.value;
  records.delete(key);
  if (records.size >= limit) records.delete(records.keys().next().value);
  const entry = { until: Date.now() + seconds * 1000 };
  entry.value = query().catch(error => {
    if (records.get(key) === entry) records.delete(key);
    throw error;
  });
  records.set(key, entry);
  return entry.value;
}

function requestURL(event) {
  const url = asURL(event.url);
  if (event.query !== undefined && (!event.query || typeof event.query !== 'object' || Array.isArray(event.query))) {
    throw new ContentError('查询参数无效');
  }
  for (const [name, value] of Object.entries(event.query || {})) {
    if (!['string', 'number'].includes(typeof value)) throw new ContentError('查询参数无效');
    url.searchParams.set(name, value);
  }
  const source = sourceFor(url);
  const seen = new Set();
  for (const [name, value] of url.searchParams) {
    if (seen.has(name) || !source.keys.includes(name) || value.length > 400) throw new ContentError('查询参数无效');
    seen.add(name);
  }
  return { url, source };
}

const plain = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[\p{M}\s]+/gu, '');
const imageTypes = { 'image/jpeg': 'jpg', 'image/jpg':'jpg', 'image/pjpeg':'jpg', 'image/x-png':'png', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const transient = new Set(['ABORT_ERR', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN']);

function publicLookup(host,options,done) {
  dns.lookup(host,{all:true},(error,rows)=>{
    if(error)return done(error);
    const blocked=rows.some(({address})=>{
      const v4=address.replace(/^::ffff:/,'');
      return net.isIP(v4)===4 ? /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[789]\d|1[01]\d|12[0-7])\.|22[4-9]\.|23\d\.)/.test(v4) : /^(::|fc|fd|fe8|fe9|fea|feb)/i.test(address);
    });
    if(blocked||!rows.length)return done(new Error('资料源地址不可用'));
    if(options?.all)done(null,rows);else done(null,rows[0].address,rows[0].family);
  });
}

function createHandler({ getCaller, upload, fetch = fetchContent, imageResponse }) {
  const cache = new Map();
  const images = new Map();
  let dictionary;
  const readIdioms=()=>dictionary ??= JSON.parse(gunzipSync(readFileSync(join(__dirname,'idioms.json.gz'))).toString('utf8'));
  const online=createOnline(async (address, options={})=>{
    let url=new URL(address);
    if(url.hostname==='todocard.internal') {
      if(url.pathname==='/english-phrases.json') return JSON.parse(readFileSync(join(__dirname,'english-phrases.json'),'utf8'));
      const year=url.pathname.match(/^\/holidays-cn\/(20\d{2})\.json$/)?.[1];
      if(year) return JSON.parse(readFileSync(join(__dirname,'holidays-'+year+'.json'),'utf8'));
      const q=url.searchParams.get('q')||'';
      if(url.pathname==='/media/music') {url=new URL('https://music.163.com/api/search/get');url.search=new URLSearchParams({s:q,type:'1',limit:'12'}).toString();}
      else if(url.pathname==='/media/tracks') {url=new URL('https://music.163.com/api/song/detail/?ids='+encodeURIComponent('['+url.searchParams.get('ids')+']'));}
      else if(url.pathname==='/media/lyrics') {url=new URL('https://music.163.com/api/song/lyric?lv=-1&id='+url.searchParams.get('id'));}
      else if(url.pathname==='/media/shows') url=new URL('https://movie.douban.com/j/subject_suggest?cat=1002&q='+encodeURIComponent(q));
      else if(url.pathname==='/media/wmdb') url=new URL('https://api.wmdb.tv/api/v1/movie/search?q='+encodeURIComponent(q)+'&limit=20&skip=0&lang=Cn');
      else if(url.pathname==='/media/books') url=new URL('https://book.douban.com/j/subject_suggest?q='+encodeURIComponent(q));
      else throw new ContentError('内部素材地址无效');
    }
    const {bytes}=await fetch(url,{limit:options.limit||1024*KiB,timeout:6500,...options,
      referer:url.hostname==='music.163.com'?'https://music.163.com/':url.hostname.includes('douban')?'https://movie.douban.com/':undefined});
    const raw=bytes.toString('utf8');
    return JSON.parse(raw);
  },readIdioms);
  return async function handle(event = {}) {
    if (!getCaller()) return { ok: false, message: '请从土豆片小程序访问在线服务' };
    try {
      let data;
      switch (event.action) {
        case 'weather': {
          if(typeof event.city!=='string'||!event.city.trim()||event.city.length>60)throw new ContentError('天气城市无效');
          const city=event.city.trim();
          const {value,info}=await tryProviders('weather',event.provider,provider=>cached(cache,'weather:'+provider+':'+city,300,async()=>{
            if(provider==='domestic')return domesticWeather(city,async(url,referer)=>{
              const {bytes}=await fetch(new URL(url),{limit:512*KiB,timeout:4500,referer});return bytes.toString('utf8');
            });
            return globalWeather(city,event.place,async address=>{
              const {bytes}=await fetch(new URL(address),{limit:512*KiB,timeout:4500});return JSON.parse(bytes.toString('utf8'));
            });
          })).catch(error=>{throw new ContentError(error.message);});
          data={...value,providerUsage:{weather:info}};break;
        }
        case 'quote':
        case 'poem': {
          const key=event.action;
          const {value,info}=await tryProviders(key,event.provider,async provider=>{
            const address=key==='quote'?(provider==='hitokoto'?'https://v1.hitokoto.cn/':'https://international.v1.hitokoto.cn/')+'?encode=json&max_length=60':
              provider==='jinrishici'?'https://v2.jinrishici.com/one.json':'https://v1.jinrishici.com/all.json';
            const {bytes}=await fetch(new URL(address),{limit:512*KiB,timeout:4500});const reply=JSON.parse(bytes.toString('utf8'));
            if(key==='quote') {
              if(!reply.hitokoto?.trim())throw Error('没有获取到句子');
              return {quote:reply.hitokoto,quoteBy:reply.from_who||reply.from||'佚名'};
            }
            if(provider==='jinrishici'){
              const p=reply.data?.origin;if(!p?.content?.length)throw Error('没有获取到诗词');
              return {poem:{title:p.title,author:p.author,dynasty:p.dynasty,lines:p.content},poemNote:(p.translate||[]).join(' ')};
            }
            if(!reply.content?.trim())throw Error('没有获取到诗词');
            return {poem:{title:reply.origin||'古诗词',author:reply.author||'佚名',dynasty:'',lines:[reply.content]},poemNote:''};
          }).catch(error=>{throw new ContentError(error.message);});
          data={...value,providerUsage:{[key]:info}};break;
        }
        case 'board': {
          data=await resolveBoard(event.manifest,event.values||{},async (address,feed)=>cached(cache,'board:'+address,(feed.ttlMinutes??5)*60,async()=>{
            const url=asURL(address);
            if(net.isIP(url.hostname)||url.hostname==='localhost')throw new ContentError('请使用公开接口域名');
            const {bytes}=await fetch(url,{limit:512*KiB,timeout:4500,lookup:publicLookup});
            return JSON.parse(bytes.toString('utf8'));
          }));
          break;
        }
        case 'scene': {
          if(!Object.hasOwn(online.kinds,event.kind)) throw new ContentError('未知在线类别');
          const query=typeof event.query==='string'?event.query.trim().slice(0,100):'';
          data=await (event.random?online.randomItems(event.kind,event.provider):online.findItems(event.kind,query,event.provider)).catch(error=>{throw new ContentError(error.message);});
          data=data.slice(0,40).map(item=>({...item,artwork:mediaAddress(item.artwork),artworkFallback:mediaAddress(item.artworkFallback)}));
          break;
        }
        case 'lyrics': {
          const item=event.track;
          if(!item||typeof item.title!=='string'||item.title.length>300||String(item.by||'').length>300) throw new ContentError('歌曲资料无效');
          data=await online.songLyrics(item);break;
        }
        case 'history': {
          const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10),month=day.slice(5,7),date=month+day.slice(8);
          const {value,info}=await tryProviders('history',event.provider,provider=>cached(cache,'history:'+provider+':'+day,3600,async()=>{
            const plain=s=>String(s||'').replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').trim();
            if(provider==='baike') {
              const {bytes}=await fetch(new URL('https://baike.baidu.com/cms/home/eventsOnHistory/'+month+'.json'),{limit:2*1024*KiB,timeout:5500});
              const rows=JSON.parse(bytes.toString('utf8'))[month]?.[date]||[];
              return rows.filter(r=>r.title).map(r=>({date:r.year+'.'+month+'.'+day.slice(8),title:plain(r.title).slice(0,90),description:plain(r.desc||r.title).slice(0,320),source:'百度百科 · 历史上的今天'})).slice(0,32);
            }
            const {bytes}=await fetch(new URL('https://byabbe.se/on-this-day/'+Number(month)+'/'+Number(day.slice(8))+'/events.json'),{limit:1024*KiB,timeout:5500});
            const events=JSON.parse(bytes.toString('utf8')).events||[];
            return events.slice(0,32).map(r=>({date:r.year+'.'+month+'.'+day.slice(8),title:plain(r.wikipedia?.[0]?.title||'历史上的今天').slice(0,90),description:plain(r.description).slice(0,320),source:'维基百科 · 英文'}));
          })).catch(error=>{throw new ContentError(error.message);});
          data=value.map(row=>({...row,requestProvider:info}));break;
        }
        case 'catalog': {
          let directory;
          try {
            const {bytes}=await fetch(new URL('https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/catalog.json'),{limit:256*KiB});
            directory=JSON.parse(bytes.toString('utf8'));
            if (directory.catalogVersion !== 1 || !Array.isArray(directory.categories) || !directory.categories.length)
              throw new Error('云端目录数据无效');
          } catch {
            directory=JSON.parse(readFileSync(join(__dirname,'catalog.json'),'utf8'));
          }
          data=(directory.categories||[]).flatMap(category=>(category.branches||[]).flatMap(branch=>
            (branch.versions||[]).filter(version=>!String(version.url||'').startsWith('builtin://')).map(version=>({
              title:branch.title,kind:branch.kind,category:category.id,categoryTitle:category.title,
              branch:branch.id,branchTitle:branch.title,version:version.id,versionName:version.name,
              url:version.url,group:category.title,description:branch.description||`${category.title} · ${branch.title}`,
            }))));
          break;
        }

        case 'request': {
          const { url, source } = requestURL(event);
          const read = async () => {
            const options = { limit: 512 * KiB, ...source };
            const { bytes } = await fetch(url, options).catch(error => {
              if (source.retryNetwork && transient.has(error.code)) return fetch(url, options);
              throw error;
            });
            const text = bytes.toString('utf8');
            return source.select ? JSON.stringify(source.select(JSON.parse(text))) : text;
          };
          const body = await (source.ttl ? cached(cache, url.href, source.ttl, read) : read());
          data = event.text === true || source.text ? body : JSON.parse(body);
          break;
        }
        case 'image': {
          const url = asURL(mediaAddress(event.url));
          if (!imageHost(url)) throw new ContentError('图片来源未配置');
          data = await cached(images, url.href, 21600, async () => {
            const { bytes, type } = await fetch(url, { limit: 4 * 1024 * KiB, redirect: imageHost, referer:url.hostname.includes('126.net')?'https://music.163.com/':url.hostname.includes('doubanio.com')?'https://movie.douban.com/':undefined });
            const extension = Object.hasOwn(imageTypes, type) ? imageTypes[type] : null;
            if (!extension || !bytes.length) throw new ContentError('数据源返回的图片格式不受支持');
            if (imageResponse) return { bytes, type: 'image/' + (extension === 'jpg' ? 'jpeg' : extension) };
            const hash = createHash('sha256').update(bytes).digest('hex');
            const result = await upload({ cloudPath: 'public-media/' + hash + '.' + extension, fileContent: bytes });
            if (!result.fileID) throw new Error('Image upload did not return a file ID');
            return { fileID: result.fileID };
          }, imageResponse ? 12 : 48);
          break;
        }
        case 'idioms': {
          dictionary=readIdioms();
          const query = plain(typeof event.query === 'string' ? event.query.slice(0, 100) : '');
          if (query) {
            data = dictionary.filter(item => item.word?.includes(query) || plain(item.pinyin).includes(query)).slice(0, 40);
          } else {
            const pool = dictionary.filter(item => item.word?.length === 4 && item.explanation?.trim());
            for (let i = 0; i < Math.min(64, pool.length); i++) {
              const index = i + Math.floor(Math.random() * (pool.length - i));
              [pool[i], pool[index]] = [pool[index], pool[i]];
            }
            data = pool.slice(0, 64);
          }
          break;
        }
        default:
          throw new ContentError('在线服务功能无效');
      }
      return { ok: true, data };
    } catch (error) {
      if (!(error instanceof ContentError)) console.warn('todocardContent', event?.action, error.code || error.name);
      return { ok: false, message: error instanceof ContentError ? error.message : '数据源暂时不可用，请稍后重试' };
    }
  };
}

module.exports = { createHandler };
