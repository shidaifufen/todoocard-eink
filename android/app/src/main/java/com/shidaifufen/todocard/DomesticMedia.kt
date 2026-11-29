package com.shidaifufen.todocard

import android.net.Uri
import android.webkit.WebResourceResponse
import java.net.HttpURLConnection
import java.net.URL

internal object DomesticMedia {
    private val trackIds = Regex("[1-9]\\d{0,14}(?:,[1-9]\\d{0,14}){0,11}")
    private val songImage = Regex("https://p\\d+\\.music\\.126\\.net/[a-zA-Z0-9_=-]+/\\d+\\.jpg(?:\\?param=600y600)?")
    private val showImage = Regex("https://img\\d+\\.doubanio\\.com/view/photo/s_ratio_poster/public/p\\d+\\.jpg")
    private val bookImage = Regex("https://img\\d+\\.doubanio\\.com/view/subject/[sl]/public/s\\d+\\.jpg")

    private data class Request(val url: String, val referer: String, val image: Boolean = false)

    private fun request(action: String, uri: Uri): Request {
        fun query() = requireNotNull(uri.getQueryParameter("q")).trim().also { require(it.length in 1..100) }
        fun ids(key: String) = requireNotNull(uri.getQueryParameter(key)).also { require(trackIds.matches(it)) }
        val music = "https://music.163.com/"
        val shows = "https://movie.douban.com/"
        val books = "https://book.douban.com/"
        return when (action) {
            "music" -> Request(music + "api/search/get?s=" + Uri.encode(query()) + "&type=1&limit=12", music)
            "tracks" -> Request(music + "api/song/detail/?ids=" + Uri.encode("[" + ids("ids") + "]"), music)
            "lyrics" -> Request(music + "api/song/lyric?lv=-1&id=" + ids("id").also { require(',' !in it) }, music)
            "shows" -> Request(shows + "j/subject_suggest?cat=1002&q=" + Uri.encode(query()), shows)
            "wmdb" -> Request("https://api.wmdb.tv/api/v1/movie/search?q="+Uri.encode(query())+"&limit=20&skip=0&lang=Cn","https://www.wmdb.tv/")
            "books" -> Request(books + "j/subject_suggest?q=" + Uri.encode(query()), books)
            "image" -> {
                val address = requireNotNull(uri.getQueryParameter("url"))
                when {
                    songImage.matches(address) -> Request(address.substringBefore('?') + "?param=600y600", music, true)
                    address.matches(Regex("https://img\\.wmdb\\.tv/movie/poster/[A-Za-z0-9_.-]+")) -> Request(address,"https://www.wmdb.tv/",true)
                    showImage.matches(address) -> Request(address, shows, true)
                    bookImage.matches(address) -> Request(address.replace("/subject/s/", "/subject/l/"), books, true)
                    else -> error("Unsupported artwork address")
                }
            }
            else -> error("Unsupported media action")
        }
    }

    fun respond(action: String, uri: Uri): WebResourceResponse {
        try {
            val request = request(action, uri)
            val connection = URL(request.url).openConnection() as HttpURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 4_000
            connection.readTimeout = 4_000
            connection.setRequestProperty("User-Agent", "Mozilla/5.0")
            connection.setRequestProperty("Referer", request.referer)
            try {
                check(connection.responseCode == 200)
                val type = connection.contentType.orEmpty().substringBefore(';')
                if (request.image) check(type in setOf("image/jpeg", "image/jpg", "image/png", "image/webp"))
                val limit = if (request.image) 4 * 1024 * 1024 else 1024 * 1024
                val bytes = connection.inputStream.use { input ->
                    val out = java.io.ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        check(out.size() + count <= limit)
                        out.write(buffer, 0, count)
                    }
                    out.toByteArray()
                }
                return WebResourceResponse(if (request.image) type else "application/json",
                    if (request.image) null else "UTF-8", bytes.inputStream())
            } finally { connection.disconnect() }
        } catch (_: Exception) {
            return WebResourceResponse("text/plain", "UTF-8", 502, "Bad Gateway", emptyMap(),
                "Media source temporarily unavailable".byteInputStream())
        }
    }
}
