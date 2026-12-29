package com.shidaifufen.todocard

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.net.URI

@org.junit.runner.RunWith(org.robolectric.RobolectricTestRunner::class)
@org.robolectric.annotation.Config(sdk = [34])
class LayoutDownloadTest {
    @Test fun officialSceneIndexSupportsBothTableFormatsAndIgnoresExternalLinks() {
        val scenes = LayoutDownload.parseSceneCatalog("""
            ## 学习与创作
            | [桌面名片](profile-card.json) | 自定义卡片 | 姓名和职位 |
            | [外部链接](https://example.com/a.json) | 自定义卡片 | 不应出现在目录 |
            ## 先前发布的七套
            | [晨间简报](../daily-brief.json) | 天气与待办 |
        """.trimIndent())
        assertEquals(listOf("桌面名片", "晨间简报"), scenes.map { it.title })
        assertTrue(scenes[0].url.endsWith("/layouts/scenes/profile-card.json"))
        assertTrue(scenes[1].url.endsWith("/layouts/daily-brief.json"))
        assertEquals("天气与待办", scenes[1].description)
        assertEquals("学习与创作", scenes[0].group)
        assertTrue(scenes[0].searchText.contains("工牌"))
    }

    @Test fun acceptsRepositoryAndReleaseDownloadLinks() {
        assertEquals("https://raw.githubusercontent.com/owner/repo/main/layouts/a%20b.json",
            LayoutDownload.resolve(" https://github.com/owner/repo/blob/main/layouts/a%20b.json?raw=true#L1 ").toString())
        assertEquals("https://raw.githubusercontent.com/owner/repo/refs/heads/main/layouts/default.json",
            LayoutDownload.resolve("https://github.com/owner/repo/raw/refs/heads/main/layouts/default.json").toString())
        val raw = "https://raw.githubusercontent.com/owner/repo/main/layouts/default.json"
        val release = "https://github.com/owner/repo/releases/download/v1/default.json"
        val latest = "https://github.com/owner/repo/releases/latest/download/default.json"
        listOf(raw, release, latest).forEach { assertEquals(it, LayoutDownload.resolve(it).toString()) }
    }

    @Test fun rejectsPagesAndUntrustedOrAuthenticatedUrls() {
        listOf("http://github.com/a/b/blob/main/x.json", "https://github.com.example.com/a/b/blob/main/x.json",
            "https://user:password@github.com/a/b/blob/main/x.json", "https://github.com:8443/a/b/blob/main/x.json",
            "https://github.com/a/b", "https://github.com/a/b/tree/main/layouts",
            "https://github.com/a/b/releases/tag/v1", "file:///tmp/config.json").forEach {
            assertTrue(it, runCatching { LayoutDownload.resolve(it) }.isFailure)
        }
    }

    @Test fun boundsStreamingDownloadsAndAcceptsUtf8Bom() {
        assertEquals("中文", LayoutDownload.read(ByteArrayInputStream("\uFEFF中文".toByteArray(Charsets.UTF_8))))
        assertEquals(LayoutPack.MAX_BYTES, LayoutDownload.read(ByteArrayInputStream(ByteArray(LayoutPack.MAX_BYTES) { 32 })).length)
        assertTrue(runCatching { LayoutDownload.read(ByteArrayInputStream(ByteArray(LayoutPack.MAX_BYTES + 1))) }.isFailure)
    }

    @Test fun rawNetworkFallbackPreservesReferenceAndEncodedFilePath() {
        assertEquals("https://api.github.com/repos/owner/repo/contents/layouts/a%20b.json?ref=main",
            LayoutDownload.apiFallback(LayoutDownload.resolve("https://github.com/owner/repo/blob/main/layouts/a%20b.json")).toString())
        assertEquals("https://api.github.com/repos/owner/repo/contents/layouts/default.json?ref=main",
            LayoutDownload.apiFallback(LayoutDownload.resolve("https://github.com/owner/repo/raw/refs/heads/main/layouts/default.json")).toString())
        assertNull(LayoutDownload.apiFallback(URI("https://github.com/owner/repo/releases/download/v1/default.json")))
    }

    @Test fun versionedCatalogKeepsCategoriesBranchesAndPinnedVersionsSelectable() {
        val rows=LayoutDownload.parseVersionedCatalog("""{
          "catalogVersion":1,"categories":[{"id":"weather","title":"天气","branches":[
            {"id":"weather-dashboard","title":"天气 · 大字卡","kind":"weather","description":"天气分区排版","versions":[
              {"id":"v2","name":"清晰天气 · v2","url":"https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/scenes/weather-dashboard-v2.json"},
              {"id":"v1","name":"经典布局 · v1","url":"https://raw.githubusercontent.com/shidaifufen/todoocard-eink/v1.0.39-macos/layouts/scenes/online-weather-field.json"},
              {"id":"bad","name":"外部","url":"https://example.com/layout.json"}
            ]}
          ]}]}""")
        assertEquals(2,rows.size)
        assertEquals("天气",rows.first().group)
        assertEquals("weather-dashboard",rows.first().branch)
        assertEquals("v2",rows.first().version)
        assertEquals("清晰天气 · v2",rows.first().versionName)
        assertEquals("weather",rows.first().kind)
        val pack = LayoutPack.parse(java.io.File("../../layouts/scenes/weather-dashboard-v2.json").readText())
        val (old, id) = CloudBoards.add(emptyList(), pack, rows.last().url)
        val (next, sameId) = CloudBoards.add(old, pack, rows.first().url, rows.map { it.url }.toSet())
        assertEquals(id, sameId)
        assertEquals(rows.first().url, next.single().origin)
        assertTrue(rows[0].url.contains("weather-dashboard-v2.json"))
        assertTrue(rows[1].url.contains("v1.0.39-macos"))
    }
}
