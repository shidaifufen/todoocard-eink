const { createServer } = require('node:http');
const { createHandler } = require('./content');

const prefix = '/todoocard-api/v1';
const actions = new Set(['weather', 'quote', 'poem', 'board', 'scene', 'lyrics', 'history', 'catalog', 'request', 'idioms']);
const maxBody = 256 * 1024;

function officialBoardFeeds(manifest) {
  if (manifest?.feeds === undefined) return true;
  return Array.isArray(manifest.feeds) && manifest.feeds.every(feed => {
    try {
      const url = new URL(feed.url);
      return url.origin === 'https://api.github.com' &&
        /^\/repos\/shidaifufen\/todoocard-eink\/?$/.test(url.pathname) &&
        !url.search && !url.hash && !url.username && !url.password;
    } catch {
      return false;
    }
  });
}

async function readEvent(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBody) throw Object.assign(new Error('请求内容过大'), { status: 413 });
    chunks.push(chunk);
  }
  const event = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error('请求内容无效');
  return event;
}

function send(response, status, data, type = 'application/json; charset=utf-8') {
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
  response.writeHead(status, {
    'Content-Type': type,
    'Content-Length': bytes.length,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': status === 200 && type.startsWith('image/') ? 'public, max-age=600' : 'no-store',
  });
  response.end(bytes);
}

function buildServer(handle = createHandler({ getCaller: () => true, imageResponse: true })) {
  const buckets = new Map();
  let inflight = 0;
  const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (request, response) => {
    if (!request.url?.startsWith('/') || request.url.length > 12000) {
      return send(response, 400, { ok: false, message: '请求地址无效' });
    }
    const url = new URL('http://localhost' + request.url);
    if (request.method === 'GET' && url.pathname === prefix + '/health') {
      return send(response, 200, { ok: true, data: { service: 'todoocard-miniprogram', version: 1 } });
    }
    const image = request.method === 'GET' && url.pathname === prefix + '/image';
    const content = request.method === 'POST' && url.pathname === prefix + '/content';
    if (!image && !content) return send(response, 404, { ok: false, message: '接口不存在' });

    // The loopback-only service trusts this header only from its local Nginx proxy.
    const ip = request.headers['x-real-ip'] || request.socket.remoteAddress;
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.reset <= now) buckets.delete(key);
    const bucket = buckets.get(ip) || { reset: now + 60000, count: 0 };
    if (inflight >= 20 || bucket.count >= 120 || (!buckets.has(ip) && buckets.size >= 2048)) {
      return send(response, 429, { ok: false, message: '请求较多，请稍后重试' });
    }
    bucket.count++;
    buckets.set(ip, bucket);
    inflight++;
    try {
      if (image) {
        const result = await handle({ action: 'image', url: url.searchParams.get('url') });
        if (!result.ok) return send(response, 422, result);
        return send(response, 200, result.data.bytes, result.data.type);
      }
      if (!/^application\/json(?:\s*;.*)?$/i.test(request.headers['content-type'] || '')) {
        return send(response, 415, { ok: false, message: '请求必须使用 JSON' });
      }
      if (Number(request.headers['content-length']) > maxBody) {
        return send(response, 413, { ok: false, message: '请求内容过大' });
      }
      let event;
      try {
        event = await readEvent(request);
      } catch (error) {
        return send(response, error.status || 400, { ok: false, message: '请求内容无效或过大' });
      }
      if (!actions.has(event.action)) return send(response, 400, { ok: false, message: '在线服务功能无效' });
      if (event.action === 'board' && !officialBoardFeeds(event.manifest)) {
        return send(response, 421, { ok: false, message: '自定义资料源由微信云服务处理' });
      }
      const result = await handle(event);
      return send(response, result.ok ? 200 : 422, result);
    } catch (error) {
      console.warn('Mini Program HTTP request failed:', error.code || error.name);
      if (!response.headersSent) send(response, 503, { ok: false, message: '在线服务暂时不可用' });
    } finally {
      inflight--;
    }
  });
  server.maxConnections = 100;
  return server;
}

if (require.main === module) buildServer().listen(Number(process.env.PORT || 18743), '127.0.0.1');
module.exports = { buildServer };
