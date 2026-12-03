package com.shidaifufen.todocard

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PoemLinesTest {
    private val title = "别董大二首"
    private val source = listOf("千里黄云白日曛，北风吹雁雪纷纷。", "莫愁前路无知己，天下谁人不识君。",
        "六翮飘飖私自怜，一离京洛十余年。", "丈夫贫贱应未足，今日相逢无酒钱。")
    private val expected = listOf("千里黄云白日曛，", "北风吹雁雪纷纷。", "莫愁前路无知己，", "天下谁人不识君。", "",
        "六翮飘飖私自怜，", "一离京洛十余年。", "丈夫贫贱应未足，", "今日相逢无酒钱。")

    @Test fun numberedQuatrainsHaveEightVersesAndAnEmptyStanzaBreak() {
        assertEquals(expected, PoemLines.paragraphs(title, source))
        assertEquals(expected, PoemLines.paragraphs(title, listOf(source.joinToString(""))))
        assertEquals(expected, PoemLines.paragraphs(title, expected))
        assertEquals(source.take(2), PoemLines.paragraphs(title, source.take(2)))
    }

    @Test fun apiKeepsStringPunctuationAndExplicitParagraphs() {
        fun parse(content: Any) = ContentData.parsePoem(JSONObject().put("data", JSONObject().put("origin",
            JSONObject().put("title", "词").put("content", content)))).lines
        assertEquals(listOf("第一段。", "第二段！"), parse("第一段。第二段！"))
        assertEquals(listOf("雪落，", "", "风起。"), parse(JSONArray(listOf("雪落，", "", "风起。"))))
        assertEquals(listOf("雪落，", "", "风起。"), PoemLines.paragraphs("词", listOf("雪落，\r\n\r\n风起。")))
    }

    @Test fun wrappingPrefersPhraseBoundariesAndKeepsPunctuationOffTheNextLine() {
        val measure: (String) -> Float = { it.codePointCount(0, it.length).toFloat() }
        assertEquals(listOf("千里黄云白日曛，", "北风吹雁雪纷纷。"), PoemLines.wrap(source[0], 10f, measure))
        val long = "长长长长长长长，"
        val rows = PoemLines.wrap(long, 7f, measure)
        assertEquals(long, rows.joinToString(""))
        assertTrue(rows.all { measure(it) <= 7 && !it.startsWith("，") })
    }

    @Test fun almanacFitsTheCompleteStanzasAndOnlyColoursAnExistingNote() {
        val pack = LayoutPack.parse(File("../../layouts/scenes/online-verse-almanac.json").readText())
        val template = pack.templates.getValue("poem")
        val state = Render.Card(kind="poem", poemTitle=title, poemBy="唐代 · 高适", poemLines=source, poemNote="")
        val text = template.nodes.first { JSONObject(it.json).optString("text") == "{{poemText}}" }
        for (font in listOf(.8f, 1f, 1.5f)) for (spacing in listOf(.8f, 1f, 1.6f)) {
            val card = state.copy(fontScale = font, lineSpacing = spacing)
            val node = LayoutCapabilities.resolve(JSONObject(text.json), card)
            val bitmap = Bitmap.createBitmap(Render.W, Render.H, Bitmap.Config.ARGB_8888)
            try {
                val rows = mutableListOf<String>()
                val canvas = object : Canvas(bitmap) {
                    override fun drawText(text: String, x: Float, y: Float, paint: Paint) {
                        assertTrue(paint.textSize >= 18f)
                        rows += text
                    }
                }
                LayoutCapabilities.text(canvas, expected.joinToString("\n"), node,
                    text.width, text.height, card, Color.BLACK, verse = true)
                assertEquals("font=$font spacing=$spacing", expected, rows)
            } finally { bitmap.recycle() }
        }
        for (note in listOf("", "前一首慰勉友人，后一首写久别重逢。")) {
            val bitmap = LayoutRender.render(state.copy(poemNote = note), template)
            try {
                assertEquals(if (note.isEmpty()) Color.WHITE else Color.YELLOW, bitmap.getPixel(12, 780))
                val report = File("build/reports/card-previews").apply { mkdirs() }
                File(report, if (note.isEmpty()) "poem-two-stanzas.png" else "poem-two-stanzas-note.png")
                    .outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            } finally { bitmap.recycle() }
        }
    }
}
