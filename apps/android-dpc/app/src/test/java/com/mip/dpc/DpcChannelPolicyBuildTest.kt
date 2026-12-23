package com.mip.dpc

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Source guards for lab factory-reset recovery and the shop pilot USB-debug hatch.
 */
class DpcChannelPolicyBuildTest {
    @Test
    fun labAllowsFactoryResetAndDeveloperMode() {
        val gradle = resolve("app/build.gradle.kts", "build.gradle.kts").readText()
        val lab = flavorBlock(gradle, "lab")
        assertTrue(lab.contains("""buildConfigField("boolean", "ALLOW_FACTORY_RESET", "true")"""))
        assertTrue(lab.contains("""buildConfigField("boolean", "ALLOW_DEVELOPER_MODE", "true")"""))
    }

    @Test
    fun shopBlocksFactoryResetAndPilotAllowsDeveloperMode() {
        val gradle = resolve("app/build.gradle.kts", "build.gradle.kts").readText()
        val shop = flavorBlock(gradle, "shop")
        assertTrue(shop.contains("""buildConfigField("boolean", "ALLOW_FACTORY_RESET", "false")"""))
        assertTrue(shop.contains("""buildConfigField("boolean", "ALLOW_DEVELOPER_MODE", "true")"""))
    }

    @Test
    fun labDeviceAdminDeclaresWipeDataAndShopDoesNot() {
        val lab = resolve(
            "app/src/lab/res/xml/device_admin.xml",
            "src/lab/res/xml/device_admin.xml",
        ).readText()
        val shop = resolve(
            "app/src/shop/res/xml/device_admin.xml",
            "src/shop/res/xml/device_admin.xml",
        ).readText()
        assertTrue(lab.contains("<wipe-data"))
        assertFalse(shop.contains("<wipe-data"))
    }

    private fun flavorBlock(gradle: String, flavor: String): String {
        val start = Regex("""create\("$flavor"\)\s*\{""").find(gradle)
            ?: error("flavor $flavor not found")
        val from = start.range.last
        var depth = 1
        var i = from + 1
        while (i < gradle.length && depth > 0) {
            when (gradle[i]) {
                '{' -> depth++
                '}' -> depth--
            }
            i++
        }
        return gradle.substring(start.range.first, i)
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
