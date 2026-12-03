package com.shidaifufen.todocard

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun CardLayoutButton(target: CardLayoutTarget,busy: Boolean=false,
    history: ()->List<CardLayoutVersions.Revision>,
    onApply: suspend (LayoutPack.Pack, String, Map<String,String>, Boolean) -> Unit) {
    val ctx=LocalContext.current;val scope=rememberCoroutineScope()
    val revision by LayoutUpdates.revision.collectAsState()
    val candidate=remember(revision,target){LayoutUpdates.candidate(ctx,target)}
    var open by remember(target.key){mutableStateOf(false)}
    var checking by remember(target.key){mutableStateOf(false)}
    var saving by remember(target.key){mutableStateOf(false)}
    var message by remember(target.key){mutableStateOf("")}
    var preview by remember(target.key){mutableStateOf<CardLayoutVersions.Revision?>(null)}
    var rollback by remember(target.key){mutableStateOf(false)}
    var editingSource by remember(target.key){mutableStateOf(false)}
    var source by remember(target.key){mutableStateOf(target.origin)}
    var versions by remember(target.key){mutableStateOf<List<CardLayoutVersions.Revision>>(emptyList())}
    LaunchedEffect(target.key,target.origin) {
        if(target.origin.isNotBlank() && ctx.getSharedPreferences("layout_links_v1",0).getBoolean("autoCheck",true))
            LayoutUpdates.check(ctx,listOf(target))
    }
    fun check() {
        if(checking)return
        checking=true;message=""
        scope.launch {try {
            val errors=LayoutUpdates.check(ctx,listOf(target),true)
            message=errors.joinToString("\n").ifBlank { if(LayoutUpdates.candidate(ctx,target)!=null) "发现新版，请预览后更新" else "当前卡片已是最新" }
        }catch(cancelled: CancellationException){throw cancelled}
        finally{checking=false} }
    }
    TextButton(enabled=!busy,onClick={versions=history();message="";open=true}) {
        Text(if(candidate!=null) "版式有更新 · 预览" else "版式更新 / 历史")
    }
    if(open && preview==null) AlertDialog(onDismissRequest={if(!saving)open=false},
        title={Text("${target.title} · 版式")},text={Column(Modifier.verticalScroll(rememberScrollState())) {
            Text("当前版本 ${CardLayoutVersions.version(target.template).take(8)}",fontSize=12.sp)
            Text(if(target.origin.isBlank())"本地导入，暂无在线订阅" else "来源：${target.origin}",fontSize=12.sp,color=StudioMuted)
            Text("每次只更新或回退这张卡片，内容与其他卡片保持原样。",fontSize=12.sp)
            if(target.origin.isNotBlank()) TextButton(enabled=!checking,onClick={check()}){Text(if(checking)"检查中…" else "检查此卡片更新")}
            candidate?.let { pack->Button(onClick={rollback=false;preview=CardLayoutVersions.Revision(System.currentTimeMillis(),pack,target.origin)}){Text("预览新版")}}
            TextButton(enabled=!checking,onClick={editingSource=!editingSource;source=target.origin}) {
                Text(if(editingSource)"收起来源设置" else "设置此卡片订阅")
            }
            if(editingSource) {
                OutlinedTextField(source,{source=it},label={Text("GitHub JSON 文件链接")},modifier=Modifier.fillMaxWidth(),maxLines=3)
                TextButton(enabled=!checking&&source.isNotBlank(),onClick={
                    checking=true;message=""
                    scope.launch {try {
                        val origin=LayoutDownload.resolve(source).toString()
                        val pack=withContext(Dispatchers.IO){CancellableFetch.run(18_000){LayoutDownload.fetch(origin)}}
                        require(target.kind in pack.templates){"此文件不含${target.title}，当前订阅未改变"}
                        rollback=false;preview=CardLayoutVersions.Revision(System.currentTimeMillis(),CardLayoutVersions.subset(pack,setOf(target.kind)),origin)
                    }catch(cancelled: CancellationException){throw cancelled}
                    catch(error: Exception){message=error.message?:"获取失败，当前订阅未改变"}
                    finally{checking=false} }
                }){Text(if(checking)"获取中…" else "获取并预览这张卡片")}
                Text("预览确认后才更换这张卡片的订阅，其他卡片不受影响。",fontSize=12.sp,color=StudioMuted)
            }
            if(message.isNotBlank())Text(message,fontSize=12.sp)
            Text("历史版本",style=MaterialTheme.typography.titleSmall,modifier=Modifier.padding(top=12.dp))
            if(versions.isEmpty())Text("还没有这张卡片的历史版本",fontSize=12.sp,color=StudioMuted)
            versions.forEach { item->
                TextButton(onClick={rollback=true;preview=item}) {
                    Text(java.text.SimpleDateFormat("MM-dd HH:mm",java.util.Locale.CHINA).format(java.util.Date(item.at))+
                        " · "+CardLayoutVersions.version(item.pack.templates.getValue(target.kind)).take(8)+" · 预览回退")
                }
            }
        }},confirmButton={TextButton(onClick={open=false}){Text("完成")}})
    preview?.let { item->
        LayoutPreview(item.pack,onDismiss={if(!saving)preview=null},onApply={pack->
            saving=true;message=""
            scope.launch {try {
                onApply(pack,item.origin,mapOf(target.kind to item.sourceVersion.ifBlank{CardLayoutVersions.version(item.pack.templates.getValue(target.kind))}), rollback)
                preview=null;open=false
            }catch(cancelled: CancellationException){throw cancelled}
            catch(error: Exception){message=error.message?:"保存失败"}
            finally{saving=false} }
        },actionLabel=if(rollback)"仅回退这张卡片" else "仅更新这张卡片",saving=saving,saveError=message,
            allowSelection=false,comparePack=target.pack)
    }
}

@Composable
internal fun NativeCardLayoutButton(kind: String,board: CloudBoards.Board?,boards: List<CloudBoards.Board>,
    busy: Boolean,onSaveBoards: suspend (List<CloudBoards.Board>)->Unit) {
    if(kind !in LayoutPack.kinds)return
    val ctx=LocalContext.current
    val revision by LayoutStore.revision.collectAsState()
    val target=remember(kind,board,revision){LayoutUpdates.target(ctx,kind,board)}
    CardLayoutButton(target,busy,history={if(board==null)LayoutStore.historyFor(ctx,kind) else CloudBoards.historyFor(ctx,board.id)}) { pack,origin,versions,rollback->
        if(board==null)withContext(Dispatchers.IO){LayoutStore.apply(ctx,pack,origins=mapOf(kind to origin),sourceVersions=versions)}
        else onSaveBoards(CloudBoards.replace(boards,board.id,pack).map{if(it.id==board.id)it.copy(origin=origin,sourceVersion=versions[kind].orEmpty(), pinned=rollback)else it})
    }
}
