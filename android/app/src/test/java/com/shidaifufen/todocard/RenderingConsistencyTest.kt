package com.shidaifufen.todocard

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.Base64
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
class RenderingConsistencyTest {
    @Test fun onlineFixedPresetsUseTheSameBrightnessConventionAsTheEditor() {
        for(preset in PhotoEdit.Preset.entries) {
            val input=preset.defaults
            val output=NativeMusicCard.onlineTone(input)
            assertEquals(input.brightness?:1f, output.brightness!!, 0f)
            assertEquals(input.copy(brightness=output.brightness), output)
        }
    }
    @Test fun albumBingAndGeneratedImagesPreviewAndSendAgreeForFixedAndAdaptiveTone() {
        val art=Bitmap.createBitmap(96,144,Bitmap.Config.ARGB_8888)
        for(y in 0 until 144)for(x in 0 until 96)art.setPixel(x,y,
            Color.rgb((x*2+y)%256,(y+x)%256,(240-y+x)%256))
        val path=File(RuntimeEnvironment.getApplication().cacheDir,"consistency-photo.png")
        path.outputStream().use{art.compress(Bitmap.CompressFormat.PNG,100,it)}
        for(preset in listOf(PhotoEdit.Preset.ADAPTIVE,PhotoEdit.Preset.VIVID,PhotoEdit.Preset.BLACK_WHITE)) {
            for(fields in listOf(PhotoCard.Fields(date=false,time=false,camera=false,params=false,weather=false,location=false),
                PhotoCard.Fields(date=true,time=true,camera=false,params=false,weather=false,location=false))) {
                val raw=PhotoCard.render(path.path,fields,preset.defaults)
                val preview=PhotoCard.render(path.path,fields,preset.defaults,sixColors=true)
                assertArrayEquals("photo/Bing/AI preview vs final pixels: $preset/$fields",Payload.quantize(raw),Payload.quantize(preview))
                raw.recycle();preview.recycle()
            }
        }
        art.recycle()
    }
    @Test fun onlineCoverPosterIllustrationAndTextBoundariesPreserveTheirOwnGraphics() {
        // All WebView image cards pass the artwork rectangle to the same decoder.
        // Test each distinct rectangle, including poster masks, lyrics and full-screen illustrations.
        for(area in listOf(intArrayOf(0,0,528,528),intArrayOf(0,0,276,276),
                intArrayOf(0,0,528,686),intArrayOf(0,0,528,792),intArrayOf())) {
            val src=Bitmap.createBitmap(528,792,Bitmap.Config.ARGB_8888).apply{eraseColor(Color.RED)}
            val canvas=Canvas(src)
            if(area.isNotEmpty())canvas.drawRect(area[0].toFloat(),area[1].toFloat(),(area[0]+area[2]).toFloat(),(area[1]+area[3]).toFloat(),
                Paint().apply{color=Color.rgb(111,85,93)})
            canvas.drawRect(400f,750f,450f,770f,Paint().apply{color=Color.YELLOW})
            val data=java.io.ByteArrayOutputStream().also{src.compress(Bitmap.CompressFormat.PNG,100,it)}.toByteArray()
            val raw=area.joinToString(",")+"|"+Base64.encodeToString(data,Base64.NO_WRAP)
            val first=OnlineCard.decode(raw)
            val again=PhotoEdit.panelPreview(first)
            assertTrue("a final six-color online image must be idempotent",first.sameAs(again))
            if(area.isEmpty() || area[1]+area[3] < 750) {
                assertEquals(Color.YELLOW,first.getPixel(420,760))
                assertEquals(Color.RED,first.getPixel(10,730))
            }
            src.recycle();first.recycle();again.recycle()
        }
    }
}
