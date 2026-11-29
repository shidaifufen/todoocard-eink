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
            check(ctx.getSharedPreferences("plan", 0).edit().putString("hist", "[]").commit()) { "历史记录清理失败" }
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
    suspend fun refresh() { stats = withContext(Dispatchers.IO) { StorageUsage.snapshot(ctx) } }
    LaunchedEffect(Unit) { refresh() }
    SectionCard("存储与缓存", action = {
        TextButton(enabled = !working, onClick = { scope.launch { refresh() } }) { Text("刷新") }
    }) {
        stats?.let { data ->
            Text("应用文件 ${StorageUsage.size(ctx, data.data)} · 安装包 ${StorageUsage.size(ctx, data.installed)}",
                style = MaterialTheme.typography.bodyMedium)
            Text("照片原件、相册授权、卡片配置、计划和接口密钥不在清理范围内。",
                style = MaterialTheme.typography.bodySmall, color = StudioMuted)
            data.entries.forEach { entry ->
                Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(entry.group.title, style = MaterialTheme.typography.bodyMedium)
                        Text("${StorageUsage.size(ctx, entry.bytes)} · ${entry.count} 个文件",
                            style = MaterialTheme.typography.bodySmall, color = StudioMuted)
                    }
                    TextButton(enabled = !working && !push.running &&
                        (entry.count > 0 || entry.group == StorageUsage.Group.HISTORY && PlanStore.history(ctx).isNotEmpty()),
                        onClick = { confirmation = entry.group }) { Text("清理") }
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        } ?: Text("正在统计存储占用…", color = StudioMuted)
        if (working) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (push.running) Text("推送期间暂停清理", style = MaterialTheme.typography.bodySmall, color = StudioMuted)
        if (message.isNotBlank()) Text(message, style = MaterialTheme.typography.bodySmall)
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
                    } catch (error: Exception) { message = error.message ?: "清理失败，请重试" }
                    finally { refresh(); working = false }
                }
            }) { Text("清理") } },
            dismissButton = { TextButton(onClick = { confirmation = null }) { Text("取消") } })
    }
}
