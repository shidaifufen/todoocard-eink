package com.shidaifufen.todocard

import android.graphics.*
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.temporal.ChronoUnit

/** Fixed 528×792 coordinate space. Every element is clipped to its declared box. */
internal object LayoutRender {
    fun render(card: Render.Card, template: LayoutPack.Template): Bitmap {
        val bitmap = Bitmap.createBitmap(Render.W, Render.H, Bitmap.Config.ARGB_8888)
        try {
            val canvas = Canvas(bitmap)
            canvas.drawColor(Color.WHITE)
            val values = values(card)
            val config = JSONObject(template.json)
            config.optJSONObject("viewport")?.let { v ->
                canvas.scale(Render.W / v.getDouble("width").toFloat(), Render.H / v.getDouble("height").toFloat())
                canvas.translate(-v.optDouble("x", 0.0).toFloat(), -v.optDouble("y", 0.0).toFloat())
            }
            var containsPhoto = false
            for (node in template.nodes) {
                val n = LayoutCapabilities.resolve(JSONObject(node.json), card)
                val resolved = node.copy(x = n.getDouble("x").toFloat(), y = n.getDouble("y").toFloat(),
                    width = n.getDouble("width").toFloat(), height = n.getDouble("height").toFloat())
                if (n.optString("showIf").let { it.isNotBlank() && values[it].isNullOrBlank() }) continue
                if (node.type == "builtin" && n.optString("kind") == "custom" && Render.hasCustomPhotos(card))
                    containsPhoto = true
                canvas.save()
                try {
                    canvas.clipRect(resolved.x, resolved.y, resolved.x + resolved.width, resolved.y + resolved.height)
                    canvas.translate(resolved.x, resolved.y)
                    draw(canvas, resolved, n, card, values)
                } finally { canvas.restore() }
            }
            return if (containsPhoto) bitmap else PaletteSnap.finishCard(bitmap, card.textSnap)
        } catch (error: Exception) { bitmap.recycle(); throw error }
    }

    private fun values(card: Render.Card): Map<String, String> {
        val date = LocalDate.now()
        val t = card.weatherTemp.toIntOrNull()
        return mapOf(
            "weatherCity" to card.weatherCity, "weatherText" to card.weatherText,
            "weatherTemp" to card.weatherTemp.ifBlank { "--" }, "weatherHigh" to card.weatherHigh.ifBlank { "--" },
            "weatherLow" to card.weatherLow.ifBlank { "--" }, "weatherAqi" to card.weatherAqi.ifBlank { "--" },
            "weatherHumidity" to card.weatherHumidity.ifBlank { "--" }, "weatherFeels" to card.weatherFeels.ifBlank { "--" },
            "weatherSunrise" to card.weatherSunrise.ifBlank { "--:--" }, "weatherSunset" to card.weatherSunset.ifBlank { "--:--" },
            "weatherUpdated" to card.weatherUpdated.ifBlank { "手动资料" },
            "weatherSource" to card.weatherSource,
            "wearAdvice" to when { t == null -> "选择城市后显示"; t < 10 -> "厚外套，注意保暖"; t < 18 -> "外套加长袖"; t < 26 -> "长袖或薄外套"; else -> "轻薄短袖，注意补水" },
            "date" to date.toString(), "time" to LocalTime.now().toString().take(5),
            "week" to listOf("周一", "周二", "周三", "周四", "周五", "周六", "周日")[date.dayOfWeek.value - 1],
            "year" to date.year.toString(), "month" to date.monthValue.toString(), "day" to date.dayOfMonth.toString(),
            "quote" to card.quote, "quoteBy" to card.quoteBy, "poemTitle" to card.poemTitle,
            "poemBy" to card.poemBy, "poemNote" to card.poemNote,
            "poemText" to PoemLines.paragraphs(card.poemTitle, card.poemLines.take(80)).joinToString("\n"),
            "customTitle" to card.customTitle, "customText" to card.customLines.joinToString("\n"),
            "historyDate" to (card.history?.date() ?: date.toString().takeLast(5).replace('-', '.')),
            "historyTitle" to (card.history?.title ?: "历史上的今天"),
            "historyText" to (card.history?.description ?: "联网后获取当天的历史事件。"),
            "historySource" to (card.history?.source ?: "等待联网更新"),
            "todoCount" to card.todos.size.toString(), "yearPercent" to (date.dayOfYear * 100 / date.lengthOfYear()).toString())
    }
    private fun bind(text: String, values: Map<String, String>) = Regex("\\{\\{([A-Za-z][A-Za-z0-9]*)\\}\\}").replace(text) {
        values[it.groupValues[1]].orEmpty().take(4000)
    }.take(12000)
    private fun color(name: String, card: Render.Card): Int = when (name) {
        "red" -> Color.RED; "blue" -> Color.BLUE; "green" -> Color.GREEN; "yellow" -> Color.YELLOW; "white" -> Color.WHITE
        "aqiColor" -> when (val aqi = card.weatherAqi.toIntOrNull()) { null -> Color.WHITE; in 0..50 -> Color.GREEN; in 51..100 -> Color.YELLOW; else -> Color.RED }
        "aqiInk" -> if ((card.weatherAqi.toIntOrNull() ?: 0) > 100) Color.WHITE else Color.BLACK
        else -> Color.BLACK
    }
    private fun draw(c: Canvas, node: LayoutPack.Node, n: JSONObject, card: Render.Card, values: Map<String, String>) {
        val w = node.width
        val h = node.height
        val gap = card.elementSpacing.coerceIn(.7f, 1.4f)
        val lines = card.lineSpacing.coerceIn(.8f, 1.6f)
        // Keep adjustments within the configured boxes, including boxes on colored tiles.
        val verticalInset = ((1f - gap) * h * .15f).coerceIn(-8f, 8f)
        when (node.type) {
            "rect" -> {
                val radius = n.optDouble("radius", 0.0).toFloat()
                c.drawRoundRect(0f, 0f, w, h, radius, radius, Paint().apply { color = color(n.optString("fill", "white"), card) })
                if (n.has("border")) {
                    val stroke = n.optDouble("borderWidth", 2.0).toFloat()
                    c.drawRoundRect(stroke / 2, stroke / 2, w - stroke / 2, h - stroke / 2, radius, radius,
                        Paint().apply { color = color(n.getString("border"), card); style = Paint.Style.STROKE; strokeWidth = stroke })
                }
            }
            "text", "list" -> {
                val value = if (node.type == "text") {
                    val label = n.optString("text")
                    // Early weather packs wrote the provider name directly into the label.
                    val source = card.weatherSource
                    val content = if (source.isNotBlank() && label.startsWith("Open-Meteo · "))
                        source + label.removePrefix("Open-Meteo") else label
                    bind(content, values)
                } else {
                    val list = when (n.getString("source")) {
                        "todos" -> card.todos; "poemLines" -> PoemLines.paragraphs(card.poemTitle, card.poemLines.take(80)); "weatherForecast" -> card.weatherForecast
                        "countdowns" -> card.countdowns.map { (name, date) -> name + "  " + runCatching {
                            ChronoUnit.DAYS.between(LocalDate.now(), LocalDate.parse(date)).toString() + " 天"
                        }.getOrDefault(date) }
                        else -> card.customLines
                    }
                    list.take(80).mapIndexed { i, v -> if (n.optBoolean("numbered")) "${i + 1}. $v" else v }.joinToString("\n")
                        .ifBlank { bind(n.optString("emptyText"), values) }
                }
                val verse = n.optString("source") == "poemLines" || n.optString("text").contains("{{poemText}}")
                if (verse) drawTextNode(c, value.take(12000), n, w, h, card, verticalInset, true)
                else text(c, value.take(12000), n, w, h, card, verticalInset)
            }
            "weatherIcon" -> WeatherVisuals.icon(c, card.weatherCode, 0f, 0f, minOf(w, h))
            "weatherHours" -> {
                WeatherVisuals.chart(c, card.weatherHours, 0f, h,
                    color(n.optString("color", "blue"), card), lines, card.fontScale, 0f, w)
            }
            "forecastBars" -> {
                val adjusted = n.optJSONObject("adjustments")?.has("rowGap") == true
                val baseGap = n.optDouble("rowGap", 27.0).toFloat()
                val desired = if (adjusted) baseGap else (baseGap * lines * gap).coerceAtLeast(22f)
                val first = n.optDouble("firstBaseline", (20f * card.fontScale).coerceAtLeast(18f).toDouble()).toFloat()
                WeatherVisuals.forecastBars(c, card.weatherForecast, firstBaseline = first,
                    rowGap = minOf(desired, (h - first - 5f) / 2).coerceAtLeast(1f), leftInset = 0f,
                    barColor = color(n.optString("color", "blue"), card), width = w, fontScale = card.fontScale,
                    textSize = n.optDouble("textSize", 20.0).toFloat(),
                    minTextSize = n.optDouble("minTextSize", 18.0).toFloat(), maxTextSize = n.optDouble("maxTextSize", 240.0).toFloat(),
                    barHeight = n.optDouble("barHeight", 9.0).toFloat(), labelFraction = n.optDouble("labelFraction", .39).toFloat())
            }
            "builtin" -> {
                val image = CardTypography.atOutputScale(minOf(w / Render.W, h / Render.H)) {
                    Render.renderNative(card.copy(kind = n.getString("kind")))
                }
                try { c.drawBitmap(image, null, RectF(0f, 0f, w, h), null) } finally { image.recycle() }
            }
            "block" -> {
                val block = Render.CustomBlock(type = n.getString("blockType"), text = bind(n.optString("text"), values),
                    size = n.optDouble("textSize", 24.0).toFloat(), height = h.toInt().coerceIn(80, 360),
                    centered = n.optBoolean("centered"))
                val original = CustomBlocks.block(card, block, color(n.optString("color", "red"), card))
                val outputScale = minOf(w / original.width, h / original.height)
                val image = if (outputScale >= 1f) original else try {
                    CardTypography.atOutputScale(outputScale) {
                        CustomBlocks.block(card, block, color(n.optString("color", "red"), card), original.height)
                    }
                } finally { original.recycle() }
                try {
                    val scale = minOf(w / image.width, h / image.height)
                    c.drawBitmap(image, null, RectF(0f, 0f, image.width * scale, image.height * scale), null)
                } finally { image.recycle() }
            }
        }
    }
    private fun lines(value: String, paint: Paint, width: Float, wrap: Boolean): List<String> = value.lines().flatMap { paragraph ->
        if (!wrap) listOf(paragraph) else {
            val out = mutableListOf<String>()
            var line = ""
            for (ch in paragraph) {
                if (paint.measureText(line + ch) > width && line.isNotEmpty()) { out += line; line = "" }
                line += ch
            }
            out + line
        }
    }
    // Existing callers and regression tests exercise the ordinary text path.
    private fun text(c: Canvas, value: String, n: JSONObject, width: Float, height: Float, card: Render.Card, inset: Float) =
        drawTextNode(c, value, n, width, height, card, inset, false)

    private fun drawTextNode(c: Canvas, value: String, n: JSONObject, width: Float, height: Float,
                             card: Render.Card, inset: Float, verse: Boolean) {
        if (n.has("baseline") || n.has("overflow") || n.has("verticalAlign") || n.has("minTextSize") || n.has("maxTextSize") || n.has("fontFamily") || n.has("lineGap")) {
            LayoutCapabilities.text(c, value, n, width, height, card, color(n.optString("color", "black"), card), verse)
            return
        }
        val p = Paint().apply {
            color = color(n.optString("color", "black"), card)
            textSize = CardTypography.size(n.optDouble("textSize", 24.0).toFloat() * card.fontScale.coerceIn(.8f, 1.5f))
            typeface = Typeface.create(Typeface.SANS_SERIF, if (n.optBoolean("bold")) Typeface.BOLD else Typeface.NORMAL)
            isAntiAlias = false
        }
        val wrap = n.optBoolean("wrap", true)
        val spacing = n.optDouble("lineHeight", 1.4).toFloat() * card.lineSpacing.coerceIn(.8f, 1.6f)
        fun fits(rows: List<String>) = rows.maxOfOrNull { p.measureText(it) }.let { (it ?: 0f) <= width } &&
            (-p.fontMetrics.top + p.fontMetrics.bottom + (rows.size - 1).coerceAtLeast(0) * maxOf(p.textSize * spacing, p.fontMetrics.bottom - p.fontMetrics.top)) <= height
        fun measureRows() = if (verse && wrap) value.lines().flatMap { PoemLines.wrap(it, width) { text -> p.measureText(text) } }
            else lines(value, p, width, wrap)
        var rows = measureRows()
        while (n.optBoolean("shrink", true) && p.textSize > CardTypography.minimum && !fits(rows)) {
            p.textSize = (p.textSize - 1).coerceAtLeast(CardTypography.minimum); rows = measureRows()
        }
        val step = maxOf(p.textSize * spacing, p.fontMetrics.bottom - p.fontMetrics.top)
        val count = (kotlin.math.floor((height + p.fontMetrics.top - p.fontMetrics.bottom) / step).toInt() + 1).coerceAtLeast(0)
        val spare = height + p.fontMetrics.top - p.fontMetrics.bottom - (minOf(count, rows.size) - 1).coerceAtLeast(0) * step
        val baseline = -p.fontMetrics.top + (spare.coerceAtLeast(0f) * .25f + inset).coerceIn(0f, spare.coerceAtLeast(0f))
        rows.take(count).forEachIndexed { i, original ->
            var line = original
            if (p.measureText(line) > width || (i == count - 1 && rows.size > count)) {
                while (line.isNotEmpty() && p.measureText(line + "…") > width) line = line.dropLast(1)
                line += "…"
            }
            val x = when (n.optString("align", "left")) { "center" -> (width - p.measureText(line)) / 2; "right" -> width - p.measureText(line); else -> 0f }
            c.drawText(line, x, baseline + i * step, p)
        }
    }
}
