package com.mip.dpc

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Source guards: DPC reads Firebase Remote Config for USB debug / factory reset
 * and keeps flavor BuildConfig as the offline default.
 */
class RecoveryRemoteConfigBuildTest {
    @Test
    fun gradleDependsOnFirebaseRemoteConfig() {
        val gradle = resolve("app/build.gradle.kts", "build.gradle.kts").readText()
        assertTrue(gradle.contains("firebase-config"))
    }

    @Test
    fun defaultsXmlMatchesD107FlavorPolicy() {
        val xml =
            resolve(
                "app/src/main/res/xml/remote_config_defaults.xml",
                "src/main/res/xml/remote_config_defaults.xml",
            ).readText()
        assertTrue(xml.contains("dpc_lab_allow_developer_mode"))
        assertTrue(xml.contains("dpc_lab_allow_factory_reset"))
        assertTrue(xml.contains("dpc_shop_allow_developer_mode"))
        assertTrue(xml.contains("dpc_shop_allow_factory_reset"))
        assertTrue(xml.contains("<key>dpc_shop_allow_factory_reset</key>"))
        assertTrue(Regex("""dpc_shop_allow_factory_reset</key>\s*<value>false</value>""").containsMatchIn(xml))
        assertTrue(Regex("""dpc_lab_allow_factory_reset</key>\s*<value>true</value>""").containsMatchIn(xml))
    }

    @Test
    fun factoryResetGuardUsesResolvedRecoveryFlags() {
        val guard =
            resolve(
                "app/src/main/java/com/mip/dpc/FactoryResetGuard.kt",
                "src/main/java/com/mip/dpc/FactoryResetGuard.kt",
            ).readText()
        assertTrue(guard.contains("RecoveryFlagsReader.current"))
        assertFalse(guard.contains("BuildConfig.ALLOW_FACTORY_RESET"))
        assertFalse(guard.contains("BuildConfig.ALLOW_DEVELOPER_MODE"))
    }

    private fun resolve(vararg relatives: String): File {
        val prefixes = listOf(
            File("."),
            File("app"),
            File("apps/android-dpc"),
            File("apps/android-dpc/app"),
        )
        for (prefix in prefixes) {
            for (relative in relatives) {
                val candidate = File(prefix, relative)
                if (candidate.isFile) {
                    return candidate
                }
            }
        }
        error("none of ${relatives.joinToString()} found from cwd=${File(".").absolutePath}")
    }
}
