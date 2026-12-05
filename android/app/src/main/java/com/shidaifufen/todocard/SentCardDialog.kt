package com.shidaifufen.todocard

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import java.io.File

@Composable
internal fun SentCardDialog(image: File?, message: String, favorite: Boolean, favoriteBusy: Boolean,
                            favoriteMessage: String, pushing: Boolean, canEdit: Boolean,
                            onDismiss: () -> Unit, onReplay: () -> Unit, onEdit: () -> Unit, onFavorite: () -> Unit) {
    AlertDialog(onDismissRequest=onDismiss, title={Text("发送的卡片")}, text={
        Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
            if(image!=null) coil.compose.AsyncImage(model=image,contentDescription="当次发送的卡片",
                modifier=Modifier.fillMaxWidth().height(
                    (LocalConfiguration.current.screenHeightDp.dp*.42f).coerceAtMost(360.dp)))
            else Text("图片已不可用")
            Text(message,style=MaterialTheme.typography.bodySmall,color=StudioMuted)
            if(favoriteMessage.isNotBlank()) Text(favoriteMessage,style=MaterialTheme.typography.bodySmall)
        }
    },confirmButton={
        // One action block avoids AlertDialog's separate content/button spacing and FlowRow wrapping.
        Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                OutlinedButton(enabled=image!=null&&!favoriteBusy&&!pushing,onClick=onFavorite,
                    modifier=Modifier.weight(1f).heightIn(min=48.dp),contentPadding=PaddingValues(horizontal=8.dp,vertical=8.dp)) {
                    Text(if(favoriteBusy)"正在保存…" else if(favorite)"取消收藏" else "收藏卡片")
                }
                OutlinedButton(enabled=canEdit&&!pushing,onClick=onEdit,
                    modifier=Modifier.weight(1f).heightIn(min=48.dp),contentPadding=PaddingValues(horizontal=8.dp,vertical=8.dp)) {
                    Text("再次编辑")
                }
            }
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                TextButton(onClick=onDismiss,modifier=Modifier.weight(1f).heightIn(min=48.dp),
                    contentPadding=PaddingValues(horizontal=8.dp,vertical=8.dp)) { Text("关闭") }
                FilledTonalButton(enabled=image!=null&&!pushing,onClick=onReplay,
                    modifier=Modifier.weight(1f).heightIn(min=48.dp),contentPadding=PaddingValues(horizontal=8.dp,vertical=8.dp)) {
                    Text(if(pushing)"正在推送…" else "重推原图")
                }
            }
        }
    })
}
