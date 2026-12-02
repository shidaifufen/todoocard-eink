package com.shidaifufen.todocard

import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest

/** Stored in the same preferences transaction as the card it versions. */
internal object CardLayoutVersions {
    data class Revision(val at: Long, val pack: LayoutPack.Pack, val origin: String,val sourceVersion: String="")
    private fun canonical(value: Any?): String = when(value) {
        is JSONObject -> value.keys().asSequence().sorted().joinToString(",","{","}") { JSONObject.quote(it)+":"+canonical(value.get(it)) }
        is JSONArray -> (0 until value.length()).joinToString(",","[","]") { canonical(value.get(it)) }
        null, JSONObject.NULL -> "null"
        is String -> JSONObject.quote(value)
        is Number -> value.toDouble().toString()
        else -> value.toString()
    }
    fun version(template: LayoutPack.Template): String = MessageDigest.getInstance("SHA-256")
        .digest(canonical(JSONObject(template.json)).toByteArray()).joinToString("") { "%02x".format(it) }
    fun same(a: LayoutPack.Template,b: LayoutPack.Template) = version(a)==version(b)
    fun sameStructure(a: LayoutPack.Template,b: LayoutPack.Template): Boolean {
        fun layout(t: LayoutPack.Template):String {
            val value=JSONObject(t.json);value.remove("name")
            val nodes=value.getJSONArray("nodes")
            repeat(nodes.length()) { i->
                val n=nodes.getJSONObject(i)
                // Live published cards embed changing API values as plain text.
                if(n.has("text") && !n.optString("text").contains("{{"))n.put("text","")
            }
            return canonical(value)
        }
        return layout(a)==layout(b)
    }

    fun pack(kind: String, template: LayoutPack.Template): LayoutPack.Pack = LayoutPack.parse(JSONObject()
        .put("schemaVersion",1).put("name",template.name).put("templates",JSONObject().put(kind,JSONObject(template.json))).toString())
    fun subset(pack: LayoutPack.Pack, selected: Set<String>): LayoutPack.Pack {
        require(selected.isNotEmpty() && selected.all(pack.templates::containsKey)) { "请至少选择一张卡片" }
        return LayoutPack.parse(JSONObject().put("schemaVersion",1)
            .put("name",if(selected.size==1)pack.templates.getValue(selected.first()).name else pack.name)
            .put("templates",JSONObject().apply { pack.templates.filterKeys(selected::contains).forEach { (k,t)->put(k,JSONObject(t.json)) } }).toString())
    }
    private fun key(id: String) = "card_versions_v1_$id"
    fun origin(prefs: SharedPreferences,id: String,fallback: String): String =
        prefs.getString(key(id),null)?.let { runCatching { JSONObject(it).optString("origin") }.getOrNull() } ?: fallback
    fun sourceVersion(prefs: SharedPreferences,id: String): String = runCatching {
        JSONObject(prefs.getString(key(id),"{}").orEmpty()).optString("sourceVersion")
    }.getOrDefault("")
    fun history(prefs: SharedPreferences,id: String): List<Revision> = runCatching {
        val rows=JSONObject(prefs.getString(key(id),"{}").orEmpty()).optJSONArray("history")?:JSONArray()
        (0 until rows.length()).mapNotNull { i->runCatching { val r=rows.getJSONObject(i)
            Revision(r.getLong("at"),LayoutPack.parse(r.getString("pack")),r.optString("origin"),r.optString("sourceVersion")) }.getOrNull() }.reversed()
    }.getOrDefault(emptyList())
    fun record(prefs: SharedPreferences,editor: SharedPreferences.Editor,id: String,
        before: LayoutPack.Pack,after: LayoutPack.Pack,beforeOrigin: String,origin: String,acceptedVersion: String?=null) {
        val old=runCatching { JSONObject(prefs.getString(key(id),"{}").orEmpty()) }.getOrDefault(JSONObject())
        val rows=old.optJSONArray("history")?:JSONArray()
        if(!same(before.templates.values.single(),after.templates.values.single())) {
            // Dedupe only the last entry. Rolling back then forward must remain reviewable.
            val last=if(rows.length()>0)rows.optJSONObject(rows.length()-1) else null
            if(last?.optString("pack")!=before.json) rows.put(JSONObject().put("at",System.currentTimeMillis())
                .put("pack",before.json).put("origin",beforeOrigin)
                .put("sourceVersion",old.optString("sourceVersion",version(before.templates.values.single()))))
        }
        val kept=JSONArray();for(i in maxOf(0,rows.length()-24) until rows.length())kept.put(rows.get(i))
        editor.putString(key(id),JSONObject().put("origin",origin).put("history",kept)
            .put("appliedAt",System.currentTimeMillis())
            .put("sourceVersion",acceptedVersion ?: if(beforeOrigin==origin) old.optString("sourceVersion",version(before.templates.values.single())) else version(after.templates.values.single()))
            .toString())
    }
}
