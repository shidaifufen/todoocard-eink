package com.shidaifufen.todocard

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder

/** Public GitHub layout files only; uses no account credentials. */
internal object LayoutDownload {
    private const val LAYOUT_ROOT = "https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts"
    data class Scene(val title: String, val group: String, val description: String, val url: String,
        val branch: String = url, val version: String = "", val versionName: String = "",
        val builtin: Boolean = url.startsWith("builtin://"), val kind: String = "") {
        val searchText: String
            get() {
                val aliases = when (url.substringAfterLast('/')) {
                    "profile-card.json" -> "工牌 胸牌 名牌"
                    "history-note.json" -> "历史上的今天 历史上的今日"
                    else -> ""
                }
                return "$title $branch $version $versionName $description $group $url $aliases"
            }
    }
    private val hosts = setOf("github.com", "raw.githubusercontent.com", "objects.githubusercontent.com",
        "release-assets.githubusercontent.com", "github-releases.githubusercontent.com", "api.github.com")

    fun resolve(input: String): URI {
        val uri = URI(input.trim())
        require(uri.scheme == "https" && uri.host?.lowercase() in setOf("github.com", "raw.githubusercontent.com") &&
            uri.userInfo == null && uri.port in setOf(-1, 443)) { "请输入公开的 GitHub HTTPS 文件链接" }
        val path = uri.rawPath.orEmpty()
        if (uri.host.equals("raw.githubusercontent.com", true)) {
            require(path.split('/').size >= 5) { "请使用 JSON 文件链接" }
            return URI("https://raw.githubusercontent.com$path")
        }
        val parts = path.split('/')
        require(parts.size >= 5 && parts[1].isNotBlank() && parts[2].isNotBlank()) { "请使用 GitHub 文件或 Release 附件链接" }
        return when (parts[3]) {
            "blob", "raw" -> {
                require(parts.size >= 6) { "链接中缺少文件路径" }
                URI("https://raw.githubusercontent.com/${parts[1]}/${parts[2]}/${parts.drop(4).joinToString("/")}")
            }
            "releases" -> {
                require((parts.getOrNull(4) == "download" && parts.size >= 7) ||
                    (parts.getOrNull(4) == "latest" && parts.getOrNull(5) == "download" && parts.size >= 7)) {
                    "请复制 Release 中 JSON 附件的下载链接"
                }
                URI("https://github.com$path")
            }
            else -> error("请使用 GitHub 文件或 Release 附件链接")
        }
    }

    internal fun read(input: InputStream): String {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            require(out.size() + n <= LayoutPack.MAX_BYTES) { "版式包不能超过 256 KB" }
            out.write(buffer, 0, n)
        }
        return out.toByteArray().toString(Charsets.UTF_8).removePrefix("\uFEFF")
    }

    internal fun apiFallback(uri: URI): URI? {
        if (uri.host != "raw.githubusercontent.com") return null
        val parts = uri.rawPath.trimStart('/').split('/')
        if (parts.size < 4) return null
        val refIndex = if (parts.getOrNull(2) == "refs" && parts.getOrNull(3) in setOf("heads", "tags")) 4 else 2
        if (parts.size <= refIndex + 1) return null
        val ref = URI("https://github.com/${parts[refIndex]}").path.drop(1)
        return URI("https://api.github.com/repos/${parts[0]}/${parts[1]}/contents/" +
            parts.drop(refIndex + 1).joinToString("/") + "?ref=" + URLEncoder.encode(ref, "UTF-8"))
    }

    fun fetch(input: String): LayoutPack.Pack {
        val raw = downloadWithFallback(resolve(input))
        check(!raw.trimStart().startsWith("<")) { "链接返回了网页，请使用 JSON 文件或 Release 附件链接" }
        return LayoutPack.parse(raw)
    }

    fun scenes(): List<Scene> = parseSceneCatalog(downloadWithFallback(URI("$LAYOUT_ROOT/catalog.json")))

    internal fun parseSceneCatalog(markdown: String): List<Scene> {
        if(markdown.trimStart().startsWith("{")) return parseVersionedCatalog(markdown)
        var group = ""
        val row = Regex("""\|\s*\[([^\]]+)]\(((?:\.\./)?[a-z0-9-]+\.json)\)\s*\|(?:[^|]*\|)?\s*([^|]+)\|\s*""")
        val scenes = markdown.lineSequence().mapNotNull { line ->
            if (line.startsWith("## ")) group = line.removePrefix("## ").trim()
            val (title, path, description) = row.matchEntire(line.trim())?.destructured ?: return@mapNotNull null
            val file = if (path.startsWith("../")) path.removePrefix("../") else "scenes/$path"
            Scene(title, group, description.trim(), "$LAYOUT_ROOT/$file")
        }.distinctBy { it.url }.toList()
        check(scenes.isNotEmpty()) { "云端暂无可用看板" }
        return scenes
    }

    internal fun parseVersionedCatalog(source: String): List<Scene> {
        val catalog=org.json.JSONObject(source)
        require(catalog.optInt("catalogVersion")==1) { "云端版式目录版本不受支持" }
        val scenes = buildList<Scene> {
            val categories=catalog.optJSONArray("categories") ?: return@buildList
            for(categoryIndex in 0 until categories.length()) {
                val category=categories.optJSONObject(categoryIndex) ?: continue
                val title=category.optString("title").ifBlank { "看板" }
                val branches=category.optJSONArray("branches") ?: continue
                for(branchIndex in 0 until branches.length()) {
                    val branch=branches.optJSONObject(branchIndex) ?: continue
                    val name=branch.optString("title").ifBlank { branch.optString("id") }
                    val branchId=branch.optString("id",name)
                    val versions=branch.optJSONArray("versions") ?: continue
                    for(versionIndex in 0 until versions.length()) {
                        val version=versions.optJSONObject(versionIndex) ?: continue
                        val url=version.optString("url")
                        val builtin = url.startsWith("builtin://")
                        if(!builtin && (!url.startsWith("https://raw.githubusercontent.com/shidaifufen/todoocard-eink/") ||
                            "/layouts/" !in url || url.contains("@") || url.contains("#"))) continue
                        add(Scene(title=name,group=title,description=branch.optString("description"),url=url,branch=branchId,
                            version=version.optString("id"),versionName=version.optString("name"),builtin=builtin,
                            kind=branch.optString("kind")))
                    }
                }
            }
        }.distinctBy { it.url }
        check(scenes.isNotEmpty()) { "云端版式目录没有可用版本" }
        return scenes
    }

    private fun downloadWithFallback(uri: URI): String =
        try { download(uri) } catch (network: IOException) {
            val fallback = apiFallback(uri) ?: throw network
            download(fallback)
        }

    private fun download(start: URI): String {
        var uri = start
        repeat(6) {
            require(uri.scheme == "https" && uri.host?.lowercase() in hosts && uri.userInfo == null &&
                uri.port in setOf(-1, 443)) { "GitHub 下载重定向地址不受支持" }
            val connection = uri.toURL().openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 12_000
                connection.readTimeout = 15_000
                connection.setRequestProperty("Accept", if (uri.host == "api.github.com") "application/vnd.github.raw+json" else "application/json, text/plain;q=0.9")
                connection.setRequestProperty("Cache-Control", "no-cache")
                connection.setRequestProperty("User-Agent", "Todocard-Android-Layouts")
                val status = connection.responseCode
                if (status in setOf(301, 302, 303, 307, 308)) {
                    uri = uri.resolve(connection.getHeaderField("Location") ?: error("下载地址缺少重定向目标"))
                } else {
                    check(status == 200) { when (status) {
                        404 -> "找不到文件，请检查链接；仅支持公开仓库或公开 Release"
                        403, 429 -> "GitHub 暂时限制访问，请稍后再试或下载文件后导入"
                        else -> "下载失败（HTTP $status），可下载文件后导入"
                    } }
                    require(connection.contentLengthLong <= LayoutPack.MAX_BYTES) { "版式包不能超过 256 KB" }
                    return connection.inputStream.use(::read)
                }
            } finally { connection.disconnect() }
        }
        error("GitHub 下载重定向次数过多")
    }
}
