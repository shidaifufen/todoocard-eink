// Keep the imported original separate from both the tuned preview and sent pixels.
const PE={img:null,key:null,originalFile:null,originalAsset:null,originalAvailable:true,
  zoom:1,dx:0,dy:0,fit:false,legacy:null,tone:null,drag:null,revision:0,saving:false};
let peReflectTone,pePreviewTimer,peFrame;
function peSyncCrop(){
  for(const key of ['zoom','dx','dy']){const id='pe'+key[0].toUpperCase()+key.slice(1);$(id).value=PE[key];$(id+'V').textContent=PE[key].toFixed(2);}
  $('peFit').checked=PE.fit;
}
function peOutput(){
  const out=document.createElement('canvas');out.width=528;out.height=792;
  const ctx=out.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,528,792);
  if(!PE.img)return out;
  const w=PE.img.naturalWidth,h=PE.img.naturalHeight;
  const scale=(PE.fit?Math.min:Math.max)(528/w,792/h)*PE.zoom;
  const dw=w*scale,dh=h*scale,left=(528-dw)/2+PE.dx*Math.abs(dw-528)/2,top=(792-dh)/2+PE.dy*Math.abs(dh-792)/2;
  // Older records used CSS filters; retain their exact effect until the user changes tone.
  if(PE.legacy)ctx.filter=`brightness(${1+PE.legacy.br/100}) contrast(${PE.legacy.ct}) saturate(${PE.legacy.sa})`;
  ctx.drawImage(PE.img,left,top,dw,dh);ctx.filter='none';
  const applied=window.peToneKit?.tuneImage(ctx,0,0,528,792,PE.tone||window.peToneKit.neutral);
  if(applied?.adaptive){PE.tone={...applied};peReflectTone?.(PE.tone,false);}
  return out;
}
function peDraw(){
  clearTimeout(pePreviewTimer);const revision=++PE.revision;
  $('peSaveBtn').disabled=$('pePushBtn').disabled=!PE.img||PE.saving;
  const cv=$('peCanvas'),ctx=cv.getContext('2d');ctx.fillStyle='#1c1e24';ctx.fillRect(0,0,528,792);
  if(!PE.img){ctx.fillStyle='#aaa';ctx.font='26px sans-serif';ctx.textAlign='center';ctx.fillText('选择照片开始编辑',264,396);return;}
  const out=peOutput();ctx.drawImage(out,0,0);
  if(!$('peSixColor').checked){pePreviewState('ready','调色预览');return;}
  pePreviewState('pending','正在生成六色预览…');
  pePreviewTimer=setTimeout(async()=>{
    try{
      const response=await fetch('/api/card/photo/preview',{method:'POST',headers:{'Content-Type':'image/png'},body:await new Promise(resolve=>out.toBlob(resolve,'image/png'))});
      if(!response.ok)throw Error('六色预览生成失败');
      const blob=await response.blob();if(revision!==PE.revision)return;
      const image=await createImageBitmap(blob);
      if(revision===PE.revision){ctx.drawImage(image,0,0);pePreviewState('ready','六色预览就绪');}image.close();
    }catch(e){if(revision===PE.revision){pePreviewState('error','六色预览失败，当前显示调色图');$('peStatus').textContent=e.message;}}
  },180);
}
function pePreviewState(state,text){$('pePreviewStatus').dataset.state=state;$('pePreviewStatus').textContent=text;}
function peScheduleDraw(){pePreviewState('pending','正在更新预览…');cancelAnimationFrame(peFrame);peFrame=requestAnimationFrame(peDraw);}
function peBind(){
  if(window.peToneKit&&!peReflectTone){
    PE.tone=PE.tone||{...window.peToneKit.neutral};
    peReflectTone=window.peToneKit.mountTone($('peTone'),PE.tone,next=>{
      PE.legacy=null;PE.tone=next;peScheduleDraw();
    });
  }
  if(PE.bound)return;PE.bound=true;
  for(const key of ['zoom','dx','dy']){
    const id='pe'+key[0].toUpperCase()+key.slice(1);
    $(id).oninput=()=>{PE[key]=Number($(id).value);peSyncCrop();peScheduleDraw();};
  }
  $('peFit').onchange=()=>{PE.fit=$('peFit').checked;peScheduleDraw();};
  $('peSixColor').onchange=peScheduleDraw;
  const cv=$('peCanvas');
  cv.onpointerdown=e=>{if(!PE.img)return;PE.drag={x:e.clientX,y:e.clientY,dx:PE.dx,dy:PE.dy};cv.setPointerCapture(e.pointerId);};
  cv.onpointermove=e=>{
    if(!PE.drag||!PE.img)return;
    const rect=cv.getBoundingClientRect(),w=PE.img.naturalWidth,h=PE.img.naturalHeight;
    const scale=(PE.fit?Math.min:Math.max)(528/w,792/h)*PE.zoom,ox=Math.abs(w*scale-528),oy=Math.abs(h*scale-792);
    PE.dx=ox>.01?Math.max(-1,Math.min(1,PE.drag.dx+(e.clientX-PE.drag.x)*528/rect.width*2/ox)):0;
    PE.dy=oy>.01?Math.max(-1,Math.min(1,PE.drag.dy+(e.clientY-PE.drag.y)*792/rect.height*2/oy)):0;
    peSyncCrop();peScheduleDraw();
  };
  cv.onpointerup=cv.onpointercancel=()=>{PE.drag=null;};
  cv.addEventListener('wheel',e=>{if(!PE.img)return;e.preventDefault();PE.zoom=Math.max(1,Math.min(3,PE.zoom+(e.deltaY<0?.05:-.05)));peSyncCrop();peScheduleDraw();},{passive:false});
  $('peFile').onchange=e=>{
    const file=e.target.files?.[0];if(!file)return;
    const ticket=PE.restoreTicket=(PE.restoreTicket||0)+1;
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      if(ticket!==PE.restoreTicket){URL.revokeObjectURL(url);return;}
      PE.key=null;PE.originalFile=file;PE.originalAsset=null;PE.originalAvailable=true;PE.img=img;
      $('peName').value=file.name.replace(/\.[^.]+$/,'')||'照片编辑';peShowOriginal(url,true);peReset();
      $('peStatus').textContent='原图已载入，调整后可保存或推送';
    };
    img.onerror=()=>{URL.revokeObjectURL(url);toast('图片读取失败');};img.src=url;
  };
  peDraw();
}
let peOriginalURL;
function peShowOriginal(url,available){
  if(peOriginalURL?.startsWith('blob:'))URL.revokeObjectURL(peOriginalURL);peOriginalURL=url;
  $('peOriginal').src=url;$('peOriginalLink').href=url;
  $('peOriginal').alt=available?'完整原图，保留裁切以外的内容':'历史发送成品，原素材未保存';
  $('peOriginalLabel').textContent=available?'完整原图 · 未调色':'历史发送成品 · 原素材未保存';
  $('peOriginalSize').textContent=`${PE.img.naturalWidth} × ${PE.img.naturalHeight}`;
  $('peSourceHint').textContent=available?'正在编辑保存的原素材；裁切、调色不会覆盖原图。':'这条旧记录仅有发送成品。可裁切调色，但无法恢复未保存的原素材。';
  $('peSaveBtn').textContent=PE.key?'保存修改':'保存为独立模板';
}
function peResetCrop(){PE.zoom=1;PE.dx=PE.dy=0;PE.fit=false;peSyncCrop();peDraw();}
function peReset(){PE.legacy=null;PE.tone={...window.peToneKit?.neutral};peReflectTone?.(PE.tone,false);peResetCrop();}
async function peSave(push=false){
  if(!PE.img||PE.saving)return;
  PE.saving=true;const out=peOutput(),key=PE.key;
  const sourceImage=PE.img;
  const savedEditor={version:2,zoom:PE.zoom,dx:PE.dx,dy:PE.dy,fit:PE.fit,tone:structuredClone(PE.tone),legacy:PE.legacy?{...PE.legacy}:null};
  const savedName=$('peName').value.trim()||'照片编辑',originalAvailable=PE.originalAvailable;
  $('peStatus').textContent=push?'正在保存并准备推送…':'正在保存原图与编辑参数…';
  $('peSaveBtn').disabled=$('pePushBtn').disabled=true;
  try{
    const r=await postJSON('/api/card/photo/manual',{
      image:out.toDataURL('image/png'),original:await photoOriginalData(),original_available:originalAvailable,
      editor:savedEditor,name:savedName,card:key,push
    });
    if(!r.ok)throw Error(r.error||'保存失败');
    STATE=r.card;TPL_LABEL=STATE.templates;renderNav();
    if(PE.img!==sourceImage)return;
    PE.key=r.id;$('peSaveBtn').textContent='保存修改';
    $('peStatus').textContent=push?'已保存并开始发送，可在发送历史查看结果':'已保存原图、构图与调色；可从模板列表继续编辑';
  }catch(e){$('peStatus').textContent='失败：'+e.message;}
  finally{PE.saving=false;$('peSaveBtn').disabled=$('pePushBtn').disabled=!PE.img;}
}
function pePush(){return peSave(true);}
document.addEventListener('DOMContentLoaded',()=>{
  document.querySelector('button[data-panel="photoedit"]')?.addEventListener('click',peBind);
  document.querySelector('button[data-panel="random"]')?.addEventListener('click',()=>setTimeout(loadRandom,20));
});
