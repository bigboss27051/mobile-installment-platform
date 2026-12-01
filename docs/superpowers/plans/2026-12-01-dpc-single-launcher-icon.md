# DPC Single Launcher Icon Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After QR/APK install of `com.mip.dpc`, the home launcher shows one icon (`LabProvisioningActivity`) instead of two.

**Architecture:** Remove the `MAIN`/`LAUNCHER` intent-filter from `CommandPollActivity` in the shared AndroidManifest. Keep the activity exported so PolicyRecovery and explicit intents still work. Guard with a JVM unit test that parses the source manifest and asserts exactly one `LAUNCHER` category, on `.LabProvisioningActivity` only. Bump lab/shop version codes for the next hosted APK; checksum rotation stays an ops step after publish.

**Tech Stack:** Android Manifest, Kotlin JUnit (`apps/android-dpc` unit tests), Gradle product flavors `lab` / `shop`

**Spec:** [docs/superpowers/specs/2026-12-01-dpc-single-launcher-icon-design.md](../specs/2026-12-01-dpc-single-launcher-icon-design.md)

---

## File map

| File | Responsibility |
|------|----------------|
| `apps/android-dpc/app/src/main/AndroidManifest.xml` | Remove launcher intent-filter from `CommandPollActivity` |
| `apps/android-dpc/app/src/test/java/com/mip/dpc/LauncherIntentFilterTest.kt` | Assert single LAUNCHER activity in source manifest |
| `apps/android-dpc/app/build.gradle.kts` | Bump `lab`/`shop` `versionCode` + `versionName` |
| `apps/android-dpc/README.md` | Keep version table in sync |
| `docs/superpowers/specs/2026-12-01-dpc-single-launcher-icon-design.md` | Mark status Implemented when done |

---

### Task 1: Failing launcher-intent unit test

**Files:**
- Create: `apps/android-dpc/app/src/test/java/com/mip/dpc/LauncherIntentFilterTest.kt`
- Test: same file

- [ ] **Step 1: Write the failing test**

Create `apps/android-dpc/app/src/test/java/com/mip/dpc/LauncherIntentFilterTest.kt`:

```kotlin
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
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
cd apps/android-dpc && ./gradlew :app:testLabDebugUnitTest --tests com.mip.dpc.LauncherIntentFilterTest
```

Expected: FAIL — assertion on launcher count (actual `2`) or `CommandPollActivity must not declare LAUNCHER`.

- [ ] **Step 3: Commit**

```bash
git add apps/android-dpc/app/src/test/java/com/mip/dpc/LauncherIntentFilterTest.kt
git commit -m "$(cat <<'EOF'
test(dpc): require single LAUNCHER activity in manifest

EOF
)"
```

---

### Task 2: Remove CommandPoll launcher intent-filter

**Files:**
- Modify: `apps/android-dpc/app/src/main/AndroidManifest.xml` (CommandPollActivity block ≈ lines 85–93)
- Test: `apps/android-dpc/app/src/test/java/com/mip/dpc/LauncherIntentFilterTest.kt`

- [ ] **Step 1: Edit CommandPollActivity so it has no intent-filter**

Replace the `CommandPollActivity` declaration with:

```xml
        <activity
            android:name=".CommandPollActivity"
            android:exported="true"
            android:theme="@style/Theme.Mip.Dpc.Lab" />
```

Do **not** remove `LabProvisioningActivity`’s `MAIN`/`LAUNCHER` filter. Do **not** delete `CommandPollActivity` (PolicyRecovery still starts it by class).

- [ ] **Step 2: Re-run unit test**

Run:

```bash
cd apps/android-dpc && ./gradlew :app:testLabDebugUnitTest --tests com.mip.dpc.LauncherIntentFilterTest
```

Expected: PASS

- [ ] **Step 3: Run full DPC unit tests**

Run:

```bash
cd apps/android-dpc && ./gradlew :app:testLabDebugUnitTest
```

Expected: BUILD SUCCESSFUL; all unit tests PASS

- [ ] **Step 4: Commit**

```bash
git add apps/android-dpc/app/src/main/AndroidManifest.xml
git commit -m "$(cat <<'EOF'
fix(dpc): show one launcher icon after QR install

EOF
)"
```

---

### Task 3: Bump versions + docs

**Files:**
- Modify: `apps/android-dpc/app/build.gradle.kts` (lab/shop `versionCode` / `versionName`)
- Modify: `apps/android-dpc/README.md` (Flavors table versions)
- Modify: `docs/superpowers/specs/2026-12-01-dpc-single-launcher-icon-design.md` (Status line)

- [ ] **Step 1: Bump flavor versions**

In `apps/android-dpc/app/build.gradle.kts`, set:

```kotlin
        create("lab") {
            dimension = "channel"
            versionCode = 28
            versionName = "0.1.28-lab"
            // ... unchanged fields ...
        }
        create("shop") {
            dimension = "channel"
            versionCode = 22
            versionName = "0.2.2-shop"
            // ... unchanged fields ...
        }
```

- [ ] **Step 2: Sync README flavors table**

In `apps/android-dpc/README.md`, update the Flavors table to `0.1.28-lab` and `0.2.2-shop`.

- [ ] **Step 3: Mark design Implemented**

In `docs/superpowers/specs/2026-12-01-dpc-single-launcher-icon-design.md`, change:

```markdown
**Status:** Implemented
```

- [ ] **Step 4: Commit**

```bash
git add apps/android-dpc/app/build.gradle.kts apps/android-dpc/README.md docs/superpowers/specs/2026-12-01-dpc-single-launcher-icon-design.md
git commit -m "$(cat <<'EOF'
chore(dpc): bump versions after single-launcher fix

EOF
)"
```

---

### Task 4: Ops note (no code — after publish)

**Files:** none in-repo required for this task

- [ ] **Step 1: After a shop/lab APK is hosted for enrollment**

1. Build release APK as usual (`assembleShopRelease` / lab debug as needed).
2. Host APK per [DPC-HOSTING-CHECKLIST.md](../../device-management/DPC-HOSTING-CHECKLIST.md).
3. Run `scripts/dpc-apk-checksum.sh` on the hosted file; set `DPC_PACKAGE_CHECKSUM`.
4. Issue a **new** enrollment QR (old checksum QRs fail download verification).

This task is checklist-only for the human/ops agent — do not invent checksum values in git.

---

## Spec coverage (self-review)

| Spec item | Task |
|-----------|------|
| LI-001 single launcher on LabProvisioning | Task 2 |
| LI-002 remove LAUNCHER from CommandPoll; keep activity | Task 2 |
| LI-003 no lab dual-icon exception | Task 2 (shared manifest) |
| LI-004 version bump + checksum ops | Task 3 + Task 4 |
| Unit/manifest guard | Task 1–2 |
| WorkManager/FCM unchanged | No code change (YAGNI) |
| lab-target untouched | No task |

No placeholders left in steps.
