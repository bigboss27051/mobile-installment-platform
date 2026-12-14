package com.mip.dpc

/**
 * Settings → Factory reset is blocked only while this app is Device Owner.
 * A recovery-mode wipe still removes Device Owner. Zero-touch re-provision
 * after that wipe is a separate path and is not implemented here.
 */
object FactoryResetPolicy {
    fun shouldBlock(isDeviceOwner: Boolean): Boolean = isDeviceOwner

    /**
     * After a shop Google account exists, Settings cannot add/remove/switch it (D-081).
     * While Accounts=0 (typical after Welcome QR), leave unlock so the shop can sign in once.
     */
    fun shouldLockAccounts(isDeviceOwner: Boolean, hasAnyAccount: Boolean): Boolean =
        isDeviceOwner && hasAnyAccount

    /** APKs from outside Play Store are blocked. Play Store installs stay allowed. */
    fun shouldBlockSideload(isDeviceOwner: Boolean): Boolean = isDeviceOwner

    /**
     * Customer builds hide developer options. The lab build used by this team
     * keeps USB debugging so a tablet under development stays reachable.
     */
    fun shouldBlockDeveloperMode(isDeviceOwner: Boolean, allowDeveloperMode: Boolean): Boolean =
        isDeviceOwner && !allowDeveloperMode

    /**
     * Customer builds turn USB data off, so a computer or a car cannot read the
     * device over the cable. Charging stays. The lab build keeps the cable open.
     */
    fun shouldBlockUsbData(isDeviceOwner: Boolean, allowDeveloperMode: Boolean): Boolean =
        isDeviceOwner && !allowDeveloperMode

    /**
     * Safe Mode can let a user disable or remove apps outside normal policy.
     * Block it while Device Owner. Does not survive a recovery wipe (D-105).
     */
    fun shouldBlockSafeBoot(isDeviceOwner: Boolean): Boolean = isDeviceOwner
}
