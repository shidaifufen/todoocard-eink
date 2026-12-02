package com.shidaifufen.todocard

import android.graphics.*
import androidx.exifinterface.media.ExifInterface
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CardTypographyTest {
    private class TextCanvas : Canvas(Bitmap.createBitmap(528, 792, Bitmap.Config.ARGB_8888)) {
        val sizes = mutableListOf<Pair<String, Float>>()
        override fun drawText(text: String, x: Float, y: Float, paint: Paint) {
            if (text.isNotBlank()) {
                val values = FloatArray(9)
                matrix.getValues(values)
                sizes += text to paint.textSize * minOf(kotlin.math.abs(values[0]), kotlin.math.abs(values[4]))
            }
        }
        fun readable(label: String) {
            assertTrue("$label must draw text", sizes.isNotEmpty())
            sizes.forEach { (text, size) -> assertTrue("$label: '$text' was $size px", size >= 17.999f) }
        }
    }

    @Test fun everyNativeCardHonoursTheFloorAfterUserScalingAndFitting() {
        for (kind in listOf("summary", "quote", "todo", "progress", "calendar", "weather", "weather2", "countdown", "poem", "custom")) {
            for (scale in listOf(.8f, 1f, 1.5f)) {
                val c = TextCanvas()
                Render.drawNative(c, Render.Card(kind = kind, fontScale = scale,
                    quote = "这是一段较长的文字用于验证自动缩小字号不会越过下限。".repeat(15),
                    poemTitle = "很长的诗词标题".repeat(5), poemLines = List(12) { "长诗正文与注解应保持可读" },
                    poemNote = "赏析长文。".repeat(80), todos = listOf("待办内容"),
                    countdowns = listOf("纪念日" to "2027-01-01"), weatherTemp = "12", weatherCode = 0))
                c.readable("$kind/$scale")
            }
        }
    }

    @Test fun embeddedNativeCardsCompensateForTheActualOutputScale() {
        for (kind in listOf("summary", "quote", "poem", "weather", "weather2")) {
            val c = TextCanvas()
            c.scale(.5f, .5f)
            CardTypography.atOutputScale(.5f) {
                Render.drawNative(c, Render.Card(kind = kind, fontScale = .8f, weatherCode = 0))
            }
            c.readable("embedded $kind")
        }
        assertEquals(18f, CardTypography.minimum)
        runCatching { CardTypography.atOutputScale(.25f) { error("cancelled render") } }
        assertEquals(18f, CardTypography.minimum)
    }

    @Test fun legacyAndV2JsonDoNotShrinkToTenPixelsOrBelowAnExplicitMinimum() {
        val method = LayoutRender.javaClass.getDeclaredMethod("text", Canvas::class.java, String::class.java,
            JSONObject::class.java, Float::class.javaPrimitiveType, Float::class.javaPrimitiveType,
            Render.Card::class.java, Float::class.javaPrimitiveType).apply { isAccessible = true }
        for (extra in listOf("", ",\"minTextSize\":10,\"maxTextSize\":12,\"overflow\":\"shrink\"",
            ",\"minTextSize\":24,\"overflow\":\"shrink\"")) {
            val c = TextCanvas()
            val n = JSONObject("{\"textSize\":20$extra}")
            method.invoke(LayoutRender, c, "长内容".repeat(100), n, 120f, 72f, Render.Card(fontScale = .8f), 0f)
            c.readable("JSON $extra")
            if (n.optInt("minTextSize") == 24) assertTrue(c.sizes.all { it.second >= 24f })
        }
    }

    @Test fun forecastComponentCannotOverrideTheReadableFloor() {
        val c = TextCanvas()
        WeatherVisuals.forecastBars(c, listOf("明天 晴 10~15°", "后天 多云 9~16°"), 24f,
            textSize = 12f, fontScale = .8f, minTextSize = 10f, maxTextSize = 12f)
        c.readable("forecast")
    }

    @Test fun everyPublishedJsonTextNodeRetainsItsMinimum() {
        val method = LayoutRender.javaClass.getDeclaredMethod("text", Canvas::class.java, String::class.java,
            JSONObject::class.java, Float::class.javaPrimitiveType, Float::class.javaPrimitiveType,
            Render.Card::class.java, Float::class.javaPrimitiveType).apply { isAccessible = true }
        var checked = 0
        File("../../layouts").walkTopDown().filter { it.extension == "json" }.forEach { file ->
            val templates = runCatching { JSONObject(file.readText()).optJSONObject("templates") }.getOrNull()
                ?: return@forEach
            templates.keys().forEach { kind ->
                val nodes = templates.getJSONObject(kind).optJSONArray("nodes") ?: return@forEach
                for (index in 0 until nodes.length()) {
                    val original = nodes.getJSONObject(index)
                    if (original.optString("type") !in listOf("text", "list")) continue
                    for (scale in listOf(.8f, 1f, 1.5f)) {
                        val state = Render.Card(kind = kind, fontScale = scale)
                        val node = LayoutCapabilities.resolve(JSONObject(original.toString()), state)
                        val c = TextCanvas()
                        val value = if (node.optString("type") == "list") "示例内容\n第二行内容" else
                            node.optString("text").replace(Regex("\\{\\{[^}]+}}"), "示例").ifBlank { "示例" }
                        method.invoke(LayoutRender, c, value, node, node.getDouble("width").toFloat(),
                            node.getDouble("height").toFloat(), state, 0f)
                        c.readable("${file.name}/$kind/$index/$scale")
                        assertTrue(c.sizes.all { it.second >= maxOf(18f, node.optDouble("minTextSize", 18.0).toFloat()) })
                    }
                    checked++
                }
            }
        }
        assertTrue("audit must include the full published catalogue", checked >= 500)
    }

    @Test fun photoMetadataUsesTheSameFlooredSizesForHeightAndDrawing() {
        val file = File(RuntimeEnvironment.getApplication().cacheDir, "floor-metadata.jpg")
        val image = Bitmap.createBitmap(10, 10, Bitmap.Config.ARGB_8888)
        file.outputStream().use { image.compress(Bitmap.CompressFormat.JPEG, 90, it) }; image.recycle()
        ExifInterface(file).apply {
            setAttribute(ExifInterface.TAG_DATETIME_ORIGINAL, "2026:12:02 16:14:00")
            setAttribute(ExifInterface.TAG_MODEL, "Test Camera")
            setAttribute(ExifInterface.TAG_F_NUMBER, "2.8")
            saveAttributes()
        }
        PhotoCard.saveLocationNote(file.path, "广州")
        var previous = 0
        for (scale in listOf(.8f, 1f, 1.5f)) {
            val fields = PhotoCard.Fields(textScale = scale, resolveOnline = false)
            val height = PhotoCard.bandHeight(file.path, fields)
            assertTrue(height >= previous); previous = height
            val c = TextCanvas()
            PhotoCard.drawBand(c, file.path, fields, height)
            c.readable("photo/$scale")
        }
    }

    @Test fun backgroundMusicTitleDoesNotOvershootTheFloorByTwoPixels() {
        val c = TextCanvas()
        NativeMusicCard.drawCaption(c, "特别长的歌曲标题".repeat(20), "歌手", Color.BLUE, "网易云音乐")
        c.readable("background music")
        assertTrue(c.sizes.any { it.second == 18f })
    }

    @Test fun customTextBelowTheFloorMatchesEighteenPixelOutput() {
        val card = Render.Card(fontScale = .8f)
        val a = CustomBlocks.block(card, Render.CustomBlock(text = "H", size = 14f), Color.RED)
        val b = CustomBlocks.block(card, Render.CustomBlock(text = "H", size = 22.5f), Color.RED)
        assertEquals(a.width, b.width); assertEquals(a.height, b.height)
        val first = IntArray(a.width * a.height); val second = IntArray(b.width * b.height)
        a.getPixels(first, 0, a.width, 0, 0, a.width, a.height)
        b.getPixels(second, 0, b.width, 0, 0, b.width, b.height)
        assertArrayEquals(first, second)
        a.recycle(); b.recycle()
    }

    @Test fun scalingACompositionDoesNotTurnItsTextIntoTinyRasterGlyphs() {
        val bitmap = Render.renderNative(Render.Card(kind = "custom", fontScale = .8f,
            customBlocks = List(20) { Render.CustomBlock(text = "H", size = 14f) }))
        // The twenty-block page shrinks to fit. Inspect final output pixels, not source Paint sizes.
        val occupied = (111 until 733).filter { y ->
            (120 until 390).any { x -> bitmap.getPixel(x, y) == Color.BLACK }
        }
        val runs = mutableListOf<Int>()
        var start = -1; var last = -2
        for (y in occupied) {
            if (y != last + 1) { if (start >= 0) runs += last - start + 1; start = y }
            last = y
        }
        if (start >= 0) runs += last - start + 1
        assertEquals("all twenty single-line blocks stay visible", 20, runs.size)
        assertTrue("18 px sans H occupies at least 12 output rows", runs.all { it >= 12 })
        bitmap.recycle()
    }
}
