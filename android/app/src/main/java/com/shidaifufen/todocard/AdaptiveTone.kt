package com.shidaifufen.todocard

import android.graphics.Bitmap
import kotlin.math.*

/** Adaptive v2 shares the same classification and limits with the browser and desktop. */
internal object AdaptiveTone {
    fun analyze(bitmap: Bitmap): PhotoEdit.Params {
        val pixels=IntArray(bitmap.width*bitmap.height)
        bitmap.getPixels(pixels,0,bitmap.width,0,0,bitmap.width,bitmap.height)
        return analyze(pixels,bitmap.width,bitmap.height)
    }
    internal fun analyze(pixels: IntArray,width: Int,height: Int): PhotoEdit.Params {
        val hist=IntArray(256);val bins=IntArray(512);val samples=mutableListOf<DoubleArray>()
        val stride=maxOf(1,ceil(sqrt(width.toDouble()*height/16384)).toInt())
        var chroma=0.0;var colorful=0;var white=0;var black=0;var dark=0;var pastel=0
        for(y in 0 until height step stride)for(x in 0 until width step stride){
            val c=pixels[y*width+x];if((c ushr 24)<128)continue
            val r=(c shr 16 and 255).toDouble();val g=(c shr 8 and 255).toDouble();val b=(c and 255).toDouble()
            val hi=maxOf(r,g,b);val lo=minOf(r,g,b);val spread=hi-lo;val luma=.299*r+.587*g+.114*b
            samples+=doubleArrayOf(r,g,b,luma,spread);hist[luma.roundToInt()]++;bins[(r.toInt() shr 5)*64+(g.toInt() shr 5)*8+(b.toInt() shr 5)]++
            chroma+=spread;if(spread>35)colorful++;if(lo>=236)white++;if(hi<=24)black++;if(luma<55)dark++
            if(luma>165&&spread>=18&&spread<100)pastel++
        }
        val count=samples.size;if(count==0)return PhotoEdit.Params(brightness=1f)
        fun percentile(ratio: Double):Int{var n=0;for(i in hist.indices){n+=hist[i];if(n>=maxOf(1.0,count*ratio))return i};return 255}
        val p05=percentile(.05);val median=percentile(.5);val p95=percentile(.95);val span=p95-p05;val mean=chroma/count
        val flat=bins.sortedDescending().take(6).sum().toDouble()/count
        val graphic=flat>.83&&(white+black).toDouble()/count>.45;val gray=colorful.toDouble()/count<.025&&mean<12
        val pale=!gray&&!graphic&&(pastel.toDouble()/count>.5||median>175&&mean<75)
        val illustration=!gray&&!graphic&&!pale&&flat>.50&&colorful.toDouble()/count>.15&&median>=85&&dark.toDouble()/count<=.42
        val lowLight=!graphic&&!pale&&!illustration&&(median<85||dark.toDouble()/count>.42)
        val policy=when {
            graphic->intArrayOf(100,112,if(gray)100 else 135,0,72)
            gray->intArrayOf(if(median<85)104 else 100,(220.0/maxOf(span,1)*100).coerceIn(108.0,126.0).roundToInt(),100,if(median<85)30 else 0,30)
            pale->intArrayOf(94,128,152,0,24)
            illustration->intArrayOf(100,126,148,if(median<95)16 else 0,52)
            lowLight->intArrayOf(107,112,142,((100-median)*.5+22).coerceIn(24.0,48.0).roundToInt(),26)
            else->intArrayOf(if(median>170)99 else 102,(225.0/maxOf(span,1)*100).coerceIn(116.0,128.0).roundToInt(),142,if(p05<35)16 else 0,36)
        }
        var brightness=policy[0];var contrast=policy[1];var saturation=policy[2];val shadows=policy[3]
        if(!gray)saturation=(saturation+(55-mean)*.15).coerceIn(112.0,if(pale)170.0 else 156.0).roundToInt()
        if(!graphic&&p95>235)brightness=minOf(brightness,100)
        for(pass in 0..2){
            var highlights=0;var shadowsLost=0;val gain=contrast/100.0;val offset=128*(1-gain)+(brightness-100)*2.55
            for(sample in samples){
                val c=DoubleArray(3){i->((sample[3]+(sample[i]-sample[3])*saturation/100)*gain+offset).coerceIn(0.0,255.0)}
                val v=(.299*c[0]+.587*c[1]+.114*c[2])/255;val lift=shadows*2.55*v*(1-v).pow(3)
                if(sample[4]>18&&sample[3]<240&&c.min()+lift>245)highlights++
                if(sample[3]>65&&c.max()+lift<14)shadowsLost++
            }
            if(highlights.toDouble()/count>.025)brightness=maxOf(90,brightness-2)
            if(shadowsLost.toDouble()/count>.04)contrast=maxOf(108,contrast-5)
            if(highlights.toDouble()/count<=.025&&shadowsLost.toDouble()/count<=.04)break
        }
        return PhotoEdit.Params(brightness=brightness/100f,contrast=contrast/100f,saturation=saturation/100f,
            shadows=shadows/100f,snapThreshold=policy[4])
    }
}
