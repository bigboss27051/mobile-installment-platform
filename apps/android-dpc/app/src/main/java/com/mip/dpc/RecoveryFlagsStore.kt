package com.mip.dpc

import android.content.Context

class RecoveryFlagsStore(context: Context) {
    private val prefs =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun load(): RecoveryFlags? {
        if (!prefs.getBoolean(KEY_PRESENT, false)) {
            return null
        }
        return RecoveryFlags(
            allowDeveloperMode = prefs.getBoolean(KEY_DEVELOPER, false),
            allowFactoryReset = prefs.getBoolean(KEY_FACTORY, false),
        )
    }

    fun save(flags: RecoveryFlags) {
        prefs.edit()
            .putBoolean(KEY_PRESENT, true)
            .putBoolean(KEY_DEVELOPER, flags.allowDeveloperMode)
            .putBoolean(KEY_FACTORY, flags.allowFactoryReset)
            .apply()
    }

    companion object {
        const val PREFS = "mip_recovery_flags"
        private const val KEY_PRESENT = "present"
        private const val KEY_DEVELOPER = "allowDeveloperMode"
        private const val KEY_FACTORY = "allowFactoryReset"
    }
}
