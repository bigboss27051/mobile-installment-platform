package com.mip.dpc

enum class LockTaskLifecycle {
    CREATE,
    RESUME,
}

data class LockTaskAck(
    val status: String,
    val platformState: String,
    val resultCode: String,
)

/**
 * Lock Task may start only after the activity is resumed. Android 10 rejects
 * [android.app.Activity.startLockTask] from [android.app.Activity.onCreate]
 * with "Invalid task, not in foreground", which finishes mp_pay lock immediately.
 */
object LockTaskStart {
    fun shouldAttempt(
        deviceOwner: Boolean,
        clearLock: Boolean,
        lifecycle: LockTaskLifecycle,
    ): Boolean =
        deviceOwner &&
            !clearLock &&
            lifecycle == LockTaskLifecycle.RESUME

    fun shouldRetry(error: Throwable): Boolean {
        val message = error.message.orEmpty()
        return error is IllegalArgumentException &&
            message.contains("not in foreground", ignoreCase = true)
    }

    fun ack(lockTaskActive: Boolean): LockTaskAck =
        if (lockTaskActive) {
            LockTaskAck(
                status = "ACKED_SUCCESS",
                platformState = "LOCK_TASK",
                resultCode = "LOCK_TASK_ACTIVE",
            )
        } else {
            LockTaskAck(
                status = "ACKED_FAILED",
                platformState = "NONE",
                resultCode = "LOCK_TASK_NOT_ACTIVE",
            )
        }
}

object LockTaskRuntime {
    @Volatile
    private var active: Boolean = false

    fun markActive() {
        active = true
    }

    fun markInactive() {
        active = false
    }

    fun isActive(): Boolean = active

    fun awaitActive(timeoutMs: Long, sleepMs: Long = 50L): Boolean {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (active) {
                return true
            }
            try {
                Thread.sleep(sleepMs)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return active
            }
        }
        return active
    }
}
