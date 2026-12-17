package com.mip.dpc

/**
 * Safe Crashlytics custom keys for DPC. Never attach tokens, IMEI, national IDs, or QR secrets.
 */
data class CrashReportingSnapshot(
    val channel: String,
    val versionName: String,
    val versionCode: Int,
    val deviceOwner: Boolean? = null,
)

object CrashReportingKeys {
    const val KEY_CHANNEL = "mip_channel"
    const val KEY_VERSION_NAME = "mip_version_name"
    const val KEY_VERSION_CODE = "mip_version_code"
    const val KEY_DEVICE_OWNER = "mip_device_owner"

    private const val MAX_VALUE_LENGTH = 200

    fun customKeys(snapshot: CrashReportingSnapshot): Map<String, String> {
        val keys =
            linkedMapOf(
                KEY_CHANNEL to snapshot.channel,
                KEY_VERSION_NAME to snapshot.versionName,
                KEY_VERSION_CODE to snapshot.versionCode.toString(),
            )
        if (snapshot.deviceOwner != null) {
            keys[KEY_DEVICE_OWNER] = snapshot.deviceOwner.toString()
        }
        return keys.filterValues { isAllowedCustomValue(it) }
    }

    fun isAllowedCustomValue(value: String): Boolean {
        if (value.isEmpty() || value.length > MAX_VALUE_LENGTH) {
            return false
        }
        if (value.startsWith("enc_", ignoreCase = true)) {
            return false
        }
        if (value.startsWith("Bearer ", ignoreCase = true)) {
            return false
        }
        return true
    }
}
