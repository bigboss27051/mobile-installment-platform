package com.mip.dpc

import org.junit.Assert.assertEquals
import org.junit.Test

class LabCheckInStatusTest {
    @Test
    fun prefersCheckInInProgressWhenCallPlanned() {
        assertEquals(
            "Checking in…",
            LabCheckInStatus.bodyLine(
                checkInPlanned = true,
                hasAgentSession = false,
            ),
        )
    }

    @Test
    fun showsAgentReadyWhenSessionExistsWithoutFreshExtras() {
        assertEquals(
            "Agent session ready. Open Command poller if needed.",
            LabCheckInStatus.bodyLine(
                checkInPlanned = false,
                hasAgentSession = true,
            ),
        )
    }

    @Test
    fun showsMissingExtrasWhenNeitherCallNorSession() {
        assertEquals(
            "No HTTPS enrollment extras on this launch.",
            LabCheckInStatus.bodyLine(
                checkInPlanned = false,
                hasAgentSession = false,
            ),
        )
    }
}
