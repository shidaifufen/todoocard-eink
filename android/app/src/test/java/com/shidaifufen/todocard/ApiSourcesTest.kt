package com.shidaifufen.todocard
import kotlinx.coroutines.*
import org.junit.Test
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34])
class ApiSourcesTest {
    @Test fun musicPreferenceSurvivesReloadAndIsExposedToWebEditor() {
        val ctx=RuntimeEnvironment.getApplication()
        ApiSources.select(ctx,"music","netease")
        ApiSources.select(ctx,"weather","openmeteo")
        assertEquals("netease",ApiSources.preference(ctx,"music"))
        assertEquals("netease",ApiSources.snapshot(ctx).getString("music"))
        assertEquals("openmeteo",ApiSources.preference(ctx,"weather"))
        ApiSources.select(ctx,"music","https://example.com")
        assertEquals("netease",ApiSources.preference(ctx,"music"))
    }
    @Test fun preferredMusicFailureUsesBackupOnceAndKeepsThePreference() = runBlocking {
        val ctx=RuntimeEnvironment.getApplication();ApiSources.select(ctx,"music","apple")
        val calls=mutableListOf<String>()
        val result=ApiSources.fetch(ctx,"music") { id->calls+=id;if(id=="apple")error("Apple offline");"网易云版本" }
        assertEquals("网易云版本",result)
        assertEquals(listOf("apple","netease"),calls)
        assertEquals("apple",ApiSources.preference(ctx,"music"))
        assertTrue(ApiSources.notice(ctx,"online_music").contains("Apple offline"))
        assertTrue(ApiSources.recent(ctx,"music").contains("网易云音乐"))
    }
    @Test fun workingPreferredMusicDoesNotContactTheBackup() = runBlocking {
        val ctx=RuntimeEnvironment.getApplication();ApiSources.select(ctx,"music","netease")
        val calls=mutableListOf<String>()
        assertEquals(42,ApiSources.fetch(ctx,"music"){id->calls+=id;42})
        assertEquals(listOf("netease"),calls)
    }
    @Test fun cancellationDoesNotStartAnotherInterface() = runBlocking {
        val ctx=RuntimeEnvironment.getApplication();ApiSources.select(ctx,"music","netease")
        val calls=mutableListOf<String>()
        try{ApiSources.fetch<String>(ctx,"music"){id->calls+=id;throw CancellationException("cancel")};fail("must cancel")}
        catch(_:CancellationException){}
        assertEquals(listOf("netease"),calls)
    }
}
