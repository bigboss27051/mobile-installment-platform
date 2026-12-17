package com.mip.dpc

import android.app.admin.DevicePolicyManager
import android.content.Context
import com.google.firebase.crashlytics.FirebaseCrashlytics

/**
 * Installs Crashlytics custom keys only (collection is enabled by the SDK by default).
 * Does not set user id to UUID/IMEI/token.
 */
object CrashReporting {
    fun install(context: Context) {
        val appContext = context.applicationContext
        val dpm = appContext.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val snapshot =
            CrashReportingSnapshot(
                channel = BuildConfig.MIP_CHANNEL,
                versionName = BuildConfig.VERSION_NAME,
                versionCode = BuildConfig.VERSION_CODE,
                deviceOwner = dpm.isDeviceOwnerApp(appContext.packageName),
            )
        val crashlytics = FirebaseCrashlytics.getInstance()
        for ((key, value) in CrashReportingKeys.customKeys(snapshot)) {
            crashlytics.setCustomKey(key, value)
        }
    }
}
