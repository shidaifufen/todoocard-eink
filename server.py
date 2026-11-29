"""土豆片（TodooCard / T3 六色墨水屏）—— 最小 Web 服务。

渲染、发送队列、定时计划都在 card.py，这里只做 HTTP 壳。
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import sys
from pathlib import Path

from aiohttp import ClientError, ClientSession, ClientTimeout, web
from urllib.parse import urlencode

import card

# 打包后（PyInstaller）：只读资源在 sys._MEIPASS，可写数据放在 exe 旁边
FROZEN = bool(getattr(sys, "frozen", False))
RES_DIR = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
ROOT = Path(sys.executable).resolve().parent if FROZEN else Path(__file__).resolve().parent
WEB_DIR = RES_DIR / "web"
DATA_DIR = Path(os.environ.get("TODOOCARD_DATA_DIR", str(ROOT / "data"))).resolve()
PORT = int(os.environ.get("PORT", "8199"))

_LOGGER = logging.getLogger("todoocard")


async def page(request):
    path = request.match_info["name"]
    f = WEB_DIR / path
    if not f.exists():
        raise web.HTTPNotFound()
    return web.FileResponse(f)


async def index(request):
    return web.FileResponse(WEB_DIR / "card.html")


async def idiom_dictionary(request):
    # Serve gzip as a file payload so browsers can decompress the JSON stream explicitly.
    return web.FileResponse(WEB_DIR / request.match_info["name"],
                            headers={"Content-Type": "application/gzip"})


async def domestic_media(request):
    action = request.match_info["action"]
    music = "https://music.163.com/"
    shows = "https://movie.douban.com/"
    books = "https://book.douban.com/"
    referer = music
    image = action == "image"
    if action in {"music", "shows", "books", "wmdb"}:
        query = request.query.get("q", "").strip()
        if not 1 <= len(query) <= 100:
            raise web.HTTPBadRequest()
        if action == "music":
            url = music + "api/search/get?" + urlencode({"s": query, "type": 1, "limit": 12})
        elif action == "shows":
            referer = shows
            url = shows + "j/subject_suggest?" + urlencode({"cat": 1002, "q": query})
        elif action == "wmdb":
            referer = "https://www.wmdb.tv/"
            url = "https://api.wmdb.tv/api/v1/movie/search?" + urlencode({"q":query,"limit":20,"skip":0,"lang":"Cn"})
        else:
            referer = books
            url = books + "j/subject_suggest?" + urlencode({"q": query})
    elif action == "tracks":
        ids = request.query.get("ids", "")
        if not re.fullmatch(r"[1-9]\d{0,14}(?:,[1-9]\d{0,14}){0,11}", ids, re.ASCII):
            raise web.HTTPBadRequest()
        url = music + "api/song/detail/?" + urlencode({"ids": "[" + ids + "]"})
    elif action == "lyrics":
        track = request.query.get("id", "")
        if not re.fullmatch(r"[1-9]\d{0,14}", track, re.ASCII):
            raise web.HTTPBadRequest()
        url = music + "api/song/lyric?" + urlencode({"lv": -1, "id": track})
    else:
        url = request.query.get("url", "")
        if re.fullmatch(r"https://p\d+\.music\.126\.net/[A-Za-z0-9_=-]+/\d+\.jpg", url, re.ASCII):
            url += "?param=600y600"
        elif re.fullmatch(r"https://img\.wmdb\.tv/movie/poster/[A-Za-z0-9_.-]+",url,re.ASCII):
            referer = "https://www.wmdb.tv/"
        elif re.fullmatch(r"https://img\d+\.doubanio\.com/view/photo/s_ratio_poster/public/p\d+\.jpg", url, re.ASCII):
            referer = shows
        elif re.fullmatch(r"https://img\d+\.doubanio\.com/view/subject/[sl]/public/s\d+\.jpg", url, re.ASCII):
            url = url.replace("/subject/s/", "/subject/l/")
            referer = books
        else:
            raise web.HTTPBadRequest()

    limit = (4 if image else 1) * 1024 * 1024
    try:
        async with ClientSession(timeout=ClientTimeout(total=6)) as session:
            async with session.get(url, allow_redirects=False,
                                   headers={"Referer": referer, "User-Agent": "Mozilla/5.0"}) as upstream:
                if upstream.status != 200:
                    raise web.HTTPBadGateway()
                content_type = upstream.content_type if image else "application/json"
                if image and content_type not in {"image/jpeg", "image/jpg", "image/png", "image/webp"}:
                    raise web.HTTPBadGateway()
                body = bytearray()
                async for chunk in upstream.content.iter_chunked(8192):
                    if len(body) + len(chunk) > limit:
                        raise web.HTTPBadGateway()
                    body.extend(chunk)
    except (ClientError, TimeoutError) as error:
        raise web.HTTPBadGateway() from error
    return web.Response(body=bytes(body), content_type=content_type)


def build_app(svc) -> web.Application:
    app = web.Application()
    app.router.add_get("/", index)
    app.router.add_get("/card.html", index)
    app.router.add_get(r"/online/media/{action:music|tracks|lyrics|shows|books|wmdb|image}", domestic_media)
    app.router.add_get(r"/{name:online/idiom-dictionary-[1-8]\.json\.gz}", idiom_dictionary)
    app.router.add_get(r"/{name:scenes\.html|layout-ui\.js}", page)
    app.router.add_get(r"/{name:online/(?:index\.html|ui\.js|render\.js|sources\.js|providers\.js|tone\.js|controls\.css|english-phrases\.json)}", page)
    for method, path, handler in card.make_routes():
        app.router.add_route(method, path, handler)
    app["svc"] = svc
    return app


async def main():
    logging.basicConfig(level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s %(message)s")
    DATA_DIR.mkdir(exist_ok=True)
    svc = card.init_service(ROOT, DATA_DIR)
    svc.start()
    app = build_app(svc)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "0.0.0.0", PORT)
    await site.start()
    _LOGGER.info("土豆片服务已启动： http://127.0.0.1:%s/card.html", PORT)
    try:
        await asyncio.Event().wait()
    finally:
        await svc.stop()
        await runner.cleanup()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        sys.exit(0)
