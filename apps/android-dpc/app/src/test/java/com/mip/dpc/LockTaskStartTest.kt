package com.mip.dpc

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LockTaskStartTest {
    @Test
    fun onCreate_doesNotStartLockTask() {
        // STK-L22 / Android 10 crashed LOCK with "Invalid task, not in foreground"
        // when startLockTask ran from onCreate, before the activity was resumed.
        assertFalse(
            LockTaskStart.shouldAttempt(
                deviceOwner = true,
                clearLock = false,
                lifecycle = LockTaskLifecycle.CREATE,
            ),
        )
    }

    @Test
    fun onResume_startsLockTaskWhenDeviceOwnerAndShowingLock() {
        assertTrue(
            LockTaskStart.shouldAttempt(
                deviceOwner = true,
                clearLock = false,
                lifecycle = LockTaskLifecycle.RESUME,
            ),
        )
    }

    @Test
    fun clearLockOrMissingOwner_neverStartsLockTask() {
        assertFalse(
            LockTaskStart.shouldAttempt(
                deviceOwner = true,
                clearLock = true,
                lifecycle = LockTaskLifecycle.RESUME,
            ),
        )
        assertFalse(
            LockTaskStart.shouldAttempt(
                deviceOwner = false,
                clearLock = false,
                lifecycle = LockTaskLifecycle.RESUME,
            ),
        )
    }

    @Test
    fun notInForeground_isRetryable() {
        assertTrue(
            LockTaskStart.shouldRetry(
                IllegalArgumentException("Invalid task, not in foreground"),
            ),
        )
        assertFalse(LockTaskStart.shouldRetry(IllegalStateException("already locked")))
    }

    @Test
    fun ackSuccessOnlyAfterLockTaskIsActive() {
        assertEquals(
            LockTaskAck("ACKED_SUCCESS", "LOCK_TASK", "LOCK_TASK_ACTIVE"),
            LockTaskStart.ack(lockTaskActive = true),
        )
        assertEquals(
            LockTaskAck("ACKED_FAILED", "NONE", "LOCK_TASK_NOT_ACTIVE"),
            LockTaskStart.ack(lockTaskActive = false),
        )
    }
}
