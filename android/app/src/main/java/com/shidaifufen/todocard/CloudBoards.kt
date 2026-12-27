package com.shidaifufen.todocard

import android.content.Context
import android.util.AtomicFile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

internal object CloudBoards {
    data class Board(
        val id: String,
        val kind: String,
        val pack: LayoutPack.Pack,
        val origin: String,
        val sourceVersion: String = "",
        val pinned: Boolean = false,
    ) {
        val template get() = pack.templates.getValue(kind)
        val title get() = pack.name
        val planKey get() = "cloud:$id"
        val autoUpdates get() = origin.matches(publishedScene)
    }

    private val publishedScene = Regex(
        "https://raw\\.githubusercontent\\.com/shidaifufen/todoocard-eink/main/layouts/scenes/live-[a-z0-9-]+\\.json"
    )

    private fun cachedFile(ctx: Context, board: Board) =
        AtomicFile(File(ctx.cacheDir, "cloud-scene-${UUID.fromString(board.id)}.json"))

    private fun withPack(board: Board, pack: LayoutPack.Pack): Board {
        require(pack.templates.keys == setOf(board.kind)) { "云端看板的类型已更改" }
        return board.copy(pack = pack)
    }

    private fun approvedVersion(board: Board) = CardLayoutVersions.version(board.template)
    private fun canRefreshText(board: Board) = !board.pinned &&
        (board.sourceVersion.isBlank() || board.sourceVersion == approvedVersion(board))
    private fun sameApproval(a: Board, b: Board) =
        a.origin == b.origin && a.sourceVersion == b.sourceVersion && a.pinned == b.pinned &&
            CardLayoutVersions.same(a.template, b.template)

    @Synchronized fun cached(ctx: Context, board: Board): Board {
        if (!board.autoUpdates || !canRefreshText(board)) return board
        return runCatching {
            val entry = cachedFile(ctx, board).openRead().bufferedReader().use { JSONObject(it.readText()) }
            if (entry.optString("approved") != approvedVersion(board) || entry.optString("origin") != board.origin)
                return board
            val pack = LayoutPack.parse(entry.getString("pack"))
            withPack(board, pack).takeIf { CardLayoutVersions.sameStructure(board.template, it.template) } ?: board
        }.getOrDefault(board)
    }

    suspend fun latest(ctx: Context, board: Board, fetch: (String) -> LayoutPack.Pack = LayoutDownload::fetch): Board =
        withContext(Dispatchers.IO) {
            if (!board.autoUpdates) return@withContext board
            val updated = withPack(board, CancellableFetch.run { fetch(board.origin) })
            synchronized(this@CloudBoards) {
                val current = load(ctx).firstOrNull { it.id == board.id } ?: return@synchronized board
                if (!sameApproval(current, board)) return@synchronized cached(ctx, current)
                if (!CardLayoutVersions.sameStructure(current.template, updated.template) || !canRefreshText(current)) {
                    LayoutUpdates.offer(ctx, LayoutUpdates.target(ctx, current.kind, current), updated.pack)
                    return@synchronized cached(ctx, current)
                }
                val disk = cachedFile(ctx, current)
                val entry = JSONObject().put("approved", approvedVersion(current))
                    .put("origin", current.origin).put("pack", updated.pack.json)
                val out = disk.startWrite()
                try {
                    out.write(entry.toString().toByteArray(Charsets.UTF_8))
                    disk.finishWrite(out)
                } catch (error: Exception) {
                    disk.failWrite(out)
                    throw error
                }
                updated
            }
        }

    suspend fun scheduledBitmap(ctx: Context, key: String, onNotice: (String) -> Unit,
                                onEditSource: (JSONObject) -> Unit,
                                fetch: (String) -> LayoutPack.Pack = LayoutDownload::fetch): android.graphics.Bitmap {
        fun approved() = load(ctx).firstOrNull { it.planKey == key }
            ?: error("计划中的云端看板已移除，请重新选择")
        val board = withContext(Dispatchers.IO) { approved() }
        val active = try {
            latest(ctx, board, fetch)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            onNotice("云端刷新失败，发送已确认版式")
            withContext(Dispatchers.IO) { cached(ctx, approved()) }
        }
        val card = CardSources.scheduledCard(ctx, active.kind, onNotice, template = active.template)
        return withContext(Dispatchers.IO) {
            val current = approved()
            val chosen = if (sameApproval(board, current)) active else cached(ctx, current)
            val rendered = CardSelection.layout(ctx, chosen.planKey, card).copy(kind = chosen.kind)
            Render.render(rendered, chosen.template).also {
                onEditSource(HistoryDrafts.native(chosen.kind, rendered, chosen))
            }
        }
    }

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("cloud_boards", Context.MODE_PRIVATE)

    fun savedOrder(ctx: Context): List<String> {
        val order = runCatching { JSONArray(prefs(ctx).getString("sidebar_order", "[]")) }.getOrNull()
            ?: return emptyList()
        return (0 until order.length()).map { order.optString(it) }
    }

    fun saveOrder(ctx: Context, keys: List<String>) {
        check(prefs(ctx).edit().putString("sidebar_order", JSONArray(keys).toString()).commit()) { "卡片顺序保存失败" }
    }

    fun ordered(available: List<String>, saved: List<String>): List<String> =
        (saved.filter { it in available } + available).distinct()

    fun sidebarOrder(boards: List<Board>, saved: List<String>): List<String> {
        val boardIds = boards.map { it.id }
        val newBoards = boardIds.filterNot(saved::contains)
        return ordered(boardIds + TEMPLATES.map { it.first }, newBoards + saved)
    }

    fun load(ctx: Context): List<Board> {
        val saved = runCatching { JSONArray(prefs(ctx).getString("boards", "[]")) }.getOrNull()
            ?: return emptyList()
        return (0 until saved.length()).mapNotNull { index ->
            runCatching {
                val entry = saved.getJSONObject(index)
                val raw = entry.getString("pack")
                val pack = LayoutPack.parse(raw)
                val kind = entry.getString("kind")
                require(kind in pack.templates)
                Board(entry.getString("id"), kind, pack, entry.optString("origin"),
                    entry.optString("sourceVersion"), entry.optBoolean("pinned"))
            }.getOrNull()
        }
    }

    fun add(current: List<Board>, pack: LayoutPack.Pack, origin: String,
            versionOrigins: Set<String> = setOf(origin)): Pair<List<Board>, String> {
        val boards = current.toMutableList()
        val added = pack.templates.map { (kind, template) ->
            val name = if (pack.templates.size == 1) pack.name else template.name
            val singlePack = LayoutPack.parse(JSONObject().put("schemaVersion", 1).put("name", name)
                .put("templates", JSONObject().put(kind, JSONObject(template.json))).toString())
            val existing = boards.indexOfFirst {
                it.kind == kind && if (origin.isNotBlank()) {
                    it.origin in versionOrigins
                } else {
                    it.origin.isBlank() && it.title == name && it.template == template
                }
            }
            val id = if (existing >= 0) boards[existing].id else UUID.randomUUID().toString()
            val board = Board(id, kind, singlePack, origin,CardLayoutVersions.version(template))
            if (existing >= 0) boards[existing] = board else boards.add(board)
            id
        }
        return boards.toList() to added.first()
    }

    fun historyFor(ctx: Context,id: String): List<CardLayoutVersions.Revision> {
        val current=load(ctx).firstOrNull{it.id==id}?.template
        return CardLayoutVersions.history(prefs(ctx),id).filter { entry->
            current==null || !CardLayoutVersions.same(entry.pack.templates.values.single(),current)
        }.distinctBy{CardLayoutVersions.version(it.pack.templates.values.single())}
    }
    fun replace(boards: List<Board>,id: String,pack: LayoutPack.Pack): List<Board> = boards.map {
        if(it.id==id) { require(pack.templates.keys==setOf(it.kind));it.copy(pack=pack) } else it
    }

    @Synchronized fun save(ctx: Context, boards: List<Board>) {
        val json = JSONArray()
        for (board in boards) {
            json.put(JSONObject().put("id", board.id).put("kind", board.kind)
                .put("pack", board.pack.json).put("origin", board.origin).put("sourceVersion", board.sourceVersion).put("pinned", board.pinned))
        }
        val p=prefs(ctx);val editor=p.edit().putString("boards",json.toString())
        val previous=load(ctx).associateBy { it.id }
        for(board in boards) {
            val before=previous[board.id] ?: board
            CardLayoutVersions.record(p,editor,board.id,before.pack,board.pack,before.origin,board.origin,board.sourceVersion.takeIf{it.isNotBlank()})
        }
        check(editor.commit()) { "看板保存失败" }
        for (old in previous.values) {
            val next = boards.firstOrNull { it.id == old.id }
            if (old.autoUpdates && (next == null || !sameApproval(old, next))) {
                cachedFile(ctx, old).delete()
            }
        }
    }
}
