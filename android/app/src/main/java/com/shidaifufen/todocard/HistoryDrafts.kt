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
        require(bytes.size <= 256 * 1024) { "编辑数据过大" }
        val id = UUID.randomUUID().toString()
        val target = AtomicFile(checkNotNull(file(ctx, id)))
        val out = target.startWrite()
        try { out.write(bytes); target.finishWrite(out) }
        catch (error: Exception) { target.failWrite(out); throw error }
        return id
    }

    fun read(ctx: Context, id: String): JSONObject? = runCatching {
        val source = file(ctx, id) ?: return null
        require(source.length() in 1..256 * 1024)
        JSONObject(source.readText()).takeIf { it.optInt("version") == 1 }
    }.getOrNull()

    fun prune(ctx: Context, retained: Set<String>) {
        val cutoff = System.currentTimeMillis() - 86400000
        directory(ctx).listFiles()?.filter { it.nameWithoutExtension !in retained && it.lastModified() < cutoff }
            ?.forEach { it.delete() }
    }
}
