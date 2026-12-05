package com.shidaifufen.todocard

import android.content.Context
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.nio.file.Files
import java.util.UUID

/** Each favorite owns its pixels and editable media; history/cache cleanup never owns these files. */
internal object FavoriteCards {
    private const val PREFIX = "favorite:"
    data class Item(val id: String, val title: String, val savedAt: Long, val history: PlanStore.Hist)
    fun directory(ctx: Context) = File(ctx.filesDir, "favorite-cards")
    private fun folder(ctx: Context, id: String): File? = id.takeIf {
        it.matches(Regex("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"))
    }?.let { File(directory(ctx), it) }?.takeIf { !Files.isSymbolicLink(it.toPath()) }
    fun isFavorite(reference: String) = reference.startsWith(PREFIX)
    fun image(ctx: Context, reference: String): File? = if (!isFavorite(reference)) null else
        folder(ctx, reference.removePrefix(PREFIX))?.let { File(it, "card.png") }?.takeIf(File::isFile)
    fun source(ctx: Context, reference: String): JSONObject? = runCatching {
        require(isFavorite(reference))
        val file = File(checkNotNull(folder(ctx, reference.removePrefix(PREFIX))), "source.json")
        require(file.length() in 1..3 * 1024 * 1024)
        JSONObject(file.readText())
    }.getOrNull()
    @Synchronized fun list(ctx: Context): List<Item> = directory(ctx).listFiles().orEmpty().mapNotNull { dir ->
        runCatching {
            require(folder(ctx, dir.name) == dir)
            val m = JSONObject(File(dir, "item.json").readText())
            require(File(dir, "card.png").isFile)
            Item(dir.name, m.getString("title"), m.getLong("savedAt"), PlanStore.Hist(
                m.getLong("ts"), m.getString("template"), m.getBoolean("ok"), m.getInt("seconds"),
                m.getString("msg"), PREFIX + dir.name, m.optBoolean("replay"),
                if (File(dir,"source.json").isFile) PREFIX + dir.name else ""))
        }.getOrNull()
    }.sortedByDescending { it.savedAt }

    @Synchronized fun find(ctx: Context, history: PlanStore.Hist): Item? = list(ctx).firstOrNull {
        if (isFavorite(history.snapshot)) it.history.snapshot == history.snapshot else
            runCatching { JSONObject(File(folder(ctx,it.id),"item.json").readText()).optString("snapshot") == history.snapshot }.getOrDefault(false)
    }

    @Synchronized fun add(ctx: Context, history: PlanStore.Hist, title: String): Item {
        find(ctx, history)?.let { return it }
        val original = checkNotNull(HistoryCards.file(ctx, history.snapshot)) { "这条记录没有可收藏的卡面" }
        val id = UUID.randomUUID().toString()
        val dir = checkNotNull(folder(ctx, id)).apply { check(mkdirs()) { "无法创建收藏目录" } }
        try {
            original.copyTo(File(dir, "card.png"))
            val data = HistoryDrafts.read(ctx, history.editSource)
            if (data != null) {
                var index = 0
                val copies = mutableMapOf<String,String>()
                fun copyMedia(path: String): String {
                    val from = File(path).canonicalFile
                    require(from.toPath().startsWith(ctx.filesDir.canonicalFile.toPath()) && from.isFile) { "原素材已不可用" }
                    return copies.getOrPut(from.path) {
                        val to = File(dir, "media-${index++}")
                        from.copyTo(to)
                        for (suffix in listOf(".place", ".location")) File(from.path+suffix).takeIf(File::isFile)
                            ?.copyTo(File(to.path+suffix))
                        to.path
                    }
                }
                if (data.optString("kind") == "photo") {
                    val photo = checkNotNull(HistoryDrafts.originalPhoto(ctx, data)) { "原素材已不可用" }
                    val copied = File(copyMedia(photo.path))
                    data.put("path",copied.path).put("size",copied.length()).put("modified",copied.lastModified()).put("retainOriginal",true)
                }
                if (data.has("card")) {
                    val card = JSONObject(data.getString("card"))
                    card.optJSONArray("customBlocks")?.let { blocks -> repeat(blocks.length()) { i ->
                        val b = blocks.getJSONObject(i)
                        b.optString("imagePath").takeIf(String::isNotBlank)?.let { b.put("imagePath",copyMedia(it)) }
                    } }
                    data.put("card",card.toString())
                }
                File(dir,"source.json").writeText(data.toString())
            }
            val metadata = JSONObject().put("title",title.take(120)).put("savedAt",System.currentTimeMillis())
                .put("ts",history.ts).put("template",history.template).put("ok",history.ok).put("seconds",history.seconds)
                .put("msg",history.msg).put("replay",history.replay).put("snapshot",history.snapshot)
            val atomic = AtomicFile(File(dir,"item.json"));val out=atomic.startWrite()
            try { out.write(metadata.toString().toByteArray(Charsets.UTF_8));atomic.finishWrite(out) }
            catch (e: Exception) { atomic.failWrite(out);throw e }
            return list(ctx).first { it.id==id }
        } catch (e: Exception) { remove(ctx,id);throw e }
    }

    @Synchronized fun remove(ctx: Context, id: String): Long {
        check(!PushService.status.value.running) { "请等待当前推送结束后再清理收藏" }
        val dir = folder(ctx,id) ?: return 0
        var bytes=0L
        fun delete(file: File) {
            check(file.canonicalFile.toPath().startsWith(dir.canonicalFile.toPath()) && !Files.isSymbolicLink(file.toPath()))
            if(file.isDirectory) file.listFiles().orEmpty().forEach(::delete)
            val length=if(file.isFile)file.length()else 0
            check(!file.exists() || file.delete()) { "收藏文件清理失败" };bytes+=length
        }
        delete(dir)
        return bytes
    }
    @Synchronized fun clear(ctx: Context): Long = directory(ctx).listFiles().orEmpty()
        .filter { folder(ctx,it.name)==it }.sumOf { remove(ctx,it.name) }
}
