package com.mip.dpc

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CrashReportingKeysTest {
    @Test
    fun buildsOnlySafeCustomKeys() {
        val keys =
            CrashReportingKeys.customKeys(
                CrashReportingSnapshot(
                    channel = "lab",
                    versionName = "0.1.31-lab",
                    versionCode = 31,
                    deviceOwner = true,
                ),
            )

        assertEquals(
            mapOf(
                CrashReportingKeys.KEY_CHANNEL to "lab",
                CrashReportingKeys.KEY_VERSION_NAME to "0.1.31-lab",
                CrashReportingKeys.KEY_VERSION_CODE to "31",
                CrashReportingKeys.KEY_DEVICE_OWNER to "true",
            ),
            keys,
        )
        assertFalse(keys.keys.any { it.contains("token", ignoreCase = true) })
        assertFalse(keys.keys.any { it.contains("imei", ignoreCase = true) })
    }

    @Test
    fun omitsNullDeviceOwner() {
        val keys =
            CrashReportingKeys.customKeys(
                CrashReportingSnapshot(
                    channel = "shop",
                    versionName = "0.2.3-shop",
                    versionCode = 23,
                    deviceOwner = null,
                ),
            )

        assertEquals("shop", keys[CrashReportingKeys.KEY_CHANNEL])
        assertFalse(keys.containsKey(CrashReportingKeys.KEY_DEVICE_OWNER))
    }

    @Test
    fun rejectsSecretLookingValues() {
        assertFalse(CrashReportingKeys.isAllowedCustomValue("enc_abc123"))
        assertFalse(CrashReportingKeys.isAllowedCustomValue("a".repeat(201)))
        assertFalse(CrashReportingKeys.isAllowedCustomValue("Bearer eyJhbGciOi"))
        assertTrue(CrashReportingKeys.isAllowedCustomValue("lab"))
        assertTrue(CrashReportingKeys.isAllowedCustomValue("0.1.31-lab"))
    }
}
