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
@Config(sdk = [34])
class HistoryAndStorageTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    @Before fun setup() { PlanStore.init(ctx) }

    @Test fun nativeHistoryKeepsTheSentTextAndFormattingAfterCurrentCardChanges() {
        val sent = Render.Card(quote = "发送时的句子", quoteBy = "实际署名", fontScale = 1.3f,
            lineSpacing = 1.1f, elementSpacing = 1.4f, textSnap = 80,
            customLines = listOf("一", "二"), todos = listOf("完成任务"))
        val ref = HistoryDrafts.save(ctx, HistoryDrafts.native("quote", sent))
        PlanStore.saveCard(ctx, sent.copy(quote = "后来改的内容"))
        val restored = HistoryDrafts.read(ctx, ref)!!
        assertEquals("quote", restored.getString("kind"))
        val card = PlanStore.decodeCard(restored.getString("card"))
        assertEquals(sent.quote, card.quote)
        assertEquals(sent.quoteBy, card.quoteBy)
        assertEquals(sent.fontScale, card.fontScale)
        assertEquals(sent.lineSpacing, card.lineSpacing)
        assertEquals(sent.elementSpacing, card.elementSpacing)
        assertEquals(sent.todos, card.todos)
        assertEquals("后来改的内容", PlanStore.card(ctx).quote)
    }

    @Test fun originalPhotoAndAllToneParametersRoundTripWithoutChangingDefaults() {
        val fields = PhotoCard.Fields(date = false, params = false, textScale = 1.2f, resolveOnline = false)
        val tone = PhotoEdit.Params(zoom = 2f, dx = .1f, dy = -.4f, saturation = 1.4f, contrast = 1.3f,
            brightness = 1.15f, shadows = .4f, snapThreshold = 80, fit = true, gamma = 1.1f, sharpness = .3f)
        val photo = File(ctx.filesDir, "photos/test-original.jpg").apply { parentFile!!.mkdirs(); writeBytes(ByteArray(32)) }
        val defaults = PlanStore.defaultPhotoTone
        val ref = HistoryDrafts.save(ctx, HistoryDrafts.photo(photo.path, fields, tone))
        val restored = HistoryDrafts.read(ctx, ref)!!
        assertEquals(fields, HistoryDrafts.fields(restored))
        assertEquals(tone, PlanStore.decodePhotoEdit(restored.getString("tone")))
        assertEquals(photo.path, restored.getString("path"))
        assertEquals(photo.length(), restored.getLong("size"))
        assertEquals(defaults, PlanStore.defaultPhotoTone)
        assertNull(HistoryDrafts.read(ctx, "../plan"))
    }

    @Test fun legacyHistoryStillLoadsAndReplayKeepsEditSourceReference() {
        ctx.getSharedPreferences("plan", 0).edit().putString("hist",
            """[{"ts":123,"template":"quote","ok":true,"seconds":20,"msg":"旧记录"}]""").commit()
        assertEquals("", PlanStore.history(ctx).single().editSource)
        val ref = HistoryDrafts.save(ctx, HistoryDrafts.native("quote", Render.Card(quote = "旧内容")))
        val record = PlanStore.Hist(124, "quote", true, 18, "重推", editSource = ref)
        PlanStore.addHistory(ctx, record)
        assertEquals(record, PlanStore.history(ctx).last())
        assertNotNull(HistoryDrafts.read(ctx, ref))
    }

    @Test fun managedCacheGroupsPreservePhotosPlansCloudBoardsAndApiConfiguration() {
        fun file(root: File, name: String, size: Int) = File(root, name).apply {
            parentFile!!.mkdirs(); writeBytes(ByteArray(size))
        }
        val photo = file(ctx.filesDir, "photos/precious.jpg", 100)
        val art = file(ctx.filesDir, "artworks/ai_kept.jpg", 100)
        val temp = file(ctx.cacheDir, "temp-preview.bin", 17)
        val update = file(ctx.cacheDir, "updates/new.apk", 31)
        val offline = file(ctx.filesDir, "online-movie.png", 11)
        val cloud = file(ctx.cacheDir, "cloud-scene-test.json", 13)
        val settings = ctx.getSharedPreferences("cloud_boards", 0)
        settings.edit().putString("boards", "keep").commit()
        PlanStore.saveFixed(ctx, listOf(PlanStore.Fixed("08:00", "weather")))
        val before = StorageUsage.snapshot(ctx)
        assertTrue(before.entries.first { it.group == StorageUsage.Group.TEMP }.bytes >= 17)
        StorageUsage.clear(ctx, StorageUsage.Group.TEMP)
        assertFalse(temp.exists())
        assertTrue(update.exists())
        assertTrue(offline.exists())
        assertTrue(cloud.exists())
        StorageUsage.clear(ctx, StorageUsage.Group.UPDATES)
        assertFalse(update.exists())
        StorageUsage.clear(ctx, StorageUsage.Group.OFFLINE)
        assertFalse(offline.exists())
        assertFalse(cloud.exists())
        assertTrue(photo.exists())
        assertTrue(art.exists())
        assertEquals("keep", settings.getString("boards", ""))
        assertEquals("weather", PlanStore.fixed(ctx).single().template)
    }

    @Test fun clearingHistoryDeletesOnlyExplicitHistoryAndRetainsTasksAndPictures() {
        val photo = File(ctx.filesDir, "photos/keep.jpg").apply { parentFile!!.mkdirs(); writeBytes(ByteArray(30)) }
        val bitmap = Bitmap.createBitmap(528, 792, Bitmap.Config.ARGB_8888)
        val snapshot = HistoryCards.save(ctx, bitmap)
        bitmap.recycle()
        val ref = HistoryDrafts.save(ctx, HistoryDrafts.native("quote", Render.Card()))
        PlanStore.addHistory(ctx, PlanStore.Hist(333, "quote", true, 2, "成功", snapshot, editSource = ref))
        PlanStore.saveFixed(ctx, listOf(PlanStore.Fixed("09:00", "quote")))
        StorageUsage.clear(ctx, StorageUsage.Group.HISTORY)
        assertTrue(PlanStore.history(ctx).isEmpty())
        assertNull(HistoryCards.file(ctx, snapshot))
        assertNull(HistoryDrafts.read(ctx, ref))
        assertTrue(photo.exists())
        assertEquals("quote", PlanStore.fixed(ctx).single().template)
    }
    @Test fun onlineHistoryPreservesOriginalCoverLyricsSelectionAndTone() {
        val editor = JSONObject().put("version", 1).put("kind", "music")
            .put("item", JSONObject().put("id", "song:original").put("title", "歌名").put("artwork", "https://example.com/original.jpg"))
            .put("artwork", "data:image/jpeg;base64,original-bytes")
            .put("verses", org.json.JSONArray(listOf("第一句", "第二句", "第三句")))
            .put("anchor", 0).put("end", 1).put("theme", "#00f").put("ink", "#fff")
            .put("tone", JSONObject().put("brightness", 110).put("contrast", 120))
        val data = HistoryDrafts.online("music", editor.toString())!!
        val ref = HistoryDrafts.save(ctx, data)
        val restored = HistoryDrafts.read(ctx, ref)!!.getJSONObject("editor")
        assertEquals(editor.toString(), restored.toString())
        assertEquals("song:original", restored.getJSONObject("item").getString("id"))
        assertEquals(1, restored.getInt("end"))
        HistoryDrafts.cacheOnline(ctx, "music", editor.toString())
        assertEquals(editor.toString(), HistoryDrafts.cachedOnline(ctx, "music")!!.getJSONObject("editor").toString())
        assertTrue(runCatching { HistoryDrafts.online("movie", editor.toString()) }.isFailure)
        assertTrue(runCatching { HistoryDrafts.online("music", JSONObject(editor.toString()).put("artwork", "").toString()) }.isFailure)
    }

    @Test fun aScheduledOriginalSurvivesItsTemporaryImportAndIsCleanedWithTheHistory() {
        val temp = File(ctx.filesDir, "photos/rotation.jpg").apply {
            parentFile!!.mkdirs()
            writeBytes(byteArrayOf(21, 42, 63))
        }
        PhotoCard.saveLocationNote(temp.path, "合肥")
        val tone = PhotoEdit.Params(zoom = 1.4f, snapThreshold = 70)
        val ref = HistoryDrafts.save(ctx, HistoryDrafts.photo(temp.path, PhotoCard.Fields(), tone, retainOriginal = true))
        assertTrue(temp.delete())
        val source = HistoryDrafts.read(ctx, ref)!!
        val original = HistoryDrafts.originalPhoto(ctx, source)!!
        assertArrayEquals(byteArrayOf(21, 42, 63), original.readBytes())
        assertEquals("合肥", PhotoCard.locationNote(original.path))
        assertEquals(tone, PlanStore.decodePhotoEdit(source.getString("tone")))
        PlanStore.addHistory(ctx, PlanStore.Hist(123, "photo", true, 1, "轮播", editSource = ref))
        PlanStore.removeHistory(ctx, null)
        assertFalse(original.exists())
        assertFalse(File(original.path + ".location").exists())
    }

    @Test fun onlineHistoryUsesTheEditorPairedWithTheExactCachedCard() {
        val bitmap = Bitmap.createBitmap(Render.W, Render.H, Bitmap.Config.ARGB_8888)
        val editor = JSONObject().put("version", 1).put("kind", "movie")
            .put("item", JSONObject().put("id", "movie:one").put("title", "第一张"))
        try {
            OnlineCard.saveWithSource(ctx, bitmap, "movie", editor.toString())
            val (image, draft) = OnlineCard.readWithSource(ctx, "movie")!!
            image.recycle()
            assertEquals("movie:one", draft!!.getJSONObject("editor").getJSONObject("item").getString("id"))
            val oldDraft = checkNotNull(HistoryDrafts.online("movie", JSONObject(editor.toString())
                .put("item", JSONObject().put("id", "movie:other")).toString()))
            File(ctx.filesDir, "online-source-movie.json").writeText(oldDraft.toString())
            val (oldImage, wrongSource) = OnlineCard.readWithSource(ctx, "movie")!!
            oldImage.recycle()
            assertNull(wrongSource)
        } finally { bitmap.recycle() }
    }

    @Test fun nativeAndWebviewMusicUseTheSameRecentIdentity() {
        val editor = JSONObject().put("item", JSONObject().put("title", "Ａ Test！").put("by", "Artist B / Artist A")
            .put("historyKeys", org.json.JSONArray(listOf("music:atest:artista/artistb"))))
        RecentMedia.rememberEditor(ctx, "music", editor.toString())
        assertTrue(RecentMedia.musicKey("A test", "Artist A / Artist B") in RecentMedia.excluded(ctx, "music"))
        assertTrue(RecentMedia.excluded(ctx, "movie").isEmpty())
    }

    @Test fun exifDeviceCodesResolveToProductNamesAndUnknownModelsRemainReadable() {
        CameraModelNames.initialize(ctx)
        assertEquals("", CameraModelNames.display("", ""))
        assertEquals("荣耀 Magic8 Pro Air", CameraModelNames.display("HONOR", "LDY-AN00"))
        assertEquals("荣耀 Magic6 Pro", CameraModelNames.display("HONOR", "BVL-AN16"))
        assertEquals("Apple iPhone 16 Pro", CameraModelNames.display("Apple", "iPhone 16 Pro"))
        assertEquals("HONOR UNKNOWN-123", CameraModelNames.display("HONOR", "UNKNOWN-123"))
        assertEquals("Canon EOS R5  RF24-70mm", CameraModelNames.display("Canon", "Canon EOS R5", "RF24-70mm"))
    }

    @Test fun downloadingAndCleaningAnApkChangesTheSameAmountInBreakdownAndTotal() {
        val before = StorageUsage.snapshot(ctx)
        val downloaded = File(ctx.cacheDir, "updates/cached.apk").apply {
            parentFile!!.mkdirs()
            writeBytes(ByteArray(2 * 1024 * 1024))
        }
        val added = StorageUsage.snapshot(ctx)
        val apkBytes = downloaded.length()
        assertEquals(apkBytes, added.entries.single { it.group == StorageUsage.Group.UPDATES }.bytes)
        assertEquals(apkBytes, added.data - before.data)
        assertEquals(apkBytes, added.total - before.total)

        assertEquals(apkBytes, StorageUsage.clear(ctx, StorageUsage.Group.UPDATES))
        val after = StorageUsage.snapshot(ctx)
        assertFalse(downloaded.exists())
        assertEquals(before, after)
    }

    @Test fun retainedMaterialsAndInternalFilesExplainTheDifferenceInTotal() {
        fun file(root: File, path: String, bytes: Int) = File(root, path).apply {
            parentFile!!.mkdirs()
            writeBytes(ByteArray(bytes))
        }
        // Resolve app-specific roots before measuring the baseline.
        val external = ctx.getExternalFilesDir(null)!!
        val before = StorageUsage.snapshot(ctx)
        val photo = file(ctx.filesDir, "photos/original.jpg", 100)
        val wallpaper = file(ctx.filesDir, "artworks/wallpaper.jpg", 120)
        val internal = file(ctx.dataDir, "app_webview/vendor-data", 210)
        val pending = file(ctx.cacheDir, "push_pending.png", 30)
        val externalData = file(external, "local-data.bin", 50)
        val source = file(ctx.filesDir, "online-source-current.json.new", 25)
        val illustration = file(ctx.filesDir, "online-acg.png", 44)
        val history = file(ctx.filesDir, "sent-edit-sources/one.original", 70)
        fun bytes(snapshot: StorageUsage.Snapshot, group: StorageUsage.Group) =
            snapshot.entries.single { it.group == group }.bytes
        val after = StorageUsage.snapshot(ctx)
        assertEquals(220L, bytes(after, StorageUsage.Group.MATERIALS) - bytes(before, StorageUsage.Group.MATERIALS))
        assertEquals(290L, bytes(after, StorageUsage.Group.INTERNAL) - bytes(before, StorageUsage.Group.INTERNAL))
        assertEquals(69L, bytes(after, StorageUsage.Group.OFFLINE) - bytes(before, StorageUsage.Group.OFFLINE))
        assertEquals(70L, bytes(after, StorageUsage.Group.HISTORY) - bytes(before, StorageUsage.Group.HISTORY))
        assertEquals(649L, after.data - before.data)
        assertTrue(runCatching { StorageUsage.clear(ctx, StorageUsage.Group.MATERIALS) }.isFailure)
        assertTrue(runCatching { StorageUsage.clear(ctx, StorageUsage.Group.INTERNAL) }.isFailure)
        StorageUsage.clear(ctx, StorageUsage.Group.TEMP)
        assertTrue(listOf(photo, wallpaper, internal, pending, externalData, source, illustration, history).all(File::exists))
    }

    @Test fun photoCleanupOnlyRemovesReviewedUnreferencedLocalCopiesAndTheirSidecars() {
        val now = System.currentTimeMillis()
        fun image(path: String, aged: Boolean = true) = File(ctx.filesDir, path).apply {
            parentFile!!.mkdirs()
            writeBytes(ByteArray(40))
            if (aged) assertTrue(setLastModified(now - 172_800_000L))
        }
        val unused = image("photos/p_101.jpg")
        val sidecar = image("photos/p_101.jpg.location")
        val edited = image("photos/p_102.jpg")
        val album = image("photos/p_103.jpg")
        val history = image("photos/p_104.jpg")
        val custom = image("photos/p_105.jpg")
        val recent = image("photos/p_106.jpg", aged = false)
        val revived = image("photos/p_107.jpg")
        val last = image("photos/p_108.jpg")
        val wallpaper = image("artworks/bing_109.jpg")
        val historicalCustom = image("photos/p_110.jpg")
        val obsoleteArtwork = image("artworks/ai_111.jpg")
        val outside = image("unrelated/p_101.jpg")
        PlanStore.lastPhoto = last.path
        PlanStore.addAlbum(ctx, android.net.Uri.fromFile(album).toString())
        PlanStore.saveCard(ctx, Render.Card(customBlocks = listOf(Render.CustomBlock(type = "image",
            enabled = false, imagePath = custom.path))))
        ctx.getSharedPreferences("image_sources", 0).edit().putString("bing_path", wallpaper.path).commit()
        val photoDraft = HistoryDrafts.save(ctx, HistoryDrafts.photo(history.path, PhotoCard.Fields(), PhotoEdit.Params()))
        val customDraft = HistoryDrafts.save(ctx, HistoryDrafts.native("custom", Render.Card(
            customBlocks = listOf(Render.CustomBlock(type = "image", imagePath = historicalCustom.path)))))
        PlanStore.addHistory(ctx, PlanStore.Hist(now, "photo", true, 1, "成功", editSource = photoDraft))
        PlanStore.addHistory(ctx, PlanStore.Hist(now + 1, "custom", true, 1, "成功", editSource = customDraft))

        val shown = PhotoMaterialCleanup.preview(ctx, listOf(edited.path), now)
        assertEquals(setOf(unused, sidecar, revived, obsoleteArtwork), shown.candidates.map { it.file }.toSet())
        assertEquals(160L, shown.reclaimable)
        PlanStore.addAlbum(ctx, android.net.Uri.fromFile(revived).toString())
        val newlyEligible = image("photos/p_112.jpg")
        val before = StorageUsage.snapshot(ctx)
        val result = PhotoMaterialCleanup.clean(ctx, shown, listOf(edited.path), now)
        assertEquals(PhotoMaterialCleanup.Result(120L, 1, 0), result)
        assertTrue(listOf(edited, album, history, custom, recent, revived, last, wallpaper,
            historicalCustom, outside, newlyEligible).all(File::exists))
        assertFalse(unused.exists())
        assertFalse(sidecar.exists())
        assertFalse(obsoleteArtwork.exists())
        assertEquals(result.bytes, before.data - StorageUsage.snapshot(ctx).data)
    }

    @Test fun historyCleanupBeforeInstantKeepsBoundaryAndSharedMaterials() {
        ctx.getSharedPreferences("plan",0).edit().putString("hist","[]").commit()
        val source=File(ctx.filesDir,"photos/kept-original.jpg").apply {parentFile!!.mkdirs();writeBytes(ByteArray(99))}
        val bitmap=Bitmap.createBitmap(528,792,Bitmap.Config.ARGB_8888)
        bitmap.eraseColor(android.graphics.Color.WHITE)
        val shared=HistoryCards.save(ctx,bitmap)
        val sharedDraft=HistoryDrafts.save(ctx,HistoryDrafts.photo(source.path,PhotoCard.Fields(),PhotoEdit.Params()))
        PlanStore.addHistory(ctx,PlanStore.Hist(1000,"photo",false,1,"失败日志",shared,editSource=sharedDraft))
        bitmap.eraseColor(android.graphics.Color.BLUE)
        val expired=HistoryCards.save(ctx,bitmap);bitmap.recycle()
        val expiredDraft=HistoryDrafts.save(ctx,HistoryDrafts.native("quote",Render.Card(quote="旧的内容")))
        PlanStore.addHistory(ctx,PlanStore.Hist(1500,"quote",true,1,"旧记录",expired,editSource=expiredDraft))
        PlanStore.addHistory(ctx,PlanStore.Hist(2000,"quote",false,1,"保留边界失败日志"))
        PlanStore.addHistory(ctx,PlanStore.Hist(3000,"photo",true,1,"保留共享素材",shared,editSource=sharedDraft))
        val result=PlanStore.removeHistory(ctx,2000)
        assertEquals(2,result.removed);assertTrue(result.bytes>0)
        assertEquals(listOf(2000L,3000L),PlanStore.history(ctx).map { it.ts })
        assertEquals("保留边界失败日志",PlanStore.history(ctx).first().msg)
        assertNotNull(HistoryCards.file(ctx,shared));assertNotNull(HistoryDrafts.read(ctx,sharedDraft))
        assertNull(HistoryCards.file(ctx,expired));assertNull(HistoryDrafts.read(ctx,expiredDraft))
        assertTrue(source.exists())
    }

}
