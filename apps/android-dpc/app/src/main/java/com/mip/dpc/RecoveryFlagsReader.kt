package com.mip.dpc

import android.content.Context

object RecoveryFlagsReader {
    fun current(context: Context): RecoveryFlags {
        val flavor = RecoveryFlagsPolicy.flavorDefaults(BuildConfig.MIP_CHANNEL)
        return RecoveryFlagsPolicy.resolve(
            flavor = flavor,
            remoteDeveloperMode = null,
            remoteFactoryReset = null,
            cached = RecoveryFlagsStore(context).load(),
        )
    }
}
