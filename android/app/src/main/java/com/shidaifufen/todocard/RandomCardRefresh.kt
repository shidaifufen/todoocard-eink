package com.shidaifufen.todocard

import kotlinx.coroutines.*
import android.os.SystemClock

/** Keep trying other selected cards before accepting stale content. No BLE work happens here. */
internal object RandomCardRefresh {
    data class Result<T>(val kind: String, val value: T, val failures: Int)
    suspend fun <T> choose(
        candidates: List<String>,
        perCandidateMs: Long = 15_000,
        totalMs: Long = 60_000,
        now: () -> Long = SystemClock::elapsedRealtime,
        onFailure: (String, Long, String) -> Unit,
        fetch: suspend (String) -> T,
    ): Result<T> {
        val start = now()
        var failures = 0
        var last: Exception? = null
        for (kind in candidates.distinct()) {
            val remaining = totalMs - (now() - start)
            if (remaining <= 0) break
            val at = now()
            try {
                val value = withContext(Dispatchers.Default) {
                    withTimeout(minOf(perCandidateMs, remaining)) { fetch(kind) }
                }
                return Result(kind, value, failures)
            } catch (error: Exception) {
                if (error is CancellationException && error !is TimeoutCancellationException) throw error
                failures++
                val message = if (error is TimeoutCancellationException) "刷新超时，优先换另一张" else
                    error.message ?: "获取失败"
                onFailure(kind, now() - at, message)
                last = error
            }
        }
        throw IllegalStateException("所选卡片均未能及时刷新，获取失败记录已保存", last)
    }
}
