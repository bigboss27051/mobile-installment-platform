package com.mip.dpc

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RecoveryFlagsPolicyTest {
    @Test
    fun labDefaultsLeaveDeveloperModeAndFactoryResetOpen() {
        val defaults = RecoveryFlagsPolicy.flavorDefaults("lab")
        assertTrue(defaults.allowDeveloperMode)
        assertTrue(defaults.allowFactoryReset)
    }

    @Test
    fun shopDefaultsLeaveDeveloperModeOpenAndBlockFactoryReset() {
        val defaults = RecoveryFlagsPolicy.flavorDefaults("shop")
        assertTrue(defaults.allowDeveloperMode)
        assertFalse(defaults.allowFactoryReset)
    }

    @Test
    fun remoteValuesOverrideFlavorDefaults() {
        val resolved =
            RecoveryFlagsPolicy.resolve(
                flavor = RecoveryFlagsPolicy.flavorDefaults("shop"),
                remoteDeveloperMode = false,
                remoteFactoryReset = true,
                cached = null,
            )
        assertFalse(resolved.allowDeveloperMode)
        assertTrue(resolved.allowFactoryReset)
    }

    @Test
    fun missingRemoteValuesKeepLastCacheThenFlavorDefaults() {
        val cached =
            RecoveryFlags(
                allowDeveloperMode = false,
                allowFactoryReset = true,
            )
        val fromCache =
            RecoveryFlagsPolicy.resolve(
                flavor = RecoveryFlagsPolicy.flavorDefaults("lab"),
                remoteDeveloperMode = null,
                remoteFactoryReset = null,
                cached = cached,
            )
        assertEquals(cached, fromCache)

        val fromFlavor =
            RecoveryFlagsPolicy.resolve(
                flavor = RecoveryFlagsPolicy.flavorDefaults("shop"),
                remoteDeveloperMode = null,
                remoteFactoryReset = null,
                cached = null,
            )
        assertEquals(RecoveryFlagsPolicy.flavorDefaults("shop"), fromFlavor)
    }

    @Test
    fun remoteConfigKeysAreChannelScopedBecauseLabAndShopSharePackageName() {
        assertEquals(
            "dpc_lab_allow_developer_mode",
            RecoveryFlagsPolicy.developerModeKey("lab"),
        )
        assertEquals(
            "dpc_lab_allow_factory_reset",
            RecoveryFlagsPolicy.factoryResetKey("lab"),
        )
        assertEquals(
            "dpc_shop_allow_developer_mode",
            RecoveryFlagsPolicy.developerModeKey("shop"),
        )
        assertEquals(
            "dpc_shop_allow_factory_reset",
            RecoveryFlagsPolicy.factoryResetKey("shop"),
        )
    }

    @Test
    fun labWipeStaysLabFlavorOnlyEvenIfShopRemoteConfigOpensSettingsReset() {
        assertTrue(
            RecoveryFlagsPolicy.shouldAllowLabWipe(
                isDeviceOwner = true,
                flavorAllowsFactoryReset = true,
                resolvedAllowFactoryReset = true,
            ),
        )
        assertFalse(
            RecoveryFlagsPolicy.shouldAllowLabWipe(
                isDeviceOwner = true,
                flavorAllowsFactoryReset = false,
                resolvedAllowFactoryReset = true,
            ),
        )
        assertFalse(
            RecoveryFlagsPolicy.shouldAllowLabWipe(
                isDeviceOwner = true,
                flavorAllowsFactoryReset = true,
                resolvedAllowFactoryReset = false,
            ),
        )
    }
}
