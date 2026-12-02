const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export const adaptive={brightness:100,contrast:100,saturation:100,shadows:0,snap:0,adaptive:true};

// Analyze only the cropped artwork. Existing manual controls and the six-color encoder stay unchanged.
export function adaptiveTone({data,width,height}) {
  const hist=new Uint32Array(256),bins=new Uint32Array(512),samples=[];
  const stride=Math.max(1,Math.ceil(Math.sqrt(width*height/16384)));
  let chroma=0,colorful=0,white=0,black=0,dark=0,pastel=0;
  for(let y=0;y<height;y+=stride)for(let x=0;x<width;x+=stride){
    const i=(y*width+x)*4;if(data[i+3]<128)continue;
    const r=data[i],g=data[i+1],b=data[i+2],hi=Math.max(r,g,b),lo=Math.min(r,g,b),spread=hi-lo;
    const luma=.299*r+.587*g+.114*b;samples.push([r,g,b,luma,spread]);
    hist[Math.round(luma)]++;bins[(r>>5)*64+(g>>5)*8+(b>>5)]++;
    chroma+=spread;colorful+=spread>35;white+=lo>=236;black+=hi<=24;dark+=luma<55;
    pastel+=luma>165&&spread>=18&&spread<100;
  }
  const count=samples.length;if(!count)return {...adaptive,reason:'透明图片，保留原色'};
  function percentile(ratio){let n=0;for(let i=0;i<256;i++){n+=hist[i];if(n>=Math.max(1,count*ratio))return i;}return 255;}
  const p05=percentile(.05),median=percentile(.5),p95=percentile(.95),span=p95-p05,meanChroma=chroma/count;
  const flat=Array.from(bins).sort((a,b)=>b-a).slice(0,6).reduce((a,b)=>a+b,0)/count;
  const graphic=flat>.83&&(white+black)/count>.45;
  const gray=colorful/count<.025&&meanChroma<12;
  const pale=!gray&&!graphic&&(pastel/count>.5||median>175&&meanChroma<75);
  const illustration=!gray&&!graphic&&!pale&&flat>.50&&colorful/count>.15&&median>=85&&dark/count<=.42;
  const lowLight=!graphic&&!pale&&!illustration&&(median<85||dark/count>.42);
  let brightness,contrast,saturation,shadows,snap,reason;
  if(graphic){brightness=100;contrast=112;saturation=gray?100:135;shadows=0;snap=72;reason='图文净底';}
  else if(gray){brightness=median<85?104:100;contrast=Math.round(clamp(220/Math.max(span,1)*100,108,126));saturation=100;shadows=median<85?30:0;snap=30;reason='黑白层次';}
  else if(pale){brightness=94;contrast=128;saturation=152;shadows=0;snap=24;reason='浅色插画增色';}
  else if(illustration){brightness=100;contrast=126;saturation=148;shadows=median<95?16:0;snap=52;reason='插画净色';}
  else if(lowLight){brightness=107;contrast=112;saturation=142;shadows=Math.round(clamp((100-median)*.5+22,24,48));snap=26;reason='暗部照片提亮';}
  else {brightness=median>170?99:102;contrast=Math.round(clamp(225/Math.max(span,1)*100,116,128));saturation=142;shadows=p05<35?16:0;snap=36;reason='照片鲜明';}
  if(!gray)saturation=Math.round(clamp(saturation+(55-meanChroma)*.15,112,pale?170:156));
  if(!graphic&&p95>235)brightness=Math.min(brightness,100);
  // Protect colored highlights and shadow detail; pure white/black backgrounds are intentionally excluded.
  for(let pass=0;pass<3;pass++){
    let lostHighlights=0,lostShadows=0;
    const gain=contrast/100,offset=128*(1-gain)+(brightness-100)*2.55;
    for(const [r,g,b,luma,spread]of samples){
      const c=[r,g,b].map(v=>clamp((luma+(v-luma)*saturation/100)*gain+offset,0,255));
      const v=(.299*c[0]+.587*c[1]+.114*c[2])/255,lift=shadows*2.55*v*(1-v)**3;
      const lo=Math.min(...c)+lift,hi=Math.max(...c)+lift;
      if(spread>18&&luma<240&&lo>245)lostHighlights++;
      if(luma>65&&hi<14)lostShadows++;
    }
    if(lostHighlights/count>.025)brightness=Math.max(90,brightness-2);
    if(lostShadows/count>.04)contrast=Math.max(108,contrast-5);
    if(lostHighlights/count<=.025&&lostShadows/count<=.04)break;
  }
  return {brightness,contrast,saturation,shadows,snap,adaptive:true,reason};
}
