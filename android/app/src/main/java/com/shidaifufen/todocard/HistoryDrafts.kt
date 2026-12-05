package com.shidaifufen.todocard

import android.content.Context
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.util.UUID

/** Edit sources live alongside history, separate from disposable network cache. */
internal object HistoryDrafts {
    private fun directory(ctx: Context) = File(ctx.filesDir, "sent-edit-sources").apply { mkdirs() }
    private fun file(ctx: Context, id: String): File? =
        id.takeIf { it.matches(Regex("[a-f0-9-]{36}")) }?.let { File(directory(ctx), "$it.json") }

    fun native(kind: String, card: Render.Card, board: CloudBoards.Board? = null,
               template: LayoutPack.Template? = null): JSONObject = JSONObject().put("version", 1)
        .put("kind", kind).put("card", PlanStore.encodeCard(card)).apply {
            board?.let { put("boardId", it.id); put("pack", it.pack.json) }
            template?.let { put("template", it.json) }
            card.history?.let { event ->
                put("event", JSONObject().put("year", event.year).put("title", event.title)
                    .put("description", event.description).put("source", event.source)
                    .put("day", event.day.toString()))
            }
        }

    fun card(data: JSONObject): Render.Card = PlanStore.decodeCard(data.getString("card")).copy(
        history = data.optJSONObject("event")?.let {
            HistoryToday.Event(it.getInt("year"), it.getString("title"), it.getString("description"),
                it.getString("source"), java.time.LocalDate.parse(it.getString("day")))
        }
    )

    fun online(category: String, raw: String): JSONObject? {
        require(raw.length <= 2 * 1024 * 1024) { "在线素材过大" }
        val editor = JSONObject(raw)
        require(editor.optInt("version") == 1 && editor.optString("kind") == category &&
            CardSidebarStore.scenes.any { it.first == category }) { "在线素材类型无效" }
        val item = editor.getJSONObject("item")
        val artwork = editor.optString("artwork")
        require(!item.has("artwork") || item.optString("artwork").isBlank() ||
            artwork.startsWith("data:image/jpeg;base64,")) { "缺少原封面素材" }
        return JSONObject().put("version", 1).put("kind", "online").put("category", category).put("editor", editor)
    }

    fun cacheOnline(ctx: Context, category: String, raw: String, stamp: String = "", current: Boolean = false) {
        val data = online(category, raw)?.put("stamp", stamp) ?: return
        val slot = if (current) "current" else category
        val target = AtomicFile(File(ctx.filesDir, "online-source-$slot.json"))
        val out = target.startWrite()
        try { out.write(data.toString().toByteArray(Charsets.UTF_8)); target.finishWrite(out) }
        catch (error: Exception) { target.failWrite(out); throw error }
    }

    fun cachedOnline(ctx: Context, category: String?): JSONObject? = runCatching {
        require(category == null || CardSidebarStore.scenes.any { it.first == category })
        val file = File(ctx.filesDir, "online-source-${category ?: "current"}.json")
        require(file.length() in 1..3 * 1024 * 1024)
        JSONObject(file.readText()).takeIf { category == null || it.optString("category") == category }
    }.getOrNull()

    fun photo(path: String, fields: PhotoCard.Fields, tone: PhotoEdit.Params, kind: String = "photo",
              retainOriginal: Boolean = false): JSONObject =
        JSONObject().put("version", 1).put("kind", "photo").put("imageKind", kind).put("path", path)
            .put("retainOriginal", retainOriginal || kind != "photo")
            .put("modified", File(path).lastModified()).put("size", File(path).length())
            .put("tone", PlanStore.encodePhotoEdit(tone)).put("fields", JSONObject()
                .put("date", fields.date).put("time", fields.time).put("camera", fields.camera)
                .put("params", fields.params).put("weather", fields.weather).put("location", fields.location)
                .put("textScale", fields.textScale).put("resolveOnline", fields.resolveOnline))

    fun fields(data: JSONObject): PhotoCard.Fields {
        val p = data.optJSONObject("fields") ?: return PhotoCard.Fields()
        return PhotoCard.Fields(p.optBoolean("date"), p.optBoolean("time"), p.optBoolean("camera"),
            p.optBoolean("params"), p.optBoolean("weather"), p.optBoolean("location"),
            p.optDouble("textScale", .85).toFloat().coerceIn(.8f, 1.5f), p.optBoolean("resolveOnline"))
    }

    fun originalPhoto(ctx: Context, data: JSONObject): File? = runCatching {
        if (data.optString("kind") != "photo") return null
        File(data.getString("path")).canonicalFile.takeIf {
            it.isFile && it.toPath().startsWith(ctx.filesDir.canonicalFile.toPath()) &&
                it.length() == data.optLong("size") && it.lastModified() == data.optLong("modified")
        }
    }.getOrNull()

    fun save(ctx: Context, data: JSONObject): String {
        val id = UUID.randomUUID().toString()
        val target = AtomicFile(checkNotNull(file(ctx, id)))
        try {
            val durable = if (data.optString("kind") == "photo") {
                val original = checkNotNull(originalPhoto(ctx, data)) { "原图已不可用" }
                if (!data.optBoolean("retainOriginal") && original.parentFile == File(ctx.filesDir, "photos").canonicalFile) data
                else {
                    val copy = File(directory(ctx), "$id.original")
                    original.copyTo(copy)
                    for (suffix in listOf(".place", ".location")) {
                        val metadata = File(original.path + suffix)
                        if (metadata.isFile) metadata.copyTo(File(copy.path + suffix))
                    }
                    JSONObject(data.toString()).put("path", copy.path)
                        .put("size", copy.length()).put("modified", copy.lastModified())
                }
            } else if (data.has("card")) {
                val copy=JSONObject(data.toString())
                val card=JSONObject(copy.getString("card"))
                card.optJSONArray("customBlocks")?.let { blocks -> repeat(blocks.length()) { i ->
                    val block=blocks.getJSONObject(i)
                    val original=block.optString("imagePath").takeIf(String::isNotBlank)?.let(::File)?.canonicalFile
                    if(original!=null && original.toPath().startsWith(FavoriteCards.directory(ctx).canonicalFile.toPath())) {
                        check(original.isFile) { "收藏中的原素材已不可用" }
                        val media=File(directory(ctx),"$id.custom-$i")
                        original.copyTo(media)
                        block.put("imagePath",media.path)
                    }
                } }
                copy.put("card",card.toString())
            } else data
            val bytes = durable.toString().toByteArray(Charsets.UTF_8)
            require(bytes.size <= 3 * 1024 * 1024) { "编辑数据过大" }
            val out = target.startWrite()
            try { out.write(bytes); target.finishWrite(out) }
            catch (error: Exception) { target.failWrite(out); throw error }
            return id
        } catch (error: Exception) {
            delete(ctx, id)
            throw error
        }
    }

    fun read(ctx: Context, id: String): JSONObject? = runCatching {
        if (FavoriteCards.isFavorite(id)) return FavoriteCards.source(ctx, id)
        val source = file(ctx, id) ?: return null
        require(source.length() in 1..3 * 1024 * 1024)
        JSONObject(source.readText()).takeIf { it.optInt("version") == 1 }
    }.getOrNull()

    fun prune(ctx: Context, retained: Set<String>) {
        val cutoff = System.currentTimeMillis() - 86400000
        directory(ctx).listFiles()?.filter { it.name.substringBefore('.') !in retained && it.lastModified() < cutoff }
            ?.forEach { it.delete() }
    }

    internal fun delete(ctx: Context, id: String): Long {
        val target=file(ctx,id)?:return 0
        return (listOf(target, File(target.path + ".bak"), File(target.path + ".new"),
            File(directory(ctx), "$id.original"), File(directory(ctx), "$id.original.place"),
            File(directory(ctx), "$id.original.location")) + directory(ctx).listFiles().orEmpty().filter {
                it.name.matches(Regex(Regex.escape(id)+"\\.custom-[0-9]+"))
            }).sumOf { f ->
            val bytes=f.length()
            if(f.isFile && f.delete()) bytes else 0L
        }
    }
}
