package com.mip.dpc

object LabCheckInStatus {
    fun bodyLine(checkInPlanned: Boolean, hasAgentSession: Boolean): String {
        if (checkInPlanned) {
            return "Checking in…"
        }
        if (hasAgentSession) {
            return "Agent session ready. Open Command poller if needed."
        }
        return "No HTTPS enrollment extras on this launch."
    }
}
