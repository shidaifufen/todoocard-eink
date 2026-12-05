package com.shidaifufen.todocard

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.widget.RemoteViews
import android.widget.Toast

internal object WidgetShuffle {
    val categories = listOf("photo", "quote", "poem").map { it to templateName(it) } + OnlinePlanCategories
    private val defaults = setOf("quote", "poem")

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("shuffle_widget", Context.MODE_PRIVATE)

    fun selected(ctx: Context): Set<String> =
        prefs(ctx).getStringSet("categories", defaults).orEmpty().intersect(categories.map { it.first }.toSet())
            .ifEmpty { defaults }

    fun save(ctx: Context, selected: Set<String>) {
        prefs(ctx).edit().putStringSet("categories", selected.toSet()).apply()
        DesktopShortcuts.sync(ctx)
    }

    fun candidates(ctx: Context): List<String> {
        val last = prefs(ctx).getString("last_category", null)
        return selected(ctx).shuffled().sortedBy { it == last }
    }

    fun sent(ctx: Context, category: String) {
        prefs(ctx).edit().putString("last_category", category).apply()
    }

    fun lastItem(ctx: Context, category: String): String =
        prefs(ctx).getString("item_$category", "").orEmpty()

    fun rememberItem(ctx: Context, category: String, id: String) {
        prefs(ctx).edit().putString("item_$category", id).apply()
    }
}

class ShuffleWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
        manager.updateAppWidget(ids, views(ctx))
    }

    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == ACTION_SHUFFLE) push(ctx) else super.onReceive(ctx, intent)
    }

    companion object {
        internal const val ACTION_SHUFFLE = "com.shidaifufen.todocard.WIDGET_SHUFFLE"

    @SuppressLint("MissingPermission")
    internal fun push(ctx: Context, kind: String? = null) {
        PlanStore.init(ctx)
        val permissions = if (Build.VERSION.SDK_INT >= 31) {
            listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        } else listOf(Manifest.permission.ACCESS_FINE_LOCATION)
        val message = when {
            PushService.status.value.running -> R.string.widget_push_busy
            permissions.any { ctx.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED } ->
                R.string.widget_bluetooth_permission
            PlanStore.deviceAddress.isBlank() -> R.string.widget_no_device
            ctx.getSystemService(BluetoothManager::class.java)?.adapter?.isEnabled != true ->
                R.string.widget_bluetooth_off
            else -> {
                val started = runCatching {
                    check(kind==null || DesktopShortcuts.choices(ctx).any { it.first==kind })
                    ctx.startForegroundService(Intent(ctx, PushService::class.java).apply {
                        if(kind==null)setAction(ACTION_SHUFFLE) else putExtra("kind",kind)
                    })
                }.isSuccess
                if (started) R.string.widget_push_started else R.string.widget_push_blocked
            }
        }
        Toast.makeText(ctx, message, Toast.LENGTH_SHORT).show()
    }

        internal fun refresh(ctx: Context) {
            val manager=AppWidgetManager.getInstance(ctx)
            val ids=manager.getAppWidgetIds(android.content.ComponentName(ctx,ShuffleWidget::class.java))
            if(ids.isNotEmpty())manager.updateAppWidget(ids,views(ctx))
        }

        private fun views(ctx: Context) = RemoteViews(ctx.packageName, R.layout.widget_shuffle).apply {
            val intent = Intent(ctx, ShuffleWidget::class.java).setAction(ACTION_SHUFFLE)
            setOnClickPendingIntent(R.id.widget_shuffle_logo,
                PendingIntent.getBroadcast(ctx, 0, intent, PendingIntent.FLAG_IMMUTABLE))
            setOnClickPendingIntent(R.id.widget_quick_menu,
                PendingIntent.getActivity(ctx,1,DesktopShortcuts.intent(ctx,menu=true),PendingIntent.FLAG_IMMUTABLE))
        }
    }
}
