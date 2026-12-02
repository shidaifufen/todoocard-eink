package com.shidaifufen.todocard

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import org.json.JSONArray

internal object ApiSources {
    data class Choice(val id: String, val name: String)
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("api_preferences", Context.MODE_PRIVATE)
    private var catalog: JSONObject? = null
    @Synchronized fun options(ctx: Context, key: String): List<Choice> {
        val all = catalog ?: JSONObject(ctx.assets.open("data/api-sources.json").bufferedReader().use { it.readText() }).also { catalog = it }
        val rows = all.optJSONArray(key) ?: return emptyList()
        return List(rows.length()) { i -> rows.getJSONArray(i).let { Choice(it.getString(0), it.getString(1)) } }
    }
    fun preference(ctx: Context, key: String): String {
        val id = prefs(ctx).getString(key, "auto").orEmpty()
        return id.takeIf { it == "auto" || options(ctx, key).any { o -> o.id == it } } ?: "auto"
    }
    fun select(ctx: Context, key: String, id: String) {
        if (options(ctx,key).size<2 || id != "auto" && options(ctx, key).none { it.id == id }) return
        prefs(ctx).edit().putString(key, id).apply()
        val cache = ctx.getSharedPreferences("source_cache_v2", 0)
        val edit = cache.edit()
        cache.all.keys.filter { it == key || key == "weather" && it.startsWith("weather:") }.forEach(edit::remove)
        edit.apply()
    }
    fun snapshot(ctx: Context): JSONObject = JSONObject().apply {
        listOf("music","movie","series","manga","acg","english","holidays").forEach { put(it, preference(ctx,it)) }
    }
    fun remember(ctx: Context, key: String, info: JSONObject) {
        prefs(ctx).edit().putString("used_$key", info.toString()).apply()
    }
    fun rememberEditor(ctx: Context, key: String, editor: String) {
        runCatching { JSONObject(editor).optJSONObject("item")?.optJSONObject("requestProvider")?.let { remember(ctx,key,it) } }
    }
    fun recent(ctx: Context, key: String): String = runCatching {
        val info=JSONObject(prefs(ctx).getString("used_$key", "{}").orEmpty())
        if(info.optBoolean("fallback")) "已使用备用接口："+info.optString("name") else info.optString("name").takeIf(String::isNotBlank)?.let { "当前来源：$it" }.orEmpty()
    }.getOrDefault("")
    fun notice(ctx: Context, kind: String): String {
        val keys=when(kind){"summary"->listOf("weather","quote");"weather2"->listOf("weather");else->listOf(kind.removePrefix("online_"))}
        return keys.mapNotNull { key -> runCatching {
            val info=JSONObject(prefs(ctx).getString("used_$key", "{}").orEmpty())
            if(!info.optBoolean("fallback"))return@runCatching null
            val errors=info.optJSONArray("failures")?:JSONArray()
            "备用接口："+info.optString("name")+"（"+(0 until errors.length()).joinToString("；") { errors.getJSONObject(it).let { f->f.optString("name")+"："+f.optString("message") } }+"）"
        }.getOrNull() }.joinToString(" · ")
    }
    suspend fun <T> fetch(ctx: Context, key: String, load: suspend (String) -> T): T =
        ordered(options(ctx,key), preference(ctx,key), load) { info -> remember(ctx,key,info.put("key",key)) }

    internal suspend fun <T> ordered(choices: List<Choice>, preferred: String, load: suspend (String) -> T,
                                     onInfo: (JSONObject) -> Unit = {}): T {
        val order=choices.filter { it.id==preferred }+choices.filterNot { it.id==preferred }
        val failures=JSONArray();val deadline=android.os.SystemClock.elapsedRealtime()+16_500L
        for(choice in order) {
            val remaining=deadline-android.os.SystemClock.elapsedRealtime();if(remaining<=0)break
            try {
                val value=withTimeoutOrNull(minOf(7_000,remaining)) { Result.success(load(choice.id)) }
                    ?: throw java.net.SocketTimeoutException("连接超时")
                val result=value.getOrThrow()
                if(result is Collection<*> && result.isEmpty())error("没有可用结果")
                onInfo(JSONObject().put("requested",preferred).put("id",choice.id).put("name",choice.name)
                    .put("fallback",failures.length()>0).put("failures",failures))
                return result
            } catch(cancelled: CancellationException) { throw cancelled }
            catch(error: Exception) { failures.put(JSONObject().put("id",choice.id).put("name",choice.name).put("message",error.message.orEmpty().take(160))) }
        }
        error("可用接口均获取失败："+(0 until failures.length()).joinToString("；") { failures.getJSONObject(it).let { f->f.getString("name")+"："+f.getString("message") } })
    }
}
