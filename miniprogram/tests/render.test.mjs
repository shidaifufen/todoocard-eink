import test from 'node:test';
import assert from 'node:assert/strict';
import {paint} from '../shared/render.js';
import {neutral} from '../shared/tone.js';

function wechatCanvas() {
  const images=[],reads=[],texts=[];
  const finite=values=>assert.ok(values.every(Number.isFinite),'WeChat drawing coordinates must be finite');
  const canvas={width:528,height:792};
  const ctx={canvas,save(){},restore(){},beginPath(){},clip(){},rect(...v){finite(v);},
    fillRect(...v){finite(v);},measureText(s){return {width:[...String(s)].length*12};},
    fillText(s,x,y){finite([x,y]);texts.push(s);},strokeText(s,x,y){finite([x,y]);},
    createLinearGradient(...v){finite(v);return {addColorStop(){}};},
    drawImage(img,...v){finite(v);images.push(v);},
    getImageData(x,y,width,height){
      finite([x,y,width,height]);assert.ok([x,y,width,height].every(Number.isInteger));
      assert.ok(width>0&&height>0&&x>=0&&y>=0&&x+width<=528&&y+height<=792);
      reads.push({x,y,width,height});return {width,height,data:new Uint8ClampedArray(width*height*4).fill(255)};
    },putImageData(){},
  };
  canvas.getContext=()=>ctx;
  return {canvas,images,reads,texts};
}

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
