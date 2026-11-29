import { cloudEnvironment } from './cloud-config.js';

let cloudReady = false;
const cloudConfig = { env: cloudEnvironment };

export function initCloud() {
  if (cloudReady || !wx.cloud?.init) return;
  wx.cloud.init({ ...cloudConfig, traceUser: false });
  cloudReady = true;
}

export async function cloudContent(action, data = {}) {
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

export function publicRequest(url, options = {}) {
  return cloudContent('request', { url, ...(options.data && { query: options.data }), text: options.dataType === 'text' });
}

export async function publicImage(url) {
  const { fileID } = await cloudContent('image', { url });
  const result = await wx.cloud.downloadFile({ fileID, config: cloudConfig });
  if (!result.tempFilePath) throw new Error('云端图片下载失败');
  return result.tempFilePath;
}

export function request(address, options = {}) {
  if (!/^https:\/\//i.test(address)) return Promise.reject(new Error('仅支持 HTTPS 接口'));
  return new Promise((resolve, reject) => {
    wx.request({
      url: address, method: options.method || 'GET', header: options.header || {},
      data: options.data, dataType: options.dataType || 'json', timeout: options.timeout || 12000,
      success(reply) {
        if (reply.statusCode >= 200 && reply.statusCode < 300) resolve(reply.data);
        else reject(new Error('接口返回 HTTP ' + reply.statusCode));
      },
      fail(error) { reject(new Error(error.errMsg || '网络请求失败')); },
    });
  });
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
