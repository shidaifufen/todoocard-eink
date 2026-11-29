const citySearch=require('./city-search.json');
const rows=value=>Object.values(value||{});
const code=value=>{
 const x=Number(value);
 return ({0:0,1:2,2:3,3:80,4:95,5:96,6:68,7:61,8:63,9:65,10:65,13:85,14:71,15:73,16:75,18:45,20:53,29:55,30:5,53:45})[x]??3;
};
async function domesticWeather(city,read) {
 const query=citySearch[city.replace(/市$/,'')]||city;
 const raw=await read('https://toy1.weather.com.cn/search?cityname='+encodeURIComponent(query),'https://www.weather.com.cn/');
 const entries=JSON.parse(raw.trim().replace(/^\(/,'').replace(/\)$/,''));
 const fields=entries.map(r=>r.ref.split('~')).find(r=>r.length>=10 && /^101\d{6}$/.test(r[0]) &&
  (r[2].replace(/市$/,'')===city.replace(/市$/,'')||r[3].toLowerCase()===city.toLowerCase()));
 if(!fields)throw Error('未找到国内天气城市');
 const reply=JSON.parse(await read('https://wis.qq.com/weather/common?source=xw&weather_type=observe%7Cforecast_1h%7Cforecast_24h%7Cair%7Crise&province='+encodeURIComponent(fields[9])+'&city='+encodeURIComponent(fields[2]),'https://tianqi.qq.com/'));
 const data=reply.data,current=data?.observe,at=String(current?.update_time||'');
 if(!/^\d{12}$/.test(at))throw Error('天气观测时间无效');
 const time=new Date(at.slice(0,4)+'-'+at.slice(4,6)+'-'+at.slice(6,8)+'T'+at.slice(8,10)+':'+at.slice(10,12)+':00+08:00').getTime();
 if(Math.abs(Date.now()-time)>3*3600000)throw Error('国内天气观测已过期');
 const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 const daily=rows(data.forecast_24h).filter(r=>r.time>=today).sort((a,b)=>a.time.localeCompare(b.time));
 const first=daily.find(r=>r.time===today);if(!first)throw Error('缺少今日预报');
 const sun=rows(data.rise).find(r=>r.time===today.replace(/-/g,''));
 return {weather:{requestedCity:city,city:fields[2],updatedAt:Date.now(),temp:Number(current.degree),hum:Number(current.humidity),
 aqi:Number(data.air?.aqi),code:code(current.weather_code),text:current.weather,hi:Number(first.max_degree),lo:Number(first.min_degree),
 clock:at.slice(8,10)+':'+at.slice(10,12),source:'腾讯天气',sunrise:sun?.sunrise,sunset:sun?.sunset,
 daily3:daily.slice(1,4).map((r,i)=>({label:['明天','后天',r.time.slice(5)][i],text:r.day_weather,hi:Number(r.max_degree),lo:Number(r.min_degree)}))},
 hourly:rows(data.forecast_1h).filter(r=>String(r.update_time)>=at.slice(0,10)+'0000').sort((a,b)=>a.update_time.localeCompare(b.update_time)).slice(0,6).map(r=>({t:r.update_time.slice(8,10)+':'+r.update_time.slice(10,12),temp:Number(r.degree),text:r.weather}))};
}
module.exports={domesticWeather};
