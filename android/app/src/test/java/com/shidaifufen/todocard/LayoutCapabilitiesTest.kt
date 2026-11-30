package com.shidaifufen.todocard

import android.graphics.Color
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class LayoutCapabilitiesTest {
    private fun pack(node: String, extra: String = "") = LayoutPack.parse("""{"schemaVersion":1,$extra
        "templates":{"custom":{"nodes":[$node]}}}""")
    @Test fun optionalGeometryDefaultsAndAffineParametersWork() {
        val old = pack("""{"type":"rect","fill":"red"}""")
        val image = LayoutRender.render(Render.Card(kind="custom"),old.templates.getValue("custom"))
        assertEquals(Color.RED,image.getPixel(527,791));image.recycle()
        val n = JSONObject("""{"type":"rect","x":10,"y":100,"width":100,"height":100,
            "adjustments":{"y":{"elementSpacing":100},"height":{"elementSpacing":-100}}}""")
        LayoutCapabilities.validate(n)
        val resolved=LayoutCapabilities.resolve(n,Render.Card(elementSpacing=1.4f))
        assertEquals(140.0,resolved.getDouble("y"),.001)
        assertEquals(60.0,resolved.getDouble("height"),.001)
    }
    @Test fun unavailableAndUnsafeCapabilitiesAreRejected() {
        val invalid=listOf(
            """{"type":"text","baseline":-1}""",
            """{"type":"text","minTextSize":60,"maxTextSize":20}""",
            """{"type":"text","overflow":"execute"}""",
            """{"type":"rect","adjustments":{"y":{"script":"alert(1)"}}}""",
            """{"type":"rect","y":700,"height":90,"adjustments":{"y":{"elementSpacing":700}}}""")
        invalid.forEach { raw -> assertTrue(raw, runCatching { pack(raw) }.isFailure) }
        assertTrue(runCatching { pack("""{"type":"rect"}""",""""requires":["unknown-widget"],""") }.isFailure)
        assertTrue(runCatching { LayoutCapabilities.validate(JSONObject().put("baseline",Double.POSITIVE_INFINITY)) }.isFailure)
    }
    @Test fun declarationsSurviveExportAndRollback() {
        val ctx=RuntimeEnvironment.getApplication()
        LayoutStore.init(ctx);LayoutStore.reset(ctx)
        try {
            val enhanced=pack("""{"type":"text","text":"Hello","baseline":40,"height":80,"overflow":"clip"}""")
            assertTrue(enhanced.json.contains("text-v2"))
            LayoutStore.apply(ctx,enhanced)
            assertTrue(LayoutStore.export(ctx).contains("text-v2"))
            val next=pack("""{"type":"rect","fill":"blue"}""")
            LayoutStore.apply(ctx,next);LayoutStore.undo(ctx)
            assertEquals(enhanced.templates["custom"],LayoutStore.template("custom"))
        } finally { LayoutStore.reset(ctx) }
    }
    @Test fun baselineTextIsNotSilentlyRemovedAtLargeFontSize() {
        val enhanced=pack("""{"type":"text","text":"11°","x":48,"y":116,"width":246,
            "height":132,"textSize":88,"maxTextSize":103,"baseline":115,"overflow":"clip","bold":true}""")
        val image=LayoutRender.render(Render.Card(kind="custom",fontScale=1.3f),enhanced.templates.getValue("custom"))
        var pixels=0
        for(y in 116 until 248)for(x in 48 until 294)if(image.getPixel(x,y)==Color.BLACK)pixels++
        assertTrue("temperature must remain visible",pixels>100);image.recycle()
    }
}
