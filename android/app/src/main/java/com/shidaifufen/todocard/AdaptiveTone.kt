package com.shidaifufen.todocard

import android.graphics.Bitmap
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** Same bounded histogram policy as the web/mini-program, independent of BLE. */
internal object AdaptiveTone {
    fun analyze(bitmap: Bitmap): PhotoEdit.Params {
        val pixels=IntArray(bitmap.width*bitmap.height)
        bitmap.getPixels(pixels,0,bitmap.width,0,0,bitmap.width,bitmap.height)
        return analyze(pixels,bitmap.width,bitmap.height)
    }
    internal fun analyze(pixels: IntArray,width: Int,height: Int): PhotoEdit.Params {
        val hist=IntArray(256);val bins=IntArray(512)
        val stride=maxOf(1,ceil(sqrt(width.toDouble()*height/16384)).toInt())
        var count=0;var chroma=0.0;var colorful=0;var white=0;var black=0
        for(y in 0 until height step stride)for(x in 0 until width step stride){
            val c=pixels[y*width+x];if((c ushr 24)<128)continue
            val r=c shr 16 and 255;val g=c shr 8 and 255;val b=c and 255
            val high=maxOf(r,g,b);val low=minOf(r,g,b);val spread=high-low
            hist[(.299*r+.587*g+.114*b).roundToInt()]++
            bins[(r shr 5)*64+(g shr 5)*8+(b shr 5)]++
            count++;chroma+=spread;if(spread>35)colorful++;if(low>=236)white++;if(high<=24)black++
        }
        if(count==0)return PhotoEdit.Params(brightness=1f)
        fun percentile(ratio: Double): Int {var n=0;for(i in hist.indices){n+=hist[i];if(n>=maxOf(1.0,count*ratio))return i};return 255}
        val p05=percentile(.05);val median=percentile(.5);val p95=percentile(.95)
        val graphic=bins.sortedDescending().take(6).sum().toDouble()/count>.83&&(white+black).toDouble()/count>.45
        val grayscale=colorful.toDouble()/count<.025&&chroma/count<12
        val span=p95-p05
        val contrast=if(graphic)108 else if(span<15)102 else (220.0/maxOf(span,1)*100).coerceIn(104.0,126.0).roundToInt()
        var brightness=if(graphic)101 else (100+(132-median)*.095).coerceIn(98.0,113.0).roundToInt()
        val gain=contrast/100.0
        if(p95>220)brightness=minOf(brightness,floor(100+(252-(p95*gain+128*(1-gain)))/2.55).toInt())
        brightness=brightness.coerceIn(98,113)
        val shadows=if(graphic||median>170||span<15)0 else ((120-median)*.65+(if(p05<30)8 else 0)).coerceIn(0.0,52.0).roundToInt()
        val saturation=if(grayscale)100 else (110+(70-chroma/count)*.28).coerceIn(106.0,132.0).roundToInt()
        return PhotoEdit.Params(brightness=brightness/100f,contrast=contrast/100f,saturation=saturation/100f,
            shadows=shadows/100f,snapThreshold=if(graphic)65 else if(grayscale)24 else if(span<45)16 else 28)
    }
}
