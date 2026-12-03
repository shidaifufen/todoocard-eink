package com.shidaifufen.todocard

/** Keep source paragraphs and punctuation. Recover stanza breaks only for regular numbered quatrains. */
internal object PoemLines {
    private val groupTitle = Regex("([二两三四五六七八九2-9])首$")
    private const val pauses = "，、；：。！？,.!?;:"
    private const val terminal = "。！？.!?"
    private const val closing = "”’」』）】》〉〕）)]}"
    private const val opening = "“‘「『（【《〈〔([{"
    private fun segments(value: String, marks: String): List<String> {
        val result = mutableListOf<String>()
        var start = 0
        var i = 0
        while (i < value.length) {
            if (value[i++] !in marks) continue
            while (i < value.length && (value[i] in pauses || value[i] in closing)) i++
            value.substring(start, i).trim().takeIf(String::isNotEmpty)?.let(result::add)
            start = i
        }
        value.substring(start).trim().takeIf(String::isNotEmpty)?.let(result::add)
        return result
    }

    fun paragraphs(title: String, lines: List<String>): List<String> {
        val rows = mutableListOf<String>()
        for (row in lines.asSequence().flatMap { it.lineSequence() }) {
            if (row.isBlank()) {
                if (rows.isNotEmpty() && rows.last().isNotEmpty()) rows += ""
            } else rows += segments(row.trim(), terminal)
        }
        if (rows.lastOrNull() == "") rows.removeAt(rows.lastIndex)
        if (rows.any(String::isEmpty)) return rows
        val numeral = groupTitle.find(title.trim())?.groupValues?.get(1) ?: return rows
        val count = numeral.toIntOrNull() ?: if (numeral == "两") 2 else "一二三四五六七八九".indexOf(numeral) + 1
        val verses = rows.flatMap { segments(it, pauses) }
        val uniform = verses.map { verse ->
            val text = verse.trimEnd { it in pauses }
            text.codePointCount(0, text.length)
        }.distinct().singleOrNull()
        if (verses.size != count * 4 || uniform !in listOf(5, 7)) return rows
        val groups = verses.chunked(4)
        if (groups.any { it.last().last() !in terminal }) return rows
        return groups.flatMapIndexed { index, group -> if (index == 0) group else listOf("") + group }
    }

    fun wrap(row: String, width: Float, measure: (String) -> Float): List<String> {
        if (row.isEmpty() || measure(row) <= width) return listOf(row)
        val result = mutableListOf<String>()
        for (phrase in segments(row, pauses)) {
            var remaining = phrase
            while (remaining.isNotEmpty() && measure(remaining) > width) {
                var end = 0
                while (end < remaining.length) {
                    val next = end + Character.charCount(remaining.codePointAt(end))
                    if (measure(remaining.substring(0, next)) > width) break
                    end = next
                }
                if (end == 0) end = Character.charCount(remaining.codePointAt(0))
                while (end < remaining.length && end > Character.charCount(remaining.codePointAt(0)) &&
                    (remaining[end] in pauses || remaining[end] in closing || remaining[end - 1] in opening)) {
                    end -= Character.charCount(remaining.codePointBefore(end))
                }
                result += remaining.substring(0, end)
                remaining = remaining.substring(end).trimStart()
            }
            if (remaining.isNotEmpty()) result += remaining
        }
        return result
    }
}
