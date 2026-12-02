package com.shidaifufen.todocard

import android.graphics.Bitmap
import android.graphics.Paint
import android.graphics.Typeface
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
class PoemOverflowTest {
    private val poem = Render.Card(kind = "poem", poemTitle = "浣溪沙·江村道中",
        poemBy = "宋代 · 范成大", poemLines = listOf(
            "十里西畴熟稻香，槿花篱落", "竹丝长，垂垂山果挂青黄。",
            "浓雾知秋晨气润，薄云遮日", "午阴凉，不须飞盖护戎装。"))
    private val phrase = "金黄稻香，槿花篱落，山果青黄，薄云遮日。"

    private fun save(name: String, image: Bitmap) {
        val folder = File("build/reports/card-previews").apply { mkdirs() }
        File(folder, "$name.png").outputStream().use {
            image.compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test fun translationContinuesPastFiveLinesIntoAvailableSpace() {
        // Over five lines at 18px. Both cards have exactly the same poem and note prefix.
        val prefix = phrase.repeat(7)
        val short = Render.renderNative(poem.copy(poemNote = prefix))
        val complete = Render.renderNative(poem.copy(poemNote = prefix + "秋日的清凉令人舒畅，也无需车盖遮阳。"))
        assertFalse("the sixth and later lines must not be discarded", short.sameAs(complete))
        assertTrue("new text uses the previously empty lower region", (570..710).any { y ->
            (32 until 496).any { x -> short.getPixel(x, y) != complete.getPixel(x, y) }
        })
        save("poem-translation-complete", complete)
        short.recycle(); complete.recycle()
    }

    @Test fun longTranslationNeverCollidesWithFooterAtUserFontSizes() {
        for (scale in listOf(.8f, 1f, 1.5f)) for (spacing in listOf(.8f, 1.6f)) {
            val base = poem.copy(fontScale = scale, lineSpacing = spacing, poemNote = "赏析")
            val short = Render.renderNative(base)
            val long = Render.renderNative(base.copy(poemNote = phrase.repeat(35)))
            val footer = Paint().apply { textSize = 20f * scale; typeface = Typeface.SANS_SERIF }
            val protectedTop = (Render.H - 40f + footer.ascent() - 16f).toInt() + 1
            for (y in protectedTop until Render.H) for (x in 0 until Render.W) {
                assertEquals("note must stay above footer: scale=$scale spacing=$spacing ($x,$y)",
                    short.getPixel(x, y), long.getPixel(x, y))
            }
            if (scale == 1.5f && spacing == 1.6f) save("poem-translation-large", long)
            short.recycle(); long.recycle()
        }
    }
}
