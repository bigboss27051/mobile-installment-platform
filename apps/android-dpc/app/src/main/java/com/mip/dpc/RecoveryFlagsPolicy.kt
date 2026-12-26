package com.mip.dpc

/**
 * Resolves USB-debug / factory-reset recovery flags.
 * Flavor BuildConfig is the offline default (D-107). Firebase Remote Config
 * may override either flag after a successful fetch (D-108).
 */
object RecoveryFlagsPolicy {
    fun flavorDefaults(channel: String): RecoveryFlags =
        if (channel == "lab") {
            RecoveryFlags(allowDeveloperMode = true, allowFactoryReset = true)
        } else {
            RecoveryFlags(allowDeveloperMode = true, allowFactoryReset = false)
        }

    fun developerModeKey(channel: String): String =
        "dpc_${normalizedChannel(channel)}_allow_developer_mode"

    fun factoryResetKey(channel: String): String =
        "dpc_${normalizedChannel(channel)}_allow_factory_reset"

    fun resolve(
        flavor: RecoveryFlags,
        remoteDeveloperMode: Boolean?,
        remoteFactoryReset: Boolean?,
        cached: RecoveryFlags?,
    ): RecoveryFlags {
        val fallback = cached ?: flavor
        return RecoveryFlags(
            allowDeveloperMode = remoteDeveloperMode ?: fallback.allowDeveloperMode,
            allowFactoryReset = remoteFactoryReset ?: fallback.allowFactoryReset,
        )
    }

    /**
     * LabWipe stays a lab-flavor recovery tool. Shop may open Settings factory
     * reset via Remote Config, but shop APK still omits wipe-data.
     */
    fun shouldAllowLabWipe(
        isDeviceOwner: Boolean,
        flavorAllowsFactoryReset: Boolean,
        resolvedAllowFactoryReset: Boolean,
    ): Boolean = isDeviceOwner && flavorAllowsFactoryReset && resolvedAllowFactoryReset

    private fun normalizedChannel(channel: String): String =
        if (channel == "lab") "lab" else "shop"
}
