package com.shidaifufen.todocard

import android.content.Context
import android.text.format.Formatter
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import java.io.File
import java.nio.file.Files
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal object StorageUsage {
    enum class Group(val title: String, val detail: String) {
        TEMP("临时缓存", "预览、网络图片等临时文件；需要时会重新生成。"),
        UPDATES("下载的安装包", "已下载的升级包；清理后需要重新下载。"),
        OFFLINE("离线场景缓存", "已生成的在线场景与云端临时卡面；清理后需联网重新获取。"),
        HISTORY("发送历史", "清空发送记录、当次图片与编辑源；清理后无法恢复或重新编辑。"),
    }
    data class Entry(val group: Group, val bytes: Long, val count: Int)
    data class Snapshot(val installed: Long, val data: Long, val entries: List<Entry>)

    private fun walk(file: File): List<File> {
        if (Files.isSymbolicLink(file.toPath())) return emptyList()
        return if (file.isDirectory) file.listFiles().orEmpty().flatMap(::walk) else if (file.isFile) listOf(file) else emptyList()
    }
    private fun offline(file: File) = file.name.startsWith("cloud-scene-") || file.name.matches(Regex("online-source-[a-z]+\\.json(\\.bak)?")) || file.name.matches(
        Regex("online-(card|music|movie|series|manga|english|idiom|rates|holidays|earthquake|television)\\.png(\\.bak)?"))
    private fun inUseTemporary(file: File) = System.currentTimeMillis() - file.lastModified() < 86400000 &&
        (file.name.startsWith("push_") || file.name.startsWith("replay_") || file.parentFile?.name == "cam")
    private fun targets(ctx: Context, group: Group): List<File> = when (group) {
        Group.TEMP -> (walk(ctx.cacheDir) + ctx.externalCacheDirs.filterNotNull().flatMap(::walk))
            .filterNot { it.toPath().startsWith(File(ctx.cacheDir, "updates").toPath()) || offline(it) || inUseTemporary(it) }
        Group.UPDATES -> walk(File(ctx.cacheDir, "updates"))
        Group.OFFLINE -> walk(ctx.cacheDir).filter(::offline) + ctx.filesDir.listFiles().orEmpty().filter { it.isFile && offline(it) }
        Group.HISTORY -> walk(File(ctx.filesDir, "sent-cards")) + walk(File(ctx.filesDir, "sent-edit-sources"))
    }

    fun snapshot(ctx: Context): Snapshot {
        val files = listOf(ctx.filesDir, ctx.cacheDir, ctx.codeCacheDir, ctx.noBackupFilesDir,
            File(ctx.applicationInfo.dataDir, "shared_prefs"), File(ctx.applicationInfo.dataDir, "databases"),
            File(ctx.applicationInfo.dataDir, "app_webview")) + ctx.externalCacheDirs.filterNotNull()
        val installed = (listOf(ctx.applicationInfo.sourceDir) + ctx.applicationInfo.splitSourceDirs.orEmpty())
            .sumOf { File(it).length() }
        return Snapshot(installed, files.flatMap(::walk).distinctBy { it.canonicalPath }.sumOf(File::length),
            Group.entries.map { group -> targets(ctx, group).let { Entry(group, it.sumOf(File::length), it.size) } })
    }

    fun clear(ctx: Context, group: Group): Long {
        check(!PushService.status.value.running) { "请等待当前推送结束后再清理" }
        val files = targets(ctx, group)
        val before = files.sumOf(File::length)
        if (group == Group.HISTORY) {
            PlanStore.removeHistory(ctx,null)
        }
        val roots = listOf(ctx.cacheDir, ctx.filesDir) + ctx.externalCacheDirs.filterNotNull()
        var failed = 0
        for (file in files) {
            val allowed = roots.any { file.canonicalPath.startsWith(it.canonicalPath + File.separator) }
            if (!allowed || (!file.delete() && file.exists())) failed++
        }
        check(failed == 0) { "部分文件仍在使用，请稍后重试" }
        return before
    }

    fun size(ctx: Context, bytes: Long): String = Formatter.formatFileSize(ctx, bytes)
}

@Composable
internal fun StorageUsageCard() {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val push by PushService.status.collectAsState()
    var stats by remember { mutableStateOf<StorageUsage.Snapshot?>(null) }
    var working by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf<StorageUsage.Group?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    var scanGeneration by remember { mutableIntStateOf(0) }
    var historyDialog by remember { mutableStateOf(false) }
    suspend fun refresh() {
        val generation=++scanGeneration
        refreshing=true
        try {
            val latest=withContext(Dispatchers.IO) { StorageUsage.snapshot(ctx) }
            if(generation==scanGeneration)stats=latest
        } catch(cancelled: CancellationException) { throw cancelled }
        catch(error: Exception) { if(generation==scanGeneration)message=error.message?:"统计失败，请重试" }
        finally { if(generation==scanGeneration)refreshing=false }
    }
    LaunchedEffect(Unit) { refresh() }
    val lifecycle=androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer=androidx.lifecycle.LifecycleEventObserver { _,event ->
            if(event==androidx.lifecycle.Lifecycle.Event.ON_RESUME)scope.launch { refresh() }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    SectionCard("存储与缓存", action = {
        TextButton(enabled = !working && !refreshing, onClick = { scope.launch { refresh() } }) { Text(if(refreshing)"统计中" else "刷新") }
    }) {
        stats?.let { data ->
            Text("应用数据 ${StorageUsage.size(ctx, data.data)} · 已安装应用 ${StorageUsage.size(ctx, data.installed)}",
                style = MaterialTheme.typography.bodyMedium)
            Text("已安装应用是当前程序本体；下载的升级包单独列在下方。",
                style=MaterialTheme.typography.bodySmall,color=StudioMuted)
            Text("照片原件、相册授权、卡片配置、计划和接口密钥不在清理范围内。",
                style = MaterialTheme.typography.bodySmall, color = StudioMuted)
            data.entries.forEach { entry ->
                Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(entry.group.title, style = MaterialTheme.typography.bodyMedium)
                        Text("${StorageUsage.size(ctx, entry.bytes)} · ${entry.count} 个文件",
                            style = MaterialTheme.typography.bodySmall, color = StudioMuted)
                    }
                    TextButton(enabled = !working && !refreshing && !push.running &&
                        (entry.count > 0 || entry.group == StorageUsage.Group.HISTORY && PlanStore.history(ctx).isNotEmpty()),
                        onClick = { if(entry.group==StorageUsage.Group.HISTORY)historyDialog=true else confirmation = entry.group }) { Text("清理") }
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        } ?: Text("正在统计存储占用…", color = StudioMuted)
        if (working || refreshing) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (push.running) Text("推送期间暂停清理", style = MaterialTheme.typography.bodySmall, color = StudioMuted)
        if (message.isNotBlank()) Text(message, style = MaterialTheme.typography.bodySmall)
    }
    if(historyDialog)HistoryCleanupDialog(onDismiss={historyDialog=false},onCleared={result->
        historyDialog=false
        message="已清理 ${result.removed} 条历史，释放 ${StorageUsage.size(ctx,result.bytes)}"
        scope.launch { refresh() }
    })
    confirmation?.let { group ->
        AlertDialog(onDismissRequest = { confirmation = null }, title = { Text("清理${group.title}？") },
            text = { Text(group.detail) },
            confirmButton = { TextButton(onClick = {
                confirmation = null
                working = true
                scope.launch {
                    try {
                        val freed = withContext(Dispatchers.IO) { StorageUsage.clear(ctx, group) }
                        message = "已释放 ${StorageUsage.size(ctx, freed)}"
                    } catch (error: Exception) { message = error.message ?: "清理失败，请重试" }
                    finally { refresh(); working = false }
                }
            }) { Text("清理") } },
            dismissButton = { TextButton(onClick = { confirmation = null }) { Text("取消") } })
    }
}

@Composable
internal fun HistoryCleanupDialog(onDismiss: ()->Unit, onCleared: (PlanStore.HistoryCleanup)->Unit) {
    val ctx=LocalContext.current;val scope=rememberCoroutineScope()
    var cutoff by remember { mutableLongStateOf(java.util.Calendar.getInstance().apply {
        add(java.util.Calendar.DAY_OF_YEAR,-7);set(java.util.Calendar.HOUR_OF_DAY,0);set(java.util.Calendar.MINUTE,0);set(java.util.Calendar.SECOND,0);set(java.util.Calendar.MILLISECOND,0)
    }.timeInMillis) }
    var all by remember { mutableStateOf(false) }
    var records by remember { mutableStateOf(PlanStore.history(ctx)) }
    var busy by remember { mutableStateOf(false) };var error by remember { mutableStateOf("") }
    val push by PushService.status.collectAsState()
    LaunchedEffect(push.running) { records=PlanStore.history(ctx) }
    val historyFiles by produceState(0) {
        value=withContext(Dispatchers.IO) { StorageUsage.snapshot(ctx).entries.first { it.group==StorageUsage.Group.HISTORY }.count }
    }
    val count=records.count { all || it.ts<cutoff }
    val date=java.text.SimpleDateFormat("yyyy-MM-dd",java.util.Locale.CHINA).format(java.util.Date(cutoff))
    val time=java.text.SimpleDateFormat("HH:mm",java.util.Locale.CHINA).format(java.util.Date(cutoff))
    AlertDialog(onDismissRequest={if(!busy)onDismiss()},title={Text("清理发送历史")},text={Column {
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            FilterChip(selected=!all,onClick={if(!busy)all=false},label={Text("时间之前")})
            FilterChip(selected=all,onClick={if(!busy)all=true},label={Text("全部")})
        }
        if(!all) {
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                TextButton(enabled=!busy,onClick={
                    val c=java.util.Calendar.getInstance().apply { timeInMillis=cutoff }
                    android.app.DatePickerDialog(ctx,{_,year,month,day->
                        cutoff=java.util.Calendar.getInstance().apply { timeInMillis=cutoff;set(year,month,day) }.timeInMillis
                    },c.get(java.util.Calendar.YEAR),c.get(java.util.Calendar.MONTH),c.get(java.util.Calendar.DAY_OF_MONTH)).apply {
                        datePicker.maxDate=System.currentTimeMillis()
                    }.show()
                }){Text(date)}
                TextButton(enabled=!busy,onClick={
                    val c=java.util.Calendar.getInstance().apply { timeInMillis=cutoff }
                    android.app.TimePickerDialog(ctx,{_,hour,minute->
                        cutoff=java.util.Calendar.getInstance().apply { timeInMillis=cutoff;set(java.util.Calendar.HOUR_OF_DAY,hour);set(java.util.Calendar.MINUTE,minute) }.timeInMillis
                    },c.get(java.util.Calendar.HOUR_OF_DAY),c.get(java.util.Calendar.MINUTE),true).show()
                }){Text(time)}
            }
            Text("仅清理所选时间之前的记录，不含该时刻。",style=MaterialTheme.typography.bodySmall)
        }
        Text("将删除 $count 条记录及不再被使用的卡面、编辑快照，无法恢复。相册原件与保留记录共用的素材不删除。",style=MaterialTheme.typography.bodySmall)
        if(push.running)Text("请等待当前推送结束",color=StudioMuted)
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(error.isNotBlank())Text(error,color=MaterialTheme.colorScheme.error)
    }},confirmButton={TextButton(enabled=(count>0 || all&&historyFiles>0)&&!busy&&!push.running,onClick={
        busy=true
        scope.launch {
            try {val result=withContext(Dispatchers.IO){
                if(all)PlanStore.HistoryCleanup(PlanStore.history(ctx).size,StorageUsage.clear(ctx,StorageUsage.Group.HISTORY))
                else PlanStore.removeHistory(ctx,cutoff)
            };onCleared(result)}
            catch(cancelled: CancellationException){throw cancelled}
            catch(failure: Exception){error=failure.message?:"清理失败";records=PlanStore.history(ctx)}
            finally{busy=false}
        }
    }){Text("清理 $count 条")}},dismissButton={TextButton(enabled=!busy,onClick=onDismiss){Text("取消")}})
}
