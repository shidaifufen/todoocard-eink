package com.shidaifufen.todocard

import android.graphics.Bitmap
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.math.roundToInt

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34])
class AdaptiveToneTest {
    @Test fun sameHistogramPolicyAsBrowserAndMiniProgram() {
        val cases=JSONArray(javaClass.getResource("/adaptive-tone-policy.json")!!.readText())
        for(i in 0 until cases.length()) {
            val row=cases.getJSONObject(i);val kind=row.getString("kind")
            val width=row.getInt("width");val height=row.getInt("height")
            val pixels=IntArray(width*height){n->
                val x=n%width;val y=n/width
                val rgb=when(kind){
                    "dark"->intArrayOf(15+x,12+y,9+(x+y)%20)
                    "bright"->intArrayOf(220+x,218+y,216+(x+y)%32)
                    "gray"->intArrayOf(x*8,x*8,x*8)
                    "graphic"->if(x<28&&y<20)intArrayOf(250,250,250) else intArrayOf(12,12,12)
                    else->intArrayOf(x*8,y*10,(x+y)%32*8)
                }
                (if(kind=="transparent")0 else 255 shl 24) or (rgb[0] shl 16) or (rgb[1] shl 8) or rgb[2]
            }
            val p=AdaptiveTone.analyze(pixels,width,height);val expected=row.getJSONObject("expected")
            assertEquals(kind,expected.getInt("brightness"),((p.brightness?:1f)*100).roundToInt())
            assertEquals(kind,expected.getInt("contrast"),(p.contrast*100).roundToInt())
            assertEquals(kind,expected.getInt("saturation"),(p.saturation*100).roundToInt())
            assertEquals(kind,expected.getInt("shadows"),(p.shadows*100).roundToInt())
            assertEquals(kind,expected.getInt("snap"),p.snapThreshold)
        }
    }
    @Test fun automaticPreferencePersistsAndResolvesBeforeRendering() {
        val original=PhotoEdit.Params(adaptive=true,zoom=1.3f,dx=.2f)
        assertEquals(original,PlanStore.decodePhotoEdit(PlanStore.encodePhotoEdit(original)))
        val bitmap=Bitmap.createBitmap(64,64,Bitmap.Config.ARGB_8888)
        bitmap.eraseColor(android.graphics.Color.rgb(25,30,35))
        val resolved=PhotoEdit.resolveAdaptive(bitmap,original)
        assertFalse(resolved.adaptive);assertEquals(original.zoom,resolved.zoom);assertEquals(original.dx,resolved.dx)
        val actual=PhotoEdit.renderBitmap(bitmap,original);val manual=PhotoEdit.renderBitmap(bitmap,resolved)
        assertTrue(actual.sameAs(manual))
        actual.recycle();manual.recycle();bitmap.recycle()
    }
}
