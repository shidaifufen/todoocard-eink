package com.shidaifufen.todocard

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject

internal data class CardLayoutTarget(val key: String,val kind: String,val title: String,
    val pack: LayoutPack.Pack,val origin: String,val boardId: String? = null,val liveData: Boolean=false,val sourceVersion: String="") {
    val template get()=pack.templates.getValue(kind)
}

/** Checks are grouped by subscription; never applies a fetched layout. */
internal object LayoutUpdates {
    private val gate=Mutex()
    private val change=MutableStateFlow(0L)
    val revision=change.asStateFlow()
    private fun prefs(ctx: Context)=ctx.getSharedPreferences("card_layout_updates_v1",0)
    fun target(ctx: Context,kind: String,board: CloudBoards.Board?=null): CardLayoutTarget =
        if(board!=null) CardLayoutTarget("board:${board.id}",kind,board.title,board.pack,board.origin,board.id,board.autoUpdates && !board.pinned,board.sourceVersion)
        else CardLayoutTarget("native:$kind",kind,templateName(kind),LayoutStore.activePack(ctx,kind),LayoutStore.origin(ctx,kind),sourceVersion=LayoutStore.sourceVersion(ctx,kind))
    fun targets(ctx: Context,boards: List<CloudBoards.Board>) = LayoutPack.kinds.map { target(ctx,it) }+boards.map { target(ctx,it.kind,it) }
    fun candidate(ctx: Context,target: CardLayoutTarget): LayoutPack.Pack? = runCatching {
        val data=JSONObject(prefs(ctx).getString(target.key,"").orEmpty())
        if(data.optString("origin")!=target.origin)return null
        LayoutPack.parse(data.getString("pack")).takeIf {
            val template=it.templates.getValue(target.kind)
            if(target.liveData) !CardLayoutVersions.sameStructure(template,target.template) else CardLayoutVersions.version(template)!=(target.sourceVersion.ifBlank{CardLayoutVersions.version(target.template)})
        }
    }.getOrNull()
    fun notice(ctx: Context,kind: String): String {
        val target=if(kind.startsWith("cloud:")) {
            val board=CloudBoards.load(ctx).firstOrNull{it.planKey==kind}?:return ""
            target(ctx,board.kind,board)
        } else if(kind in LayoutPack.kinds) target(ctx,kind) else return ""
        return if(candidate(ctx,target)!=null) "版式更新待确认，使用已确认版式" else ""
    }
    fun offer(ctx: Context,target: CardLayoutTarget,pack: LayoutPack.Pack) {
        val single=CardLayoutVersions.subset(pack,setOf(target.kind))
        check(prefs(ctx).edit().putString(target.key,JSONObject().put("origin",target.origin).put("pack",single.json).toString()).commit()) { "更新提示保存失败" }
        change.value++
    }
    private fun live(ctx: Context,target: CardLayoutTarget): CardLayoutTarget? {
        if(target.boardId==null)return this.target(ctx,target.kind)
        val board=CloudBoards.load(ctx).firstOrNull{it.id==target.boardId}?:return null
        return this.target(ctx,board.kind,board)
    }
    suspend fun check(ctx: Context,targets: List<CardLayoutTarget>,force: Boolean=false,
        fetch: (String)->LayoutPack.Pack = LayoutDownload::fetch): List<String> = withContext(Dispatchers.IO) {
        gate.withLock {
            val p=prefs(ctx);val errors=mutableListOf<String>()
            for((origin,group)in targets.filter{it.origin.isNotBlank()}.groupBy{it.origin}) {
                try {
                    val cacheKey="source:"+java.security.MessageDigest.getInstance("SHA-256").digest(origin.toByteArray())
                        .joinToString(""){"%02x".format(it)}
                    val cached=runCatching{JSONObject(p.getString(cacheKey,"").orEmpty())}.getOrNull()
                    val recent=cached!=null && System.currentTimeMillis()-cached.optLong("at") in 0L until 20*60_000L
                    val pack=if(!force && recent) LayoutPack.parse(cached!!.getString("pack"))
                        else CancellableFetch.run(18_000){fetch(origin)}
                    val at=if(!force && recent) cached!!.getLong("at") else System.currentTimeMillis()
                    val editor=p.edit().putString(cacheKey,JSONObject().put("at",at).put("pack",pack.json).toString())
                    for(old in group) {
                        val current=live(ctx,old)?:continue
                        if(current.origin!=origin)continue
                        val template=pack.templates[current.kind]
                        if(template==null) {
                            editor.remove(current.key)
                            errors+="${current.title}：此链接不含这张卡片，请重新选择此卡片的订阅来源"
                            continue
                        }
                        if((if(current.liveData) CardLayoutVersions.sameStructure(template,current.template) else CardLayoutVersions.version(template)==current.sourceVersion.ifBlank{CardLayoutVersions.version(current.template)})) editor.remove(current.key)
                        else editor.putString(current.key,JSONObject().put("origin",origin)
                            .put("pack",CardLayoutVersions.pack(current.kind,template).json).toString())
                    }
                    check(editor.commit()) { "更新检查结果保存失败" }
                } catch(cancelled: CancellationException) {throw cancelled}
                catch(error: Exception) {errors+="${group.joinToString{it.title}}：${error.message.orEmpty().take(100)}"}
            }
            change.value++
            errors
        }
    }
}
