const number=value=>Number.isFinite(value);
const text=code=>code===0?'晴':code<=2?'多云':code===3?'阴':[45,48].includes(code)?'雾':code>=71&&code<=77?'雪':code>=95?'雷雨':'雨';
async function globalWeather(city,place,read) {
  const valid=place&&number(place.latitude)&&number(place.longitude)&&Math.abs(place.latitude)<=90&&Math.abs(place.longitude)<=180;
  const url=(base,values)=>{const u=new URL(base);u.search=new URLSearchParams(values).toString();return u.href;};
  const geo=valid?place:(await read(url('https://geocoding-api.open-meteo.com/v1/search',{name:city,count:1,language:'zh'}))).results?.[0];
  if(!geo)throw Error('找不到这个城市');
  const coords={latitude:geo.latitude,longitude:geo.longitude,timezone:'auto'};
  const [forecast,air]=await Promise.all([
    read(url('https://api.open-meteo.com/v1/forecast',{...coords,current:'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code',hourly:'temperature_2m,weather_code',daily:'temperature_2m_max,temperature_2m_min,weather_code,sunrise,sunset',forecast_days:4})),
    read(url('https://air-quality-api.open-meteo.com/v1/air-quality',{...coords,current:'us_aqi'})).catch(()=>null),
  ]);
  const {current,daily,hourly}=forecast;
  if(!current||!daily||!hourly||!number(current.temperature_2m))throw Error('天气资料不完整');
  const at=Date.parse(current.time+'Z')-(forecast.utc_offset_seconds||0)*1000;
  if(!number(at)||Math.abs(Date.now()-at)>3*3600000)throw Error('天气观测已经过期');
  const start=Math.max(0,hourly.time.findIndex(t=>t>=current.time));
  return {weather:{requestedCity:city,city:geo.name||city,place:geo,updatedAt:Date.now(),source:'Open-Meteo',
    temp:current.temperature_2m,feels:current.apparent_temperature,hum:current.relative_humidity_2m,aqi:air?.current?.us_aqi,code:current.weather_code,text:text(current.weather_code),
    hi:daily.temperature_2m_max[0],lo:daily.temperature_2m_min[0],clock:current.time.slice(11,16),sunrise:daily.sunrise?.[0]?.slice(11,16),sunset:daily.sunset?.[0]?.slice(11,16),
    daily3:daily.time.slice(1,4).map((day,i)=>({label:['明天','后天',day.slice(5)][i],text:text(daily.weather_code[i+1]),hi:daily.temperature_2m_max[i+1],lo:daily.temperature_2m_min[i+1]}))},
    hourly:hourly.time.slice(start,start+6).map((time,i)=>({t:time.slice(11,16),temp:hourly.temperature_2m[start+i],text:text(hourly.weather_code[start+i])}))};
}
module.exports={globalWeather};
