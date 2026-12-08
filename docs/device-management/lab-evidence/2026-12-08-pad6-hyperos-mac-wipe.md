# Lab note: Xiaomi Pad 6 HyperOS wipe from Mac (2026-12-08)

**Device:** Xiaomi Pad 6 (`1cb75234` / `pipa` / `23043RP34G`), HyperOS Recovery  
**Audience:** lab operators with USB + Android SDK. **Not** shop-floor SOP (shop still uses Windows MIAssistant or on-device paths only).

## Problem

HyperOS Recovery **Main Menu** shows only:

1. Reboot  
2. Connect with MIAssistant  
3. Safe mode  

There is **no Wipe data** entry. Classic **Mi PC Suite / MIAssistant factory reset is Windows-oriented** — not available as a native Mac app.

`Safe mode` does **not** remove Device Owner.

## What failed on Mac

| Path | Result on this unit |
|------|---------------------|
| HyperOS menu Wipe | Option missing |
| Mi PC Suite on Mac | Not available |
| `Connect with MIAssistant` → `adb` sees `sideload` | Useful only to reach USB; no Mac MIAssistant wipe UI |
| `adb reboot bootloader` → `fastboot -w` / `erase userdata` | **FAILED** — `unlocked: no`, `Erase is not allowed in Lock State` |

## What worked (lab) — executed 2026-12-08 ~17:19+07

Operator was stuck on HyperOS Recovery (no Wipe). Mac had SDK `platform-tools` but no Mi PC Suite.

1. Recovery **Connect with MIAssistant** → `adb` showed `1cb75234 sideload`.  
2. `adb reboot bootloader` → `product: pipa`, `unlocked: no` → `fastboot -w` **FAILED** (`Erase is not allowed in Lock State`).  
3. `fastboot reboot` → Android returned with Device Owner still `com.mip.dpc`.  
4. Lab wipe:

```bash
export PATH="$HOME/Library/Android/sdk/platform-tools:$PATH"
adb devices   # expect: <serial> device
adb shell am start -n com.mip.dpc/.LabWipeActivity --ez confirm true
```

`am start` succeeded; device left `adb` ~15s later (expected mid-wipe).  

Require **human wipe approval** before `confirm=true` ([HUMAN-OPS-NOW.md](../HUMAN-OPS-NOW.md)). After Setup Wizard:

- Device Owner gone; `com.mip.dpc` uninstalled  
- FRP may appear if a prior Google account existed — unlock on-device, then Merchant Web **REENROLL** + **new** QR ([FRP-AND-REENROLL.md](../FRP-AND-REENROLL.md))  
- USB debugging is off until re-enabled in Setup / Developer options — Mac may see empty `adb devices` until then

## Procedure summary (Mac lab)

1. Ask before wipe.  
2. If stuck on HyperOS Recovery with only three items: either **Reboot** back to Android (if DO still present) **or** use Windows MIAssistant for wipe.  
3. Prefer lab DO wipe: `LabWipeActivity` + `confirm=true` (does not need unlocked bootloader).  
4. Do **not** unlock the bootloader just to wipe for this product.  
5. After wipe: clear FRP if shown → `REENROLL` → new QR.

## Related

- [FRP-AND-REENROLL.md](../FRP-AND-REENROLL.md)  
- Lab wipe activity: `apps/android-dpc/.../LabWipeActivity.kt`  
- Prior Pad 6 wipe evidence: [2026-11-21-xiaomi-pad6-dpc-do.md](./2026-11-21-xiaomi-pad6-dpc-do.md)
