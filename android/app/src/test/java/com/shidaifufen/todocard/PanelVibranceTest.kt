package com.shidaifufen.todocard

import android.graphics.Bitmap
import android.graphics.Color
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PanelVibranceTest {
    @Test fun pastelChannelExpansionMatchesBrowserWithoutDarkeningGrayOrWhites() {
        val rows=JSONArray(javaClass.classLoader!!.getResource("panel-vibrance.json")!!.readText())
        repeat(rows.length()) { i ->
            val row=rows.getJSONObject(i);val rgb=row.getJSONArray("rgb");val expected=row.getJSONArray("expected")
            val image=Bitmap.createBitmap(528,792,Bitmap.Config.ARGB_8888)
            image.eraseColor(Color.rgb(rgb.getInt(0),rgb.getInt(1),rgb.getInt(2)))
            val output=PhotoEdit.renderBitmap(image,PhotoEdit.Params(brightness=1f,panelVibrance=true))
            val p=output.getPixel(264,396)
            for((c,n)in listOf(Color.red(p),Color.green(p),Color.blue(p)).withIndex())
                assertEquals("fixture $i channel $c",expected.getInt(c).toDouble(),n.toDouble(),1.0)
            output.recycle();image.recycle()
        }
    }
    @Test fun savedToneIncludesThePanelCurveAndAdaptiveStaysConsistent() {
        val tone=PhotoEdit.Params(brightness=1f,panelVibrance=true,protectDetails=true)
        assertEquals(tone,PlanStore.decodePhotoEdit(PlanStore.encodePhotoEdit(tone)))
        val art=Bitmap.createBitmap(64,64,Bitmap.Config.ARGB_8888)
        for(y in 0 until 64)for(x in 0 until 64)art.setPixel(x,y,if(x<32)Color.rgb(208,172,213)else Color.rgb(176,211,223))
        val resolved=PhotoEdit.resolveAdaptive(art,PhotoEdit.Params(adaptive=true))
        assertTrue(resolved.panelVibrance)
        val automatic=PhotoEdit.renderBitmap(art,PhotoEdit.Params(adaptive=true))
        val frozen=PhotoEdit.renderBitmap(art,resolved)
        assertTrue("history re-edit uses the same curve exactly once",automatic.sameAs(frozen))
        automatic.recycle();frozen.recycle();art.recycle()
    }
}
