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
    enum class Group(val title: String, val detail: String, val canClear: Boolean = true) {
        TEMP("临时缓存", "预览、网络图片等临时文件，需要时会重新生成。"),
        UPDATES("下载的安装包", "已下载的升级包，清理后需要重新下载。"),
        OFFLINE("离线场景缓存", "已生成的在线场景与云端临时卡面，清理后需联网重新获取。"),
        HISTORY("发送历史", "发送记录对应的卡面、编辑源和保留的原图。"),
        FAVORITES("收藏的卡片", "独立保存的收藏卡面与原素材。清理会移除全部收藏，不影响发送历史和相册。"),
        MATERIALS("照片和图片素材", "导入的照片副本、拍摄信息、壁纸及生成的图片。", canClear = false),
        INTERNAL("配置和内部数据", "卡片、计划、网页组件及使用中的临时文件。", canClear = false),
    }

    data class Entry(val group: Group, val bytes: Long, val count: Int)
    data class Snapshot(val installed: Long, val entries: List<Entry>) {
        val data: Long = entries.sumOf { it.bytes }
        val total: Long = installed + data
    }

    private data class StoredFile(val file: File, val bytes: Long, val group: Group)

    private fun walk(file: File): Sequence<File> = sequence {
        if (Files.isSymbolicLink(file.toPath())) return@sequence
        if (file.isDirectory) {
            for (child in file.listFiles().orEmpty()) yieldAll(walk(child))
        } else if (file.isFile) {
            yield(file)
        }
    }

    private val offlineName = Regex(
        "(?:online-source-[a-z]+\\.json|online-(?:card|music|movie|series|manga|acg|english|idiom|rates|holidays|earthquake|television)\\.png)(?:\\.(?:bak|new))?"
    )

    private fun inventory(ctx: Context): Sequence<StoredFile> {
        val data = ctx.dataDir.canonicalFile
        val files = ctx.filesDir.canonicalFile
        val cache = ctx.cacheDir.canonicalFile
        val externalCaches = ctx.externalCacheDirs.filterNotNull().map(File::getCanonicalFile)
        val roots = listOf(data, files, cache, ctx.codeCacheDir.canonicalFile, ctx.noBackupFilesDir.canonicalFile) +
            externalCaches + ctx.getExternalFilesDirs(null).filterNotNull().map(File::getCanonicalFile)
        val installed = apkFiles(ctx).toSet()
        val updates = File(cache, "updates")
        val historyCards = File(files, "sent-cards").toPath()
        val historySources = File(files, "sent-edit-sources").toPath()
        val photos = File(files, "photos").toPath()
        val artworks = File(files, "artworks").toPath()
        val cutoff = System.currentTimeMillis() - 86_400_000L

        return roots.distinct().filter { root ->
            roots.none { it != root && root.toPath().startsWith(it.toPath()) }
        }.asSequence().flatMap(::walk).filterNot(installed::contains).map { file ->
            val path = file.toPath()
            val inCache = path.startsWith(cache.toPath())
            val group = when {
                path.startsWith(FavoriteCards.directory(ctx).toPath()) -> Group.FAVORITES
                path.startsWith(historyCards) || path.startsWith(historySources) -> Group.HISTORY
                path.startsWith(photos) || path.startsWith(artworks) -> Group.MATERIALS
                path.startsWith(updates.toPath()) -> Group.UPDATES
                inCache && file.name.startsWith("cloud-scene-") ||
                    file.parentFile == files && offlineName.matches(file.name) -> Group.OFFLINE
                inCache || externalCaches.any { path.startsWith(it.toPath()) } -> {
                    val recentTransfer = file.lastModified() > cutoff &&
                        (file.name.startsWith("push_") || file.name.startsWith("replay_") || file.parentFile?.name == "cam")
                    if (recentTransfer) Group.INTERNAL else Group.TEMP
                }
                else -> Group.INTERNAL
            }
            StoredFile(file, file.length(), group)
        }
    }

    private fun apkFiles(ctx: Context): List<File> =
        (listOf(ctx.applicationInfo.sourceDir) + ctx.applicationInfo.splitSourceDirs.orEmpty())
            .map { File(it).canonicalFile }.distinct()

    fun snapshot(ctx: Context): Snapshot {
        val bytes = LongArray(Group.entries.size)
        val counts = IntArray(Group.entries.size)
        inventory(ctx).forEach {
            bytes[it.group.ordinal] += it.bytes
            counts[it.group.ordinal]++
        }
        return Snapshot(apkFiles(ctx).filter(File::isFile).sumOf(File::length),
            Group.entries.map { Entry(it, bytes[it.ordinal], counts[it.ordinal]) })
    }

    fun clear(ctx: Context, group: Group): Long {
        require(group.canClear) { "此类别仅供查看" }
        check(!PushService.status.value.running) { "请等待当前推送结束后再清理" }
        val files = inventory(ctx).filter { it.group == group }.toList()
        val roots = (listOf(ctx.cacheDir, ctx.filesDir) + ctx.externalCacheDirs.filterNotNull())
            .map { it.canonicalFile.toPath() }
        var released = when(group) {
            Group.HISTORY -> PlanStore.removeHistory(ctx, null).bytes
            Group.FAVORITES -> FavoriteCards.clear(ctx)
            else -> 0L
        }
        var failed = false
        for ((file, bytes) in files) {
            if (!file.exists()) continue
            if (roots.none { file.canonicalFile.toPath().startsWith(it) } || Files.isSymbolicLink(file.toPath())) {
                failed = true
            } else if (file.delete()) {
                released += bytes
            } else if (file.exists()) {
                failed = true
            }
        }
        check(!failed) { "部分文件仍在使用，请稍后重试" }
        return released
    }

    fun size(ctx: Context, bytes: Long): String = Formatter.formatFileSize(ctx, bytes)
}

@Composable
internal fun StorageUsageCard(activePhotoPaths: () -> List<String> = { emptyList() }) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val push by PushService.status.collectAsState()
    var stats by remember { mutableStateOf<StorageUsage.Snapshot?>(null) }
    var working by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf<StorageUsage.Group?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    var scanError by remember { mutableStateOf("") }
    var scanGeneration by remember { mutableIntStateOf(0) }
    var historyDialog by remember { mutableStateOf(false) }
    var photoPreview by remember { mutableStateOf<PhotoMaterialCleanup.Preview?>(null) }
    val currentPaths by rememberUpdatedState(activePhotoPaths)
    fun inspectPhotos() {
        working = true
        scope.launch {
            try {
                val paths = currentPaths()
                photoPreview = withContext(Dispatchers.IO) { PhotoMaterialCleanup.preview(ctx, paths) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                message = "无法检查图片素材，请重试"
            } finally {
                working = false
            }
        }
    }
    suspend fun refresh() {
        val generation=++scanGeneration
        refreshing = true
        scanError = ""
        try {
            val latest = withContext(Dispatchers.IO) { StorageUsage.snapshot(ctx) }
            if (generation == scanGeneration) stats = latest
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            if (generation == scanGeneration) scanError = "统计失败，请重试"
        } finally {
            if (generation == scanGeneration) refreshing = false
        }
    }
    LaunchedEffect(push.running) { if (!push.running) refresh() }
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
            Text("文件合计 ${StorageUsage.size(ctx, data.total)}", style = MaterialTheme.typography.bodyMedium)
            Text("已安装 APK ${StorageUsage.size(ctx, data.installed)} · 应用数据 ${StorageUsage.size(ctx, data.data)}",
                style = MaterialTheme.typography.bodySmall, color = StudioMuted)
            Text("应用数据为下方各项之和，按应用可读取的文件大小统计。",
                style = MaterialTheme.typography.bodySmall, color = StudioMuted)
            data.entries.forEach { entry ->
                Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(entry.group.title, style = MaterialTheme.typography.bodyMedium)
                        Text("${StorageUsage.size(ctx, entry.bytes)} · ${entry.count} 个文件",
                            style = MaterialTheme.typography.bodySmall, color = StudioMuted)
                    }
                    if (entry.group == StorageUsage.Group.MATERIALS) {
                        TextButton(enabled = !working && !refreshing && !push.running,
                            onClick = ::inspectPhotos) { Text("管理") }
                    } else if (entry.group.canClear) {
                        TextButton(enabled = !working && !refreshing && !push.running &&
                            (entry.count > 0 || entry.group == StorageUsage.Group.HISTORY && PlanStore.history(ctx).isNotEmpty()),
                            onClick = {
                                if (entry.group == StorageUsage.Group.HISTORY) historyDialog = true
                                else confirmation = entry.group
                            }) { Text("清理") }
                    } else {
                        Text("仅统计", style = MaterialTheme.typography.bodySmall, color = StudioMuted)
                    }
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        } ?: Text(scanError.ifBlank { "正在统计存储占用…" }, color = StudioMuted)
        if (scanError.isNotBlank() && stats != null) {
            Text("显示上次统计 · $scanError", style = MaterialTheme.typography.bodySmall, color = StudioMuted)
        }
        if (working || refreshing) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (push.running) Text("推送期间暂停清理", style = MaterialTheme.typography.bodySmall, color = StudioMuted)
        if (message.isNotBlank()) Text(message, style = MaterialTheme.typography.bodySmall)
    }
    if(historyDialog)HistoryCleanupDialog(onDismiss={historyDialog=false},onCleared={result->
        historyDialog=false
        message="已清理 ${result.removed} 条历史，释放 ${StorageUsage.size(ctx,result.bytes)}"
        scope.launch { refresh() }
    })
    photoPreview?.let { shown ->
        AlertDialog(
            onDismissRequest = { photoPreview = null },
            title = { Text("管理照片和图片素材") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("导入的照片副本 ${StorageUsage.size(ctx, shown.photos)}")
                    Text("壁纸和生成图片 ${StorageUsage.size(ctx, shown.artworks)}")
                    Text(if (shown.candidates.isEmpty()) "目前没有可清理的闲置副本"
                        else "可释放 ${StorageUsage.size(ctx, shown.reclaimable)} · ${shown.candidates.size} 个文件（含 ${shown.imageCount} 张图片）")
                    Text("清理 24 小时前且已无引用的应用内副本。当前编辑、轮播、自定义卡片和发送历史使用的素材会保留。",
                        style = MaterialTheme.typography.bodySmall, color = StudioMuted)
                }
            },
            confirmButton = {
                if (shown.candidates.isNotEmpty()) TextButton(enabled = !working && !push.running, onClick = {
                    photoPreview = null
                    working = true
                    scope.launch {
                        try {
                            val paths = currentPaths()
                            val result = withContext(Dispatchers.IO) { PhotoMaterialCleanup.clean(ctx, shown, paths) }
                            message = "已释放 ${StorageUsage.size(ctx, result.bytes)}" +
                                if (result.skipped + result.failed > 0) " · 保留 ${result.skipped + result.failed} 个文件" else ""
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (error: Exception) {
                            message = error.message ?: "清理失败，请重试"
                        } finally {
                            try { refresh() } finally { working = false }
                        }
                    }
                }) { Text("清理闲置副本") }
            },
            dismissButton = { TextButton(onClick = { photoPreview = null }) { Text("关闭") } },
        )
    }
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
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (error: Exception) {
                        message = error.message ?: "清理失败，请重试"
                    } finally {
                        try { refresh() } finally { working = false }
                    }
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
