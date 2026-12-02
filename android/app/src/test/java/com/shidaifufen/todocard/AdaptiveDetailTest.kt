package com.shidaifufen.todocard

import android.graphics.Bitmap
import android.graphics.Color
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34])
class AdaptiveDetailTest {
    @Test fun snappingCleansFlatColorButKeepsTransitionsSymmetrical() {
        val image=Bitmap.createBitmap(12,8,Bitmap.Config.ARGB_8888)
        for(y in 0 until 8)for(x in 0 until 12)image.setPixel(x,y,if(x<6)Color.rgb(220,32,28)else Color.rgb(20,45,219))
        PaletteSnap.applySceneTone(image,60,8,protectDetails=true)
        assertEquals(Color.RED,image.getPixel(2,4))
        assertEquals(Color.rgb(220,32,28),image.getPixel(5,4))
        assertEquals(Color.rgb(20,45,219),image.getPixel(6,4))
        assertEquals(image.getPixel(5,1),image.getPixel(5,6))
        image.recycle()
    }
    @Test fun detailProtectionSurvivesSavedHistoryParameters() {
        val p=PhotoEdit.Params(brightness=1f,protectDetails=true,snapThreshold=60)
        assertEquals(p,PlanStore.decodePhotoEdit(PlanStore.encodePhotoEdit(p)))
    }
}
