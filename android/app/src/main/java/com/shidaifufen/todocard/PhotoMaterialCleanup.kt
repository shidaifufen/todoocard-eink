package com.shidaifufen.todocard

import android.content.Context
import android.net.Uri
import java.io.File
import java.nio.file.Files

internal object PhotoMaterialCleanup {
    private const val RECENT_MS = 86_400_000L
    private val importName = Regex("p_-?[0-9]+[.]jpg")
    private val artworkName = Regex("(bing|ai)_-?[0-9]+[.]jpg")

    data class FileStamp(val file: File, val bytes: Long, val modified: Long)
    data class Preview(
        val photos: Long,
        val artworks: Long,
        val candidates: List<FileStamp>,
        val imageCount: Int,
    ) {
        val reclaimable = candidates.sumOf { it.bytes }
    }
    data class Result(val bytes: Long, val skipped: Int, val failed: Int)

    private fun retained(ctx: Context, activePaths: List<String>): Set<String> = buildSet {
        fun retain(raw: String?) {
            if (raw.isNullOrBlank()) return
            runCatching { File(raw).canonicalPath }.getOrNull()?.let(::add)
        }
        fun retainCard(card: Render.Card) {
            card.customBlocks.forEach { retain(it.imagePath) }
        }
        activePaths.forEach(::retain)
        retain(PlanStore.lastPhoto)
        retain(ImageSources.cached(ctx, "bing"))
        retain(ImageSources.cached(ctx, "ai"))
        retainCard(PlanStore.card(ctx))
        for (raw in PlanStore.albums(ctx)) {
            val uri = Uri.parse(raw)
            if (uri.scheme == "file") retain(uri.path)
        }
        for (id in PlanStore.history(ctx).map { it.editSource }.filter(String::isNotBlank).distinct()) {
            val source = HistoryDrafts.read(ctx, id) ?: continue
            when (source.optString("kind")) {
                "photo" -> retain(source.optString("path"))
                in LayoutPack.kinds -> retainCard(PlanStore.decodeCard(source.optString("card")))
            }
        }
    }

    fun preview(ctx: Context, activePaths: List<String>, now: Long = System.currentTimeMillis()): Preview {
        val root = ctx.filesDir.canonicalFile
        val protected = retained(ctx, activePaths)
        val candidates = mutableListOf<FileStamp>()
        var photos = 0L
        var artworks = 0L
        var imageCount = 0
        for ((directoryName, pattern) in listOf("photos" to importName, "artworks" to artworkName)) {
            val directory = File(root, directoryName)
            if (Files.isSymbolicLink(directory.toPath()) || directory.canonicalFile != directory) continue
            val files = directory.listFiles().orEmpty().filter { it.isFile && !Files.isSymbolicLink(it.toPath()) }
            val stamps = files.map { FileStamp(it, it.length(), it.lastModified()) }
            if (directoryName == "photos") photos = stamps.sumOf { it.bytes }
            else artworks = stamps.sumOf { it.bytes }
            // Sidecar notes belong to the original photo, even when they were updated more recently.
            val byImage = stamps.groupBy { it.file.name.removeSuffix(".place").removeSuffix(".location") }
            for ((imageName, bundle) in byImage) {
                if (!pattern.matches(imageName) || File(directory, imageName).path in protected ||
                    bundle.any { it.modified <= 0 || it.modified > now - RECENT_MS }) continue
                candidates += bundle.sortedBy { it.file.name != imageName }
                if (bundle.any { it.file.name == imageName }) imageCount++
            }
        }
        return Preview(photos, artworks, candidates, imageCount)
    }

    fun clean(ctx: Context, shown: Preview, activePaths: List<String>, now: Long = System.currentTimeMillis()): Result {
        check(!PushService.status.value.running) { "请等待当前推送结束后再清理" }
        val eligible = preview(ctx, activePaths, now).candidates.toSet()
        var released = 0L
        var skipped = 0
        var failed = 0
        for (stamp in shown.candidates) {
            val file = stamp.file
            val imageName = file.name.removeSuffix(".place").removeSuffix(".location")
            val imageStillExists = file.name != imageName && File(file.parentFile, imageName).exists()
            if (imageStillExists || PushService.status.value.running || stamp !in eligible || Files.isSymbolicLink(file.toPath()) ||
                file.canonicalFile != file || !file.isFile || file.length() != stamp.bytes || file.lastModified() != stamp.modified) {
                skipped++
            } else if (file.delete()) {
                released += stamp.bytes
            } else {
                failed++
            }
        }
        return Result(released, skipped, failed)
    }
}
