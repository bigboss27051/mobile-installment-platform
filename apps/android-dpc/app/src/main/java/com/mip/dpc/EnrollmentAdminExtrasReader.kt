package com.mip.dpc

import android.app.admin.DevicePolicyManager
import android.os.Bundle
import android.os.PersistableBundle

/**
 * Reads enrollment keys from provisioning intents.
 *
 * Android Enterprise puts admin extras in a [PersistableBundle]. [Bundle.getBundle] returns null
 * for that type (ClassCast), so callers must also accept [PersistableBundle] or check-in never runs.
 */
object EnrollmentAdminExtrasReader {
    fun read(
        nestedLookup: ((String) -> String?)?,
        flatLookup: (String) -> String?,
    ): Map<String, String?> {
        if (nestedLookup != null) {
            return fromStringLookup(nestedLookup)
        }
        return fromStringLookup(flatLookup)
    }

    fun fromIntentExtras(extras: Bundle?): Map<String, String?> {
        if (extras == null) {
            return emptyMap()
        }
        return read(
            nestedLookup = nestedLookup(extras),
            flatLookup = { extras.getString(it) },
        )
    }

    private fun fromStringLookup(lookup: (String) -> String?): Map<String, String?> {
        return mapOf(
            EnrollmentExtras.SESSION_KEY to lookup(EnrollmentExtras.SESSION_KEY),
            EnrollmentExtras.TOKEN_KEY to lookup(EnrollmentExtras.TOKEN_KEY),
            EnrollmentExtras.ENDPOINT_KEY to lookup(EnrollmentExtras.ENDPOINT_KEY),
        )
    }

    private fun nestedLookup(extras: Bundle): ((String) -> String?)? {
        val key = DevicePolicyManager.EXTRA_PROVISIONING_ADMIN_EXTRAS_BUNDLE
        extras.getBundle(key)?.let { bundle ->
            return { bundle.getString(it) }
        }
        @Suppress("DEPRECATION")
        return when (val raw = extras.get(key)) {
            is PersistableBundle -> {
                { raw.getString(it) }
            }
            is Bundle -> {
                { raw.getString(it) }
            }
            else -> null
        }
    }
}
