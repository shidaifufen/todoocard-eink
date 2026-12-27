import { cloudEnvironment } from './cloud-config.js';

let cloudReady = false;
const cloudConfig = { env: cloudEnvironment };
const website = 'https://hanlingo.cn/todoocard-api/v1';
let retryWebsiteAt = 0;

function initCloud() {
  if (cloudReady || !wx.cloud?.init) return;
  wx.cloud.init({ ...cloudConfig, traceUser: false });
  cloudReady = true;
}

async function cloudFallback(action, data) {
  if (!wx.cloud?.callFunction) throw new Error('请更新微信后再使用在线内容');
  let response,deadline;
  try {
    initCloud();
    response = await Promise.race([wx.cloud.callFunction({
      name: 'todocardContent', config: cloudConfig, data: { ...data, action },
    }), new Promise((_,reject)=>deadline=setTimeout(()=>reject(Error('云端请求超时')),19000))]);
  } catch (error) {
    console.warn('todocardContent', action, error?.errCode || error?.errMsg);
    throw new Error('在线服务暂时无法连接，请稍后重试');
  } finally {clearTimeout(deadline);}
  if (!response.result?.ok) throw new Error(response.result?.message || '在线服务返回异常');
  return response.result.data;
}

export async function cloudContent(action, data = {}) {
  if (Date.now() < retryWebsiteAt) return cloudFallback(action, data);
  let response;
  try {
    response = await call('request', {
      url: website + '/content', method: 'POST', timeout: 19000,
      header: { 'content-type': 'application/json' }, data: { ...data, action },
    });
  } catch {
    retryWebsiteAt = Date.now() + 60000;
    return cloudFallback(action, data);
  }
  const { statusCode, data: body } = response;
  if (statusCode === 421 || statusCode === 429 || statusCode >= 500 || typeof body?.ok !== 'boolean') {
    return cloudFallback(action, data);
  }
  if (!body.ok && wx.cloud?.callFunction && (action === 'catalog' || action === 'scene' ||
      (action === 'request' && /^https:\/\/(raw\.githubusercontent\.com|api\.github\.com)\//.test(data.url)))) {
    return cloudFallback(action, data);
  }
  if (!body.ok) throw new Error(body.message || '在线服务返回异常');
  return body.data;
}

export function publicRequest(url, options = {}) {
  return cloudContent('request', { url, ...(options.data && { query: options.data }), text: options.dataType === 'text' });
}

export async function publicImage(url, {validate} = {}) {
  if (Date.now() >= retryWebsiteAt) {
    try {
      const result = await call('downloadFile', {
        url: website + '/image?url=' + encodeURIComponent(url), timeout: 12000,
      });
      if (result.statusCode === 200 && result.tempFilePath) {
        if (validate) await validate(result.tempFilePath);
        return result.tempFilePath;
      }
      if (!wx.cloud?.callFunction) throw new Error('图片下载失败（HTTP ' + result.statusCode + '）');
    } catch (error) {
      if (!wx.cloud?.callFunction) throw error;
    }
  }
  const { fileID } = await cloudFallback('image', { url });
  let timeout;
  const result = await Promise.race([
    wx.cloud.downloadFile({ fileID, config: cloudConfig }),
    new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('云端图片下载超时')), 12000); }),
  ]).finally(() => clearTimeout(timeout));
  if (!result.tempFilePath) throw new Error('云端图片下载失败');
  if (validate) await validate(result.tempFilePath);
  return result.tempFilePath;
}

export function call(name, options = {}) {
  return new Promise((resolve, reject) => {
    wx[name]({ ...options, success: resolve, fail: reject });
  });
}

export function message(error) {
  return error?.message || error?.errMsg || String(error);
}

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
