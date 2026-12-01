package com.mip.dpc

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class EnrollmentAdminExtrasReaderTest {
    @Test
    fun prefersNestedPersistableValuesWhenFlatIntentHasNone() {
        // Setup Wizard stores PROVISIONING_ADMIN_EXTRAS as PersistableBundle.
        // Bundle.getBundle() returns null for that type; flat intent keys stay empty.
        val nested =
            mapOf(
                EnrollmentExtras.SESSION_KEY to "11111111-1111-4111-8111-111111111111",
                EnrollmentExtras.TOKEN_KEY to "enc_from_qr",
                EnrollmentExtras.ENDPOINT_KEY to
                    "https://api.example.test/api/v1/devices/enroll/check-in",
            )
        val flat = emptyMap<String, String?>()

        val resolved = EnrollmentAdminExtrasReader.read(
            nestedLookup = { nested[it] },
            flatLookup = { flat[it] },
        )

        assertEquals("enc_from_qr", resolved[EnrollmentExtras.TOKEN_KEY])
        assertEquals(
            "https://api.example.test/api/v1/devices/enroll/check-in",
            resolved[EnrollmentExtras.ENDPOINT_KEY],
        )
        assertEquals(
            "11111111-1111-4111-8111-111111111111",
            resolved[EnrollmentExtras.SESSION_KEY],
        )
    }

    @Test
    fun fallsBackToFlatExtrasWhenNestedMissing() {
        val flat =
            mapOf(
                EnrollmentExtras.TOKEN_KEY to "enc_adb",
                EnrollmentExtras.ENDPOINT_KEY to
                    "https://api.example.test/api/v1/devices/enroll/check-in",
            )

        val resolved = EnrollmentAdminExtrasReader.read(
            nestedLookup = null,
            flatLookup = { flat[it] },
        )

        assertEquals("enc_adb", resolved[EnrollmentExtras.TOKEN_KEY])
        assertNull(resolved[EnrollmentExtras.SESSION_KEY])
    }
}
