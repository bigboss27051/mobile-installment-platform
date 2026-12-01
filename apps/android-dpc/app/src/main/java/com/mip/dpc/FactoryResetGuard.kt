package com.mip.dpc

import android.accounts.AccountManager
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.UserManager
import android.util.Log

object FactoryResetGuard {
    fun apply(context: Context) {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
            ?: return
        if (!FactoryResetPolicy.shouldBlock(dpm.isDeviceOwnerApp(context.packageName))) {
            return
        }
        val admin = ComponentName(context, MipDeviceAdminReceiver::class.java)
        dpm.addUserRestriction(admin, UserManager.DISALLOW_FACTORY_RESET)
        applyAccountLock(context, dpm, admin)
        if (FactoryResetPolicy.shouldBlockSideload(true)) {
            dpm.addUserRestriction(admin, UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                dpm.addUserRestriction(admin, UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES_GLOBALLY)
            }
        }
        if (FactoryResetPolicy.shouldBlockDeveloperMode(true, BuildConfig.ALLOW_DEVELOPER_MODE)) {
            dpm.addUserRestriction(admin, UserManager.DISALLOW_DEBUGGING_FEATURES)
        }
        applyUsbData(dpm, admin, BuildConfig.ALLOW_DEVELOPER_MODE)
    }

    private fun applyAccountLock(
        context: Context,
        dpm: DevicePolicyManager,
        admin: ComponentName,
    ) {
        val hasAnyAccount = try {
            AccountManager.get(context).accounts.isNotEmpty()
        } catch (_: Exception) {
            false
        }
        if (FactoryResetPolicy.shouldLockAccounts(isDeviceOwner = true, hasAnyAccount = hasAnyAccount)) {
            dpm.addUserRestriction(admin, UserManager.DISALLOW_MODIFY_ACCOUNTS)
        } else {
            dpm.clearUserRestriction(admin, UserManager.DISALLOW_MODIFY_ACCOUNTS)
        }
    }

    private fun applyUsbData(
        dpm: DevicePolicyManager,
        admin: ComponentName,
        allowDeveloperMode: Boolean,
    ) {
        if (FactoryResetPolicy.shouldBlockUsbData(isDeviceOwner = true, allowDeveloperMode)) {
            dpm.addUserRestriction(admin, UserManager.DISALLOW_USB_FILE_TRANSFER)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                dpm.setUsbDataSignalingEnabled(false)
            }
            dpm.setApplicationHidden(admin, ANDROID_AUTO_PACKAGE, true)
            return
        }
        dpm.clearUserRestriction(admin, UserManager.DISALLOW_USB_FILE_TRANSFER)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Some OEMs (Xiaomi Pad lab) throw IllegalStateException even when enabling.
            // Never crash Application.onCreate — blocks LabWipeActivity and policy recovery.
            try {
                dpm.setUsbDataSignalingEnabled(true)
            } catch (error: IllegalStateException) {
                Log.w(TAG, "setUsbDataSignalingEnabled(true) unsupported on this OEM", error)
            }
        }
        dpm.setApplicationHidden(admin, ANDROID_AUTO_PACKAGE, false)
    }

    private const val ANDROID_AUTO_PACKAGE = "com.google.android.projection.gearhead"
    private const val TAG = "FactoryResetGuard"
}
