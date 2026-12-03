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
        "王菲", "陶喆", "蔡依林", "莫文蔚", "梁静茹", "许巍", "张惠妹", "李健",
        "张国荣", "林忆莲", "陈绮贞", "苏打绿", "李宗盛", "罗大佑", "容祖儿", "方大同",
        "邓紫棋", "告五人", "薛之谦", "周深", "郑秀文", "王力宏", "孙盛希", "戴佩妮")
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

    suspend fun random(ctx: Context, excluded: String): OnlineDraw {
        val recent = RecentMedia.excluded(ctx, "music")
        val keywords = queries.shuffled().take(2)
        var failure: Exception? = null
        for (keyword in keywords) {
            try {
                return ApiSources.fetch(ctx, "music") { provider ->
                    if (provider == "apple") appleRandom(ctx, keyword, excluded, recent)
                    else neteaseRandom(ctx, keyword, excluded, recent)
                }
            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
            catch (error: Exception) { failure = error }
        }
        throw failure ?: IllegalStateException("暂无其他音乐卡片")
    }

    private suspend fun neteaseRandom(ctx: Context, query: String, excluded: String, recent: Set<String>): OnlineDraw = withContext(Dispatchers.IO) {
        val search = JSONObject(String(download(
            "https://music.163.com/api/search/get?s=" + Uri.encode(query) + "&type=1&limit=12",
            1024 * 1024), Charsets.UTF_8))
        coroutineContext.ensureActive()
        val songs = search.optJSONObject("result")?.optJSONArray("songs") ?: error("音乐接口没有返回曲目")
        val ids = (0 until songs.length()).map { songs.getJSONObject(it).optLong("id") }.filter { it > 0 }.take(12)
        check(ids.isNotEmpty()) { "暂时没有可用曲目" }
        val detail = JSONObject(String(download("https://music.163.com/api/song/detail/?ids=" +
            Uri.encode("[" + ids.joinToString(",") + "]"), 1024 * 1024), Charsets.UTF_8)).getJSONArray("songs")
        val candidates = (0 until detail.length()).map { detail.getJSONObject(it) }.shuffled()
        var failure: Exception? = null
        var covers = 0
        for (song in candidates) {
            coroutineContext.ensureActive()
            try {
                val title = song.getString("name").trim()
                val artists = song.getJSONArray("artists")
                val by = (0 until artists.length()).map { artists.getJSONObject(it).getString("name").trim() }.joinToString(" / ")
                val id = "song:" + (by + " / " + title).lowercase(Locale.ROOT)
                if (id == excluded || RecentMedia.musicKey(title, by) in recent) continue
                val url = song.getJSONObject("album").getString("picUrl").replace("http://", "https://").substringBefore('?') + "?param=600y600"
                require(url.matches(Regex("https://p\\d+\\.music\\.126\\.net/[a-zA-Z0-9_=-]+/\\d+\\.jpg\\?param=600y600")))
                if (covers++ >= 3) break
                val bytes = download(url, 4 * 1024 * 1024)
                val item=JSONObject().put("id",id).put("title",title).put("by",by).put("artwork",url)
                    .put("source","网易云音乐").put("neteaseId",song.getLong("id")).put("duration",song.optDouble("duration")/1000)
                return@withContext prepare(ctx, item, bytes, id)
            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
            catch (error: Exception) { failure = error }
        }
        throw (failure ?: IllegalStateException("暂无其他音乐卡片"))
    }

    private suspend fun appleRandom(ctx: Context, query: String, excluded: String, recent: Set<String>): OnlineDraw = withContext(Dispatchers.IO) {
        val address="https://itunes.apple.com/search?term="+Uri.encode(query)+"&country=hk&media=music&entity=song&limit=25"
        val rows=JSONObject(String(download(address,1024*1024),Charsets.UTF_8)).optJSONArray("results")?:error("音乐接口没有返回曲目")
        var failure: Exception?=null
        var covers = 0
        for(index in (0 until rows.length()).shuffled()) {
            coroutineContext.ensureActive()
            try {
                val row=rows.getJSONObject(index)
                val title=row.optString("trackName").trim()
                val by=row.optString("artistName").trim()
                check(title.isNotBlank()&&by.isNotBlank()){ "曲目信息不完整" }
                val id="song:"+(by+" / "+title).lowercase(Locale.ROOT);if (id == excluded || RecentMedia.musicKey(title, by) in recent) continue
                val art=row.optString("artworkUrl100").replace(Regex("/\\d+x\\d+bb\\.(?:jpg|png)"),"/600x600bb.jpg")
                require(art.matches(Regex("https://is\\d+-ssl\\.mzstatic\\.com/image/.+")))
                val bytes=download(art,4*1024*1024)
                val item=JSONObject().put("id",id).put("title",title).put("by",by).put("artwork",art).put("source","Apple Music").put("duration",row.optDouble("trackTimeMillis")/1000)
                return@withContext prepare(ctx, item, bytes, id)
            }catch(cancelled: kotlinx.coroutines.CancellationException){throw cancelled}
            catch(error: Exception){failure=error}
        }
        throw (failure?:IllegalStateException("暂无其他音乐卡片"))
    }

    private fun prepare(ctx: Context, item: JSONObject, bytes: ByteArray, id: String): OnlineDraw {
        val original=BitmapFactory.decodeByteArray(bytes,0,bytes.size)?:error("封面图片无效")
        try {
            val cover=MusicCover.analyze(original)
            val cropped=MusicCover.cropped(original,cover)
            val tone=try { PhotoEdit.resolveAdaptive(cropped,onlineTone(PlanStore.photoPreset(PlanStore.defaultOnlinePhotoPreset)),264) }
                finally { cropped.recycle() }
            val theme=cover.color to cover.hex
            val jpeg = if (bytes.size <= 1_300_000 && bytes.firstOrNull() == 0xff.toByte() &&
                bytes.getOrNull(1) == 0xd8.toByte()) bytes else {
                val ratio = minOf(1f, 900f / maxOf(original.width, original.height))
                val editable = Bitmap.createScaledBitmap(original, (original.width * ratio).toInt().coerceAtLeast(1),
                    (original.height * ratio).toInt().coerceAtLeast(1), true)
                try { java.io.ByteArrayOutputStream().apply { editable.compress(Bitmap.CompressFormat.JPEG, 90, this) }.toByteArray() }
                finally { if (editable !== original) editable.recycle() }
            }
            val editor=JSONObject().put("version",1).put("kind","music").put("font","140").put("item",item)
                .put("artwork","data:image/jpeg;base64,"+Base64.encodeToString(jpeg,Base64.NO_WRAP))
                .put("verses",org.json.JSONArray()).put("anchor",-1).put("end",-1).put("style","cover").put("theme",theme.second).put("ink","auto").put("query",item.getString("title"))
                .put("tone",JSONObject().put("brightness",(tone.brightness?:1f)*100).put("contrast",tone.contrast*100).put("saturation",tone.saturation*100)
                    .put("shadows",tone.shadows*100).put("snap",tone.snapThreshold).put("protectDetails",tone.protectDetails).put("panelVibrance",tone.panelVibrance).put("hue",tone.hue).put("exposure",tone.exposure).put("gamma",tone.gamma).put("sharpness",tone.sharpness))
            val card = render(original,item.getString("title"),item.getString("by"),tone,theme.first,item.getString("source"))
            return OnlineDraw(card, id, editor.toString())
        }finally{original.recycle()}
    }

    // sceneUrl sends brightness=100 for legacy fixed presets with no explicit brightness.
    // Use that same luminance/contrast path in the background instead of Android's legacy matrix.
    internal fun onlineTone(input: PhotoEdit.Params) = input.copy(brightness = input.brightness ?: 1f)

    internal fun dominant(bitmap: Bitmap): Pair<Int, String> = MusicCover.analyze(bitmap).let { it.color to it.hex }

    internal fun render(source: Bitmap, title: String, artist: String, tone: PhotoEdit.Params, theme: Int,
                        credit: String = "网易云音乐"): Bitmap {
        val cropped = MusicCover.cropped(source, MusicCover.analyze(source))
        val adjusted = try { PhotoEdit.renderBitmap(cropped, tone, 264) } finally { cropped.recycle() }
        val output = try { PhotoEdit.panelPreview(adjusted) } finally { adjusted.recycle() }
        val canvas = Canvas(output)
        canvas.drawRect(0f, 528f, 528f, 792f, Paint().apply { color = theme })
        drawCaption(canvas, title, artist, theme, credit)
        return output
    }

    internal fun drawCaption(canvas: Canvas, title: String, artist: String, theme: Int, credit: String) {
        val accent = if (theme == Color.YELLOW || theme == Color.WHITE) Color.BLUE else Color.YELLOW
        canvas.drawRect(28f, 551f, 92f, 559f, Paint().apply { color = accent })
        val ink = if (theme == Color.WHITE || theme == Color.YELLOW) Color.BLACK else Color.WHITE
        val paint = Paint().apply { isAntiAlias = false; color = ink }
        // The automatic cover layout uses the same 140% target as the editor.
        fun size(base: Int) = kotlin.math.floor(base * 1.4 + .5).toFloat()
        fun drawLine(value: String, y: Float, fontSize: Float, minimum: Float = fontSize, bold: Boolean = false): Float {
            paint.typeface = Typeface.create(Typeface.SANS_SERIF, if (bold) Typeface.BOLD else Typeface.NORMAL)
            paint.textSize = CardTypography.size(fontSize)
            while (paint.textSize > CardTypography.size(minimum) && paint.measureText(value) > 472f) paint.textSize = (paint.textSize - 1f).coerceAtLeast(CardTypography.size(minimum))
            var text = value
            if (paint.measureText(text) > 472f) {
                while (text.isNotEmpty() && paint.measureText(text + "…") > 472f) text = text.dropLast(1)
                text += "…"
            }
            canvas.drawText(text, 28f, y - paint.fontMetrics.top, paint)
            return y + paint.textSize * 1.2f
        }
        fun wrap(value: String): List<String> {
            val rows = mutableListOf<String>()
            for (paragraph in value.lines()) {
                var row = ""
                for (ch in paragraph) {
                    if (row.isNotEmpty() && paint.measureText(row + ch) > 472f) { rows += row; row = "" }
                    row += ch
                }
                rows += row
            }
            return rows
        }
        var titleSize = size(41)
        var rows: List<String>
        var step: Float
        val titleHeight = minOf(100f, 754f - 574f - size(24) * 1.2f - 9f - 12f)
        while (true) {
            paint.typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD); paint.textSize = titleSize
            rows = wrap(title)
            step = kotlin.math.floor(titleSize * 1.38 + .5).toFloat()
            if ((rows.size - 1) * step + titleSize * 1.2f <= titleHeight || titleSize <= CardTypography.minimum) break
            titleSize = (titleSize - 2f).coerceAtLeast(CardTypography.minimum)
        }
        val count = maxOf(1, kotlin.math.floor((titleHeight - titleSize * 1.2f) / step).toInt() + 1)
        var titleBottom = 574f
        rows.take(count).forEachIndexed { index, row ->
            titleBottom = drawLine(row + if (index == count - 1 && rows.size > count) "…" else "",
                574f + index * step, titleSize, bold = true)
        }
        drawLine(artist, titleBottom + 9f, size(24), 18f)
        drawLine(credit, 754f, size(18))
    }
}
