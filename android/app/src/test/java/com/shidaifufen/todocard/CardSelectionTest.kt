package com.shidaifufen.todocard

import android.graphics.Color
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CardSelectionTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    private fun pack(colour: String) = LayoutPack.parse("""{"schemaVersion":1,"name":"我的天气","templates":{"weather":{"name":"我的天气","nodes":[{"type":"rect","fill":"$colour"}]}}}""")
    @Before fun setup() {
        for (name in listOf("card_selection_v1", "cloud_boards", "layout_packs_v1", "content_options", "plan"))
            ctx.getSharedPreferences(name, 0).edit().clear().commit()
        PlanStore.init(ctx); LayoutStore.reload(ctx)
        ContentOptions.setOnline(ctx, "weather", false)
    }

    @Test fun sameCategoryUsesSelectedBoardAndKeepsFollowingItsUpdatesAndRollback() = runBlocking {
        LayoutStore.apply(ctx, pack("red"))
        val (boards, id) = CloudBoards.add(emptyList(), pack("blue"), "")
        CloudBoards.save(ctx, boards)
        val board = boards.single()
        val layout = Render.Card(fontScale=1.3f,lineSpacing=1.4f,elementSpacing=1.2f,textSnap=72)
        CardSelection.select(ctx, "weather", board)
        CardSelection.saveLayout(ctx, board.planKey, layout)
        val fixed = PlanStore.Fixed("09:40", "weather")
        PlanStore.saveFixed(ctx, listOf(fixed))
        suspend fun verify(expected: Int) {
            var draft: org.json.JSONObject? = null
            val output = CardSources.scheduledBitmap(ctx, "weather", onEditSource={draft=it})
            try {
                val current = CloudBoards.load(ctx).single()
                val restored = HistoryDrafts.card(checkNotNull(draft))
                assertEquals(id, draft!!.getString("boardId"))
                assertEquals(layout.fontScale, restored.fontScale)
                assertEquals(layout.lineSpacing, restored.lineSpacing)
                assertEquals(layout.elementSpacing, restored.elementSpacing)
                assertEquals(layout.textSnap, restored.textSnap)
                val preview = Render.render(restored.copy(kind="weather"), current.template)
                try { assertTrue(output.sameAs(preview)) } finally { preview.recycle() }
                assertEquals(expected, output.getPixel(260,400))
            } finally { output.recycle() }
            assertEquals(fixed, PlanStore.fixed(ctx).single())
        }
        verify(Color.BLUE)
        CloudBoards.save(ctx, CloudBoards.replace(boards,id,pack("green")))
        verify(Color.GREEN)
        CloudBoards.save(ctx, boards)
        verify(Color.BLUE)
        CloudBoards.save(ctx, emptyList())
        assertTrue(runCatching { CardSelection.resolve(ctx,"weather") }.isFailure)
        // Explicit native and explicit cloud plans remain distinct.
        CloudBoards.save(ctx, boards)
        CardSelection.select(ctx,"weather")
        val native = CardSources.scheduledBitmap(ctx,"weather")
        try { assertEquals(Color.RED,native.getPixel(260,400)) } finally { native.recycle() }
        assertEquals(board.planKey, CardSelection.resolve(ctx,board.planKey))
        assertEquals("weather2",CardSelection.resolve(ctx,"weather2"))
    }
}
