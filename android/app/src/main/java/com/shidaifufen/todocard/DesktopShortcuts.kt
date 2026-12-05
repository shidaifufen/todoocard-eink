package com.shidaifufen.todocard

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon

internal object DesktopShortcuts {
    const val MENU = "com.shidaifufen.todocard.QUICK_MENU"
    const val SEND = "com.shidaifufen.todocard.QUICK_SEND"
    fun choices(ctx: Context) = WidgetShuffle.categories.filter { it.first in WidgetShuffle.selected(ctx) }
    fun intent(ctx: Context, kind: String? = null, menu: Boolean = false): Intent =
        Intent(ctx, QuickPushActivity::class.java).setAction(if(menu) MENU else SEND)
            .apply { kind?.let { putExtra("kind",it) } }.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    private fun shortcut(ctx: Context, id: String, label: String, intent: Intent) =
        ShortcutInfo.Builder(ctx,id).setShortLabel(label).setLongLabel(label)
            .setIcon(Icon.createWithResource(ctx,R.drawable.widget_logo)).setIntent(intent).build()
    fun definitions(ctx: Context, limit: Int): List<ShortcutInfo> {
        if(limit<=0)return emptyList()
        val result=mutableListOf(shortcut(ctx,"push_random","随机推一张",intent(ctx)))
        if(limit>1)result+=shortcut(ctx,"push_menu","选择卡片推送",intent(ctx,menu=true))
        choices(ctx).take((limit-2).coerceAtLeast(0)).forEach { (key,label) ->
            result+=shortcut(ctx,"push_$key","推送 · $label",intent(ctx,key))
        }
        return result.mapIndexed { rank,info -> ShortcutInfo.Builder(ctx,info.id)
            .setShortLabel(requireNotNull(info.shortLabel)).setLongLabel(info.longLabel!!)
            .setIcon(Icon.createWithResource(ctx,R.drawable.widget_logo)).setIntent(info.intent!!).setRank(rank).build() }
    }
    fun sync(ctx: Context) {
        runCatching {
            val manager=ctx.getSystemService(ShortcutManager::class.java)?:return
            val allowed=choices(ctx).map { "push_${it.first}" }.toSet()+setOf("push_random","push_menu")
            val obsolete=manager.pinnedShortcuts.filter { it.id.startsWith("push_") && it.id !in allowed }.map { it.id }
            if(obsolete.isNotEmpty())manager.disableShortcuts(obsolete,"该卡片已取消勾选，请在小组件设置中重新选择")
            manager.enableShortcuts(allowed.toList())
            if(!manager.isRateLimitingActive)manager.dynamicShortcuts=definitions(ctx,manager.maxShortcutCountPerActivity.coerceAtMost(5))
        }
    }
    fun pin(ctx: Context, kind: String): Boolean {
        require(choices(ctx).any { it.first==kind }) { "请先在小组件设置中勾选此卡片" }
        val manager=ctx.getSystemService(ShortcutManager::class.java)?:return false
        val label=choices(ctx).first { it.first==kind }.second
        return manager.isRequestPinShortcutSupported && manager.requestPinShortcut(shortcut(ctx,"push_$kind","推送 · $label",intent(ctx,kind)),null)
    }
}
