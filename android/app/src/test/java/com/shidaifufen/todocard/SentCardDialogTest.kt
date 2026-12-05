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
@Config(sdk=[34], qualifiers="w360dp-h800dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SentCardDialogTest {
 @get:Rule val compose=createEmptyComposeRule()
 private var host: ActivityController<ComponentActivity>?=null
 @After fun close(){host?.close()}
 @Test fun actionsStayInTwoAlignedRowsInDarkMode(){
  var action=""
  compose.runOnUiThread {
   host=Robolectric.buildActivity(ComponentActivity::class.java).setup()
   host!!.get().setContent { MaterialTheme(colorScheme=StudioDarkColors) {
    SentCardDialog(null,"原图重推 · 推送成功 · 已收到显影确认",true,false,"",false,true,
     {action="close"},{action="replay"},{action="edit"},{action="favorite"})
   } }
  }
  compose.waitForIdle()
  val favorite=compose.onNodeWithText("取消收藏").fetchSemanticsNode().boundsInRoot
  val edit=compose.onNodeWithText("再次编辑").fetchSemanticsNode().boundsInRoot
  val close=compose.onNodeWithText("关闭").fetchSemanticsNode().boundsInRoot
  val replay=compose.onNodeWithText("重推原图").fetchSemanticsNode().boundsInRoot
  assertEquals(favorite.center.y,edit.center.y,1f)
  assertEquals(close.center.y,replay.center.y,1f)
  assertTrue(close.top>favorite.bottom)
  compose.onNodeWithText("再次编辑").performClick();assertEquals("edit",action)
  compose.onNodeWithText("关闭").performClick();assertEquals("close",action)
 }
}
