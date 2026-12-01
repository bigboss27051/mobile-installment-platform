package com.mip.dpc

/**
 * Enrollment extras must survive a failed check-in so Lab / compliance can retry
 * after Setup Wizard networking is ready. Clear only when an agent session exists.
 */
object EnrollmentExtrasRetention {
    fun shouldClear(result: CheckInHttpResult): Boolean {
        return !result.agentToken.isNullOrBlank() && !result.apiBase.isNullOrBlank()
    }
}
