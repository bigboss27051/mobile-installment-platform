package com.mip.dpc

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Source-manifest guard: QR install is one APK; launcher must show one icon (LI-001 / LI-002).
 */
class LauncherIntentFilterTest {
    @Test
    fun onlyLabProvisioningActivityIsLauncher() {
        val manifest = resolveManifest()
        val text = manifest.readText()
        val launcherCount = Regex("""android\.intent\.category\.LAUNCHER""")
            .findAll(text)
            .count()
        assertEquals(
            "Expected exactly one LAUNCHER category in AndroidManifest.xml",
            1,
            launcherCount,
        )

        val labBlock = activityBlock(text, ".LabProvisioningActivity")
        assertTrue(
            "LabProvisioningActivity must remain LAUNCHER",
            labBlock.contains("android.intent.category.LAUNCHER"),
        )

        val pollBlock = activityBlock(text, ".CommandPollActivity")
        assertTrue(
            "CommandPollActivity must not declare LAUNCHER",
            !pollBlock.contains("android.intent.category.LAUNCHER"),
        )
    }

    private fun resolveManifest(): File {
        val candidates = listOf(
            File("src/main/AndroidManifest.xml"),
            File("app/src/main/AndroidManifest.xml"),
            File("apps/android-dpc/app/src/main/AndroidManifest.xml"),
        )
        return candidates.firstOrNull { it.isFile }
            ?: error("AndroidManifest.xml not found from cwd=${File(".").absolutePath}")
    }

    private fun activityBlock(manifest: String, androidName: String): String {
        val selfClosing = Regex(
            """<activity\b[^>]*android:name="$androidName"[^>]*/>""",
        ).find(manifest)
        if (selfClosing != null) {
            return selfClosing.value
        }
        val start = Regex(
            """<activity\b[^>]*android:name="$androidName"[^>]*>""",
        ).find(manifest) ?: error("activity $androidName not found")
        val from = start.range.first
        val endTag = "</activity>"
        val end = manifest.indexOf(endTag, from)
        require(end >= 0) { "unclosed activity $androidName" }
        return manifest.substring(from, end + endTag.length)
    }
}
