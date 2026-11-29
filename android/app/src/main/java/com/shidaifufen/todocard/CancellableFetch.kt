package com.shidaifufen.todocard

import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.FutureTask
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** Isolate blocking DNS/socket reads so coroutine deadlines do not wait for their worker to return. */
internal object CancellableFetch {
    private val workers = ThreadPoolExecutor(0, 4, 30, TimeUnit.SECONDS, SynchronousQueue(),
        { work -> Thread(work, "todocard-content").apply { isDaemon = true } },
        ThreadPoolExecutor.AbortPolicy())

    suspend fun <T> run(timeoutMs: Long = 9_000, block: () -> T): T {
        currentCoroutineContext().ensureActive()
        val result = withTimeoutOrNull(timeoutMs) { Result.success(awaitRead(block)) }
            ?: throw java.net.SocketTimeoutException("联网请求超时（${timeoutMs / 1000}秒）")
        return result.getOrThrow()
    }

    private suspend fun <T> awaitRead(block: () -> T): T = suspendCancellableCoroutine { continuation ->
            val work = FutureTask<Unit> {
                val result = runCatching(block)
                if (continuation.isActive) continuation.resumeWith(result)
            }
            continuation.invokeOnCancellation { work.cancel(true) }
            try { workers.execute(work) }
            catch (error: java.util.concurrent.RejectedExecutionException) {
                continuation.resumeWith(Result.failure(IllegalStateException("联网请求仍在释放，请稍后重试", error)))
            }
        }
}
