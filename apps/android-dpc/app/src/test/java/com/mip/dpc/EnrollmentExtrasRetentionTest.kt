package com.mip.dpc

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EnrollmentExtrasRetentionTest {
    @Test
    fun keepsExtrasWhenCheckInDidNotYieldAgentSession() {
        assertFalse(
            EnrollmentExtrasRetention.shouldClear(
                CheckInHttpResult(
                    message = "500 boom",
                    agentToken = null,
                    deviceId = null,
                    apiBase = null,
                ),
            ),
        )
        assertFalse(
            EnrollmentExtrasRetention.shouldClear(
                CheckInHttpResult(
                    message = "200 ok but incomplete",
                    agentToken = " ",
                    deviceId = "device-1",
                    apiBase = "https://api-dev.mb-pay.net/api/v1",
                ),
            ),
        )
    }

    @Test
    fun clearsExtrasOnlyAfterAgentSessionIsReady() {
        assertTrue(
            EnrollmentExtrasRetention.shouldClear(
                CheckInHttpResult(
                    message = "200 ok",
                    agentToken = "agt_ok",
                    deviceId = "device-1",
                    apiBase = "https://api-dev.mb-pay.net/api/v1",
                ),
            ),
        )
    }
}
