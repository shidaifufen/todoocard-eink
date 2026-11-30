import {previewFile,readPhoto,rememberFile} from './images.js';

// Shared by album/camera, chat picker and the WeChat material-open entry.
export async function importPhotoFiles(files, current, {
  preview = previewFile, metadata = readPhoto, persist = rememberFile,
} = {}) {
  const photos = current.slice(), added = [], errors = [];
  const batch = Date.now().toString(36);
  for (const file of files) {
    const path = file.tempFilePath || file.path;
    if (photos.length >= 14) { errors.push('相册已满，请移除部分照片后再添加'); break; }
    try {
      if (!path) throw Error('没有收到图片文件');
      if (file.size > 40 * 1024 * 1024) throw Error('图片超过40MB，请缩小后重试');
      const reduced = await preview(path);
      const meta = await metadata(path);
      if (reduced.orientation) meta.orientation = reduced.orientation;
      const savedPath = await persist(reduced.path);
      const photo = {id:batch+'-'+photos.length,path:savedPath,meta};
      photos.push(photo); added.push(photo);
    } catch (error) { errors.push(error?.message || error?.errMsg || '图片导入失败'); }
  }
  return {photos,added,errors};
}
