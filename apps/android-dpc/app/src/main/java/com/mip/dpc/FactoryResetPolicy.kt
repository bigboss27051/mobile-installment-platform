package com.mip.dpc

/**
 * Device Owner guards. Shop still blocks Settings factory reset (D-080 / D-107).
 * Lab leaves Settings wipe and LabWipe open. A recovery-mode wipe still removes
 * Device Owner. Zero-touch re-provision after that wipe is not implemented here.
 */
object FactoryResetPolicy {
    fun shouldBlock(isDeviceOwner: Boolean): Boolean = isDeviceOwner

    /**
     * Shop Device Owner still blocks Settings factory reset (D-080).
     * Lab Device Owner leaves Settings wipe open so this team can re-provision.
     */
    fun shouldBlockFactoryReset(isDeviceOwner: Boolean, allowFactoryReset: Boolean): Boolean =
        isDeviceOwner && !allowFactoryReset

    /** LabWipeActivity is Device Owner wipe for approved lab recovery only. */
    fun shouldAllowLabWipe(isDeviceOwner: Boolean, allowFactoryReset: Boolean): Boolean =
        isDeviceOwner && allowFactoryReset

    /**
     * After a shop Google account exists, Settings cannot add/remove/switch it (D-081).
     * While Accounts=0 (typical after Welcome QR), leave unlock so the shop can sign in once.
     */
    fun shouldLockAccounts(isDeviceOwner: Boolean, hasAnyAccount: Boolean): Boolean =
        isDeviceOwner && hasAnyAccount

    /** APKs from outside Play Store are blocked. Play Store installs stay allowed. */
    fun shouldBlockSideload(isDeviceOwner: Boolean): Boolean = isDeviceOwner

    /**
     * Hide developer options only when the build does not allow them.
     * Lab and the shop pilot leave USB debugging open so a defective DPC
     * can still be recovered over the cable.
     */
    fun shouldBlockDeveloperMode(isDeviceOwner: Boolean, allowDeveloperMode: Boolean): Boolean =
        isDeviceOwner && !allowDeveloperMode

    /**
     * Turn USB data off only when the build does not allow developer mode.
     * Charging stays. Lab and the shop pilot keep the cable open.
     */
    fun shouldBlockUsbData(isDeviceOwner: Boolean, allowDeveloperMode: Boolean): Boolean =
        isDeviceOwner && !allowDeveloperMode

    /**
     * Safe Mode can let a user disable or remove apps outside normal policy.
     * Block it while Device Owner. Does not survive a recovery wipe (D-105).
     */
    fun shouldBlockSafeBoot(isDeviceOwner: Boolean): Boolean = isDeviceOwner
}
