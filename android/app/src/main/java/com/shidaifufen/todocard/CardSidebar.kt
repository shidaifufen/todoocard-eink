package com.shidaifufen.todocard

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun CardSidebar(
    boards: List<CloudBoards.Board>,
    selectedKey: String,
    busy: Boolean,
    onSaveBoards: suspend (List<CloudBoards.Board>) -> Unit,
    onSelect: (String) -> Unit,
    onClose: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var config by remember { mutableStateOf(CardSidebarStore.load(ctx)) }
    var sorting by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    var adding by rememberSaveable { mutableStateOf(false) }
    var cloud by rememberSaveable { mutableStateOf(false) }
    var remove by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var draft by remember { mutableStateOf<List<String>?>(null) }
    val boardMap = boards.associateBy { it.id }
    val order = CardSidebarStore.visible(boards.map { it.id }, config)
    val displayed = draft ?: order
    fun title(key: String) = boardMap[key]?.title ?: CardSidebarStore.title(key).orEmpty()
    fun save(next: CardSidebarStore.State) {
        if (saving) return
        saving = true
        error = ""
        scope.launch {
            try {
                withContext(Dispatchers.IO) { CardSidebarStore.save(ctx, next) }
                config = next
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                error = failure.message ?: "保存失败，请重试"
            } finally {
                draft = null
                saving = false
            }
        }
    }
    fun add(key: String) = save(CardSidebarStore.add(config, key, order))
    fun commitSort() {
        draft?.let { save(config.copy(order = (it + config.order).distinct())) }
    }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)
            .height(44.dp).background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = .55f), RoundedCornerShape(8.dp))
            .padding(start = 12.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Search, null, Modifier.size(18.dp), tint = StudioMuted)
            Spacer(Modifier.width(8.dp))
            BasicTextField(query, { query = it }, enabled = !sorting, singleLine = true,
                textStyle = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, color = StudioInk),
                cursorBrush = SolidColor(StudioGreen), modifier = Modifier.weight(1f).fillMaxHeight(),
                decorationBox = { input ->
                    Box(contentAlignment = Alignment.CenterStart) {
                        if (query.isEmpty()) Text("搜索卡片", fontSize = 14.sp, color = StudioMuted)
                        input()
                    }
                })
            if (query.isNotEmpty()) IconButton(onClick = { query = "" }, modifier = Modifier.size(40.dp)) {
                Icon(Icons.Outlined.Close, "清空搜索", Modifier.size(18.dp), tint = StudioMuted)
            }
        }
        Row(Modifier.fillMaxWidth().padding(start = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("切换卡片", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
            IconButton(onClick = onClose) { Icon(Icons.Outlined.Close, "收起侧栏") }
        }
        Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            FilledTonalButton(onClick = { cloud = true }, enabled = !busy && !saving,
                modifier = Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 10.dp)) {
                Text("云端看板", maxLines = 1)
            }
            IconButton(onClick = { adding = true }, enabled = !busy && !saving) {
                Icon(Icons.Outlined.Add, "添加卡片")
            }
            TextButton(enabled = !saving && !busy, onClick = {
                if (sorting) commitSort() else { query = ""; draft = order }
                sorting = !sorting
            }) { Text(if (sorting) "完成" else "排序") }
        }
        if (sorting) Text("长按卡片拖动排序", style = MaterialTheme.typography.bodySmall,
            color = StudioMuted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
        if (saving) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (error.isNotBlank()) Text(error, color = StudioRed, modifier = Modifier.padding(horizontal = 16.dp))
        val matches = if (sorting || query.isBlank()) displayed else displayed.filter {
            (title(it) + if (CardSidebarStore.category(it) == "manga") "动漫 漫画" else "")
                .contains(query.trim(), ignoreCase = true)
        }
        SidebarCardList(matches, selectedKey, sorting, !busy && !saving,
            search = query,
            title = ::title,
            onSelect = { onSelect(it); onClose() },
            onRemove = { remove = it },
            onMove = { key, target -> draft = CardSidebarStore.move(draft ?: order, key, target) },
            onDrop = ::commitSort,
            modifier = Modifier.weight(1f))
    }

    remove?.let { key ->
        AlertDialog(onDismissRequest = { remove = null }, title = { Text("移除「${title(key)}」？") },
            text = { Text("仅从卡片侧栏移除，内容和定时计划会保留。需要时可在「添加卡片」里加回来。") },
            confirmButton = { TextButton(onClick = {
                save(CardSidebarStore.remove(config, key))
                remove = null
                if (selectedKey == key) order.firstOrNull { it != key }?.let(onSelect)
            }) { Text("移除") } },
            dismissButton = { TextButton(onClick = { remove = null }) { Text("取消") } })
    }
    if (adding) SidebarAddDialog(boards, order, !saving, onAdd = ::add,
        onCloud = { adding = false; cloud = true }, onDismiss = { adding = false })
    if (cloud) CloudBoardManager(boards, onSaveBoards,
        onSort = { cloud = false; query = ""; draft = order; sorting = true },
        onAdded = { keys ->
            var next = config
            keys.forEach { next = CardSidebarStore.add(next, it, CardSidebarStore.visible(boards.map { b -> b.id }, next)) }
            save(next)
        },
        onDismiss = { cloud = false })
}

@Composable
private fun SidebarAddDialog(
    boards: List<CloudBoards.Board>, visible: List<String>, enabled: Boolean,
    onAdd: (String) -> Unit, onCloud: () -> Unit, onDismiss: () -> Unit,
) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var query by rememberSaveable { mutableStateOf("") }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxWidth().fillMaxHeight(.82f).padding(horizontal = 16.dp),
            shape = MaterialTheme.shapes.extraLarge) {
            Column(Modifier.padding(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("添加卡片", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                    IconButton(onClick = onDismiss) { Icon(Icons.Outlined.Close, "关闭添加卡片") }
                }
                OutlinedTextField(query, { query = it }, placeholder = { Text("搜索名称") },
                    leadingIcon = { Icon(Icons.Outlined.Search, null) }, singleLine = true,
                    shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth())
                TabRow(tab, modifier = Modifier.padding(top = 8.dp)) {
                    listOf("常用", "在线类别", "已存看板").forEachIndexed { index, label ->
                        Tab(selected = tab == index, onClick = { tab = index }, text = { Text(label, maxLines = 1) })
                    }
                }
                val entries = when (tab) {
                    0 -> TEMPLATES
                    1 -> CardSidebarStore.scenes.map { CardSidebarStore.sceneKey(it.first) to it.second }
                    else -> boards.map { it.id to it.title }
                }.filter { it.second.contains(query.trim(), ignoreCase = true) }
                if (tab == 1) Text("把常用类别独立放到侧栏，原「在线场景」入口保留。",
                    style = MaterialTheme.typography.bodySmall, color = StudioMuted, modifier = Modifier.padding(vertical = 10.dp))
                LazyColumn(Modifier.weight(1f)) {
                    if (entries.isEmpty()) item {
                        Text(if (tab == 2 && boards.isEmpty()) "还没有已存看板，可从云端添加或导入。" else "没有匹配的卡片",
                            color = StudioMuted, modifier = Modifier.padding(vertical = 24.dp))
                    }
                    items(entries, key = { it.first }) { (key, name) ->
                        val added = key in visible
                        ListItem(headlineContent = { Text(name, maxLines = 2) },
                            trailingContent = {
                                TextButton(enabled = enabled && !added, onClick = { onAdd(key) },
                                    contentPadding = PaddingValues(horizontal = 10.dp)) {
                                    if (added) Icon(Icons.Outlined.Check, null, Modifier.size(16.dp))
                                    Text(if (added) "已添加" else "添加")
                                }
                            })
                    }
                }
                OutlinedButton(onClick = onCloud, modifier = Modifier.fillMaxWidth()) { Text("浏览云端看板 / 导入") }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SidebarCardList(
    keys: List<String>, selected: String, sorting: Boolean, enabled: Boolean, search: String,
    title: (String) -> String,
    onSelect: (String) -> Unit, onRemove: (String) -> Unit,
    onMove: (String, String) -> Unit, onDrop: () -> Unit, modifier: Modifier = Modifier,
) {
    val list = rememberLazyListState()
    LaunchedEffect(search) { if (search.isNotBlank()) list.scrollToItem(0) }
    val haptics = LocalHapticFeedback.current
    val edge = with(LocalDensity.current) { 54.dp.toPx() }
    val speed = with(LocalDensity.current) { 14.dp.toPx() }
    var dragging by remember { mutableStateOf<String?>(null) }
    var pointerY by remember { mutableFloatStateOf(0f) }
    var touchOffset by remember { mutableFloatStateOf(0f) }
    val latestKeys by rememberUpdatedState(keys)
    val move by rememberUpdatedState(onMove)
    val drop by rememberUpdatedState(onDrop)
    fun reorder() {
        val key = dragging ?: return
        val info = list.layoutInfo.visibleItemsInfo
        // Wait for the previous move to be laid out before considering another one.
        if (info.any { latestKeys.getOrNull(it.index) != it.key }) return
        val dragged = info.find { it.key == key } ?: return
        val center = pointerY - touchOffset + dragged.size / 2f
        val target = info.firstOrNull { center >= it.offset && center < it.offset + it.size && it.key != key }
        if (target != null) {
            // Keep the viewport fixed when the first visible key changes position.
            list.requestScrollToItem(list.firstVisibleItemIndex, list.firstVisibleItemScrollOffset)
            move(key, target.key as String)
        }
    }
    LaunchedEffect(dragging) {
        while (dragging != null) {
            val top = list.layoutInfo.viewportStartOffset
            val bottom = list.layoutInfo.viewportEndOffset
            val amount = when {
                pointerY < top + edge -> -speed * ((top + edge - pointerY) / edge).coerceIn(0f, 1f)
                pointerY > bottom - edge -> speed * ((pointerY - bottom + edge) / edge).coerceIn(0f, 1f)
                else -> 0f
            }
            if (amount != 0f) list.scrollBy(amount)
            reorder()
            delay(16)
        }
    }
    LazyColumn(state = list, modifier = modifier.fillMaxWidth().pointerInput(sorting, enabled) {
        if (sorting && enabled) detectDragGesturesAfterLongPress(
            onDragStart = { point ->
                val hit = list.layoutInfo.visibleItemsInfo.firstOrNull { point.y >= it.offset && point.y < it.offset + it.size }
                if (hit != null) {
                    dragging = hit.key as String
                    pointerY = point.y
                    touchOffset = point.y - hit.offset
                    haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                }
            },
            onDrag = { change, delta -> change.consume(); pointerY += delta.y; reorder() },
            onDragEnd = { dragging = null; drop() },
            onDragCancel = { dragging = null; drop() },
        )
    }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp)) {
        if (keys.isEmpty()) item {
            Text("没有卡片，点击「添加卡片」加入常用内容。", color = StudioMuted,
                modifier = Modifier.padding(12.dp))
        }
        items(keys, key = { it }) { key ->
            val name = title(key)
            val active = selected == key
            val isDragging = dragging == key
            val item = if (isDragging) list.layoutInfo.visibleItemsInfo.find { it.key == key } else null
            val background = when {
                isDragging -> MaterialTheme.colorScheme.surfaceVariant
                active && !sorting -> MaterialTheme.colorScheme.secondaryContainer
                else -> MaterialTheme.colorScheme.surface.copy(alpha = 0f)
            }
            val index = keys.indexOf(key)
            Row(Modifier.fillMaxWidth().zIndex(if (isDragging) 1f else 0f)
                .graphicsLayer { translationY = if (isDragging && item != null) pointerY - touchOffset - item.offset else 0f }
                .clip(MaterialTheme.shapes.extraLarge)
                .background(background, MaterialTheme.shapes.extraLarge)
                .combinedClickable(enabled = enabled && !sorting, onClick = { onSelect(key) },
                    onLongClickLabel = "从侧栏移除", onLongClick = {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        onRemove(key)
                    })
                .semantics {
                    customActions = if (sorting) listOfNotNull(
                        if (index > 0) CustomAccessibilityAction("上移") { move(key, keys[index - 1]); drop(); true } else null,
                        if (index < keys.lastIndex) CustomAccessibilityAction("下移") { move(key, keys[index + 1]); drop(); true } else null,
                    ) else listOf(CustomAccessibilityAction("从侧栏移除") { onRemove(key); true })
                }
                .heightIn(min = if (sorting) 48.dp else 56.dp).padding(horizontal = 16.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (sorting) Icon(Icons.Outlined.DragHandle, "长按拖动$name", tint = StudioMuted, modifier = Modifier.size(20.dp))
                Text(name, Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodyLarge,
                    color = if (active && !sorting) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurfaceVariant)

            }
        }
    }
}
