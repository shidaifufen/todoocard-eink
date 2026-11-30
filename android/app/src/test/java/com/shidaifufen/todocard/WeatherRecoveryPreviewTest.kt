package com.shidaifufen.todocard

import android.graphics.*
import java.io.File
import org.json.JSONObject
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class WeatherRecoveryPreviewTest {
    @Test fun renderCloudCorrection() {
        val out = File("build/reports/card-previews").apply { mkdirs() }
        val pack = LayoutPack.parse(RuntimeEnvironment.getApplication().assets.open("layouts/default.json").bufferedReader().use { it.readText() })
        for (scale in listOf(1f, 1.3f, 1.5f)) {
            val card = Render.Card(kind = "weather2", weatherCity = "合肥", weatherTemp = "11", weatherText = "晴",
                weatherLow = "6", weatherHigh = "24", weatherAqi = "66", weatherCode = 0,
                weatherForecast = listOf("12-01 晴 9~23°", "12-02 阴 9~19°", "12-03 阴 9~18°"),
                weatherHumidity = "83", weatherFeels = "--", weatherSunrise = "06:51", weatherSunset = "17:08",
                weatherUpdated = "11-30 20:35", weatherSource = "腾讯天气", fontScale = scale)
            val image = LayoutRender.render(card, pack.templates.getValue("weather2"))
            File(out, "weather-recovery-${(scale * 100).toInt()}.png").outputStream().use { image.compress(Bitmap.CompressFormat.PNG, 100, it) }
            image.recycle()
        }
    }
}
