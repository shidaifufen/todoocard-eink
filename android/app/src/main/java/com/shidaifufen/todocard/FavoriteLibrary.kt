package com.shidaifufen.todocard

import android.content.Context
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun FavoriteLibrary(ctx: Context, revision: Int, onDismiss: () -> Unit, onSelect: (PlanStore.Hist) -> Unit) {
    var items by remember { mutableStateOf<List<FavoriteCards.Item>>(emptyList()) }
    var loaded by remember { mutableStateOf(false) }
    LaunchedEffect(revision) {
        items=withContext(Dispatchers.IO) { FavoriteCards.list(ctx) };loaded=true
    }
    AlertDialog(onDismissRequest=onDismiss, title={ Text("收藏的卡片") }, text={
        Column(verticalArrangement=Arrangement.spacedBy(10.dp)) {
            Text("独立保存卡面和可用原素材，清理发送历史不会影响收藏。",style=MaterialTheme.typography.bodySmall)
            if(!loaded) Text("正在读取收藏…")
            else if(items.isEmpty()) Text("还没有收藏，在发送历史里打开卡片即可收藏。")
            else LazyVerticalGrid(columns=GridCells.Fixed(2),modifier=Modifier.heightIn(max=450.dp),
                horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                items(items,key={it.id}) { item ->
                    Column(Modifier.clickable { onSelect(item.history) }) {
                        coil.compose.AsyncImage(model=FavoriteCards.image(ctx,item.history.snapshot),contentDescription=item.title,
                            modifier=Modifier.fillMaxWidth().aspectRatio(Render.W.toFloat()/Render.H))
                        Text(item.title,style=MaterialTheme.typography.labelMedium,maxLines=2)
                    }
                }
            }
        }
    },confirmButton={ TextButton(onClick=onDismiss) { Text("关闭") } })
}
