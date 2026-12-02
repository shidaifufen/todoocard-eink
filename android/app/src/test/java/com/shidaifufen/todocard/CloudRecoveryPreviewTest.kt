package com.shidaifufen.todocard

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CloudRecoveryPreviewTest {
    private fun pack(path:String)=LayoutPack.parse(File("../../$path").readText())
    private val card=Render.Card(kind="poem",poemTitle="雪梅·其二",poemBy="宋代 · 卢梅坡",
        poemLines=listOf("有梅无雪不精神，有雪无诗俗了人。","日暮诗成天又雪，与梅并作十分春。"),
        poemNote="只有梅花而没有雪花，似乎缺少精神气质；如果下雪了却没有诗文相合，也会非常的俗气。当在冬天傍晚日落时写好了诗，刚好天空又下起雪。再看梅花和雪花相映衬，便有了一年中最美、生气盎然的景象。",
        weatherCity="合肥",weatherTemp="13",weatherText="多云",weatherLow="9",weatherHigh="16",weatherHumidity="96",
        weatherCode=2,weatherFeels="12",weatherAqi="172",weatherUpdated="12-02 17:20",weatherSource="腾讯天气",
        weatherHours=(0..5).map{Render.WeatherHour("${17+it}:00",15f-it*.6f,2)},
        weatherForecast=listOf("12-03 晴 10~18°","12-04 小雨 10~21°","12-05 小雨 10~26°"))
    private fun save(name:String,image:Bitmap) {
        val dir=File("build/reports/card-previews").apply{mkdirs()}
        File(dir,"$name.png").outputStream().use{image.compress(Bitmap.CompressFormat.PNG,100,it)};image.recycle()
    }
    @Test fun restoreOnlyTheTwoRequestedCardsAndKeepTheWeatherNative() {
        val recovery=pack("layouts/restore-poem-weather.json")
        assertEquals(setOf("poem","weather"),recovery.templates.keys)
        val original=PaletteSnap.finishCard(Render.renderNative(card.copy(kind="weather")),card.textSnap)
        val restored=LayoutRender.render(card.copy(kind="weather"),recovery.templates.getValue("weather"))
        assertTrue("restore must exactly match the installed native weather style",original.sameAs(restored));original.recycle()
        save("recovered-weather",restored)
        save("recovered-poem",LayoutRender.render(card,recovery.templates.getValue("poem")))
        save("poem-diary-readable",LayoutRender.render(card,pack("layouts/scenes/online-verse-almanac.json").templates.getValue("poem")))
        save("weather-field-readable",LayoutRender.render(card.copy(kind="weather"),pack("layouts/scenes/online-weather-field.json").templates.getValue("weather")))
    }
    private class TextCanvas(bitmap:Bitmap):Canvas(bitmap) {
        val sizes=mutableListOf<Float>();val rows=mutableListOf<String>()
        override fun drawText(text:String,x:Float,y:Float,paint:Paint) {sizes+=paint.textSize;rows+=text;super.drawText(text,x,y,paint)}
    }
    @Test fun longCommentaryHonorsMinimumAtAllUserFontScales() {
        for(path in listOf("layouts/scenes/online-verse-almanac.json","layouts/scenes/online-poem-classic.json")) {
            val template=pack(path).templates.getValue("poem")
            for(scale in listOf(.8f,1f,1.5f))for(spacing in listOf(.8f,1.6f)) {
                val state=card.copy(fontScale=scale,lineSpacing=spacing)
                val n=template.nodes.map{LayoutCapabilities.resolve(JSONObject(it.json),state)}.first{it.optString("text")=="{{poemNote}}"}
                val image=Bitmap.createBitmap(528,792,Bitmap.Config.ARGB_8888);val canvas=TextCanvas(image)
                LayoutCapabilities.text(canvas,card.poemNote.repeat(6),n,n.getDouble("width").toFloat(),n.getDouble("height").toFloat(),state,Color.BLACK)
                assertTrue("some commentary remains visible",canvas.sizes.isNotEmpty())
                assertTrue("minimum survives font-scale and overflow",canvas.sizes.all{it>=18f})
                assertTrue("overflow is explicit",canvas.rows.last().endsWith("…"));image.recycle()
            }
        }
    }
    @Test fun weatherHeroTemperatureRemainsVisibleAtEveryUserFontScale() {
        val template=pack("layouts/scenes/online-weather-field.json").templates.getValue("weather")
        for(scale in listOf(.8f,1f,1.5f)) {
            val image=LayoutRender.render(card.copy(kind="weather",fontScale=scale),template)
            assertTrue("temperature must not disappear at $scale",(123..238).any {y->(31..360).any{x->image.getPixel(x,y)==Color.BLUE}})
            image.recycle()
        }
    }

}
