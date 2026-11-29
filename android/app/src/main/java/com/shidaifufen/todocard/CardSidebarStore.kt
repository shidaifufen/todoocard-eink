package com.shidaifufen.todocard

import android.content.Context
import org.json.JSONArray

/** Sidebar membership is separate from card content and scheduled tasks. */
internal object CardSidebarStore {
    data class State(
        val order: List<String> = emptyList(),
        val hidden: Set<String> = emptySet(),
        val shortcuts: Set<String> = emptySet(),
    )

    val scenes = listOf(
        "music" to "音乐封面", "movie" to "电影海报", "series" to "电视剧海报",
        "manga" to "动漫 / 漫画封面", "english" to "英语短语", "idiom" to "成语词条",
        "rates" to "汇率速览", "holidays" to "假日倒数",
        "earthquake" to "一周地震", "television" to "剧集档案",
    )
    fun sceneKey(category: String) = "scene:$category"
    fun category(key: String): String? = key.removePrefix("scene:")
        .takeIf { key.startsWith("scene:") && scenes.any { scene -> scene.first == it } }
    fun title(key: String): String? = category(key)?.let { selected -> scenes.first { it.first == selected }.second }
        ?: TEMPLATES.firstOrNull { it.first == key }?.second

    fun visible(boardIds: List<String>, state: State): List<String> {
        val shortcuts = state.shortcuts.filter { category(it) != null }
        val available = boardIds + TEMPLATES.map { it.first } + shortcuts
        val newlyAddedBoards = boardIds.filterNot(state.order::contains)
        return CloudBoards.ordered(available, newlyAddedBoards + state.order).filterNot(state.hidden::contains)
    }

    fun remove(state: State, key: String): State = state.copy(hidden = state.hidden + key)
    fun add(state: State, key: String, current: List<String>): State = state.copy(
        hidden = state.hidden - key,
        shortcuts = if (category(key) != null) state.shortcuts + key else state.shortcuts,
        order = (current.filterNot { it == key } + key + state.order.filterNot { it == key }).distinct(),
    )

    fun move(keys: List<String>, key: String, target: String): List<String> {
        val from = keys.indexOf(key)
        val to = keys.indexOf(target)
        if (from < 0 || to < 0 || from == to) return keys
        return keys.toMutableList().apply { add(to, removeAt(from)) }
    }

    fun load(ctx: Context): State {
        val prefs = ctx.getSharedPreferences("cloud_boards", Context.MODE_PRIVATE)
        fun list(key: String): List<String> = runCatching {
            val array = JSONArray(prefs.getString(key, "[]"))
            List(array.length()) { array.getString(it) }.distinct()
        }.getOrDefault(emptyList())
        return State(CloudBoards.savedOrder(ctx), list("sidebar_hidden").toSet(), list("sidebar_shortcuts").toSet())
    }

    fun save(ctx: Context, state: State) {
        check(ctx.getSharedPreferences("cloud_boards", Context.MODE_PRIVATE).edit()
            .putString("sidebar_order", JSONArray(state.order).toString())
            .putString("sidebar_hidden", JSONArray(state.hidden.toList()).toString())
            .putString("sidebar_shortcuts", JSONArray(state.shortcuts.toList()).toString()).commit()) {
            "卡片侧栏保存失败，请重试"
        }
    }
}
