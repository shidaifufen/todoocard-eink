package com.shidaifufen.todocard

import android.graphics.Bitmap
import android.graphics.Color
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class RandomCardRefreshTest {
    @Test fun slowCandidateIsSkippedAndFailureSurvivesSuccessfulReplacement() = runBlocking {
        val errors = mutableListOf<String>()
        val result = RandomCardRefresh.choose(listOf("online_music", "quote"), perCandidateMs = 80, totalMs = 1000,
            now = { System.nanoTime() / 1_000_000 },
            onFailure = { kind, _, message -> errors += "$kind:$message" }) { kind ->
            if (kind == "online_music") delay(1000)
            "fresh:$kind"
        }
        assertEquals("quote", result.kind)
        assertEquals("fresh:quote", result.value)
        assertEquals(1, result.failures)
        assertEquals(1, errors.size)
        assertTrue(errors[0].startsWith("online_music:刷新超时"))
    }

    @Test fun acquisitionErrorsAreRecordedEvenIfAnotherCardSucceeds() = runBlocking {
        val errors = mutableListOf<String>()
        val result = RandomCardRefresh.choose(listOf("bad", "good"), now = { System.nanoTime() / 1_000_000 },
            onFailure = { kind, _, message -> errors += "$kind:$message" }) {
            if (it == "bad") error("接口 HTTP 503")
            42
        }
        assertEquals("good", result.kind)
        assertEquals(listOf("bad:接口 HTTP 503"), errors)
        assertEquals(42, result.value)
    }

    @Test fun explicitCancellationStopsWithoutTryingAnotherCategory() = runBlocking {
        var calls = 0
        try {
            RandomCardRefresh.choose(listOf("cancel", "other"),
                onFailure = { _, _, _ -> fail("用户取消不应记作获取失败") }) {
                calls++
                throw CancellationException("stop")
            }
            fail("Must propagate cancellation")
        } catch (_: CancellationException) { }
        assertEquals(1, calls)
    }

    @Test fun nativeBackgroundMusicUsesTheOriginalArtAndCleanThemePanel() {
        val art = Bitmap.createBitmap(600, 600, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.GREEN) }
        assertEquals(Color.GREEN, NativeMusicCard.dominant(art).first)
        val card = NativeMusicCard.render(art, "原歌曲", "原歌手", PhotoEdit.Params(), Color.GREEN)
        assertEquals(528, card.width)
        assertEquals(792, card.height)
        assertEquals(Color.GREEN, card.getPixel(250, 250))
        assertEquals(Color.GREEN, card.getPixel(10, 700))
        art.recycle()
        card.recycle()
    }
}
