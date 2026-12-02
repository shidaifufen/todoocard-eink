package com.shidaifufen.todocard

/** Minimum output pixels on the 528×792 card, applied after user scaling and fitting. */
internal object CardTypography {
    const val MIN_SIZE = 18f
    private val localMinimum = ThreadLocal<Float>()
    val minimum: Float get() = localMinimum.get() ?: MIN_SIZE
    fun size(value: Float) = value.coerceAtLeast(minimum)

    // Embedded cards are rasterised before scaling. Compensate there, not after pixels are lost.
    fun <T> atOutputScale(scale: Float, draw: () -> T): T {
        val previous = localMinimum.get()
        localMinimum.set(minimum / scale.coerceAtLeast(.001f))
        return try { draw() } finally {
            if (previous == null) localMinimum.remove() else localMinimum.set(previous)
        }
    }
}
