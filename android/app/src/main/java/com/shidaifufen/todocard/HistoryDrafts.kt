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

    fun native(kind: String, card: Render.Card): JSONObject = JSONObject().put("version", 1)
        .put("kind", kind).put("card", PlanStore.encodeCard(card))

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

    fun cacheOnline(ctx: Context, category: String, raw: String) {
        val data = online(category, raw) ?: return
        val target = AtomicFile(File(ctx.filesDir, "online-source-$category.json"))
        val out = target.startWrite()
        try { out.write(data.toString().toByteArray(Charsets.UTF_8)); target.finishWrite(out) }
        catch (error: Exception) { target.failWrite(out); throw error }
    }

    fun cachedOnline(ctx: Context, category: String): JSONObject? = runCatching {
        require(CardSidebarStore.scenes.any { it.first == category })
        val file = File(ctx.filesDir, "online-source-$category.json")
        require(file.length() in 1..3 * 1024 * 1024)
        JSONObject(file.readText()).takeIf { it.optString("category") == category }
    }.getOrNull()

    fun photo(path: String, fields: PhotoCard.Fields, tone: PhotoEdit.Params): JSONObject =
        JSONObject().put("version", 1).put("kind", "photo").put("path", path)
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

    fun save(ctx: Context, data: JSONObject): String {
        val bytes = data.toString().toByteArray(Charsets.UTF_8)
        require(bytes.size <= 3 * 1024 * 1024) { "编辑数据过大" }
        val id = UUID.randomUUID().toString()
        val target = AtomicFile(checkNotNull(file(ctx, id)))
        val out = target.startWrite()
        try { out.write(bytes); target.finishWrite(out) }
        catch (error: Exception) { target.failWrite(out); throw error }
        return id
    }

    fun read(ctx: Context, id: String): JSONObject? = runCatching {
        val source = file(ctx, id) ?: return null
        require(source.length() in 1..3 * 1024 * 1024)
        JSONObject(source.readText()).takeIf { it.optInt("version") == 1 }
    }.getOrNull()

    fun prune(ctx: Context, retained: Set<String>) {
        val cutoff = System.currentTimeMillis() - 86400000
        directory(ctx).listFiles()?.filter { it.nameWithoutExtension !in retained && it.lastModified() < cutoff }
            ?.forEach { it.delete() }
    }

    internal fun delete(ctx: Context, id: String): Long {
        val target=file(ctx,id)?:return 0
        return listOf(target,File(target.path+".bak"),File(target.path+".new")).sumOf { f ->
            val bytes=f.length()
            if(f.isFile && f.delete()) bytes else 0L
        }
    }
}
