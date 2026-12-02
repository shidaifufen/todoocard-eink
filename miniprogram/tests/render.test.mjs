import test from 'node:test';
import assert from 'node:assert/strict';
import {paint} from '../shared/render.js';
import {neutral} from '../shared/tone.js';

test('Online typography keeps the floor after fitting long content and scaling',()=>{
  for(const kind of ['music','movie','series','manga','english','idiom']) {
    for(const style of ['cover','single','lyrics']) {
      const view=wechatCanvas();
      paint(view.canvas,kind,{title:'长标题用于验证自动缩小'.repeat(20),by:'作者'.repeat(30),source:'来源',
        year:'2026',details:['释义'.repeat(200),'原文'.repeat(200)],labels:['中文释义','解析']},
        {width:600,height:900},Array(40).fill('长歌词测试'.repeat(10)),neutral,style,{fontScale:.6});
      assert.ok(view.textBoxes.length);
      assert.ok(view.textBoxes.every(t=>t.size>=18),JSON.stringify({kind,style,sizes:view.textBoxes.map(t=>t.size)}));
    }
  }
});

function wechatCanvas(metrics = false) {
  const images=[],reads=[],texts=[],textBoxes=[],rectangles=[];
  const finite=values=>assert.ok(values.every(Number.isFinite),'WeChat drawing coordinates must be finite');
  const canvas={width:528,height:792};
  const ctx={canvas,save(){},restore(){},beginPath(){},clip(){},rect(...v){finite(v);},
    fillRect(...v){finite(v);rectangles.push({box:v,color:this.fillStyle});},measureText(s){
      const size=Number(this.font?.match(/([\d.]+)px/)?.[1]||24);
      const width=[...String(s)].reduce((sum,c)=>sum+size*(/[\u3400-\u9fff]/.test(c)?1:.53),0);
      return {width,...(metrics?{actualBoundingBoxAscent:-size*.1,actualBoundingBoxDescent:size*.95}:{})};
    },
    fillText(s,x,y){finite([x,y]);texts.push(s);textBoxes.push({text:s,x,y,size:Number(this.font.match(/([\d.]+)px/)[1])});},strokeText(s,x,y){finite([x,y]);},
    createLinearGradient(...v){finite(v);return {addColorStop(){}};},
    drawImage(img,...v){finite(v);images.push(v);},
    getImageData(x,y,width,height){
      finite([x,y,width,height]);assert.ok([x,y,width,height].every(Number.isInteger));
      assert.ok(width>0&&height>0&&x>=0&&y>=0&&x+width<=528&&y+height<=792);
      reads.push({x,y,width,height});return {width,height,data:new Uint8ClampedArray(width*height*4).fill(255)};
    },putImageData(){},
  };
  canvas.getContext=()=>ctx;
  return {canvas,images,reads,texts,textBoxes,rectangles};
}

test('ACG fills the whole image without an unintended title, footer or film mask',()=>{
  const view=wechatCanvas();const result=paint(view.canvas,'acg',{title:'二次元插画'},
    {width:1080,height:1600},[],neutral);
  assert.deepEqual(result.imageBounds,{x:0,y:0,width:528,height:792});
  assert.equal(view.texts.length,0);assert.equal(view.images.length,1);
  assert.deepEqual(view.reads[0],{x:0,y:0,width:528,height:792});
});

for(const kind of ['movie','series','manga']) {
  test(kind+' fills the poster using WeChat Image width/height without naturalWidth',()=>{
    const view=wechatCanvas();
    const result=paint(view.canvas,kind,{title:'测试海报',year:'2026'},{width:600,height:900},[],neutral);
    assert.equal(view.images.length,1);assert.equal(view.images[0][2],600);assert.equal(view.images[0][3],900);
    assert.deepEqual(result.imageBounds,{x:0,y:0,width:528,height:686});
    assert.ok(view.texts.includes('测试海报'));assert.ok(view.texts.includes('2026'));
  });
}

test('Music handles basic WeChat TextMetrics and retains explicit matte cropping',()=>{
  const view=wechatCanvas();
  const result=paint(view.canvas,'music',{title:'歌名',by:'歌手',source:'网易云音乐'},
    {width:900,height:600},['一句歌词'],neutral,'single',{crop:[10,20,880,560]});
  assert.deepEqual(view.images[0].slice(0,4),[10,20,880,560]);
  assert.ok(view.texts.includes('歌手'));assert.ok(view.texts.includes('一句歌词'));assert.equal(result.fits,true);
});

test('A cover that has not decoded reports its dimensions without reading invalid pixels',()=>{
  const view=wechatCanvas();
  assert.throws(()=>paint(view.canvas,'movie',{title:'测试'},{width:0,height:0},[],neutral),/封面尺寸/);
  assert.equal(view.reads.length,0);
});

for (const metrics of [false,true]) {
  for (const style of ['cover','single','lyrics']) for (const fontScale of [.8,1.4,1.5]) {
    test(`WeChat music keeps title, artist and lyrics apart (${metrics ? 'full' : 'width-only'} metrics, ${style}, ${fontScale})`,()=>{
      const view=wechatCanvas(metrics),artist='林子祥',verse='凭着爱有出路';
      paint(view.canvas,'music',{title:'敢愛敢做 這是一首比較長的歌曲名稱',by:artist,source:'Apple Music'},
        {width:600,height:600},[verse],neutral,style,{fontScale});
      const by=view.textBoxes.find(t=>t.text===artist);
      const title=view.textBoxes.filter(t=>t.size!==by.size && t.x===by.x && t.y<by.y && t.text!=='Apple Music');
      assert.ok(title.length);
      assert.ok(title.every(t=>t.y+t.size*1.2+8<=by.y),'artist must be below the complete title');
      if(style!=='cover') {
        const lyric=view.textBoxes.find(t=>t.text===verse);
        assert.ok(lyric.y>=by.y+by.size*1.2+8,'lyrics must be below artist');
        assert.ok(lyric.y+lyric.size*1.2<736,'lyrics must end before credits');
      }
      assert.ok(by.y+by.size*1.2<(style==='lyrics'?276:754));
    });
  }

  test(`WeChat bilingual sections align markers and keep punctuation with text (${metrics})`,()=>{
    const view=wechatCanvas(metrics);
    const labels=['中文释义','英文释义','双语例句','用法解析'];
    paint(view.canvas,'english',{title:'look up',by:'短语动词',labels,source:'土豆片英语词条',details:[
      '查阅 / 好转','1. to find information in a reference source\n2. to improve after a difficult period',
      'I looked up the word on my phone.\n我用手机查了这个词。',
      '查阅可说 look the word up，代词放中间，如 look it up。Things are looking up 表示情况正在好转。',
    ]},null,[],neutral);
    const markers=view.rectangles.filter(r=>r.box[2]===8&&r.box[3]===16);
    assert.equal(markers.length,4);
    for(let i=0;i<labels.length;i++) {
      const label=view.textBoxes.find(t=>t.text===labels[i]);
      assert.ok(Math.abs(markers[i].box[1]+8-(label.y+label.size*.6))<=1,'marker centered beside heading');
      const next=view.textBoxes.find(t=>t.text===labels[i+1]);
      const body=view.textBoxes.filter(t=>t.y>label.y&&t.y<(next?.y||741));
      assert.ok(body.length);
      assert.ok(body.every(t=>t.y+t.size*1.2<(next?.y||741)),'body stays within its section');
      assert.ok(body.every(t=>!(/^[，。！？；：、,.!?;:%）》】」』〉”’]/.test(t.text))),'punctuation must not start a line');
    }
  });
}
