package com.shidaifufen.todocard

import android.graphics.Bitmap
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34])
class FavoriteCardsTest {
    private val ctx get()=RuntimeEnvironment.getApplication()
    @Before fun setup() { PlanStore.init(ctx) }
    private fun record(source: JSONObject): PlanStore.Hist {
        val bitmap=Bitmap.createBitmap(528,792,Bitmap.Config.ARGB_8888)
        val snapshot=try { HistoryCards.save(ctx,bitmap) } finally { bitmap.recycle() }
        return PlanStore.Hist(123,"photo",true,8,"成功",snapshot,editSource=HistoryDrafts.save(ctx,source)).also { PlanStore.addHistory(ctx,it) }
    }
    @Test fun favoriteOwnsPhotoAndMetadataAfterHistoryAndOriginalAreRemoved() {
        val photo=File(ctx.filesDir,"photos/original.jpg").apply { parentFile!!.mkdirs();writeBytes(ByteArray(123){it.toByte()}) }
        File(photo.path+".place").writeText("合肥")
        val tone=PhotoEdit.Params(zoom=1.4f,contrast=1.2f)
        val h=record(HistoryDrafts.photo(photo.path,PhotoCard.Fields(),tone))
        val item=FavoriteCards.add(ctx,h,"好看的照片")
        assertEquals(item,FavoriteCards.add(ctx,h,"重复收藏"))
        assertEquals(1,FavoriteCards.list(ctx).size)
        StorageUsage.clear(ctx,StorageUsage.Group.HISTORY)
        photo.delete();File(photo.path+".place").delete()
        val source=HistoryDrafts.read(ctx,item.history.editSource)!!
        val owned=HistoryDrafts.originalPhoto(ctx,source)!!
        assertArrayEquals(ByteArray(123){it.toByte()},owned.readBytes())
        assertEquals("合肥",File(owned.path+".place").readText())
        assertEquals(tone,PlanStore.decodePhotoEdit(source.getString("tone")))
        assertNotNull(HistoryCards.file(ctx,item.history.snapshot))
        assertTrue(StorageUsage.snapshot(ctx).entries.first{it.group==StorageUsage.Group.FAVORITES}.bytes>123)
        StorageUsage.clear(ctx,StorageUsage.Group.TEMP)
        StorageUsage.clear(ctx,StorageUsage.Group.OFFLINE)
        assertTrue(owned.isFile)
        // Replayed favorites retain a new independent source for the new history record.
        val replay=HistoryDrafts.save(ctx,source)
        FavoriteCards.remove(ctx,item.id)
        assertTrue(FavoriteCards.list(ctx).isEmpty())
        assertNotNull(HistoryDrafts.originalPhoto(ctx,HistoryDrafts.read(ctx,replay)!!))
    }
    @Test fun favoriteCopiesCustomCardImagesAndCanBeClearedWithoutChangingHistory() {
        val photo=File(ctx.filesDir,"photos/custom.jpg").apply { parentFile!!.mkdirs();writeBytes(ByteArray(32)) }
        val card=Render.Card(customBlocks=listOf(Render.CustomBlock(type="image",imagePath=photo.path)))
        val h=record(HistoryDrafts.native("custom",card))
        val item=FavoriteCards.add(ctx,h,"拼图")
        photo.delete()
        val source=HistoryDrafts.read(ctx,item.history.editSource)!!
        assertTrue(File(HistoryDrafts.card(source).customBlocks.single().imagePath).isFile)
        val replay=HistoryDrafts.save(ctx,source)
        StorageUsage.clear(ctx,StorageUsage.Group.FAVORITES)
        assertTrue(FavoriteCards.list(ctx).isEmpty())
        assertTrue(File(HistoryDrafts.card(HistoryDrafts.read(ctx,replay)!!).customBlocks.single().imagePath).isFile)
        assertNotNull(HistoryCards.file(ctx,h.snapshot))
        assertEquals(h,PlanStore.history(ctx).single())
        assertNull(FavoriteCards.image(ctx,"favorite:../../plan"))
        assertEquals(0L,FavoriteCards.remove(ctx,"../sent-cards"))
    }
}
