// Public illustration services. Only their documented wallpaper endpoints and CDN paths are accepted.
function acgImageURL(address) {
  let url;
  try{url=new URL(address);}catch{return '';}
  if(url.protocol!=='https:'||url.username||url.password||url.port)return '';
  if(url.hostname==='image.baidu.com'&&url.pathname==='/search/down')return acgImageURL(url.searchParams.get('url'));
  const loli=url.hostname.startsWith('eo-img.')&&/^\/i\/(pe|pc|pp)\/[\w.-]+\.(webp|png|jpe?g)$/i.test(url.pathname);
  const sakura=/^tva[xr][1-4]\.sinaimg\.cn$/.test(url.hostname)&&/^\/large\/[\w.-]+\.(jpe?g|png)$/i.test(url.pathname);
  return loli?'https://eo-img.loliapi.com'+url.pathname:sakura?url.href:'';
}
async function acgItems(provider,query,read) {
  const q=String(query||'').trim().toLowerCase();
  if(q&&!/^(随机|竖屏|横屏|手机|电脑|portrait|landscape|random)$/.test(q))throw Error('二次元图库支持随机抽取，可输入“竖屏”或“横屏”；作品名请用动漫／漫画封面');
  let address,name;
  if(provider==='sakura'){address='https://www.dmoe.cc/random.php?return=json';name='樱花图库';}
  else{
    const landscape=/^(横屏|电脑|landscape)$/.test(q)||!q&&provider==='loli_landscape';
    address='https://www.loliapi.com/acg/'+(landscape?'pc':'pe')+'/?type=json';name=landscape?'LoliAPI 横屏':'LoliAPI 竖屏';
  }
  const reply=await read(address);
  const artwork=acgImageURL(reply.url||reply.imgurl);
  if(!artwork)throw Error('图片接口返回了无效图片地址');
  return [{id:'acg:'+artwork,kind:'acg',title:'二次元插画',by:name,source:name,artwork,
    width:Number(reply.width)||undefined,height:Number(reply.height)||undefined}];
}

module.exports={acgItems,acgImageURL};
