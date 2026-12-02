package com.shidaifufen.todocard

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.android.controller.ActivityController
import java.io.File
import android.graphics.Bitmap

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34],qualifiers="w400dp-h900dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CardLayoutUiTest {
    @get:Rule val compose=createEmptyComposeRule()
    private var host:ActivityController<ComponentActivity>?=null
    @After fun close(){host?.close()}
    @Test fun batchPreviewSelectsOnlyOneCardAndOffersBeforeAfter() {
        val ctx=RuntimeEnvironment.getApplication()
        PlanStore.init(ctx);LayoutStore.init(ctx)
        ctx.getSharedPreferences("layout_links_v1",0).edit().putBoolean("autoCheck",false).commit()
        val pack=LayoutPack.parse("""{"schemaVersion":1,"name":"测试更新包","templates":{
            "poem":{"name":"诗词新版","nodes":[{"type":"text","text":"新诗词","x":32,"y":32,"width":464,"height":200}]},
            "weather":{"name":"天气新版","nodes":[{"type":"text","text":"新天气","x":32,"y":32,"width":464,"height":200}]}}}""")
        var applied:LayoutPack.Pack?=null
        compose.runOnUiThread {
            host=Robolectric.buildActivity(ComponentActivity::class.java).setup()
            host!!.get().setContent{MaterialTheme{LayoutPreview(pack,{}, {applied=it})}}
        }
        compose.waitForIdle()
        compose.onNodeWithText("清空").performScrollTo().performClick()
        compose.onNodeWithText("应用版式（0张）").assertIsNotEnabled()
        val boxes=compose.onAllNodes(isToggleable())
        boxes[0].performScrollTo().performClick()
        compose.onNodeWithText("当前版式").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithContentDescription("当前版式预览").assertExists()
        compose.onNodeWithText("待应用版式").performClick()
        compose.waitForIdle()
        compose.onNodeWithContentDescription("导入版式预览").assertExists()
        compose.runOnIdle {
            val global=Class.forName("android.view.WindowManagerGlobal").getDeclaredMethod("getInstance").invoke(null)
            val field=global.javaClass.getDeclaredField("mViews").apply{isAccessible=true}
            val views=field.get(global) as List<*>
            val view=views.filterIsInstance<android.view.View>().last{it.width>0&&it.height>0}
            val bitmap=Bitmap.createBitmap(view.width,view.height,Bitmap.Config.ARGB_8888)
            view.draw(android.graphics.Canvas(bitmap))
            val file=File("build/reports/card-previews/layout-selective-update-ui.png");file.parentFile!!.mkdirs()
            file.outputStream().use{bitmap.compress(Bitmap.CompressFormat.PNG,100,it)};bitmap.recycle()
        }
        compose.onNodeWithText("应用版式（1张）").performClick()
        compose.waitForIdle()
        assertNotNull(applied);assertEquals(1,applied!!.templates.size)
    }
}
