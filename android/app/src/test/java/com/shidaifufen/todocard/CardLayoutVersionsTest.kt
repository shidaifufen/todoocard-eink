package com.shidaifufen.todocard

import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.json.JSONObject

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class CardLayoutVersionsTest {
    private val ctx get()=RuntimeEnvironment.getApplication()
    @Before fun setup() {
        for(name in listOf("layout_packs_v1","layout_links_v1","cloud_boards","card_layout_updates_v1"))ctx.getSharedPreferences(name,0).edit().clear().commit()
        PlanStore.init(ctx);LayoutStore.reload(ctx)
    }
    private fun pack(vararg pairs: Pair<String,String>): LayoutPack.Pack = LayoutPack.parse(JSONObject()
        .put("schemaVersion",1).put("name","示例版式包").put("templates",JSONObject().apply{
            pairs.forEach{(kind,text)->put(kind,JSONObject().put("name",templateName(kind)).put("nodes",org.json.JSONArray().put(
                JSONObject().put("type","text").put("text",text).put("x",32).put("y",32).put("width",464).put("height",200))))}
        }).toString())
    private fun current(kind:String)=CardLayoutVersions.version(LayoutStore.activePack(ctx,kind).templates.getValue(kind))
    @Test fun batchSelectionChangesOnlyChosenCardsAndRollbackIsIndependent() {
        val originalWeather=current("weather")
        val first=pack("weather" to "天气A","poem" to "诗词A","quote" to "一句A")
        LayoutStore.apply(ctx,first,origins=first.templates.keys.associateWith{"https://github.com/example/repo/blob/main/a.json"})
        val poemBefore=current("poem");val quoteBefore=current("quote")
        val quoteHistoryBefore=LayoutStore.historyFor(ctx,"quote").map{CardLayoutVersions.version(it.pack.templates.values.single())}
        val second=pack("weather" to "天气B","poem" to "诗词B")
        LayoutStore.apply(ctx,CardLayoutVersions.subset(second,setOf("weather")),origins=mapOf("weather" to "https://github.com/example/repo/blob/main/b.json"))
        assertEquals(poemBefore,current("poem"));assertEquals(quoteBefore,current("quote"))
        assertEquals(quoteHistoryBefore,LayoutStore.historyFor(ctx,"quote").map{CardLayoutVersions.version(it.pack.templates.values.single())})
        assertTrue(LayoutStore.origin(ctx,"poem").endsWith("a.json"));assertTrue(LayoutStore.origin(ctx,"weather").endsWith("b.json"))
        val prior=LayoutStore.historyFor(ctx,"weather").first { CardLayoutVersions.same(it.pack.templates.getValue("weather"),first.templates.getValue("weather")) }
        LayoutStore.restoreCard(ctx,"weather",prior)
        assertEquals(poemBefore,current("poem"));assertEquals(quoteBefore,current("quote"))
        assertTrue(LayoutStore.origin(ctx,"weather").endsWith("a.json"))
        assertTrue(LayoutStore.historyFor(ctx,"weather").any { CardLayoutVersions.version(it.pack.templates.getValue("weather"))==originalWeather })
        LayoutStore.reload(ctx)
        assertEquals(poemBefore,current("poem"));assertTrue(LayoutStore.origin(ctx,"weather").endsWith("a.json"))
    }
    @Test fun sourcesAreFetchedOnceAndUpdateCandidatesNeverApplyThemselves()=runBlocking {
        val a="https://raw.githubusercontent.com/example/repo/main/a.json"
        val b="https://raw.githubusercontent.com/example/repo/main/b.json"
        LayoutStore.apply(ctx,pack("weather" to "old-weather","poem" to "old-poem","quote" to "old-quote"),
            origins=mapOf("weather" to a,"poem" to a,"quote" to b))
        val before=mapOf("weather" to current("weather"),"poem" to current("poem"),"quote" to current("quote"))
        val targets=listOf("weather","poem","quote").map{LayoutUpdates.target(ctx,it)};val calls=mutableListOf<String>()
        val errors=LayoutUpdates.check(ctx,targets,true){url->calls+=url;if(url==a)pack("weather" to "new-weather","poem" to "new-poem","quote" to "wrong-source")else pack("quote" to "new-quote")}
        assertTrue(errors.isEmpty());assertEquals(setOf(a,b),calls.toSet());assertEquals(2,calls.size)
        for(t in targets){assertNotNull(LayoutUpdates.candidate(ctx,t));assertEquals(before[t.kind],current(t.kind))}
        val weather=targets.first();LayoutStore.apply(ctx,LayoutUpdates.candidate(ctx,weather)!!,origins=mapOf("weather" to a))
        assertNull(LayoutUpdates.candidate(ctx,LayoutUpdates.target(ctx,"weather")))
        assertNotNull(LayoutUpdates.candidate(ctx,LayoutUpdates.target(ctx,"poem")))
        assertEquals(before["poem"],current("poem"))
        // Network failure retains the active version and its saved history.
        val active=current("weather");assertFalse(LayoutUpdates.check(ctx,listOf(LayoutUpdates.target(ctx,"weather")),true){error("offline")}.isEmpty())
        assertEquals(active,current("weather"))
    }
    @Test fun boardUpdatePreservesIdentityOrderAndOtherBoardsWithSeparateHistory() {
        val (initial,id)=CloudBoards.add(emptyList(),pack("poem" to "first","weather" to "weather"),"https://raw.githubusercontent.com/example/repo/main/cards.json")
        CloudBoards.save(ctx,initial);val board=initial.first{it.id==id}
        val changed=CloudBoards.replace(initial,id,pack(board.kind to "second"));CloudBoards.save(ctx,changed)
        assertEquals(initial.map{it.id},changed.map{it.id});assertEquals(initial.last(),changed.last())
        val old=CloudBoards.historyFor(ctx,id).first();val restored=CloudBoards.replace(changed,id,old.pack);CloudBoards.save(ctx,restored)
        assertEquals(initial,restored);assertTrue(CloudBoards.historyFor(ctx,initial.last().id).isEmpty())
    }
    @Test fun formattingAndKeyOrderDoNotProducePhantomVersions() {
        val a=pack("poem" to "hello").templates.getValue("poem")
        val n=JSONObject(a.json);val reversed=JSONObject();n.keys().asSequence().toList().reversed().forEach{reversed.put(it,n.get(it))}
        val b=LayoutPack.parse(JSONObject().put("schemaVersion",1).put("name","renamed bundle").put("templates",JSONObject().put("poem",reversed)).toString()).templates.getValue("poem")
        assertTrue(CardLayoutVersions.same(a,b))
    }
    @Test fun liveDataRefreshesWithoutSilentlyApplyingNewLayoutStructure()=runBlocking {
        val origin="https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/scenes/live-version-test.json"
        val (boards,id)=CloudBoards.add(emptyList(),pack("custom" to "yesterday"),origin)
        CloudBoards.save(ctx,boards);val board=boards.first{it.id==id}
        val fresh=CloudBoards.latest(ctx,board){pack("custom" to "today")}
        assertTrue(fresh.template.json.contains("today"))
        val template=JSONObject(pack("custom" to "tomorrow").templates.getValue("custom").json)
        template.getJSONArray("nodes").getJSONObject(0).put("color","red")
        val changed=LayoutPack.parse(JSONObject().put("schemaVersion",1).put("name","new style")
            .put("templates",JSONObject().put("custom",template)).toString())
        val retained=CloudBoards.latest(ctx,board){changed}
        assertTrue("approved geometry keeps the fresh cached data",retained.template.json.contains("today"))
        assertNotNull(LayoutUpdates.candidate(ctx,LayoutUpdates.target(ctx,"custom",board)))
        assertEquals(board,CloudBoards.load(ctx).first())
    }
    @Test fun wholeResetAndUndoKeepPerCardSubscriptionAndRollbackHistory() {
        val origin="https://raw.githubusercontent.com/example/repo/main/custom.json"
        val custom=pack("poem" to "edited")
        LayoutStore.apply(ctx,custom,origins=mapOf("poem" to origin))
        val edited=current("poem")
        LayoutStore.reset(ctx)
        assertEquals(LayoutStore.DEFAULT_ORIGIN,LayoutStore.origin(ctx,"poem"))
        LayoutStore.undo(ctx)
        assertEquals(edited,current("poem"));assertEquals(origin,LayoutStore.origin(ctx,"poem"))
        assertTrue(LayoutStore.historyFor(ctx,"poem").isNotEmpty())
    }

    @Test fun localEditsDoNotMasqueradeAsANewCloudVersionAndRollbackKeepsUpstreamBaseline()=runBlocking {
        val origin="https://raw.githubusercontent.com/example/repo/main/poem.json"
        val upstream=pack("poem" to "original")
        val version=CardLayoutVersions.version(upstream.templates.getValue("poem"))
        val edited=pack("poem" to "my local text")
        LayoutStore.apply(ctx,edited,origins=mapOf("poem" to origin),sourceVersions=mapOf("poem" to version))
        LayoutUpdates.check(ctx,listOf(LayoutUpdates.target(ctx,"poem")),true){upstream}
        assertNull("local choices must not trigger a cloud update",LayoutUpdates.candidate(ctx,LayoutUpdates.target(ctx,"poem")))
        val next=pack("poem" to "upstream changed")
        LayoutUpdates.check(ctx,listOf(LayoutUpdates.target(ctx,"poem")),true){next}
        assertNotNull(LayoutUpdates.candidate(ctx,LayoutUpdates.target(ctx,"poem")))
        LayoutStore.apply(ctx,next,origins=mapOf("poem" to origin))
        val previous=LayoutStore.historyFor(ctx,"poem").first{CardLayoutVersions.same(it.pack.templates.getValue("poem"),edited.templates.getValue("poem"))}
        LayoutStore.restoreCard(ctx,"poem",previous)
        assertEquals(version,LayoutStore.sourceVersion(ctx,"poem"))
        assertNotNull("the newer upstream version remains available after rollback",LayoutUpdates.candidate(ctx,LayoutUpdates.target(ctx,"poem")))
    }

    @Test fun independentlyImportedLocalEditsRetainTheirRealSourceVersionInHistory() {
        val origin="https://raw.githubusercontent.com/example/repo/main/one.json"
        val remote=pack("poem" to "remote")
        val source=CardLayoutVersions.version(remote.templates.getValue("poem"))
        val (added,id)=CloudBoards.add(emptyList(),pack("poem" to "custom before adding"),origin)
        val initial=added.map{it.copy(sourceVersion=source)}
        CloudBoards.save(ctx,initial)
        CloudBoards.save(ctx,CloudBoards.replace(initial,id,pack("poem" to "next remote version")))
        assertEquals(source,CloudBoards.historyFor(ctx,id).first().sourceVersion)
    }

    @Test fun unchangedScheduleRendersUpdatedAndRolledBackNativeLayout() = runBlocking {
        fun colour(value: String) = LayoutPack.parse("""{"schemaVersion":1,"templates":{"quote":{"nodes":[{"type":"rect","fill":"$value"}]}}}""")
        ContentOptions.setOnline(ctx, "quote", false)
        val plan = PlanStore.Fixed("08:00", "quote")
        PlanStore.saveFixed(ctx, listOf(plan))
        suspend fun pixel(): Int = CardSources.scheduledBitmap(ctx, PlanStore.fixed(ctx).single().template).let {
            try { it.getPixel(260, 440) } finally { it.recycle() }
        }
        LayoutStore.apply(ctx, colour("red"))
        assertEquals(android.graphics.Color.RED, pixel())
        LayoutStore.apply(ctx, colour("blue"))
        assertEquals(android.graphics.Color.BLUE, pixel())
        val old = LayoutStore.historyFor(ctx, "quote").first { it.pack.templates.getValue("quote").json.contains("red") }
        LayoutStore.restoreCard(ctx, "quote", old)
        assertEquals(android.graphics.Color.RED, pixel())
        assertEquals(plan, PlanStore.fixed(ctx).single())
    }

    @Test fun scheduledCloudKeepsItsIdAndDoesNotReuseTextFromABeforeUpdateCache() = runBlocking {
        val origin="https://raw.githubusercontent.com/shidaifufen/todoocard-eink/main/layouts/scenes/live-schedule-test.json"
        val (boards, id) = CloudBoards.add(emptyList(), pack("custom" to "version one"), origin)
        CloudBoards.save(ctx, boards)
        val before = boards.single()
        val key = before.planKey
        val plan = PlanStore.Fixed("08:00", key)
        PlanStore.saveFixed(ctx, listOf(plan))
        suspend fun scheduled(fetch: (String) -> LayoutPack.Pack): JSONObject {
            var draft: JSONObject? = null
            val bitmap = CloudBoards.scheduledBitmap(ctx, PlanStore.fixed(ctx).single().template, {}, { draft = it }, fetch)
            bitmap.recycle()
            return checkNotNull(draft)
        }
        val fresh = scheduled { pack("custom" to "live old cache") }
        assertTrue(fresh.getString("pack").contains("live old cache"))
        val next = pack("custom" to "confirmed version two")
        val updated = before.copy(pack = next, sourceVersion = CardLayoutVersions.version(next.templates.getValue("custom")))
        CloudBoards.save(ctx, listOf(updated))
        val offline = scheduled { error("offline") }
        assertTrue(offline.getString("pack").contains("confirmed version two"))
        assertEquals(id, offline.getString("boardId"))
        val old = CloudBoards.historyFor(ctx, id).first()
        CloudBoards.save(ctx, listOf(updated.copy(pack = old.pack, sourceVersion = old.sourceVersion, pinned = true)))
        val rolledBack = scheduled { next }
        assertTrue(rolledBack.getString("pack").contains("version one"))
        assertEquals(id, rolledBack.getString("boardId"))
        assertEquals(plan, PlanStore.fixed(ctx).single())
        assertNotNull(LayoutUpdates.candidate(ctx, LayoutUpdates.target(ctx, "custom", CloudBoards.load(ctx).single())))
    }

}
