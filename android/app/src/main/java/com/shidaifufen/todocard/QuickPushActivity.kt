package com.shidaifufen.todocard

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import android.widget.Toast

class QuickPushActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        PlanStore.init(this)
        if(intent.action==DesktopShortcuts.SEND) {
            val kind=intent.getStringExtra("kind")
            if(kind!=null && DesktopShortcuts.choices(this).none { it.first==kind }) {
                Toast.makeText(this,"该卡片已取消勾选，请重新选择",Toast.LENGTH_LONG).show()
                intent=DesktopShortcuts.intent(this,menu=true)
            } else {
                ShuffleWidget.push(this,kind);finish();return
            }
        }
        val widgetId=intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID)
        if(widgetId!=AppWidgetManager.INVALID_APPWIDGET_ID) {
            ShuffleWidget.refresh(this)
            setResult(Activity.RESULT_OK,Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,widgetId))
        }
        setContent {
            val mode=remember { getSharedPreferences("studio_appearance",MODE_PRIVATE).getString("theme",null) }
            val dark=when(mode) { "DARK"->true;"LIGHT"->false;else->isSystemInDarkTheme() }
            MaterialTheme(colorScheme=if(dark)StudioDarkColors else StudioColors) {
                AlertDialog(onDismissRequest={finish()},title={Text("快捷推送")},text={
                    Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
                        Text("与小组件设置中的勾选卡片同步。点击立即获取并推送。",style=MaterialTheme.typography.bodySmall)
                        FilledTonalButton(onClick={ShuffleWidget.push(this@QuickPushActivity);finish()},modifier=Modifier.fillMaxWidth()) { Text("随机推一张") }
                        LazyColumn(Modifier.heightIn(max=390.dp)) {
                            items(DesktopShortcuts.choices(this@QuickPushActivity),key={it.first}) { (key,label) ->
                                Row(Modifier.fillMaxWidth().heightIn(min=52.dp).clickable {
                                    ShuffleWidget.push(this@QuickPushActivity,key);finish()
                                },verticalAlignment=Alignment.CenterVertically) {
                                    Text(label,Modifier.weight(1f))
                                    TextButton(onClick={
                                        if(!DesktopShortcuts.pin(this@QuickPushActivity,key))
                                            Toast.makeText(this@QuickPushActivity,"当前桌面不支持添加快捷方式",Toast.LENGTH_SHORT).show()
                                    }) { Text("添加桌面") }
                                }
                            }
                        }
                    }
                },confirmButton={TextButton(onClick={finish()}){Text("关闭")}})
            }
        }
    }
}
