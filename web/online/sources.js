import {acgItems} from './acg.js';
import {catalog as providerCatalog,tryProviders} from './providers.js';
import { chinaDate, normalizeCalendar, buildChinaHolidayItem } from './china-holidays.js';
const endpoints = {
  apple: 'https://itunes.apple.com',
  movies: 'https://v3-cinemeta.strem.io/catalog/movie/top/',
  posters: 'https://images.metahub.space/poster/medium/',
  posterRelay: 'https://wsrv.nl/',
  lyrics: 'https://lrclib.net',
  idioms: 'https://cdn.jsdelivr.net/gh/pwxcoo/chinese-xinhua@master/data/idiom.json',
  idiomsFallback: 'https://raw.githubusercontent.com/pwxcoo/chinese-xinhua/master/data/idiom.json',
  english: 'https://api.datamuse.com/words',
  phraseDictionary: 'https://api.dictionaryapi.dev/api/v2/entries/en/',
  rates: 'https://api.frankfurter.dev/v1/latest',
  holidays: 'https://date.nager.at/api/v3/PublicHolidays',
  earthquakes: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson',
  television: 'https://api.tvmaze.com/search/shows',
};

export const kinds = {
  acg: { name: '二次元图片', placeholder: '随机抽取，或输入竖屏、横屏', action: '抽取图片' },
  music: { name: '音乐封面', placeholder: '歌名、歌手或专辑' },
  movie: { name: '电影海报', placeholder: '简体、繁体或英文片名' },
  series: { name: '电视剧海报', placeholder: '例如 繁花、漫长的季节、Sherlock' },
  manga: { name: '动漫 / 漫画', placeholder: '例如 灌篮高手、葬送的芙莉莲、One Piece' },
  english: { name: '英语短语', placeholder: '例如 catch on、look forward to、放弃' },
  idiom: { name: '成语词条', placeholder: '例如 持之以恒，或搜索拼音' },
  rates: { name: '汇率速览', placeholder: '例如 USD、人民币，或 USD HKD', action: '更新汇率' },
  holidays: { name: '假日倒数', placeholder: '默认中国内地，也可输入香港、美国、日本', action: '查看假日' },
  earthquake: { name: '一周地震', placeholder: '按英文地区筛选，例如 Japan', action: '查看最新' },
  television: { name: '剧集档案', placeholder: '例如 Sherlock 或 The Office' },
};

const requests = new Map();
const dictionaryCacheKey = Math.random().toString(36).slice(2);
function url(base, parameters) {
  const result = new URL(base);
  result.search = new URLSearchParams(parameters);
  return result.href;
}

async function fetchJSON(address, maxBytes, timeoutMs, compressed = false) {
  const timer = new AbortController();
  const deadline = setTimeout(() => timer.abort(), timeoutMs);
  try {
    const reply = await fetch(address, { signal: timer.signal, credentials: 'omit' });
    if (!reply.ok) throw new Error('接口返回 HTTP ' + reply.status);
    if (Number(reply.headers.get('content-length')) > maxBytes) throw new Error('返回数据过大');
    const isJson = reply.headers.get('content-type')?.startsWith('application/json');
    const body = compressed && !isJson ? reply.body.pipeThrough(new DecompressionStream('gzip')) : reply.body;
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let source = '';
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) throw new Error('返回数据过大');
        source += decoder.decode(value, { stream: true });
      }
    } finally { await reader.cancel().catch(() => {}); }
    return JSON.parse(source + decoder.decode());
  } catch (error) {
    if (timer.signal.aborted) throw new Error('在线接口请求超时');
    throw error;
  } finally { clearTimeout(deadline); }
}

function json(address, maxBytes = 1024 * 1024, timeoutMs = 25000, compressed = false) {
  const old = requests.get(address);
  if (old && Date.now() < old.until) return old.data;
  if (requests.size >= 64) requests.delete(requests.keys().next().value);
  const record = { until: Date.now() + 15 * 60000 };
  record.data = fetchJSON(address, maxBytes, timeoutMs, compressed).catch(error => {
    if (requests.get(address) === record) requests.delete(address);
    throw error;
  });
  requests.set(address, record);
  return record.data;
}

function imageURL(address, width, height) {
  if (!address) return '';
  const parsed = new URL(address);
  if (parsed.protocol !== 'https:' || !/^is\d+-ssl\.mzstatic\.com$/.test(parsed.hostname)) return '';
  return parsed.href.replace(/\/\d+x\d+bb\.(?:jpe?g|png|webp)(?=\?|$)/i, '/' + width + 'x' + height + 'bb.jpg');
}

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const unique = items => Array.from(new Map(items.map(x => [x.id, x])).values());
const normalized = value => clean(value).normalize('NFKC').toLowerCase();

function song(item) {
  const artwork = imageURL(item.artworkUrl100, 600, 600);
  if (!artwork || !item.trackName || !item.artistName) return null;
  return { id: 'song:' + normalized(item.artistName + ' / ' + item.trackName), title: item.trackName,
    by: item.artistName, artwork, source: 'Apple Music', duration: item.trackTimeMillis / 1000 };
}

const mediaUrl = (path, parameters) => url(new URL('./media/' + path, import.meta.url), parameters);
const hasMediaBackend = () => !globalThis.location?.hostname?.endsWith('.github.io');
const fallbackTracks = ['周杰伦 晴天', '陈奕迅 十年', '孙燕姿 遇见', '周杰伦 青花瓷'];
const fallbackFilms = ['流浪地球', '星际穿越', '盗梦空间', '哪吒之魔童闹海'];
const randomArtists = ['周杰伦','陈奕迅','孙燕姿','林俊杰','五月天','张学友','王菲','陶喆',
  '蔡依林','莫文蔚','梁静茹','许巍','张惠妹','李健','张国荣','林忆莲','陈绮贞','苏打绿',
  '李宗盛','罗大佑','容祖儿','方大同','邓紫棋','告五人','薛之谦','周深','郑秀文','戴佩妮',
  'Adele','Coldplay','Taylor Swift','Bruno Mars','宇多田ヒカル','米津玄師'];
const randomFilms = [...fallbackFilms,'霸王别姬','重庆森林','无间道','胭脂扣','甜蜜蜜','让子弹飞',
  '一一','饮食男女','卧虎藏龙','功夫','喜剧之王','我不是药神','飞驰人生','独行月球','十二公民',
  '长安三万里','雄狮少年','深海','千与千寻','你的名字','天空之城','海上钢琴师','三傻大闹宝莱坞',
  '阿甘正传','楚门的世界','机器人总动员','寻梦环游记','花样年华','末代皇帝','The Grand Budapest Hotel',
  'Everything Everywhere All at Once','The Matrix','Pulp Fiction','Arrival','Dune','Oppenheimer',
  'Whiplash','La La Land','Blade Runner','Perfect Days','The Dark Knight','The Lord of the Rings',
  'The Shawshank Redemption','The Secret Life of Walter Mitty','Before Sunrise','Mad Max Fury Road'];

const mediaText = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
export function mediaKeys(kind,item) {
  if (!item || !['movie','music'].includes(kind)) return [];
  const title = mediaText(item.title);
  if (!title) return [];
  if (kind === 'music') {
    const artists = String(item.by || '').normalize('NFKC').split('/').map(mediaText).filter(Boolean).sort().join('/');
    return ['music:' + title + ':' + artists];
  }
  const id = /^tt[0-9]+$/.test(item.imdbId || '') ? item.imdbId : String(item.id || '').match(/(?:^|:)(tt[0-9]+)$/)?.[1];
  const year = String(item.year || '').match(/^(?:18|19|20)[0-9]{2}/)?.[0] || '';
  const names = [title, mediaText(item.originalTitle)].filter(Boolean);
  return [...new Set([...(id ? ['movie:id:' + id] : []),
    ...names.map(name => 'movie:title:' + name + ':' + year),
    ...(item.id ? ['movie:provider:' + item.id] : [])])];
}

export function recentRank(rows, keys) {
  for (let index = rows.length - 1; index >= 0; index--) {
    if (rows[index].some(key => keys.includes(key))) return index;
  }
  return -1;
}

export function rememberMedia(rows, keys) {
  if (!keys.length) return rows;
  const matching = rows.filter(row => row.some(key => keys.includes(key)));
  return [...rows.filter(row => !matching.includes(row)), [...new Set([...keys, ...matching.flat()])].slice(0,6)].slice(-80);
}

const seriesTitles = ['繁花', '漫长的季节', '神探夏洛克', '请回答1988', 'The Crown'];
const mangaTitles = ['灌篮高手', '海贼王', '葬送的芙莉莲', '鬼灭之刃', '进击的巨人', '火影忍者', '咒术回战'];
const mangaAliases = new Map([
  ['灌篮高手', 'Slam Dunk'], ['灌籃高手', 'Slam Dunk'],
  ['海贼王', 'One Piece'], ['海賊王', 'One Piece'], ['航海王', 'One Piece'],
  ['葬送的芙莉莲', 'Sousou no Frieren'], ['葬送的芙莉蓮', 'Sousou no Frieren'],
  ['鬼灭之刃', 'Kimetsu no Yaiba'], ['鬼滅之刃', 'Kimetsu no Yaiba'],
  ['进击的巨人', 'Shingeki no Kyojin'], ['進擊的巨人', 'Shingeki no Kyojin'],
  ['火影忍者', 'Naruto'], ['咒术回战', 'Jujutsu Kaisen'], ['咒術迴戰', 'Jujutsu Kaisen'],
]);

async function neteaseSongs(query) {
  if (!hasMediaBackend()) return [];
  const search = await json(mediaUrl('music', { q: query }), undefined, 6500);
  const ids = (search.result?.songs || []).map(song => song.id).filter(Number.isSafeInteger).slice(0, 12);
  if (!ids.length) return [];
  const detail = await json(mediaUrl('tracks', { ids: ids.join(',') }), undefined, 6500);
  return unique((detail.songs || []).flatMap(track => {
    const title = clean(track.name);
    const by = (track.artists || []).map(artist => clean(artist.name)).filter(Boolean).join(' / ');
    if (!title || !by || !track.album?.picUrl || !ids.includes(track.id)) return [];
    return [{ id: 'song:' + normalized(by + ' / ' + title), title, by,
      artwork: mediaUrl('image', { url: track.album.picUrl }), neteaseId: track.id,
      duration: track.duration / 1000, source: '网易云音乐' }];
  }));
}

async function songs(query, market, timeoutMs = 6500) {
  const region = market || (/\p{Script=Han}/u.test(query) ? 'hk' : 'us');
  const search = country => json(url(endpoints.apple + '/search', {
    term: query, country, media: 'music', entity: 'song', limit: '30',
  }), undefined, timeoutMs).then(data => (data.results || []).map(song).filter(Boolean));
  const first = await search(region).catch(() => []);
  if (first.length) return unique(first);
  const domestic = await neteaseSongs(query).catch(() => []);
  if (domestic.length) return domestic;
  return region === 'us' ? [] : unique(await search('us'));
}

async function chart(kind, country, timeoutMs) {
  const address = endpoints.apple + '/' + country + '/rss/top' + (kind === 'music' ? 'songs' : 'movies') + '/limit=50/json';
  const feed = await json(address, undefined, timeoutMs);
  const entries = feed.feed?.entry || [];
  return entries.flatMap(item => {
    const artwork = imageURL(item['im:image']?.at(-1)?.label, 600, kind === 'movie' ? 900 : 600);
    const fullTitle = clean(item['im:name']?.label), by = clean(item['im:artist']?.label);
    const namedYear = kind === 'movie' ? fullTitle.match(/\s*\(((?:18|19|20)\d{2})\)$/) : null;
    const title = namedYear ? fullTitle.slice(0,namedYear.index) : fullTitle;
    const year = kind === 'movie' ? namedYear?.[1] || item['im:releaseDate']?.label?.slice(0,4) : undefined;
    if (!artwork || !title) return [];
    const id = kind === 'music' ? 'song:' + normalized(by + ' / ' + title) : 'movie:' + normalized(title);
    return [{ id, title, by, year, artwork, source: kind === 'music' ? 'Apple Music' : 'Apple TV' }];
  });
}

async function catalogFilms(query, kind = 'movie') {
  const term = encodeURIComponent(query.normalize('NFKC'));
  const catalog = endpoints.movies.replace('/movie/', '/' + kind + '/');
  const data = await json(catalog + 'search=' + term + '.json', undefined, 6500);
  if (!Array.isArray(data.metas)) throw new Error('电影索引返回的数据无效');
  return unique(data.metas.flatMap(movie => {
    const id = movie.imdb_id || movie.id;
    const title = clean(movie.name);
    if (movie.type !== kind || !/^tt\d{7,10}$/.test(id) || !title || !movie.poster) return [];
    const poster = endpoints.posters + id + '/img';
    const year = clean(movie.releaseInfo).match(/^(?:18|19|20)\d{2}(?=\b)/)?.[0];
    return [{
      id: kind + ':' + id, title, originalTitle: movie.originalName, imdbId: id, by: year, year,
      artwork: url(endpoints.posterRelay, { url: poster }), artworkFallback: poster,
      source: 'Cinemeta',
    }];
  })).slice(0, 25);
}

async function doubanPosters(query, kind) {
  if (!hasMediaBackend()) return [];
  const data = await json(mediaUrl('shows', { q: query }), undefined, 6500);
  return unique(data.flatMap(show => {
    const isSeries = Number(show.episode) > 0 || show.type === 'tv';
    if (!['movie', 'tv'].includes(show.type) || isSeries !== (kind === 'series') ||
        !/^\d+$/.test(show.id) || !show.img || !show.title) return [];
    return [{ id: kind + ':douban:' + show.id, title: show.title, year: show.year,
      by: [show.year, isSeries && show.episode && show.episode + ' 集'].filter(Boolean).join(' · '),
      artwork: mediaUrl('image', { url: show.img }), source: '豆瓣' }];
  })).sort((a, b) => Number(normalized(b.title) === normalized(query)) -
    Number(normalized(a.title) === normalized(query)));
}

async function seriesPosters(query) {
  const sources = [catalogFilms(query, 'series'), doubanPosters(query, 'series')];
  if (/\p{Script=Han}/u.test(query)) sources.reverse();
  const [preferred, secondary] = await Promise.allSettled(sources);
  if (preferred.value?.length) return preferred.value;
  if (secondary.value?.length) return secondary.value;
  const shows = await television(query, true).catch(() => []);
  return shows.filter(show => show.artwork).map(show => ({ ...show, id: 'series:' + show.id }));
}

async function doubanBooks(query) {
  const books = await json(mediaUrl('books', { q: query }), undefined, 6500);
  return unique(books.flatMap(book => {
    if (!/^\d+$/.test(book.id) || !book.title || !book.pic) return [];
    return [{ id: 'manga:douban:' + book.id, title: book.title, by: book.author_name, year: book.year,
      artwork: mediaUrl('image', { url: book.pic }), source: '豆瓣读书' }];
  }));
}
async function mangaCovers(query) {
  const books=await doubanBooks(query).catch(()=>[]);if(books.length)return books;
  return anilistManga(query);
}
async function anilistManga(query) {
  const search = mangaAliases.get(query) || query;
  const results = (await readJSON('https://graphql.anilist.co', {timeout:6500,method:'POST',body:JSON.stringify({
    query:'query($term:String!){Page(perPage:15){media(search:$term,type:MANGA,isAdult:false,sort:SEARCH_MATCH){id format title{english native romaji} startDate{year} coverImage{large}}}}',
    variables:{term:search}
  })})).data?.Page?.media;
  if (!Array.isArray(results)) throw new Error('漫画检索服务返回的数据无效');
  return results.flatMap(manga => {
    const title = clean(manga.title?.english || manga.title?.native || manga.title?.romaji);
    const artwork = manga.coverImage?.large;
    if (manga.format === 'NOVEL' || !title || !/^https:\/\/s4\.anilist\.co\/file\/anilistcdn\/media\/manga\//.test(artwork)) return [];
    return [{ id: 'manga:anilist:' + manga.id, title, year: manga.startDate?.year,
      artwork, artworkFallback: url(endpoints.posterRelay, { url: artwork }), source: 'AniList' }];
  });
}

function wikipediaFilms(query, language) {
  const wiki = 'https://' + language + '.wikipedia.org';
  return json(url(wiki + '/w/api.php', {
    action: 'query', generator: 'search', gsrsearch: query + (language === 'zh' ? ' 電影' : ' film'),
    gsrlimit: '14', prop: 'pageimages|description', pilicense: 'any', pithumbsize: '650', format: 'json', origin: '*',
  }), undefined, 6500).then(data => Object.values(data.query?.pages || {}).sort((a, b) => a.index - b.index).flatMap(item => {
    if (!item.thumbnail?.source || !Number.isFinite(item.pageid)) return [];
    const artwork = new URL(item.thumbnail.source);
    if (artwork.protocol !== 'https:' || artwork.hostname !== 'upload.wikimedia.org') return [];
    const { width, height } = item.thumbnail;
    const description = clean(item.description);
    // Keep portrait movie artwork and exclude pages for people, books and fictional characters.
    if (!/film|movie|電影|电影|影片/i.test(description + ' ' + item.title) || !(height > width * 1.12)) return [];
    if (/actor|actress|producer|director|screenwriter|演员|演員|导演|導演/i.test(description) &&
        !/film (?:by|directed|starring)|movie (?:by|directed|starring)|[0-9]{4}.*(?:电影|電影)/i.test(description)) return [];
    const title = item.title.replace(/\s*[（(](?:\d{4}\s*)?(?:film|movie|電影|电影)[）)]\s*$/i, '');
    return [{ id: 'movie:' + normalized(title), title, by: description, year: (description + ' ' + item.title).match(/\b(?:18|19|20)\d{2}\b/)?.[0], artwork: artwork.href, source: 'Wikipedia' }];
  }));
}

async function films(query) {
  const [catalog, local] = await Promise.allSettled([catalogFilms(query), doubanPosters(query, 'movie')]);
  if (/\p{Script=Han}/u.test(query) && local.value?.length) return local.value;
  if (catalog.value?.length) return catalog.value;
  if (local.value?.length) return local.value;
  const language = /\p{Script=Han}/u.test(query) ? 'zh' : 'en';
  const [wiki, top] = await Promise.allSettled([wikipediaFilms(query, language), chart('movie', 'us', 6500)]);
  const matching = (top.value || []).filter(film => normalized(film.title).includes(normalized(query)));
  const result = unique([...(wiki.value || []), ...matching]);
  if (!result.length && catalog.status === 'rejected' && wiki.status === 'rejected') {
    throw new Error('电影检索服务暂时不可用，请稍后重试');
  }
  return result;
}

const verbs = ['bring','call','carry','come','cut','drop','fall','figure','find','get','give','go','hold',
  'keep','leave','look','make','move','pick','point','pull','put','run','set','show','stand','take','turn','work'];

const phraseKey = value => normalized(value).replace(/[-‐‑–—]/g, ' ').replace(/\s+/g, ' ');
const phraseSource = new URL('./english-phrases.json', import.meta.url).href;
const phraseLayoutURL = 'https://shidaifufen.github.io/todoocard-eink/online-layouts/english.json';
const phraseLayoutCacheKey = 'todocard-english-layout-v1';
export const defaultPhraseLayout = {
  inset: 28, markerWidth: 8, markerHeight: 16, markerGap: 10, headingSize: 21, bodyOffset: 32,
};

function validatePhraseLayout(raw) {
  if (raw?.schemaVersion !== 1) throw new Error('英语卡片版式版本无效');
  const limits = {
    inset: [18, 42], markerWidth: [4, 12], markerHeight: [8, 24],
    markerGap: [6, 20], headingSize: [17, 24], bodyOffset: [29, 37],
  };
  const layout = {};
  for (const [name, [min, max]] of Object.entries(limits)) {
    const value = raw[name] ?? defaultPhraseLayout[name];
    if (!Number.isInteger(value) || value < min || value > max) throw new Error('英语卡片版式超出范围');
    layout[name] = value;
  }
  return layout;
}

export async function loadPhraseLayout() {
  try {
    const raw = await json(phraseLayoutURL, 8 * 1024, 2000);
    const layout = validatePhraseLayout(raw);
    try { localStorage.setItem(phraseLayoutCacheKey, JSON.stringify(raw)); } catch {}
    return layout;
  } catch {
    try { return validatePhraseLayout(JSON.parse(localStorage.getItem(phraseLayoutCacheKey))); }
    catch { return defaultPhraseLayout; }
  }
}

async function teachingPhrases() {
  const rows = await json(phraseSource, 256 * 1024, 4000);
  return rows.map(row => {
    const meanings = row.senses.map(([zh]) => zh).join(' / ');
    const definitions = row.senses.map(([, en], index) => (index + 1) + '. ' + en).join('\n');
    return { id: 'phrase:' + phraseKey(row.title), title: row.title, by: row.type,
      labels: ['中文释义', '英文释义', '双语例句', '用法解析'],
      details: [meanings, definitions, row.example + '\n' + row.translation, row.note],
      source: '土豆片英语词条' };
  });
}

async function dictionaryPhrase(query) {
  const rows = await json(endpoints.phraseDictionary + encodeURIComponent(query), 512 * 1024, 4000);
  const definitions = rows.flatMap(row => (row.meanings || []).flatMap(meaning =>
    (meaning.definitions || []).map(definition => ({ ...definition, part: meaning.partOfSpeech }))));
  const distinct = [...new Map(definitions.filter(def => def.definition)
    .map(def => [normalized(def.definition), def])).values()];
  if (!distinct.length) return [];
  const synonyms = [...new Set(distinct.flatMap(def => def.synonyms || []))].slice(0, 6).join(' / ');
  const example = distinct.find(def => def.example)?.example;
  return [{ id: 'phrase:' + phraseKey(query), title: rows[0].word || query, by: distinct[0].part,
    labels: ['英文释义', '例句原文', '近义表达'],
    details: [distinct.slice(0, 4).map((def, index) => (index + 1) + '. ' + clean(def.definition)).join('\n'),
      clean(example), synonyms],
    source: 'Wiktionary · CC BY-SA 3.0', sourceUrl: rows[0].sourceUrls?.find(address =>
      typeof address === 'string' && address.startsWith('https://en.wiktionary.org/wiki/')) }];
}

async function phrases(query) {
  // Datamuse reflects the request origin. Keep shared caches separated by origin.
  const words = await json(url(endpoints.english, {
    sp: query, md: 'd', max: '45', todocard_cache: dictionaryCacheKey,
  }), undefined, 4500);
  return words.flatMap(item => {
    if (!item.word?.includes(' ') || item.word.length > 42) return [];
    const meanings = (item.defs || []).map(def => clean(def.split('\t').at(-1))).filter(Boolean);
    if (!meanings.length) return [];
    return [{ id: 'phrase:' + normalized(item.word), title: item.word, details: meanings.slice(0, 3), source: 'Datamuse / Wiktionary' }];
  });
}

async function findPhrases(query) {
  const curated = await teachingPhrases().catch(() => []);
  const key = phraseKey(query);
  const exact = curated.find(item => phraseKey(item.title) === key);
  if (exact) return [exact];
  const related = curated.filter(item => phraseKey(item.title).includes(key) || item.details[0].includes(query));
  if (/\p{Script=Han}/u.test(query)) return related;
  const detailed = await dictionaryPhrase(key).catch(() => []);
  if (detailed.length) return detailed;
  const online = await phrases(query).then(items => items.length ? items : phrases(query + '*')).catch(error => {
    if (related.length) return [];
    throw error;
  });
  const curatedIds = new Set(related.map(item => item.id));
  return [...related, ...online.filter(item => !curatedIds.has(item.id))];
}

async function idioms(query) {
  const limit = 16 * 1024 * 1024;
  const parts = Array.from({ length: 8 }, (_, index) =>
    new URL('./idiom-dictionary-' + (index + 1) + '.json.gz', import.meta.url).href);
  const all = await Promise.all(parts.map(part => json(part, limit, 12000, true))).then(rows => rows.flat())
    .catch(() => json(endpoints.idioms, limit, 8000))
    .catch(() => json(endpoints.idiomsFallback, limit, 8000));
  const plain = value => normalized(value).normalize('NFD').replace(/[\p{M}\s]+/gu, '');
  const filter = plain(query);
  const selected = filter ? all.filter(item => item.word?.includes(filter) ||
    plain(item.pinyin).includes(filter)).slice(0, 40) :
    all.filter(item => item.word?.length === 4 && item.explanation?.trim());
  return selected.map(item => ({ id: 'idiom:' + item.word, title: item.word, by: item.pinyin,
    details: [item.explanation, item.example, item.derivation].map(clean), labels: ['释义', '例句', '出处'],
    source: 'chinese-xinhua' }));
}

const currencyNames = { 人民币: 'CNY', 美元: 'USD', 港币: 'HKD', 港元: 'HKD', 欧元: 'EUR', 日元: 'JPY', 英镑: 'GBP' };
const currencyCode = value => currencyNames[value] || value.toUpperCase();
const num = (value, digits = 0) => new Intl.NumberFormat('en', { maximumFractionDigits: digits }).format(value);
const regions = {
  CN: '中国内地', HK: '中国香港', MO: '中国澳门', JP: '日本', KR: '韩国', US: '美国', GB: '英国', SG: '新加坡',
  AU: '澳大利亚', CA: '加拿大', DE: '德国', FR: '法国',
};

async function rates(query) {
  const [base = 'USD', ...requested] = query.split(/[\s,，/]+/).filter(Boolean).map(currencyCode);
  const symbols = [...new Set(requested.length ? requested : ['CNY', 'HKD', 'EUR', 'JPY', 'USD'])]
    .filter(code => code !== base).slice(0, 4);
  if (![base, ...symbols].every(code => /^[A-Z]{3}$/.test(code)) || !symbols.length) {
    throw new Error('请输入不同的货币代码，例如 USD HKD，或输入人民币');
  }
  const data = await json(url(endpoints.rates, { base, symbols: symbols.join(',') }));
  const rows = symbols.filter(code => Number.isFinite(data.rates?.[code]) && data.rates[code] > 0)
    .map(code => [code, num(data.rates[code], 6)]);
  if (!rows.length || !data.date) return [];
  return [{ id: 'rates:' + base + ':' + symbols.join(',') + ':' + data.date, title: '1 ' + base,
    by: data.date + ' · 参考汇率', rows, source: 'Frankfurter' }];
}

function localDay() {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

async function mainlandHolidays(provider) {
  const today = chinaDate();
  const year = Number(today.slice(0, 4));
  const calendars = await Promise.all([year, year + 1].map(async y => {
    const sources = [
      'https://timor.tech/api/holiday/year/' + y,
      'https://shidaifufen.github.io/todoocard-eink/holidays-cn/' + y + '.json',
      new URL('./holidays-cn/' + y + '.json', import.meta.url).href,
      'https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/' + y + '.json',
    ];
    const addresses=provider==='timor'?sources.slice(0,1):provider==='official'?sources.slice(1):sources;
    for (const address of addresses) {
      try { return normalizeCalendar(await json(address, 256 * 1024, 4500), y); }
      catch { /* use only published dates, never estimate missing years */ }
    }
    return null;
  }));
  if (!calendars.some(Boolean)) throw new Error('中国内地假期暂时获取失败，请稍后重试');
  return [buildChinaHolidayItem(calendars.filter(Boolean), today)];
}

async function holidays(query) {
  if (!query.trim() || /^(中国|中国内地|中国大陆|内地|大陆|cn|china)$/i.test(query.trim())) return mainlandHolidays();
  const region = Object.keys(regions).find(code =>
    regions[code] === query || regions[code].replace(/^中国/, '') === query) || query.toUpperCase() || 'CN';
  if (!/^[A-Z]{2}$/.test(region)) {
    throw new Error('请输入中国内地、香港、日本、美国，或两位地区代码');
  }
  const today = localDay();
  const year = new Date(today).getUTCFullYear();
  const upcoming = async year => {
    const data = await json(endpoints.holidays + '/' + year + '/' + region);
    return data.filter(day => Date.parse(day.date) >= today && day.global)
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((day, index, list) => index === 0 || day.date !== list[index - 1].date);
  };
  const dates = await upcoming(year);
  if (dates.length < 4) {
    try { dates.push(...await upcoming(year + 1)); }
    catch (error) { if (!dates.length) throw error; }
  }
  if (!dates.length) return [];
  const days = (Date.parse(dates[0].date) - today) / 86400000;
  return [{ id: 'holidays:' + region + ':' + today, title: days ? '还有 ' + days + ' 天' : '今天是假日',
    by: regions[region] || region, rows: dates.slice(0, 4).map(day => [day.date.slice(5), clean(day.localName || day.name)]),
    source: 'Nager.Date · 全国或全区公共假日' }];
}

async function earthquakes(query) {
  const data = await json(endpoints.earthquakes);
  return (data.features || []).map(({ id, properties: p, geometry }) => {
    if (!Number.isFinite(p?.mag) || !Number.isFinite(p.time) || !p.place ||
        !p.place.toLowerCase().includes(query.toLowerCase())) return null;
    const depth = geometry?.coordinates?.[2];
    return { id: 'quake:' + id + ':' + p.updated, title: 'M ' + num(p.mag, 1), by: p.place,
      rows: [['时间 UTC', new Date(p.time).toISOString().slice(0, 16).replace('T', ' ')],
        ['深度', Number.isFinite(depth) ? num(depth, 1) + ' km' : '暂无']],
      source: 'USGS · 近一周重要地震', time: p.time };
  }).filter(Boolean).sort((a, b) => b.time - a.time).slice(0, 18);
}

async function television(query, includeArtwork = false) {
  const data = await json(url(endpoints.television, { q: query }));
  return data.map(({ show }) => {
    if (!show?.name || !show.id) return null;
    const summary = clean(show.summary?.replace(/<[^>]*>/g, ' ')
      .replace(/&(?:amp|quot|#39|nbsp);/g, entity => ({ '&amp;': '&', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' })[entity]));
    const artwork = includeArtwork && /^https:\/\/static\.tvmaze\.com\/uploads\//.test(show.image?.original) ?
      show.image.original : '';
    return { id: 'tv:' + show.id, title: clean(show.name), by: show.genres?.join(' · ') || show.language || '',
      year: show.premiered?.slice(0, 4), artwork,
      rows: [['首播', show.premiered], ['状态', ({ Running: '播出中', Ended: '已完结', 'In Development': '制作中' })[show.status] || show.status],
        ['平台', show.network?.name || show.webChannel?.name], ['评分', show.rating?.average ? num(show.rating.average, 1) + ' / 10' : '暂无']]
        .filter(([, value]) => value), summary: summary.slice(0, 450), source: 'TVmaze · CC BY-SA' };
  }).filter(Boolean).slice(0, 15);
}

async function findLegacy(kind, query) {
  query = clean(query).slice(0, 100);
  if (kind === 'rates') return rates(query);
  if (kind === 'holidays') return holidays(query);
  if (kind === 'earthquake') return earthquakes(query);
  if (!query) throw new Error('请输入搜索内容');
  switch (kind) {
    case 'music': return songs(query);
    case 'movie': return films(query);
    case 'series': return seriesPosters(query);
    case 'manga': return mangaCovers(query);
    case 'english': return findPhrases(query);
    case 'idiom': return idioms(query);
    case 'television': return television(query);
    default: throw new Error('未支持的场景');
  }
}

const randomIndex = length => Math.floor(Math.random() * length);
async function randomLegacy(kind) {
  if (kind === 'music') {
    const timeoutMs = 8000;
    const country = ['hk', 'us'][randomIndex(2)];
    const loadChart = async market => {
      const items = await chart(kind, market, timeoutMs);
      if (!items.length) throw new Error('音乐榜单没有可用封面');
      return items;
    };
    const other = country === 'hk' ? 'us' : 'hk';
    return loadChart(country).catch(() => loadChart(other)).catch(() =>
      songs(fallbackTracks[randomIndex(fallbackTracks.length)], 'hk', 6500));
  }
  if (kind === 'movie') {
    const items = await chart(kind, 'us', 6500).catch(() => []);
    return items.length ? items : films(fallbackFilms[randomIndex(fallbackFilms.length)]);
  }
  if (kind === 'series') return seriesPosters(seriesTitles[randomIndex(seriesTitles.length)]);
  if (kind === 'manga') return mangaCovers(mangaTitles[randomIndex(mangaTitles.length)]);
  if (kind === 'english') return teachingPhrases().catch(() => phrases(verbs[randomIndex(verbs.length)] + ' *'));
  if (kind === 'idiom') return idioms('');
  if (kind === 'television') {
    const titles = ['Sherlock', 'The Office', 'Planet Earth', 'Friends', 'Doctor Who', 'The Crown'];
    return television(titles[randomIndex(titles.length)]);
  }
  return findItems(kind, '');
}

async function lrclibLyrics(track) {
  const query = url(endpoints.lyrics + '/api/search', { track_name: track.title, artist_name: track.by });
  const results = await json(query, 2 * 1024 * 1024, 6500);
  const comparable = value => normalized(value).replace(/[\p{P}\s]/gu, '');
  const title = comparable(track.title);
  const artist = comparable(track.by);
  const matched = results.filter(item => comparable(item.trackName) === title && artist &&
    comparable(item.artistName).includes(artist) && !item.instrumental && item.plainLyrics &&
    (!Number.isFinite(track.duration) || Math.abs(item.duration - track.duration) <= 15));
  matched.sort((a, b) => Number.isFinite(track.duration) ?
    Math.abs(a.duration - track.duration) - Math.abs(b.duration - track.duration) : 0);
  const lyrics = matched[0]?.plainLyrics;
  return lyrics ? lyrics.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, 180) : [];
}

export async function songLyrics(track) {
  if (!track.neteaseId) {
    const lines = await lrclibLyrics(track).catch(() => []);
    if (lines.length || !hasMediaBackend()) return { lines, source: 'LRCLIB' };
  }
  const comparable = value => normalized(value).replace(/[\p{P}\s]/gu, '');
  const match = track.neteaseId ? track : (await neteaseSongs(track.title + ' ' + track.by)).find(item =>
    comparable(item.title) === comparable(track.title) && comparable(item.by) === comparable(track.by) &&
    (!Number.isFinite(track.duration) || Math.abs(item.duration - track.duration) <= 15));
  if (!match) return { lines: [], source: '' };
  const data = await json(mediaUrl('lyrics', { id: match.neteaseId }), undefined, 6500);
  const lines = (data.lrc?.lyric || '').split(/\r?\n/)
    .filter(line => /^\[\d+:\d+/.test(line))
    .map(line => line.replace(/^(?:\[[\d:.]+\])+\s*/, '').trim()).filter(Boolean).slice(0, 180);
  return { lines, source: '网易云音乐' };
}

export async function loadArt(artwork, fallback) {
  try {
    return await loadArtwork(artwork);
  } catch (error) {
    if (!fallback) throw error;
    return loadArtwork(fallback);
  }
}

function loadArtwork(artwork) {
  if (!artwork) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timeout = setTimeout(() => { image.removeAttribute('src'); reject(new Error('图片下载超时')); }, 12000);
    image.crossOrigin = 'anonymous';
    image.onload = () => { clearTimeout(timeout); resolve(image); };
    image.onerror = () => { clearTimeout(timeout); reject(new Error('封面暂时无法载入')); };
    image.src = artwork;
  });
}

async function readJSON(address,options) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),options.timeout||6500);
  try {const response=await fetch(address,{method:options.method,headers:{'Content-Type':'application/json'},body:options.body,signal:controller.signal,credentials:'omit'});if(!response.ok)throw Error('接口返回 HTTP '+response.status);return await response.json();}
  finally{clearTimeout(timer);}
}
async function wmdbPosters(query,kind) {
  const address=hasMediaBackend()?mediaUrl('wmdb',{q:query}):url('https://api.wmdb.tv/api/v1/movie/search',{q:query,limit:20,skip:0,lang:'Cn'});
  const reply=await json(address,1024*1024,6500);
  const rows=Array.isArray(reply)?reply:reply.data;
  if(!Array.isArray(rows))throw Error('中文影视接口返回的数据无效');
  return unique(rows.flatMap(row=>{
    const item=(row.data||[]).find(v=>v.lang==='Cn')||row.data?.[0];
    if(!item)return [];
    const series=row.type==='TVSeries'||row.type==='TV'||Number(row.episodes)>0;
    if(kind==='manga'?!/动画|動漫|动漫|animation|anime/i.test(item.genre||''):series!==(kind==='series'))return [];
    const artwork=item.poster,title=clean(item.name||row.originalName),id=row.doubanId||row.imdbId;
    if(!title||!id||!/^https:\/\/img\.wmdb\.tv\/movie\/poster\//.test(artwork))return [];
    return [{id:kind+':wmdb:'+id,title,originalTitle:row.originalName,imdbId:row.imdbId,year:String(row.year||''),by:item.genre||'',
      artwork:hasMediaBackend()?mediaUrl('image',{url:artwork}):url(endpoints.posterRelay,{url:artwork}),artworkFallback:artwork,source:'WMDB 中文影视'}];
  }));
}

async function appleSongs(query) {
  const country=/[\u3400-\u9fff]/.test(query)?'hk':'us';
  const reply=await json(url(endpoints.apple+'/search',{term:query,country,media:'music',entity:'song',limit:'30'}));
  return (reply.results||[]).map(song).filter(Boolean);
}
async function appleFilms(query) {
  const country=/[\u3400-\u9fff]/.test(query)?'hk':'us';
  const reply=await json(url(endpoints.apple+'/search',{term:query,country,media:'movie',entity:'movie',limit:'25'}));
  return (reply.results||[]).flatMap(item=>{
    const artwork=imageURL(item.artworkUrl100,600,900);if(!artwork||!item.trackName)return [];
    return [{id:'movie:apple:'+item.trackId,title:item.trackName,year:item.releaseDate?.slice(0,4),artwork,source:'Apple TV'}];
  });
}
async function selectedItems(kind,query,preferred,random, { previousTerm, onTerm, excludeRecent } = {}) {
  if(!providerCatalog[kind])return random?randomLegacy(kind):findLegacy(kind,query);
  query=clean(query||'').slice(0,100);
  if(kind==='holidays' && query && !/^(中国|中国内地|中国大陆|内地|大陆|cn|china)$/i.test(query))return holidays(query);
  if(!random&&!query&&!['holidays','acg'].includes(kind))throw Error('请输入搜索内容');
  const pick=list=>list[randomIndex(list.length)];
  const pool = kind === 'music' ? randomArtists : kind === 'movie' ? randomFilms :
    kind === 'series' ? seriesTitles : kind === 'manga' ? mangaTitles : verbs;
  const term = random ? pick(pool.filter(value => value !== previousTerm)) : query;
  if (random) onTerm?.(term);
  const load=async provider=>{
    if(kind==='acg')return acgItems(provider,query,address=>fetchJSON(address,64*1024,6500));
    if(provider==='wmdb')return wmdbPosters(term,kind);
    if(kind==='music')return provider==='netease'?neteaseSongs(term):
      random ? appleSongs(term).catch(() => []).then(rows => rows.length ? rows : chart('music', 'hk', 6500)) : appleSongs(term);
    if(kind==='movie') {
      if(provider==='douban')return doubanPosters(term,'movie');
      if(provider==='cinemeta')return catalogFilms(term);
      if(provider==='wikipedia')return wikipediaFilms(term,/[\u3400-\u9fff]/.test(term)?'zh':'en');
      return random ? appleFilms(term).catch(() => []).then(rows => rows.length ? rows : chart('movie','us',6500)) : appleFilms(term);
    }
    if(kind==='series') {
      if(provider==='douban')return doubanPosters(term,'series');
      if(provider==='cinemeta')return catalogFilms(term,'series');
      return (await television(term,true)).filter(s=>s.artwork).map(s=>({...s,id:'series:'+s.id}));
    }
    if(kind==='manga')return provider==='douban'?doubanBooks(term):anilistManga(term);
    if(kind==='english') {
      if(provider==='dictionary')return dictionaryPhrase(random?pick(['breakthrough','resilience','perspective','keep up with']):term);
      if(provider==='datamuse')return phrases(random?term+' *':term);
      const rows=await teachingPhrases();if(random)return rows;
      const key=phraseKey(term),exact=rows.find(r=>phraseKey(r.title)===key);
      return exact?[exact]:rows.filter(r=>phraseKey(r.title).includes(key)||r.details.join(' ').includes(term));
    }
    if(kind==='holidays')return mainlandHolidays(provider);
    throw Error('未知接口类别');
  };
  const automaticFirst = kind === 'movie' && random && !hasMediaBackend() ? 'cinemeta' :
    ['movie','series'].includes(kind) && !/[\u3400-\u9fff]/.test(term) ? 'cinemeta' : undefined;
  const {value,info}=await tryProviders(kind,preferred,async provider => {
    const results = await load(provider);
    return excludeRecent ? results.filter(item => !excludeRecent(item)) : results;
  },{automaticFirst});
  return value.map(item=>({...item,requestProvider:info}));
}
export async function findItems(kind,query,preferred='auto'){return selectedItems(kind,query,preferred,false);}
export async function randomItems(kind,preferred='auto',options){return selectedItems(kind,'',preferred,true,options);}
