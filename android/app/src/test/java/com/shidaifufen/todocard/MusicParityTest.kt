package com.shidaifufen.todocard

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import org.json.JSONArray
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
class MusicParityTest {
    private fun pixel(kind: String, x: Int, y: Int): Int {
        val rgb = when (kind) {
            "dark-warm" -> if(x<90) intArrayOf(35,35,35) else intArrayOf(105,55,30)
            "gray" -> intArrayOf(50+x,50+x,50+x)
            "white" -> intArrayOf(255,255,255)
            "green" -> intArrayOf(20,160,40)
            "matte" -> if(x<12 || x>=116 || y<12 || y>=116) intArrayOf(0,0,0) else intArrayOf(180,45,30)
            "one-dark-edge" -> if(x<16) intArrayOf(0,0,0) else intArrayOf(30,75,190)
            else -> if(x<2) intArrayOf(190,40,20) else intArrayOf(60,60,60)
        }
        return Color.rgb(rgb[0],rgb[1],rgb[2])
    }
    private fun save(name: String, image: Bitmap) {
        val dir=File("build/reports/card-previews").apply{mkdirs()}
        File(dir,"$name.png").outputStream().use{image.compress(Bitmap.CompressFormat.PNG,100,it)}
    }
    @Test fun nativeThemeAndMatteCropMatchEditorFixtures() {
        val fixtures=JSONArray(javaClass.classLoader!!.getResource("music-cover-policy.json")!!.readText())
        repeat(fixtures.length()) { i ->
            val row=fixtures.getJSONObject(i);val kind=row.getString("kind")
            val art=Bitmap.createBitmap(128,128,Bitmap.Config.ARGB_8888)
            for(y in 0 until 128)for(x in 0 until 128)art.setPixel(x,y,pixel(kind,x,y))
            val result=MusicCover.analyze(art);val expected=row.getJSONObject("expected")
            assertEquals(kind,expected.getString("color"),result.hex)
            val crop=expected.getJSONArray("crop")
            for((index,value)in listOf(result.crop.left,result.crop.top,result.crop.width(),result.crop.height()).withIndex())
                assertEquals("$kind crop $index",crop.getDouble(index).toFloat(),value,.001f)
            // analyze() must not recycle an input which already is 128px.
            assertFalse(art.isRecycled);art.recycle()
        }
    }
    @Test fun automaticBackgroundKeepsColorMarkerAndArtworkPayloadPalette() {
        val art=Bitmap.createBitmap(128,128,Bitmap.Config.ARGB_8888)
        for(y in 0 until 128)for(x in 0 until 128)art.setPixel(x,y,pixel("dark-warm",x,y))
        val theme=NativeMusicCard.dominant(art)
        assertEquals("dark warm art must not collapse to black",Color.RED,theme.first)
        val image=NativeMusicCard.render(art,"离开以后","张学友",PhotoEdit.Params(),theme.first)
        assertEquals(Color.RED,image.getPixel(10,700))
        assertEquals(Color.YELLOW,image.getPixel(40,554))
        val codes=Payload.quantize(image)
        fun code(x:Int,y:Int):Int {val i=y*528+x;val b=codes[i/2].toInt()and 255;return if(i%2==0)b ushr 4 else b and 15}
        assertEquals("sent red remains red code",3,code(10,700))
        assertEquals("sent accent remains yellow code",2,code(40,554))
        // Credits follow the actual provider, including Apple fallback.
        val apple=NativeMusicCard.render(art,"离开以后","张学友",PhotoEdit.Params(),theme.first,"Apple Music")
        assertTrue((754..790).any{y->(28..499).any{x->image.getPixel(x,y)!=apple.getPixel(x,y)}})
        image.recycle();apple.recycle();art.recycle()
    }
    @Test fun exportRealCoverWhenLocalSampleIsAvailable() {
        val file=File("../../../../music-parity/cover.jpg")
        if(!file.isFile)return
        val art=BitmapFactory.decodeFile(file.absolutePath)
        val theme=NativeMusicCard.dominant(art)
        println("Real cover theme: ${theme.second}")
        val tone=PhotoEdit.resolveAdaptive(art,PhotoEdit.Params(adaptive=true),264)
        val image=NativeMusicCard.render(art,"离开以后","张学友",tone,theme.first)
        save("music-background-parity",image)
        art.recycle();image.recycle()
    }
}
