const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// Bounded histogram adjustment for six-color displays. The result consists of
// existing tone parameters; quantization, compression and BLE stay unchanged.
export function adaptiveTone({data,width,height}) {
  const histogram = new Uint32Array(256), bins = new Uint32Array(512);
  const stride = Math.max(1, Math.ceil(Math.sqrt(width * height / 16384)));
  let count=0, chroma=0, colorful=0, nearWhite=0, nearBlack=0;
  for (let y=0;y<height;y+=stride) for (let x=0;x<width;x+=stride) {
    const i=(y*width+x)*4;
    if (data[i+3]<128) continue;
    const r=data[i],g=data[i+1],b=data[i+2];
    const high=Math.max(r,g,b),low=Math.min(r,g,b),spread=high-low;
    histogram[Math.round(.299*r+.587*g+.114*b)]++;
    bins[(r>>5)*64+(g>>5)*8+(b>>5)]++;
    chroma+=spread; if(spread>35)colorful++;
    if(low>=236)nearWhite++; if(high<=24)nearBlack++;
    count++;
  }
  const neutral={brightness:100,contrast:100,saturation:100,shadows:0,snap:0};
  if(!count)return {...neutral,adaptive:true,reason:'透明图片，保留原色'};
  const percentile = ratio => {
    let n=0;
    for(let i=0;i<256;i++){n+=histogram[i];if(n>=Math.max(1,count*ratio))return i;}
    return 255;
  };
  const p05=percentile(.05),median=percentile(.5),p95=percentile(.95);
  const flat=Array.from(bins).sort((a,b)=>b-a).slice(0,6).reduce((a,b)=>a+b,0)/count;
  const graphic=flat>.83 && (nearWhite+nearBlack)/count>.45;
  const grayscale=colorful/count<.025 && chroma/count<12;
  const range=p95-p05;
  let contrast=graphic?108:range<15?102:Math.round(clamp(220/Math.max(range,1)*100,104,126));
  let brightness=graphic?101:Math.round(clamp(100+(132-median)*.095,98,113));
  const gain=contrast/100;
  // Preserve bright pixels instead of applying the same exposure lift to every photo.
  if(p95>220)brightness=Math.min(brightness,Math.floor(100+(252-(p95*gain+128*(1-gain)))/2.55));
  brightness=clamp(brightness,98,113);
  const shadows=graphic||median>170||range<15?0:Math.round(clamp((120-median)*.65+(p05<30?8:0),0,52));
  const saturation=grayscale?100:Math.round(clamp(110+(70-chroma/count)*.28,106,132));
  const snap=graphic?65:grayscale?24:range<45?16:28;
  return {brightness,contrast,saturation,shadows,snap,adaptive:true,
    reason:graphic?'净底图文':grayscale?'黑白层次':shadows>=20?'暗部提亮':range<120?'柔和对比':'均衡鲜明'};
}

export const adaptive = {brightness:100,contrast:100,saturation:100,shadows:0,snap:0,adaptive:true};
