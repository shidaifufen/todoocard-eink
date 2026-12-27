import {cameraName} from '../shared/camera-models.js';
import {call, publicImage, publicRequest} from '../shared/miniplatform.js';
import {quantize,W,H} from '../shared/payload.js';
import {tuneImage,finishGraphics} from '../shared/tone.js';
import {cities} from '../shared/cities.js';

const colors = [[0,0,0],[255,255,255],[255,255,0],[255,0,0],null,[0,0,255],[0,255,0]];
export function panel(canvas, region = H) {
  const {x,y,width,height} = typeof region === 'number' ? {x:0,y:0,width:W,height:region} : region;
  const ctx = canvas.getContext('2d');
  const pixels = ctx.getImageData(x,y,width,height);
  const packed = quantize(pixels);
  for (let i=0; i<width*height; i++) {
    const byte = packed[i >> 1];
    const color = colors[(i & 1) ? byte & 15 : byte >> 4];
    pixels.data.set(color, i * 4);
  }
  ctx.putImageData(pixels,x,y);
}

export function image(canvas, path) {
  return new Promise((resolve,reject) => {
    const source = canvas.createImage();
    const finish = error => {
      clearTimeout(deadline);
      source.onload=null;
      source.onerror=null;
      if (error) reject(error);
      else resolve(source);
    };
    const deadline=setTimeout(() => finish(new Error('图片读取超时，请重试')),6000);
    source.onload = () => finish(source.width > 0 && source.height > 0 ? null : new Error('图片尺寸无效'));
    source.onerror = () => finish(new Error('图片无法解码，请重新下载或换图'));
    try { source.src = path; }
    catch (error) { finish(error); }
  });
}

const orientations = ['up','up-mirrored','down','down-mirrored','left-mirrored','right','right-mirrored','left'];
const previewEdge = 1600;

export async function previewFile(path) {
  const info = await call('getImageInfo', { src:path });
  const {width,height} = info;
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) throw new Error('图片尺寸无效');
  if (Math.max(width,height) <= previewEdge) return {path:info.path || path};
  const size = width >= height ? {compressedWidth:previewEdge} : {compressedHeight:previewEdge};
  const {tempFilePath} = await call('compressImage', {src:path,quality:92,...size});
  const resized = await call('getImageInfo', {src:tempFilePath});
  if (Math.max(resized.width,resized.height) > previewEdge) throw new Error('图片缩小失败，请重新选取图片');
  return {path:tempFilePath,orientation:orientations.indexOf(resized.orientation) + 1 || 1};
}

export async function remoteImage(canvas, url) {
  let bitmap;
  await publicImage(url,{validate:async path => { bitmap=await decodeArtwork(canvas,path); }});
  return bitmap;
}

async function decodeArtwork(canvas,path,url = '') {
  let file;
  try { file = await previewFile(path); }
  catch(error) {
    // Use direct decode only for known resize limitations and WebP files.
    if (!/compressImage|图片缩小失败|webp/i.test(error.errMsg || error.message || '') &&
        !/\.webp(?:[?#]|$)/i.test(path) && !/\.webp(?:[?#]|$)/i.test(url)) throw error;
    try { return await image(canvas,path); }
    catch { throw error; }
  }
  try {
    return await image(canvas,file.path);
  } catch {
    const {tempFilePath}=await call('compressImage',{src:file.path,quality:95});
    return image(canvas,tempFilePath);
  }
}

export async function loadArtwork(canvas,item) {
  let failure=new Error('原封面文件已失效，请重新选择图片');
  if (item.localArtwork && !/^https?:/.test(item.localArtwork)) {
    try { return {bitmap:await decodeArtwork(canvas,item.localArtwork,item.artwork),path:item.localArtwork}; }
    catch (error) { failure=error; }
  }
  const addresses=[...new Set([item.artwork,item.artworkFallback].filter(Boolean))];
  for (const address of addresses) {
    try {
      let bitmap;
      const path=await publicImage(address,{validate:async file => { bitmap=await decodeArtwork(canvas,file,address); }});
      // A full saved-file quota must not discard a decoded preview.
      const saved = await rememberFile(path).catch(() => '');
      return {bitmap, path:saved};
    } catch (error) { failure=error; }
  }
  throw failure;
}

export function rememberFile(path) {
  return new Promise((resolve,reject) => wx.getFileSystemManager().saveFile({
    tempFilePath:path, success: result => resolve(result.savedFilePath), fail:reject,
  }));
}

export async function readPhoto(path) {
  const file = wx.getFileSystemManager().readFileSync(path);
  const meta = exif(file);
  return meta;
}

export async function resolveCity(meta) {
  if (!meta?.coordinates) return '';
  const {lat,lon} = meta.coordinates;
  const reply = await publicRequest('https://photon.komoot.io/reverse', {
    data:{lat:lat.toFixed(3),lon:lon.toFixed(3),limit:1},
  });
  const place = reply.features?.[0]?.properties;
  return place?.city || place?.municipality || place?.town || place?.village || '';
}

export function nearbyCity({lat,lon}) {
  const radians = value => value * Math.PI / 180;
  let nearest = '', limit = Math.sin(130 / (2 * 6371)) ** 2;
  for (const [name,latitude,longitude] of cities) {
    const distance = Math.sin(radians(latitude-lat)/2)**2 +
      Math.cos(radians(latitude))*Math.cos(radians(lat))*Math.sin(radians(longitude-lon)/2)**2;
    if (distance < limit) { nearest=name; limit=distance; }
  }
  return nearest;
}

export function exif(file) {
  try {
    const buf = new DataView(file);
    if (buf.getUint16(0) !== 0xffd8) return {};
    let o = 2, tiff;
    while (o + 8 < buf.byteLength) {
      const marker = buf.getUint16(o);
      if (marker === 0xffda) break;
      if (marker === 0xffe1 && buf.getUint32(o + 4) === 0x45786966) { tiff = o + 10; break; }
      const length = buf.getUint16(o + 2);
      if (length < 2) break;
      o += 2 + length;
    }
    if (!tiff) return {};
    const little = buf.getUint16(tiff) === 0x4949;
    const u16 = at => buf.getUint16(at,little);
    const u32 = at => buf.getUint32(at,little);
    const tags = offset => {
      const result = {};
      const base = tiff + offset;
      const count = u16(base);
      if (count > 2048 || base + 2 + 12 * count > buf.byteLength) return result;
      for (let i=0; i<count; i++) {
        const p = base + 2 + i * 12;
        const type = u16(p+2), length = u32(p+4);
        const size = [0,1,1,2,4,8][type] || 1;
        result[u16(p)] = {type,length, p:length * size > 4 ? tiff + u32(p+8) : p+8};
      }
      return result;
    };
    const value = entry => entry ? (entry.type === 3 ? u16(entry.p) : u32(entry.p)) : 0;
    const string = entry => {
      let result = '';
      for (let i=0; entry && i<Math.min(120,entry.length); i++) {
        const char = buf.getUint8(entry.p+i);
        if (!char) break;
        result += String.fromCharCode(char);
      }
      return result.trim();
    };
    const ratio = at => u32(at) / u32(at+4);
    const fraction = entry => entry && ratio(entry.p);
    const base = tags(u32(tiff+4));
    const detail = base[0x8769] ? tags(value(base[0x8769])) : {};
    const gps = base[0x8825] ? tags(value(base[0x8825])) : {};
    const make = string(base[0x10f]), model = string(base[0x110]);
    const date = string(detail[0x9003]) || string(base[0x132]);
    const focal = value(detail[0xa405]) || fraction(detail[0x920a]);
    const aperture = fraction(detail[0x829d]);
    const shutter = fraction(detail[0x829a]);
    const iso = value(detail[0x8827]);
    const degrees = (entry, direction) => entry?.type === 5 && entry.length === 3
      ? (ratio(entry.p) + ratio(entry.p+8)/60 + ratio(entry.p+16)/3600) * (/[SW]/i.test(direction) ? -1 : 1)
      : NaN;
    const lat = degrees(gps[2],string(gps[1])), lon = degrees(gps[4],string(gps[3]));
    return {
      date:date.slice(0,10).replace(/:/g,'-'), time:date.slice(11,16),
      camera:cameraName(make,model),
      orientation:value(base[0x112]) || 1,
      params:[focal && Math.round(focal)+'mm',aperture && 'f/'+Number(aperture.toFixed(1)),
        shutter && (shutter < .5 ? '1/'+Math.round(1/shutter)+'s' : shutter+'s'),iso && 'ISO '+iso].filter(Boolean).join('  '),
      coordinates:Math.abs(lat)<=90 && Math.abs(lon)<=180 ? {lat,lon} : null,
    };
  } catch { return {}; }
}

const fields = (value, visible) => visible === false ? '' : value || '';
export function drawPhoto(canvas, bitmap, photo, options, preview) {
  const {crop,tone,caption,captionSize,captionFields = {}} = options;
  const ctx = canvas.getContext('2d');
  const meta = photo.meta || {};
  const rows = caption ? [
    [[fields(meta.date,captionFields.date),fields(meta.time,captionFields.time)].filter(Boolean).join('  '),fields(meta.camera,captionFields.camera)],
    [fields(meta.params,captionFields.params),fields(meta.city || (meta.coordinates && nearbyCity(meta.coordinates)),captionFields.location)],
  ].filter(row => row.some(Boolean)) : [];
  const size = 17 * captionSize / 100;
  const rowHeight = Math.ceil(size * 1.32);
  const ph = H - (rows.length ? 14 + rowHeight*rows.length : 0);
  const rotates = [5,6,7,8].includes(meta.orientation);
  const iw = rotates ? bitmap.height : bitmap.width;
  const ih = rotates ? bitmap.width : bitmap.height;
  const scale = Math.max(W/iw,ph/ih)*crop.zoom/100;
  const dx = (iw*scale-W)*crop.x/200;
  const dy = (ih*scale-ph)*crop.y/200;
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,W,H);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0,0,W,ph);
  ctx.clip();
  ctx.translate(W/2+dx,ph/2+dy);
  if (meta.orientation === 3) ctx.rotate(Math.PI);
  if (meta.orientation === 6 || meta.orientation === 7 || meta.orientation === 5) ctx.rotate(Math.PI/2);
  if (meta.orientation === 8) ctx.rotate(-Math.PI/2);
  if ([2,5,7].includes(meta.orientation)) ctx.scale(-1,1);
  if (meta.orientation === 4) ctx.scale(1,-1);
  ctx.drawImage(bitmap,-bitmap.width*scale/2,-bitmap.height*scale/2,bitmap.width*scale,bitmap.height*scale);
  ctx.restore();
  const appliedTone=tuneImage(ctx,0,0,W,ph,tone);
  if (preview || rows.length) panel(canvas,ph);
  if (!rows.length) return appliedTone;
  ctx.fillStyle='#000';
  ctx.fillRect(0,ph,W,2);
  rows.forEach(([left,right],i) => {
    ctx.font=(i === 0 ? '700 ' : '400 ') + size + 'px sans-serif';
    const rightWidth = Math.min(ctx.measureText(right).width,left ? 242 : 464);
    const y = ph + 8 + size + i * rowHeight;
    ctx.textAlign='left';
    if (left) ctx.fillText(left,32,y,464-rightWidth-(right ? 12 : 0));
    ctx.textAlign='right';
    if (right) ctx.fillText(right,W-32,y,rightWidth);
  });
  ctx.textAlign='left';
  finishGraphics(ctx,{x:0,y:0,width:W,height:ph});
  return appliedTone;
}
