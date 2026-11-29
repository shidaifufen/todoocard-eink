import {cloudContent,call,publicImage,publicRequest,request} from '../shared/miniplatform.js';
import {rememberFile} from './images.js';
import {wxText} from '../shared/templates.js';

export async function refreshContent(kind, state, {strict=false}={}) {
  if(kind==='history') {
    const rows=await cloudContent('history');
    const previous=state.historyToday;
    const index=rows.findIndex(r=>r.title===previous?.title&&r.date===previous?.date);
    return {historyToday:rows[(index+1)%rows.length]};
  }
  if (kind === 'quote') {
    const reply = await publicRequest('https://v1.hitokoto.cn/?encode=json&max_length=60');
    if (!reply.hitokoto) throw new Error('没有获取到句子');
    return {quote: reply.hitokoto, quoteBy: reply.from_who || reply.from || '佚名'};
  }
  if (kind === 'poem') {
    const reply = await publicRequest('https://v2.jinrishici.com/one.json');
    const poem = reply.data?.origin;
    if (!poem?.content?.length) throw new Error('没有获取到诗词');
    return {poem: {title: poem.title, dynasty: poem.dynasty, author: poem.author,
      lines: poem.content}, poemNote: (poem.translate || []).join(' ')};
  }
  if (kind === 'summary') {
    const results = await Promise.allSettled([refreshContent('quote', state), weather(state)]);
    if(strict && results.some(r=>r.status==='rejected'))throw Error('总结资料未能完整刷新：'+results.filter(r=>r.status==='rejected').map(r=>r.reason.message).join(' · '));
    const patches = results.filter(result => result.status === 'fulfilled').map(result => result.value);
    if (!patches.length) throw results[0].reason;
    return Object.assign({}, ...patches);
  }
  return weather(state);
}

async function weather(state) {
  return cloudContent('weather',{city:state.city.trim()}).catch(()=>globalWeather(state));
}
async function globalWeather(state) {
  const city = state.city.trim();
  if (!city) throw new Error('请输入天气城市');
  const place = state.weather?.requestedCity === city ? state.weather.place : null;
  const geo = place || (await publicRequest('https://geocoding-api.open-meteo.com/v1/search', {
    data: {name: city, count: 1, language: 'zh'},
  })).results?.[0];
  if (!geo) throw new Error('找不到这个城市');
  const coords = {latitude: geo.latitude, longitude: geo.longitude, timezone: 'auto'};
  const [forecast, air] = await Promise.all([
    publicRequest('https://api.open-meteo.com/v1/forecast', {data: {...coords,
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code',
      hourly: 'temperature_2m,weather_code',
      daily: 'temperature_2m_max,temperature_2m_min,weather_code,sunrise,sunset', forecast_days: 4}}),
    publicRequest('https://air-quality-api.open-meteo.com/v1/air-quality', {
      data: {...coords, current: 'us_aqi'},
    }).catch(() => null),
  ]);
  if (!forecast.current || !forecast.hourly || !forecast.daily) throw new Error('天气接口暂时不可用');
  const {current, daily, hourly} = forecast;
  const start = Math.max(0, hourly.time.findIndex(time => time >= current.time));
  return {weather: {
    requestedCity: city, city: geo.name, place: geo, updatedAt: Date.now(),
    temp: current.temperature_2m, feels: current.apparent_temperature,
    hum: current.relative_humidity_2m, aqi: air?.current?.us_aqi, code: current.weather_code,
    text: wxText(current.weather_code), hi: daily.temperature_2m_max[0], lo: daily.temperature_2m_min[0],
    clock: current.time.slice(11, 16), sunrise: daily.sunrise[0]?.slice(11, 16),
    sunset: daily.sunset[0]?.slice(11, 16),
    daily3: daily.time.slice(1, 4).map((day,i) => ({
      label: ['明天','后天',day.slice(5)][i], text: wxText(daily.weather_code[i+1]),
      hi: daily.temperature_2m_max[i+1], lo: daily.temperature_2m_min[i+1],
    })),
  }, hourly: hourly.time.slice(start, start + 6).map((time,i) => ({
    t: time.slice(11, 16), temp: hourly.temperature_2m[start+i], text: wxText(hourly.weather_code[start+i]),
  }))};
}

export async function analysis(state) {
  const {endpoint, model, key} = state.ai;
  if (!endpoint || !model || !key) throw new Error('请在设置里填写文本接口、模型和密钥');
  const {poem} = state;
  const reply = await request(endpoint.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', header: {'Content-Type': 'application/json', Authorization: 'Bearer ' + key},
    data: {model, max_tokens: 350, messages: [{role: 'user',
      content: '为《' + poem.title + '》写 70 至 110 字中文赏析，不编造背景。诗句：' + poem.lines.join(' / ')}]},
    timeout: 25000,
  });
  const note = reply.choices?.[0]?.message?.content?.trim();
  if (!note) throw new Error('接口没有返回赏析');
  return note.slice(0, 400);
}

export async function fetchArtwork(kind, state, prompt) {
  if (kind === 'bing') {
    const reply = await publicRequest('https://www.bing.com/HPImageArchive.aspx', {
      data:{format:'js',idx:0,n:1,mkt:'zh-CN'},
    });
    const picture = reply.images?.[0];
    if (!picture?.url?.startsWith('/th?')) throw new Error('壁纸接口没有返回图片');
    const path = await publicImage('https://www.bing.com' + picture.url);
    return {path:await rememberFile(path), meta:{}, credit:picture.copyright};
  }
  const {imageEndpoint,imageKey,imageModel} = state.ai;
  if (!prompt?.trim()) throw new Error('请输入生图提示词');
  if (!imageKey || !imageEndpoint || !imageModel) throw new Error('请在设置里配置生图接口、模型和密钥');
  const reply = await request(imageEndpoint.replace(/\/+$/, '') + '/images/generations', {
    method:'POST', header:{'Content-Type':'application/json',Authorization:'Bearer '+imageKey},
    data:{model:imageModel,prompt:prompt.trim(),size:'1024x1024',n:1}, timeout:60000,
  });
  const result=reply.data?.[0];
  if (result?.b64_json) {
    const path=wx.env.USER_DATA_PATH + '/generated-'+Date.now()+'.png';
    wx.getFileSystemManager().writeFileSync(path,result.b64_json,'base64');
    return {path,meta:{}};
  }
  if (result?.url?.startsWith('https://')) return {path:await download(result.url),meta:{}};
  throw new Error('接口没有返回可用图片');
}

async function download(url) {
  const reply = await call('downloadFile',{url,timeout:15000});
  if (reply.statusCode !== 200) throw new Error('图片下载失败');
  return rememberFile(reply.tempFilePath);
}
