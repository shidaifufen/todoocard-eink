package com.shidaifufen.todocard

import android.content.Context
import org.json.JSONObject
import java.util.Locale

/** Resolve EXIF identifiers without guessing from model prefixes or changing the photo. */
internal object CameraModelNames {
    @Volatile private var dictionary: Map<String, Map<String, String>> = emptyMap()
    private fun key(value: String) = value.trim().replace(Regex("\\s+"), " ").uppercase(Locale.ROOT)

    fun initialize(ctx: Context) {
        if (dictionary.isNotEmpty()) return
        dictionary = runCatching {
            val data = JSONObject(ctx.assets.open("data/camera-models.json").bufferedReader().use { it.readText() })
                .getJSONObject("models")
            data.keys().asSequence().associate { brand ->
                val rows = data.getJSONObject(brand)
                key(brand) to rows.keys().asSequence().associate { model -> key(model) to rows.getString(model) }
            }
        }.getOrDefault(emptyMap())
    }

    internal fun display(make: String, model: String, lens: String = ""): String {
        if (model.isBlank()) return listOf(make.trim(), lens.trim()).filter(String::isNotBlank).distinct().joinToString("  ")
        val brand = key(make).removeSuffix(" CORPORATION").removeSuffix(" CORP.")
        val short = model.trim().removePrefix(make.trim() + " ").trim()
        val known = dictionary[brand]?.get(key(model)) ?: dictionary[brand]?.get(key(short))
            ?: if (brand.isEmpty()) {
                dictionary.values.mapNotNull { it[key(model)] }.distinct().singleOrNull()
            } else null
        val product = known?.replace(Regex("^HONOR\\s*", RegexOption.IGNORE_CASE), "荣耀 ")
            ?.replace(Regex("^HUAWEI\\s*", RegexOption.IGNORE_CASE), "华为 ")
            ?.replace(Regex("^荣耀\\s*"), "荣耀 ")
        val camera = product ?: listOf(make.trim().takeUnless {
            it.isBlank() || model.trim().startsWith(it, ignoreCase = true)
        }.orEmpty(), model.trim()).filter(String::isNotBlank).joinToString(" ")
        return listOf(camera, lens.trim()).filter(String::isNotBlank).distinct().joinToString("  ")
    }
}
