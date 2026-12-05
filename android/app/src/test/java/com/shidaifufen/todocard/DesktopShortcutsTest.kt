package com.shidaifufen.todocard

import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34])
class DesktopShortcutsTest {
    private val ctx get()=RuntimeEnvironment.getApplication()
    @Test fun menuAndDirectShortcutsFollowExactlyTheWidgetSelection() {
        WidgetShuffle.save(ctx,setOf("online_music","online_movie","poem"))
        assertEquals(setOf("online_music","online_movie","poem"),DesktopShortcuts.choices(ctx).map{it.first}.toSet())
        val all=DesktopShortcuts.definitions(ctx,5)
        assertEquals(5,all.size)
        assertEquals(DesktopShortcuts.SEND,all[0].intent!!.action)
        assertNull(all[0].intent!!.getStringExtra("kind"))
        assertEquals(DesktopShortcuts.MENU,all[1].intent!!.action)
        assertEquals(WidgetShuffle.selected(ctx),all.drop(2).map{it.intent!!.getStringExtra("kind")}.toSet())
        assertEquals(3,DesktopShortcuts.definitions(ctx,3).size)
        WidgetShuffle.save(ctx,setOf("quote"))
        assertEquals(listOf("quote"),DesktopShortcuts.choices(ctx).map{it.first})
        assertEquals(listOf("push_random","push_menu","push_quote"),DesktopShortcuts.definitions(ctx,5).map{it.id})
    }
}
