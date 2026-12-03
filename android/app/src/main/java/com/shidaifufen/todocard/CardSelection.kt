package com.shidaifufen.todocard

import android.content.Context
import org.json.JSONObject

/** Category plans follow the same per-card choice and typography as the editor. */
internal object CardSelection {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("card_selection_v1", 0)

    fun select(ctx: Context, kind: String, board: CloudBoards.Board? = null) {
        if (kind !in LayoutPack.kinds) return
        require(board == null || board.kind == kind)
        check(prefs(ctx).edit().putString("selected_$kind", board?.id.orEmpty()).commit()) { "卡片选择保存失败" }
    }

    fun resolve(ctx: Context, key: String): String {
        if (key !in LayoutPack.kinds) return key
        val id = prefs(ctx).getString("selected_$key", "").orEmpty()
        if (id.isBlank()) return key
        val board = CloudBoards.load(ctx).firstOrNull { it.id == id && it.kind == key }
            ?: error("所选看板已移除，请重新选择${templateName(key)}，没有改用其他版式")
        return board.planKey
    }

    fun name(ctx: Context, key: String): String {
        if (key !in LayoutPack.kinds) return templateName(key)
        val id = prefs(ctx).getString("selected_$key", "").orEmpty()
        val board = CloudBoards.load(ctx).firstOrNull { it.id == id && it.kind == key }
        return if (id.isBlank()) templateName(key) else
            "${templateName(key)} · ${board?.title ?: "所选看板已移除"}"
    }

    fun saveLayout(ctx: Context, key: String, card: Render.Card) {
        val value = JSONObject().put("fontScale", card.fontScale).put("lineSpacing", card.lineSpacing)
            .put("elementSpacing", card.elementSpacing).put("textSnap", card.textSnap)
        check(prefs(ctx).edit().putString("layout_$key", value.toString()).commit()) { "排版参数保存失败" }
    }

    fun layout(ctx: Context, key: String, card: Render.Card): Render.Card {
        val value = prefs(ctx).getString("layout_$key", null) ?: return card
        val data = runCatching { JSONObject(value) }.getOrNull() ?: return card
        return card.copy(
            fontScale = data.optDouble("fontScale", card.fontScale.toDouble()).toFloat().coerceIn(.8f, 1.5f),
            lineSpacing = data.optDouble("lineSpacing", card.lineSpacing.toDouble()).toFloat().coerceIn(.8f, 1.6f),
            elementSpacing = data.optDouble("elementSpacing", card.elementSpacing.toDouble()).toFloat().coerceIn(.7f, 1.4f),
            textSnap = data.optInt("textSnap", card.textSnap).coerceIn(0, 100))
    }
}
