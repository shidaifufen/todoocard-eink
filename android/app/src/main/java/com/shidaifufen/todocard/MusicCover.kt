package com.shidaifufen.todocard

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF

/** Same sampling, matte detection and chroma voting as web/online/tone.js analyzeCover. */
internal object MusicCover {
    private val palette = intArrayOf(Color.BLACK, Color.WHITE, Color.YELLOW, Color.RED, Color.BLUE, Color.GREEN)
    private val names = arrayOf("#000", "#fff", "#ff0", "#f00", "#00f", "#0f0")
    data class Analysis(val color: Int, val hex: String, val crop: RectF)

    fun analyze(source: Bitmap): Analysis {
        val size = 128
        val sample = Bitmap.createScaledBitmap(source, size, size, true)
        val pixels = IntArray(size * size)
        try { sample.getPixels(pixels, 0, size, 0, 0, size, size) }
        finally { if (sample !== source) sample.recycle() }
        fun depth(index: (Int, Int) -> Int): Int {
            var depth = 0
            while (depth < (size * .16).toInt()) {
                var dark = 0; var light = 0; var transparent = 0
                for (position in 0 until size) {
                    val p = pixels[index(depth, position)]
                    val r = Color.red(p); val g = Color.green(p); val b = Color.blue(p)
                    if (Color.alpha(p) < 32) transparent++
                    else if (maxOf(r, g, b) <= 22) dark++
                    else if (minOf(r, g, b) >= 241) light++
                }
                if (maxOf(dark, light, transparent) < size * .98) break
                depth++
            }
            return depth
        }
        var left = depth { d, y -> y * size + d }
        var right = depth { d, y -> y * size + size - 1 - d }
        var top = depth { d, x -> d * size + x }
        var bottom = depth { d, x -> (size - 1 - d) * size + x }
        if (minOf(left, right) < 2 || kotlin.math.abs(left - right) > 3) { left = 0; right = 0 }
        if (minOf(top, bottom) < 2 || kotlin.math.abs(top - bottom) > 3) { top = 0; bottom = 0 }
        val counts = IntArray(6)
        for (y in top until size - bottom) for (x in left until size - right) {
            val p = pixels[y * size + x]
            if (Color.alpha(p) < 128) continue
            val r = Color.red(p); val g = Color.green(p); val b = Color.blue(p)
            val high = maxOf(r, g, b); val low = minOf(r, g, b); val chroma = high - low
            if (high < 52 || chroma < 24) {
                counts[if ((r + g + b) / 3.0 >= 128) 1 else 0]++
            } else {
                val gain = 255.0 / chroma
                val rgb = doubleArrayOf((r - low) * gain, (g - low) * gain, (b - low) * gain)
                val winner = palette.indices.minBy { i ->
                    val dr = rgb[0] - Color.red(palette[i]); val dg = rgb[1] - Color.green(palette[i]); val db = rgb[2] - Color.blue(palette[i])
                    dr * dr + dg * dg + db * db
                }
                counts[winner]++
            }
        }
        val color = (2..5).maxBy { counts[it] }
        val area = (size - left - right) * (size - top - bottom)
        val winner = if (counts[color] >= area * .035) color else if (counts[1] > counts[0]) 1 else 0
        return Analysis(palette[winner], names[winner], RectF(
            source.width * left / size.toFloat(), source.height * top / size.toFloat(),
            source.width * (size - right) / size.toFloat(), source.height * (size - bottom) / size.toFloat()))
    }

    fun cropped(source: Bitmap, analysis: Analysis): Bitmap {
        // Keep fractional source coordinates just like Canvas drawImage's source rectangle.
        val crop = analysis.crop
        val out = Bitmap.createBitmap(crop.width().toInt().coerceAtLeast(1), crop.height().toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawColor(Color.WHITE)
        canvas.scale(out.width / crop.width(), out.height / crop.height())
        canvas.translate(-crop.left, -crop.top)
        canvas.drawBitmap(source, 0f, 0f, Paint(Paint.FILTER_BITMAP_FLAG))
        return out
    }
}
