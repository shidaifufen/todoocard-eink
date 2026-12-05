package com.shidaifufen.todocard

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** 每日计划 / 间隔推送 / 时间轴 / 历史 —— 统一视觉：卡片分组 + 标准时间选择器 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PlanScreen(ctx: android.content.Context, boards: List<CloudBoards.Board>, onReplay: (PlanStore.Hist) -> Unit,
                        onEdit: (PlanStore.Hist) -> Unit) {
    PlanStore.init(ctx)
    val boardChoices = boards.map { it.planKey to it.title }
    val boardNames = boardChoices.toMap()
    fun name(key: String) = boardNames[key] ?: CardSelection.name(ctx, key)
    var fixed by remember { mutableStateOf(PlanStore.fixed(ctx)) }
    var itvs by remember { mutableStateOf(PlanStore.intervals(ctx)) }
    var hist by remember { mutableStateOf(PlanStore.history(ctx)) }
    var selected by remember { mutableStateOf<PlanStore.Hist?>(null) }
    var allHistory by remember { mutableStateOf(false) }
    var cleaningHistory by remember { mutableStateOf(false) }
    var showFavorites by remember { mutableStateOf(false) }
    var favoriteRevision by remember { mutableIntStateOf(0) }
    var favoriteBusy by remember { mutableStateOf(false) }
    var favoriteMessage by remember { mutableStateOf("") }
    val favoriteScope = rememberCoroutineScope()
    val pushState by PushService.status.collectAsState()
    LaunchedEffect(pushState.running) { hist = PlanStore.history(ctx) }

    var editFixed by remember { mutableStateOf<Int?>(null) }   // null=关闭, -1=新增, >=0 编辑
    var editItv by remember { mutableStateOf<Int?>(null) }

    Column(
        Modifier.fillMaxSize().background(StudioBackground).verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
    ) {
        Spacer(Modifier.height(12.dp))
        Text("计划", fontSize = 24.sp, fontWeight = FontWeight.Bold)
        Text("按时间自动更新卡片", fontSize = 12.sp, color = StudioMuted)
        Spacer(Modifier.height(18.dp))
        PlanReadiness(ctx)
        TimelineCard(fixed, itvs, hist, onRefresh = { hist = PlanStore.history(ctx) })

        SectionCard(title = "每日计划", action = {
            FilledTonalButton(onClick = { editFixed = -1 }) { Text("新增", fontSize = 13.sp) }
        }) {
            if (fixed.isEmpty()) {
                Text("还没有计划，点右上「新增」", fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            fixed.forEachIndexed { i, f ->
                PlanRow(
                    time = f.time,
                    title = name(f.template),
                    enabled = f.enabled,
                    onToggle = { v ->
                        fixed = fixed.toMutableList().also { it[i] = f.copy(enabled = v) }
                        PlanStore.saveFixed(ctx, fixed); SchedulerWorker.schedule(ctx)
                    },
                    onEdit = { editFixed = i },
                )
            }
        }

        Spacer(Modifier.height(10.dp))
        SectionCard(title = "间隔推送", action = {
            FilledTonalButton(onClick = { editItv = -1 }) { Text("新增", fontSize = 13.sp) }
        }) {
            if (itvs.isEmpty()) {
                Text("例如：工作日 09:00–22:00 每 60 分钟", fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            itvs.forEachIndexed { i, t ->
                val days = when (t.days) { "workday" -> "工作日"; "weekend" -> "周末"; else -> "每天" }
                val cards = if (t.templates.size == 1) name(t.templates.first()) else "从 ${t.templates.size} 张卡片中随机推送"
                PlanRow(
                    time = "${t.start}–${t.end}",
                    title = "每 ${t.everyMin} 分钟 · $days · $cards",
                    enabled = t.enabled,
                    onToggle = { v ->
                        itvs = itvs.toMutableList().also { it[i] = t.copy(enabled = v) }
                        PlanStore.saveIntervals(ctx, itvs); SchedulerWorker.schedule(ctx)
                    },
                    onEdit = { editItv = i },
                )
            }
        }

        Spacer(Modifier.height(10.dp))
        SectionCard(title = "发送历史", action = {
            TextButton(enabled=hist.isNotEmpty()&&!pushState.running,onClick={cleaningHistory=true}) {Text("清理",fontSize=13.sp)}
            TextButton(onClick = { hist = PlanStore.history(ctx) }) { Text("刷新", fontSize = 13.sp) }
        }) {
            if (hist.isEmpty()) Text("还没有发送记录", fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text("点击记录可再次编辑或重新推送。", fontSize = 11.sp, color = StudioMuted)
            TextButton(onClick={showFavorites=true}) { Text("收藏的卡片") }
            hist.takeLast(if (allHistory) 200 else 10).reversed().forEach { h ->
                Column {
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(SimpleDateFormat("MM-dd HH:mm", Locale.CHINA).format(Date(h.ts)),
                        fontSize = 12.sp, modifier = Modifier.width(96.dp))
                    if (HistoryCards.file(ctx, h.snapshot) != null) {
                        TextButton(onClick = { selected = h }, modifier = Modifier.weight(1f),
                            contentPadding = PaddingValues(0.dp)) {
                            Text(name(h.template) + " · 查看图片", fontSize = 12.sp,
                                textDecoration = TextDecoration.Underline)
                        }
                    } else Text(name(h.template), fontSize = 12.sp, modifier = Modifier.weight(1f))
                    Text(if (h.ok) "✓ ${h.seconds}s" else "✕", fontSize = 12.sp,
                        color = if (h.ok) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error)
                }
                Text(h.msg, fontSize = 11.sp, color = StudioMuted, modifier = Modifier.padding(bottom = 6.dp))
                }
            }
            if (hist.size > 10) TextButton(onClick = { allHistory = !allHistory }) {
                Text(if (allHistory) "收起记录" else "查看全部 ${hist.size} 条记录")
            }
        }
        Spacer(Modifier.height(16.dp))
    }

    if(cleaningHistory)HistoryCleanupDialog(onDismiss={cleaningHistory=false},onCleared={
        cleaningHistory=false;hist=PlanStore.history(ctx)
    })
    if(showFavorites) FavoriteLibrary(ctx,favoriteRevision,onDismiss={showFavorites=false},onSelect={
        favoriteMessage="";selected=it
    })
    selected?.let { item ->
        val image = HistoryCards.file(ctx, item.snapshot)
        val favorite = remember(item,favoriteRevision) { FavoriteCards.find(ctx,item) }
        AlertDialog(onDismissRequest = { selected = null },
            title = { Text("发送的卡片") },
            text = {
                Column {
                    if (image != null) coil.compose.AsyncImage(model = image, contentDescription = "当次发送的卡片",
                        modifier = Modifier.fillMaxWidth().height(
                            (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp.dp * .42f).coerceAtMost(360.dp)))
                    else Text("图片已不可用")
                    Text(item.msg, fontSize = 12.sp, color = StudioMuted)
                    TextButton(enabled=image!=null&&!favoriteBusy&&!pushState.running,onClick={
                        favoriteBusy=true;favoriteMessage=""
                        favoriteScope.launch {
                            try {
                                withContext(Dispatchers.IO) {
                                    if(favorite==null) FavoriteCards.add(ctx,item,name(item.template))
                                    else FavoriteCards.remove(ctx,favorite.id)
                                }
                                favoriteRevision++
                                favoriteMessage=if(favorite==null)"已独立保存到收藏" else "已取消收藏"
                                if(FavoriteCards.isFavorite(item.snapshot)) selected=null
                            } catch(e: Exception) { favoriteMessage=e.message?:"收藏操作失败" }
                            finally { favoriteBusy=false }
                        }
                    }) { Text(if(favoriteBusy)"正在保存…" else if(favorite!=null)"取消收藏" else "收藏卡片") }
                    if(favoriteMessage.isNotBlank()) Text(favoriteMessage,style=MaterialTheme.typography.bodySmall)
                }
            },
            confirmButton = {
                TextButton(enabled = image != null && !pushState.running,
                    onClick = { selected = null; onReplay(item) }) { Text(if (pushState.running) "正在推送…" else "重新推送原图") }
            },
            dismissButton = {
                Row {
                    TextButton(enabled = (image != null || item.editSource.isNotBlank()) && !pushState.running,
                        onClick = { selected = null; onEdit(item) }) { Text("再次编辑") }
                    TextButton(onClick = { selected = null }) { Text("关闭") }
                }
            })
    }

    // 计划编辑弹窗
    editFixed?.let { idx ->
        val existing = if (idx >= 0) fixed[idx] else PlanStore.Fixed("08:00", "summary")
        PlanEditDialog(
            initial = existing,
            boards = boardChoices,
            title = if (idx >= 0) "编辑计划" else "新增计划",
            onDismiss = { editFixed = null },
            onConfirm = { item ->
                fixed = PlanStore.byExecutionTime(if (idx >= 0) fixed.toMutableList().also { it[idx] = item } else fixed + item)
                PlanStore.saveFixed(ctx, fixed); SchedulerWorker.schedule(ctx)
                editFixed = null
            },
            onDelete = if (idx >= 0) {
                {
                    fixed = fixed.toMutableList().also { it.removeAt(idx) }
                    PlanStore.saveFixed(ctx, fixed); SchedulerWorker.schedule(ctx)
                    editFixed = null
                }
            } else null,
        )
    }

    editItv?.let { idx ->
        val existing = if (idx >= 0) itvs[idx] else PlanStore.Interval(60, "09:00", "22:00", "all", "summary")
        IntervalEditDialog(
            initial = existing,
            boards = boardChoices,
            title = if (idx >= 0) "编辑间隔推送" else "新增间隔推送",
            onDismiss = { editItv = null },
            onConfirm = { item ->
                itvs = if (idx >= 0) itvs.toMutableList().also { it[idx] = item } else itvs + item
                PlanStore.saveIntervals(ctx, itvs); SchedulerWorker.schedule(ctx)
                editItv = null
            },
            onDelete = if (idx >= 0) {
                {
                    itvs = itvs.toMutableList().also { it.removeAt(idx) }
                    PlanStore.saveIntervals(ctx, itvs); SchedulerWorker.schedule(ctx)
                    editItv = null
                }
            } else null,
        )
    }
}

@Composable
internal fun SectionCard(title: String, action: @Composable (() -> Unit)? = null,
                        content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().animateContentSize(tween(180))) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.weight(1f))
                action?.invoke()
            }
            Spacer(Modifier.height(8.dp))
            content()
            Spacer(Modifier.height(12.dp))
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    }
}

@Composable
private fun PlanRow(time: String, title: String, enabled: Boolean,
                    onToggle: (Boolean) -> Unit, onEdit: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable { onEdit() }.padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Text(time, fontSize = 14.sp, fontWeight = FontWeight.Medium, modifier = Modifier.width(104.dp))
        Text(title, fontSize = 12.sp, modifier = Modifier.weight(1f),
            color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
        Switch(enabled, onToggle, Modifier.height(28.dp))
    }
}

/** 时间选择：点击按钮弹 Material3 钟表（24 小时制） */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TimeField(label: String, value: String, onChange: (String) -> Unit) {
    var showPicker by remember { mutableStateOf(false) }
    val parts = value.split(":")
    val state = rememberTimePickerState(
        initialHour = parts.getOrNull(0)?.toIntOrNull() ?: 8,
        initialMinute = parts.getOrNull(1)?.toIntOrNull() ?: 0,
        is24Hour = true,
    )
    OutlinedButton(onClick = { showPicker = true }, shape = RoundedCornerShape(8.dp)) {
        Text("$label  $value", fontSize = 13.sp)
    }
    if (showPicker) {
        AlertDialog(
            onDismissRequest = { showPicker = false },
            confirmButton = {
                TextButton(onClick = {
                    onChange("%02d:%02d".format(state.hour, state.minute)); showPicker = false
                }) { Text("确定") }
            },
            dismissButton = { TextButton(onClick = { showPicker = false }) { Text("取消") } },
            text = { TimePicker(state = state) },
        )
    }
}

@Composable
private fun TemplatePicker(current: String, boards: List<Pair<String, String>>, onPick: (String) -> Unit) {
    if (boards.isNotEmpty()) {
        Text("我的云端看板", fontSize = 12.sp)
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            boards.forEach { (key, name) ->
                FilterChip(selected = current == key, onClick = { onPick(key) }, label = { Text(name, fontSize = 12.sp) })
            }
        }
        Text("内置卡片", fontSize = 12.sp)
    }
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        (TEMPLATES.filter { it.first != "online" || current == "online" }.map {
            it.first to CardSelection.name(androidx.compose.ui.platform.LocalContext.current, it.first)
        } + OnlinePlanCategories).forEach { (key, name) ->
            FilterChip(selected = current == key, onClick = { onPick(key) }, label = { Text(name, fontSize = 12.sp) })
        }
    }
}

@Composable
private fun PlanEditDialog(initial: PlanStore.Fixed, boards: List<Pair<String, String>>, title: String, onDismiss: () -> Unit,
                           onConfirm: (PlanStore.Fixed) -> Unit, onDelete: (() -> Unit)?) {
    var item by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title, fontSize = 16.sp) },
        text = {
            Column {
                TimeField("时间", item.time) { item = item.copy(time = it) }
                Spacer(Modifier.height(10.dp))
                Text("模板", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(4.dp))
                TemplatePicker(item.template, boards) { item = item.copy(template = it) }
                Spacer(Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("启用", fontSize = 13.sp, modifier = Modifier.weight(1f))
                    Switch(item.enabled, { v -> item = item.copy(enabled = v) })
                }
            }
        },
        confirmButton = { TextButton(onClick = { onConfirm(item) }) { Text("保存") } },
        dismissButton = {
            Row {
                onDelete?.let { TextButton(onClick = it) { Text("删除", color = MaterialTheme.colorScheme.error) } }
                TextButton(onClick = onDismiss) { Text("取消") }
            }
        },
    )
}

@Composable
private fun IntervalEditDialog(initial: PlanStore.Interval, boards: List<Pair<String, String>>, title: String, onDismiss: () -> Unit,
                               onConfirm: (PlanStore.Interval) -> Unit, onDelete: (() -> Unit)?) {
    var item by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title, fontSize = 16.sp) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                TimeField("开始", item.start) { item = item.copy(start = it) }
                TimeField("结束", item.end) { item = item.copy(end = it) }
                Spacer(Modifier.height(10.dp))
                Text("间隔 ${item.everyMin} 分钟", fontSize = 13.sp)
                Slider(value = item.everyMin.toFloat(), onValueChange = {
                    item = item.copy(everyMin = it.toInt().coerceIn(5, 240))
                }, valueRange = 5f..240f)
                Spacer(Modifier.height(6.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("all" to "每天", "workday" to "工作日", "weekend" to "周末").forEach { (k, n) ->
                        FilterChip(selected = item.days == k, onClick = { item = item.copy(days = k) },
                            label = { Text(n, fontSize = 12.sp) })
                    }
                }
                Spacer(Modifier.height(10.dp))
                Text("推送卡片 · 已选 ${item.templates.size} 张", fontSize = 13.sp)
                Text("每次到点随机推送其中一张", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                val missing = initial.templates.filter { key -> key.startsWith("cloud:") && boards.none { it.first == key } }
                val choices = boards.map { (key, title) -> key to "$title · 云端" } +
                    missing.map { it to "已移除的云端看板" } +
                    TEMPLATES.filter { it.first != "online" || "online" in initial.templates }.map {
                        it.first to CardSelection.name(androidx.compose.ui.platform.LocalContext.current, it.first)
                    } + OnlinePlanCategories
                Column(Modifier.heightIn(max = 240.dp).verticalScroll(rememberScrollState())) {
                choices.forEach { (key, name) ->
                    val checked = key in item.templates
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp)
                        .toggleable(checked, role = androidx.compose.ui.semantics.Role.Checkbox, onValueChange = {
                            item = item.copy(templates = if (it) item.templates + key else item.templates - key)
                        }), verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked, onCheckedChange = null, modifier = Modifier.padding(end = 12.dp))
                        Text(name)
                    }
                }
                }
            }
        },
        confirmButton = { TextButton(enabled = item.templates.isNotEmpty(), onClick = { onConfirm(item) }) { Text("保存") } },
        dismissButton = {
            Row {
                onDelete?.let { TextButton(onClick = it) { Text("删除", color = MaterialTheme.colorScheme.error) } }
                TextButton(onClick = onDismiss) { Text("取消") }
            }
        },
    )
}

@Composable
private fun TimelineCard(fixed: List<PlanStore.Fixed>, itvs: List<PlanStore.Interval>,
                         hist: List<PlanStore.Hist>, onRefresh: () -> Unit) {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { now = System.currentTimeMillis(); kotlinx.coroutines.delay(30_000) } }
    val next = planNext(fixed, itvs, now, 48)
    Column(Modifier.fillMaxWidth()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("时间轴", fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.weight(1f))
                TextButton(onClick = onRefresh) { Text("刷新", fontSize = 13.sp) }
            }
            Text("前 24 小时 ~ 后 24 小时 · 白线=现在 · 蓝=计划 · 绿/红=已发送",
                fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(8.dp))
            Canvas(Modifier.fillMaxWidth().height(56.dp)) {
                val start = now - 24 * 3600_000L
                val span = 48 * 3600_000f
                fun xOf(ts: Long) = ((ts - start) / span) * size.width
                drawRect(Color(0xFF12141A), size = size)
                hist.forEach { h ->
                    val x = xOf(h.ts)
                    if (x in 0f..size.width) drawLine(
                        if (h.ok) Color(0xFF2FBF71) else Color(0xFFD9534F),
                        androidx.compose.ui.geometry.Offset(x, size.height * 0.68f),
                        androidx.compose.ui.geometry.Offset(x, size.height), 3f)
                }
                next.forEach { ts ->
                    val x = xOf(ts)
                    if (x in 0f..size.width) drawLine(Color(0xFF4F7CFF),
                        androidx.compose.ui.geometry.Offset(x, size.height * 0.14f),
                        androidx.compose.ui.geometry.Offset(x, size.height * 0.56f), 3f)
                }
                val nx = xOf(now)
                drawLine(Color.White, androidx.compose.ui.geometry.Offset(nx, 0f),
                    androidx.compose.ui.geometry.Offset(nx, size.height), 2f)
            }
            Spacer(Modifier.height(6.dp))
            Text("接下来：${next.take(3).joinToString("   ") { SimpleDateFormat("MM-dd HH:mm", Locale.CHINA).format(Date(it)) }.ifEmpty { "无" }}",
                fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

fun templateName(k: String): String = (TEMPLATES + OnlinePlanCategories).firstOrNull { it.first == k }?.second
    ?: if (k.startsWith("cloud:")) "已移除的云端看板" else k

fun planNext(fixed: List<PlanStore.Fixed>, itvs: List<PlanStore.Interval>,
             now: Long, hours: Int): List<Long> =
    SchedulePlanner.slots(fixed, itvs, now + 1, now + hours * 3600_000L).map { it.at }.distinct()
