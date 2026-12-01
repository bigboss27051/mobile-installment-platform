# DPC Single Launcher Icon Design

**Date:** 2026-12-01  
**Status:** Implemented  
**Depends on:** `apps/android-dpc` Device Owner QR path (D-057)

## Goal

After Enterprise QR install of `com.mip.dpc`, the home launcher shows **one** app icon — the main DPC UI — not two duplicate-looking entries.

## Problem

QR downloads and installs a single APK. The launcher still showed two icons because both `LabProvisioningActivity` and `CommandPollActivity` declared `MAIN` / `LAUNCHER` in `AndroidManifest.xml`. Users perceived that as “two apps.”

## Non-goals

- Merging DPC with `lab-target` (`com.mip.labtarget`) or any second package
- Changing QR payload, download URL, or checksum rules
- Removing `CommandPollActivity` or stopping WorkManager / FCM command delivery
- Hiding the DPC icon entirely (Device Owner may still need a visible entry for lab/staff)
- Flavor-specific launcher counts (lab vs shop stay the same)

## Decision

| ID | Decision |
|----|----------|
| LI-001 | Keep a single launcher entry on `LabProvisioningActivity` for both `lab` and `shop` flavors. |
| LI-002 | Remove the `MAIN` / `LAUNCHER` intent-filter from `CommandPollActivity`. Keep the activity so PolicyRecovery and explicit intents can still open it. |
| LI-003 | No separate lab dual-icon mode. Lab debug can start poller via adb / recovery if needed. |
| LI-004 | After the change, bump DPC versionName, rebuild hosted APK, and refresh `DPC_PACKAGE_CHECKSUM` before issuing new enrollment QRs (existing installed devices keep old icons until upgrade). |

## Behavior

| Surface | After change |
|---------|----------------|
| Launcher | One icon → `LabProvisioningActivity` |
| QR install | Still one APK; checksum rules unchanged |
| Command poll | WorkManager + FCM unchanged; UI poller not on home screen |
| Policy recovery | May still start `CommandPollActivity` by class intent |

## Testing

- Manifest / package inspection: exactly one `LAUNCHER` activity for `com.mip.dpc`
- Manual: install lab or shop APK → home shows one MIP DPC icon; open icon → provisioning / lab shell
- Smoke: recovery or explicit intent can still open `CommandPollActivity` if used in lab

## Out of band ops

Hosting a new APK and rotating checksum follows [DPC-HOSTING-CHECKLIST.md](../../device-management/DPC-HOSTING-CHECKLIST.md). That ops step is required for QR to match the new build; it is not a product claim of commercial Device Owner approval.
