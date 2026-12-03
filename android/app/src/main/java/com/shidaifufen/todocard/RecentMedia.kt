package com.shidaifufen.todocard

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.util.Locale

/** Ordered oldest first. Both WebView and native scheduled music use this store. */
internal object RecentMedia {
    private const val LIMIT = 80
    private val categories = setOf("music", "movie")
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("recent_online_media", Context.MODE_PRIVATE)

    private fun normalized(value: String): String = Normalizer.normalize(value, Normalizer.Form.NFKC)
        .lowercase(Locale.ROOT).replace(Regex("[^\\p{L}\\p{N}]+"), "")

    fun musicKey(title: String, artist: String): String {
        val people = Normalizer.normalize(artist, Normalizer.Form.NFKC).split('/').map(::normalized).filter(String::isNotBlank).sorted()
        return "music:${normalized(title)}:${people.joinToString("/")}"
    }

    private fun rows(ctx: Context, category: String) = runCatching {
        val stored = JSONArray(prefs(ctx).getString(category, "[]"))
        List(stored.length()) { index ->
            val row = stored.getJSONArray(index)
            List(row.length()) { row.getString(it) }
        }
    }.getOrDefault(emptyList())

    fun json(ctx: Context, category: String): String =
        if (category in categories) JSONArray(rows(ctx, category).map { JSONArray(it) }).toString() else "[]"

    fun excluded(ctx: Context, category: String): Set<String> = rows(ctx, category).flatten().toSet()

    @Synchronized fun remember(ctx: Context, category: String, keys: List<String>) {
        if (category !in categories) return
        val valid = keys.filter { it.length in 1..400 }.distinct().take(6)
        if (valid.isEmpty()) return
        val existing = rows(ctx, category)
        val matching = existing.filter { row -> row.any(valid::contains) }
        val aliases = (valid + matching.flatten()).distinct().take(6)
        val next = (existing - matching.toSet() + listOf(aliases)).takeLast(LIMIT)
        if (next != existing) prefs(ctx).edit().putString(category, JSONArray(next.map { JSONArray(it) }).toString()).apply()
    }

    fun rememberEditor(ctx: Context, category: String, raw: String) {
        if (category !in categories) return
        runCatching {
            val item = JSONObject(raw).getJSONObject("item")
            val keys = item.optJSONArray("historyKeys")
            val ids = if (keys == null && category == "music")
                listOf(musicKey(item.getString("title"), item.getString("by")))
            else if (keys != null) List(keys.length().coerceAtMost(6)) { keys.getString(it) }
            else emptyList()
            remember(ctx, category, ids)
        }
    }
}
