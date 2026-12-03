package com.shidaifufen.todocard

import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class OnlineSceneThemeTest {
    @Test fun darkControlsHaveNativeColoursBeforeBodyOrDeferredScripts() {
        val original = RuntimeEnvironment.getApplication().assets.open("online/index.html")
            .bufferedReader().use { it.readText() }
        val theme = OnlineSceneTheme(true, 0xfff1f5f2.toInt(), 0xff303b36.toInt(), 0xffa3d5b5.toInt())
        val page = theme.page(original)
        val start = page.indexOf("<style>:root{color-scheme:dark}")
        assertTrue(start > page.indexOf("href=\"controls.css\""))
        assertTrue(start < page.indexOf("</head>"))
        assertTrue(start < page.indexOf("<body>"))
        assertTrue(page.contains(".online-controls{--scene-ink:#f1f5f2;--scene-panel:#303b36;--scene-accent:#a3d5b5}"))
        // Only a theme style is added; the controls, scripts and content keep their existing markup.
        assertEquals(original, page.removeRange(start, page.indexOf("</style>", start) + 8))
    }

    @Test fun lightThemeAndLaterThemeChangesUseTheSameNativeValues() {
        val theme = OnlineSceneTheme(false, 0xff26312d.toInt(), 0xffe8ede8.toInt(), 0xff3a7768.toInt())
        assertTrue(theme.page("<head></head>").contains("color-scheme:light"))
        assertTrue(theme.page("<head></head>").contains("--scene-panel:#e8ede8"))
        assertEquals("window.setTheme?.(false,${theme.ink},${theme.panel},${theme.accent},false)", theme.script(false))
    }
}
