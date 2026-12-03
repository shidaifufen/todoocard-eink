package com.shidaifufen.todocard

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import org.json.JSONObject

/** Optional, declarative extensions. No expressions, scripts, network or hardware access. */
internal object LayoutCapabilities {
    val features = setOf("text-v2", "chart-v2", "layout-adjustments", "viewport")
    private val ranges = mapOf(
        "x" to (0.0..527.0), "y" to (0.0..791.0), "width" to (1.0..528.0), "height" to (1.0..792.0),
        "textSize" to (10.0..160.0), "minTextSize" to (10.0..240.0), "maxTextSize" to (10.0..240.0),
        "baseline" to (0.0..792.0), "lineGap" to (1.0..792.0), "firstBaseline" to (0.0..792.0),
        "rowGap" to (1.0..792.0), "barHeight" to (1.0..80.0), "labelFraction" to (.1..0.8))
    private val settings = mapOf("fontScale" to (.8..1.5), "lineSpacing" to (.8..1.6), "elementSpacing" to (.7..1.4))
    private val textKeys = setOf("baseline", "verticalAlign", "overflow", "minTextSize", "maxTextSize", "fontFamily", "lineGap")
    fun usesText(n: JSONObject) = textKeys.any(n::has)
    private fun keys(n: JSONObject, allowed: Set<String>) {
        require(n.keys().asSequence().all { it in allowed }) { "版式扩展包含未知字段" }
    }
    private fun numeric(n: JSONObject, key: String, range: ClosedFloatingPointRange<Double>) {
        if (!n.has(key)) return
        require(n.get(key) is Number && n.getDouble(key).isFinite() && n.getDouble(key) in range) { "$key 数值无效或越界" }
    }
    fun validateViewport(t: JSONObject) {
        if (!t.has("viewport")) return
        val v = t.getJSONObject("viewport")
        keys(v, setOf("x", "y", "width", "height"))
        require(v.has("width") && v.has("height")) { "viewport 需要 width 和 height" }
        for (key in listOf("x", "y", "width", "height")) numeric(v, key, ranges.getValue(key))
        require(v.optDouble("x", 0.0) + v.getDouble("width") <= 528 && v.optDouble("y", 0.0) + v.getDouble("height") <= 792) { "viewport 超出画布" }
    }
    fun validate(n: JSONObject) {
        ranges.forEach { (key, range) -> numeric(n, key, range) }
        for ((key, values) in mapOf("verticalAlign" to setOf("top", "center", "bottom"),
            "overflow" to setOf("clip", "shrink", "ellipsis"), "fontFamily" to setOf("sans", "mono"))) {
            require(!n.has(key) || n.get(key) is String && n.getString(key) in values) { "$key 取值无效" }
        }
        require(n.optDouble("minTextSize", 10.0) <= n.optDouble("maxTextSize", 240.0)) { "最小字号不能大于最大字号" }
        if (!n.has("adjustments")) return
        val rules = n.getJSONObject("adjustments")
        keys(rules, ranges.keys)
        rules.keys().forEach { target ->
            require(n.has(target) || target in setOf("x", "y", "width", "height")) { "adjustments.$target 需要指定原值" }
            val rule = rules.getJSONObject(target)
            keys(rule, settings.keys + setOf("min", "max"))
            settings.keys.forEach { numeric(rule, it, -792.0..792.0) }
            numeric(rule, "min", ranges.getValue(target)); numeric(rule, "max", ranges.getValue(target))
            require(rule.optDouble("min", ranges.getValue(target).start) <= rule.optDouble("max", ranges.getValue(target).endInclusive)) { "调整范围无效" }
        }
        // An affine function reaches its extrema at the corners. Check every setting combination.
        for (font in listOf(.8, 1.5)) for (line in listOf(.8, 1.6)) for (element in listOf(.7, 1.4)) {
            val r = resolve(JSONObject(n.toString()), mapOf("fontScale" to font, "lineSpacing" to line, "elementSpacing" to element))
            ranges.forEach { (key, range) -> numeric(r, key, range) }
            require(r.getDouble("x") + r.getDouble("width") <= 528.01 && r.getDouble("y") + r.getDouble("height") <= 792.01) { "调整后的元素超出画布" }
            require(r.optDouble("minTextSize", 10.0) <= r.optDouble("maxTextSize", 240.0)) { "调整后的字号范围无效" }
        }
    }
    fun resolve(n: JSONObject, card: Render.Card) = resolve(n, mapOf("fontScale" to card.fontScale.toDouble(),
        "lineSpacing" to card.lineSpacing.toDouble(), "elementSpacing" to card.elementSpacing.toDouble()))
    private fun resolve(n: JSONObject, values: Map<String, Double>): JSONObject {
        val x = n.optDouble("x", 0.0); val y = n.optDouble("y", 0.0)
        n.put("x", x).put("y", y).put("width", n.optDouble("width", 528 - x)).put("height", n.optDouble("height", 792 - y))
        n.optJSONObject("adjustments")?.let { rules -> rules.keys().forEach { target ->
            val rule = rules.getJSONObject(target)
            var value = n.getDouble(target)
            settings.forEach { (key, range) -> value += rule.optDouble(key, 0.0) * (values.getValue(key).coerceIn(range) - 1) }
            value = value.coerceIn(rule.optDouble("min", -Double.MAX_VALUE), rule.optDouble("max", Double.MAX_VALUE))
            n.put(target, value)
        } }
        return n
    }
    fun required(template: JSONObject): Set<String> = buildSet {
        if (template.has("viewport")) add("viewport")
        val nodes = template.getJSONArray("nodes")
        repeat(nodes.length()) { i -> val n = nodes.getJSONObject(i)
            if (n.has("adjustments")) add("layout-adjustments")
            if (n.optString("type") in setOf("text", "list") && usesText(n)) add("text-v2")
            if (n.optString("type") == "forecastBars" && (ranges.keys - setOf("x", "y", "width", "height")).any(n::has)) add("chart-v2")
        }
    }
    fun text(c: Canvas, value: String, n: JSONObject, width: Float, height: Float, card: Render.Card, ink: Int, verse: Boolean = false) {
        val minimum = CardTypography.size(n.optDouble("minTextSize", 18.0).toFloat())
        val p = Paint().apply {
            color = ink; isAntiAlias = false
            typeface = Typeface.create(if (n.optString("fontFamily") == "mono") Typeface.MONOSPACE else Typeface.SANS_SERIF,
                if (n.optBoolean("bold")) Typeface.BOLD else Typeface.NORMAL)
            textSize = (n.optDouble("textSize", 24.0).toFloat() * card.fontScale.coerceIn(.8f, 1.5f))
                .coerceIn(minimum, n.optDouble("maxTextSize", 240.0).toFloat().coerceAtLeast(minimum))
        }
        fun rows(): List<String> = value.lines().flatMap { paragraph ->
            if (!n.optBoolean("wrap", true)) listOf(paragraph)
            else if (verse) PoemLines.wrap(paragraph, width) { p.measureText(it) }
            else {
                val out = mutableListOf<String>(); var line = ""
                paragraph.codePoints().toArray().forEach { cp ->
                    val ch = String(Character.toChars(cp))
                    if (line.isNotEmpty() && p.measureText(line + ch) > width) { out += line; line = "" }
                    line += ch
                }
                out + line
            }
        }
        fun step() = if (n.has("lineGap")) n.getDouble("lineGap").toFloat() * card.lineSpacing.coerceIn(.8f, 1.6f)
            else maxOf(p.fontMetrics.bottom - p.fontMetrics.top, p.textSize * n.optDouble("lineHeight", 1.4).toFloat() * card.lineSpacing.coerceIn(.8f, 1.6f))
        val mode = n.optString("overflow", if (n.optBoolean("shrink", true)) "shrink" else "clip")
        var rows = rows()
        fun fits() = rows.all { p.measureText(it) <= width } &&
            (if (n.has("baseline")) n.getDouble("baseline").toFloat() else -p.fontMetrics.top) + (rows.size - 1) * step() + p.fontMetrics.bottom <= height &&
            (!n.has("baseline") || n.getDouble("baseline") + p.fontMetrics.top >= 0)
        while (mode == "shrink" && p.textSize > minimum && !fits()) {
            p.textSize = (p.textSize - 1).coerceAtLeast(minimum); rows = rows()
        }
        // Once verse reaches its minimum, give line spacing back before omitting a line.
        val first = if (n.has("baseline")) n.getDouble("baseline").toFloat() else -p.fontMetrics.top
        val step = if (verse && mode == "shrink" && rows.size > 1 && p.textSize <= minimum && !n.has("lineGap"))
            minOf(step(), ((height - first - p.fontMetrics.bottom) / (rows.size - 1))
                .coerceAtLeast(p.fontMetrics.bottom - p.fontMetrics.top)) else step()
        val extent = -p.fontMetrics.top + p.fontMetrics.bottom + (rows.size - 1) * step
        val baseline = if (n.has("baseline")) n.getDouble("baseline").toFloat() else -p.fontMetrics.top + when (n.optString("verticalAlign", "top")) {
            "center" -> (height - extent).coerceAtLeast(0f) / 2; "bottom" -> (height - extent).coerceAtLeast(0f); else -> 0f
        }
        val bottom = if (mode == "clip") 0f else p.fontMetrics.bottom
        val count = (kotlin.math.floor((height - baseline - bottom) / step).toInt() + 1).coerceAtLeast(0)
        rows.take(count).forEachIndexed { i, original ->
            var line = original
            if (mode != "clip" && (p.measureText(line) > width || i == count - 1 && rows.size > count)) {
                while (line.isNotEmpty() && p.measureText(line + "…") > width) line = line.dropLast(Character.charCount(line.codePointBefore(line.length)))
                line = if (p.measureText("…") <= width) line + "…" else ""
            }
            val x = when (n.optString("align", "left")) { "center" -> (width - p.measureText(line)) / 2; "right" -> width - p.measureText(line); else -> 0f }
            c.drawText(line, x, baseline + i * step, p)
        }
    }
}
