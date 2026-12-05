package com.shidaifufen.todocard

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import org.robolectric.Robolectric
import org.robolectric.android.controller.ActivityController
import org.junit.After
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import android.graphics.Bitmap

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h800dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CardSidebarUiTest {
    @get:Rule val compose = createEmptyComposeRule()
    private var host: ActivityController<ComponentActivity>? = null
    @After fun close() { host?.close() }
    private val ctx get() = RuntimeEnvironment.getApplication()
    private var selected by mutableStateOf("summary")
    @Before fun reset() {
        ctx.getSharedPreferences("cloud_boards", 0).edit().clear().commit()
        selected = "summary"
        PlanStore.init(ctx)
    }

    private fun show(dark: Boolean = false, fontScale: Float = 1f, content: (@Composable () -> Unit)? = null) {
        compose.runOnUiThread {
        host = Robolectric.buildActivity(ComponentActivity::class.java).setup()
        host!!.get().setContent {
            val density = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale)) {
                MaterialTheme(colorScheme = if (dark) StudioDarkColors else StudioColors) {
                    Surface(Modifier.width(252.dp)) {
                        if (content != null) content()
                        else CardSidebar(emptyList(), selected, false, {}, { selected = it }, {})
                    }
                }
            }
        }
        }
        compose.waitForIdle()
    }
    private fun capture(name: String) {
        compose.runOnIdle {
            val view = host!!.get().window.decorView
            val image = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(android.graphics.Canvas(image))
            val out = File("build/reports/sidebar-previews/$name.png")
            out.parentFile?.mkdirs()
            out.outputStream().use { image.compress(Bitmap.CompressFormat.PNG, 100, it) }
            image.recycle()
        }
    }

    @Test fun searchIsAboveActionsAndRemainsVisibleWhileCardsScroll() {
        show(dark = true)
        val search = compose.onNode(hasSetTextAction()).fetchSemanticsNode().boundsInRoot
        val add = compose.onNodeWithContentDescription("添加卡片").fetchSemanticsNode().boundsInRoot
        assertTrue(search.bottom <= add.top)
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("在线场景"))
        compose.onNode(hasSetTextAction()).assertIsDisplayed()
        capture("sidebar-dark")
        compose.onNode(hasSetTextAction()).performTextInput("天气")
        compose.onNodeWithText("天气看板").assertIsDisplayed()
        compose.onNodeWithText("每日总结").assertDoesNotExist()
    }

    @Test fun longPressRemovalCanBeReaddedWithoutLosingTheCard() {
        show()
        compose.onNodeWithText("每日总结").performTouchInput { longClick() }
        compose.onNodeWithText("移除").performClick()
        // Saving uses Dispatchers.IO; Compose idle alone does not wait for it.
        compose.waitUntil(5000) {
            "summary" in CardSidebarStore.load(ctx).hidden &&
                compose.onAllNodesWithText("每日总结").fetchSemanticsNodes().isEmpty()
        }
        compose.onNodeWithText("每日总结").assertDoesNotExist()
        compose.onNodeWithContentDescription("添加卡片").performClick()
        compose.waitUntil(5000) {
            try { compose.onAllNodesWithText("添加").onFirst().assertIsEnabled(); true }
            catch (_: AssertionError) { false }
        }
        compose.onAllNodesWithText("添加").onFirst().performClick()
        compose.waitUntil(5000) { "summary" !in CardSidebarStore.load(ctx).hidden }
        assertFalse("summary" in CardSidebarStore.load(ctx).hidden)
        compose.onNodeWithContentDescription("关闭添加卡片").performClick()
        // Disk persistence and the main-thread sidebar state update finish in
        // separate coroutine steps; wait for the restored row, not just prefs.
        compose.waitUntil(5000) {
            try {
                compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("每日总结"))
                true
            } catch (_: AssertionError) { false }
        }
        compose.onNodeWithText("每日总结").assertIsDisplayed()
    }

    @Test fun onlineCategoriesCanBeAddedAndOpenTheirOwnShortcut() {
        show()
        compose.onNodeWithContentDescription("添加卡片").performClick()
        compose.onNodeWithText("在线类别").performClick()
        capture("add-online-categories")
        compose.onNode(hasSetTextAction() and hasAnyAncestor(isDialog())).performTextInput("电影")
        compose.onNodeWithText("添加", useUnmergedTree = true).performClick()
        // Persistence and the main-thread state update finish in separate coroutine steps.
        compose.waitUntil(5000) {
            "scene:movie" in CardSidebarStore.load(ctx).shortcuts &&
                compose.onAllNodesWithText("已添加").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("已添加").assertExists()
        compose.onNodeWithContentDescription("关闭添加卡片").performClick()
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("电影海报"))
        compose.onNodeWithText("电影海报").performClick()
        assertEquals("scene:movie", selected)
        assertTrue("online" in CardSidebarStore.visible(emptyList(), CardSidebarStore.load(ctx)))
    }

    @Test fun longPressDragReordersAndSavesBothDirections() {
        show()
        compose.onNodeWithText("排序").performClick()
        compose.onNodeWithText("长按卡片拖动排序").assertIsDisplayed()
        val start = compose.onNodeWithText("每日总结").fetchSemanticsNode().boundsInRoot
        val target = compose.onNodeWithText("今日待办").fetchSemanticsNode().boundsInRoot
        compose.onNodeWithText("每日总结").performTouchInput { down(center) }
        compose.mainClock.advanceTimeBy(800)
        compose.onNodeWithText("每日总结").performTouchInput {
            repeat(12) { moveBy(Offset(0f, (target.center.y - start.center.y) / 12f), delayMillis = 40) }
        }
        compose.mainClock.advanceTimeBy(500)
        compose.onRoot().performTouchInput { up() }
        compose.waitForIdle()
        compose.waitUntil(5000) { CardSidebarStore.load(ctx).order.firstOrNull() == "quote" }
        val saved = CardSidebarStore.load(ctx).order
        assertEquals(listOf("quote", "todo", "summary"), saved.take(3))
        capture("drag-sorted")
        compose.onNodeWithText("完成").performClick()
        compose.onNodeWithText("每日一句").performClick()
        assertEquals("quote", selected)
    }

    @Test fun largeFontSidebarKeepsSearchAndActionsWithinNarrowScreen() {
        show(fontScale = 1.3f)
        compose.onNodeWithContentDescription("添加卡片").assertIsDisplayed()
        compose.onNodeWithText("云端看板").assertIsDisplayed()
        compose.onNodeWithText("排序").assertIsDisplayed()
        capture("sidebar-large-font")
    }
    @Test fun threePresetActionsStayOnOneRowWithLargeFonts() {
        show(fontScale = 1.3f) { PhotoPresetSettings() }
        val photo = compose.onNodeWithText("照片默认").fetchSemanticsNode().boundsInRoot
        val online = compose.onNodeWithText("场景默认").fetchSemanticsNode().boundsInRoot
        val reset = compose.onNodeWithText("恢复默认").fetchSemanticsNode().boundsInRoot
        assertEquals(photo.center.y, online.center.y, 2f)
        assertEquals(photo.center.y, reset.center.y, 2f)
        assertTrue(photo.right <= online.left)
        assertTrue(online.right <= reset.left)
        capture("preset-three-actions")
    }

    @Test fun storageShowsAllManagedCategoriesAndAsksBeforeClearing() {
        java.io.File(ctx.cacheDir, "storage-test.bin").writeBytes(ByteArray(1024))
        show(dark = true) { StorageUsageCard() }
        compose.waitUntil(5000) { compose.onAllNodesWithText("临时缓存").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("离线场景缓存").assertExists()
        compose.onNodeWithText("发送历史").assertExists()
        compose.onAllNodesWithText("清理").onFirst().performClick()
        compose.onNodeWithText("清理临时缓存？").assertExists()
        compose.onNodeWithText("取消").performClick()
        assertTrue(java.io.File(ctx.cacheDir, "storage-test.bin").exists())
        capture("storage-dark")
    }

}
