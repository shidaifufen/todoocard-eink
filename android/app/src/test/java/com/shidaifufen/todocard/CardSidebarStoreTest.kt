package com.shidaifufen.todocard

import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CardSidebarStoreTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    @Before fun reset() {
        ctx.getSharedPreferences("cloud_boards", 0).edit().clear().commit()
        PlanStore.init(ctx)
    }

    @Test fun existingOrderMigratesWithoutHidingCardsOrAddingOnlineCategories() {
        CloudBoards.saveOrder(ctx, listOf("weather", "online", "summary"))
        val state = CardSidebarStore.load(ctx)
        val visible = CardSidebarStore.visible(emptyList(), state)
        assertEquals(listOf("weather", "online", "summary"), visible.take(3))
        assertEquals(TEMPLATES.size, visible.size)
        assertFalse(visible.any { it.startsWith("scene:") })
    }

    @Test fun removingAndReaddingPreservesContentAndScheduledPushes() {
        val original = PlanStore.card(ctx).copy(quote = "用户自己的内容")
        PlanStore.saveCard(ctx, original)
        val fixed = listOf(PlanStore.Fixed("09:00", "quote"))
        PlanStore.saveFixed(ctx, fixed)
        val state = CardSidebarStore.remove(CardSidebarStore.load(ctx), "quote")
        CardSidebarStore.save(ctx, state)
        val loaded = CardSidebarStore.load(ctx)
        assertFalse("quote" in CardSidebarStore.visible(emptyList(), loaded))
        assertEquals("用户自己的内容", PlanStore.card(ctx).quote)
        assertEquals(fixed, PlanStore.fixed(ctx))
        val restored = CardSidebarStore.add(loaded, "quote", CardSidebarStore.visible(emptyList(), loaded))
        CardSidebarStore.save(ctx, restored)
        assertEquals("quote", CardSidebarStore.visible(emptyList(), CardSidebarStore.load(ctx)).last())
    }

    @Test fun sceneShortcutsAreIndependentAndPersistAcrossRestarts() {
        var state = CardSidebarStore.load(ctx)
        for (category in listOf("movie", "manga", "music", "english")) {
            state = CardSidebarStore.add(state, CardSidebarStore.sceneKey(category),
                CardSidebarStore.visible(emptyList(), state))
        }
        state = state.copy(order = CardSidebarStore.move(CardSidebarStore.visible(emptyList(), state), "scene:manga", "summary"))
        CardSidebarStore.save(ctx, state)
        val loaded = CardSidebarStore.load(ctx)
        assertEquals(state, loaded)
        assertEquals("scene:manga", CardSidebarStore.visible(emptyList(), loaded).first())
        assertTrue("online" in CardSidebarStore.visible(emptyList(), loaded))
        assertEquals("manga", CardSidebarStore.category("scene:manga"))
        assertNull(CardSidebarStore.category("scene:unknown"))
        assertNull(CardSidebarStore.category("movie"))
    }

    @Test fun hiddenCloudBoardsStayHiddenUntilAddedAgainAndNewBoardsAppearOnce() {
        var state = CardSidebarStore.State(order = listOf("board-a", "quote", "summary"))
        state = CardSidebarStore.remove(state, "board-a")
        assertFalse("board-a" in CardSidebarStore.visible(listOf("board-a"), state))
        val next = CardSidebarStore.visible(listOf("board-a", "board-b"), state)
        assertEquals("board-b", next.first())
        assertEquals(1, next.count { it == "board-b" })
        val restored = CardSidebarStore.add(state, "board-a", next)
        assertEquals("board-a", CardSidebarStore.visible(listOf("board-a", "board-b"), restored).last())
    }

    @Test fun dragCanCrossSeveralRowsInBothDirectionsWithoutDuplicates() {
        val start = listOf("summary", "quote", "weather", "photo", "online")
        val moved = CardSidebarStore.move(start, "summary", "photo")
        assertEquals(listOf("quote", "weather", "photo", "summary", "online"), moved)
        assertEquals(start, CardSidebarStore.move(moved, "summary", "quote"))
        assertEquals(start, CardSidebarStore.move(start, "missing", "photo"))
        assertEquals(start, CardSidebarStore.move(start, "quote", "missing"))
    }

    @Test fun allCardsMayBeRemovedAndUnknownSavedKeysDoNotCrashStartup() {
        val state = CardSidebarStore.State(order = listOf("old", "quote"), hidden = TEMPLATES.map { it.first }.toSet())
        assertTrue(CardSidebarStore.visible(emptyList(), state).isEmpty())
        CardSidebarStore.save(ctx, state)
        assertTrue(CardSidebarStore.visible(emptyList(), CardSidebarStore.load(ctx)).isEmpty())
    }
}
