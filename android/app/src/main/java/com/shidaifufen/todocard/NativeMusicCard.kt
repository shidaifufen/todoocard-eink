package com.shidaifufen.todocard

import android.content.Context
import android.graphics.*
import android.net.Uri
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.ensureActive
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import kotlin.coroutines.coroutineContext

/** Background music cards must not depend on a detached WebView's JS timers. */
internal object NativeMusicCard {
    private val queries = listOf("周杰伦", "陈奕迅", "孙燕姿", "林俊杰", "五月天", "张学友",
        "王菲", "陶喆", "蔡依林", "莫文蔚", "梁静茹", "许巍", "张惠妹", "李健")
    private suspend fun download(url: String, limit: Int): ByteArray = CancellableFetch.run(4_500) {
        require(url.startsWith("https://"))
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 4000
        connection.readTimeout = 4000
        connection.setRequestProperty("User-Agent", "Mozilla/5.0")
        connection.setRequestProperty("Referer", "https://music.163.com/")
        try {
            check(connection.responseCode == 200) { "音乐接口暂不可用" }
            connection.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    check(out.size() + count <= limit) { "音乐素材过大" }
                    out.write(buffer, 0, count)
                }
                out.toByteArray()
            }
        } finally { connection.disconnect() }
    }

    suspend fun random(ctx: Context, excluded: String): Pair<Bitmap,String> = ApiSources.fetch(ctx,"music") { provider ->
        if(provider=="apple")appleRandom(ctx,excluded) else neteaseRandom(ctx,excluded)
    }

    private suspend fun neteaseRandom(ctx: Context, excluded: String): Pair<Bitmap, String> = withContext(Dispatchers.IO) {
        val search = JSONObject(String(download(
            "https://music.163.com/api/search/get?s=" + Uri.encode(queries.random()) + "&type=1&limit=12",
            1024 * 1024), Charsets.UTF_8))
        coroutineContext.ensureActive()
        val songs = search.optJSONObject("result")?.optJSONArray("songs") ?: error("音乐接口没有返回曲目")
        val ids = (0 until songs.length()).map { songs.getJSONObject(it).optLong("id") }.filter { it > 0 }.take(12)
        check(ids.isNotEmpty()) { "暂时没有可用曲目" }
        val detail = JSONObject(String(download("https://music.163.com/api/song/detail/?ids=" +
            Uri.encode("[" + ids.joinToString(",") + "]"), 1024 * 1024), Charsets.UTF_8)).getJSONArray("songs")
        val candidates = (0 until detail.length()).map { detail.getJSONObject(it) }.shuffled()
        var failure: Exception? = null
        for (song in candidates.take(3)) {
            coroutineContext.ensureActive()
            try {
                val title = song.getString("name").trim()
                val artists = song.getJSONArray("artists")
                val by = (0 until artists.length()).map { artists.getJSONObject(it).getString("name").trim() }.joinToString(" / ")
                val id = "song:" + (by + " / " + title).lowercase(Locale.ROOT)
                if (id == excluded) continue
                val url = song.getJSONObject("album").getString("picUrl").replace("http://", "https://").substringBefore('?') + "?param=600y600"
                require(url.matches(Regex("https://p\\d+\\.music\\.126\\.net/[a-zA-Z0-9_=-]+/\\d+\\.jpg\\?param=600y600")))
                val bytes = download(url, 4 * 1024 * 1024)
                val item=JSONObject().put("id",id).put("title",title).put("by",by).put("artwork",url)
                    .put("source","网易云音乐").put("neteaseId",song.getLong("id")).put("duration",song.optDouble("duration")/1000)
                return@withContext prepare(ctx,item,bytes) to id
            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
            catch (error: Exception) { failure = error }
        }
        throw (failure ?: IllegalStateException("暂无其他音乐卡片"))
    }

    private suspend fun appleRandom(ctx: Context, excluded: String): Pair<Bitmap,String> = withContext(Dispatchers.IO) {
        val address="https://itunes.apple.com/search?term="+Uri.encode(queries.random())+"&country=hk&media=music&entity=song&limit=25"
        val rows=JSONObject(String(download(address,1024*1024),Charsets.UTF_8)).optJSONArray("results")?:error("音乐接口没有返回曲目")
        var failure: Exception?=null
        for(index in (0 until rows.length()).shuffled().take(3)) {
            coroutineContext.ensureActive()
            try {
                val row=rows.getJSONObject(index)
                val title=row.optString("trackName").trim()
                val by=row.optString("artistName").trim()
                check(title.isNotBlank()&&by.isNotBlank()){ "曲目信息不完整" }
                val id="song:"+(by+" / "+title).lowercase(Locale.ROOT);if(id==excluded)continue
                val art=row.optString("artworkUrl100").replace(Regex("/\\d+x\\d+bb\\.(?:jpg|png)"),"/600x600bb.jpg")
                require(art.matches(Regex("https://is\\d+-ssl\\.mzstatic\\.com/image/.+")))
                val bytes=download(art,4*1024*1024)
                val item=JSONObject().put("id",id).put("title",title).put("by",by).put("artwork",art).put("source","Apple Music").put("duration",row.optDouble("trackTimeMillis")/1000)
                return@withContext prepare(ctx,item,bytes) to id
            }catch(cancelled: kotlinx.coroutines.CancellationException){throw cancelled}
            catch(error: Exception){failure=error}
        }
        throw (failure?:IllegalStateException("暂无其他音乐卡片"))
    }

    private fun prepare(ctx: Context, item: JSONObject, bytes: ByteArray): Bitmap {
        val original=BitmapFactory.decodeByteArray(bytes,0,bytes.size)?:error("封面图片无效")
        try {
            val tone=PlanStore.photoPreset(PlanStore.defaultOnlinePhotoPreset);val theme=dominant(original)
            val editor=JSONObject().put("version",1).put("kind","music").put("font","140").put("item",item)
                .put("artwork","data:image/jpeg;base64,"+Base64.encodeToString(bytes,Base64.NO_WRAP))
                .put("verses",org.json.JSONArray()).put("anchor",-1).put("end",-1).put("style","cover").put("theme",theme.second).put("ink","auto").put("query",item.getString("title"))
                .put("tone",JSONObject().put("brightness",(tone.brightness?:1f)*100).put("contrast",tone.contrast*100).put("saturation",tone.saturation*100)
                    .put("shadows",tone.shadows*100).put("snap",tone.snapThreshold).put("hue",tone.hue).put("exposure",tone.exposure).put("gamma",tone.gamma).put("sharpness",tone.sharpness))
            HistoryDrafts.cacheOnline(ctx,"music",editor.toString())
            return render(original,item.getString("title"),item.getString("by"),tone,theme.first)
        }finally{original.recycle()}
    }

    internal fun dominant(bitmap: Bitmap): Pair<Int, String> {
        val palette = intArrayOf(Color.BLACK, Color.WHITE, Color.YELLOW, Color.RED, Color.BLUE, Color.GREEN)
        val names = arrayOf("#000", "#fff", "#ff0", "#f00", "#00f", "#0f0")
        val bins = IntArray(6)
        for (y in 0 until bitmap.height step maxOf(1, bitmap.height / 48))
            for (x in 0 until bitmap.width step maxOf(1, bitmap.width / 48)) {
                val pixel = bitmap.getPixel(x, y)
                val index = palette.indices.minBy { ink ->
                    val r = Color.red(pixel) - Color.red(palette[ink])
                    val g = Color.green(pixel) - Color.green(palette[ink])
                    val b = Color.blue(pixel) - Color.blue(palette[ink])
                    r * r + g * g + b * b
                }
                bins[index]++
            }
        val index = bins.indices.maxBy { bins[it] }
        return palette[index] to names[index]
    }

    internal fun render(source: Bitmap, title: String, artist: String, tone: PhotoEdit.Params, theme: Int): Bitmap {
        val adjusted = PhotoEdit.renderBitmap(source, tone, 264)
        val output = try { PhotoEdit.panelPreview(adjusted) } finally { adjusted.recycle() }
        val canvas = Canvas(output)
        canvas.drawRect(0f, 528f, 528f, 792f, Paint().apply { color = theme })
        val ink = if (theme == Color.WHITE || theme == Color.YELLOW) Color.BLACK else Color.WHITE
        val paint = Paint().apply { isAntiAlias = false; color = ink; typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD) }
        fun text(value: String, y: Float, size: Float, minimum: Float) {
            paint.textSize = size
            while (paint.textSize > minimum && paint.measureText(value) > 472f) paint.textSize--
            val width = paint.breakText(value, true, 472f, null)
            canvas.drawText(if (width < value.length) value.take(maxOf(0, width - 1)) + "…" else value, 28f, y - paint.fontMetrics.top, paint)
        }
        text(title, 566f, 50f, 26f)
        paint.typeface = Typeface.SANS_SERIF
        text(artist, 628f, 28f, 20f)
        text("网易云音乐", 754f, 20f, 18f)
        return output
    }
}
