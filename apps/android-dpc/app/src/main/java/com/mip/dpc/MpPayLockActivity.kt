package com.mip.dpc

import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Lab LOCK presentation. Uses Lock Task Mode — not [DevicePolicyManager.lockNow].
 *
 * `launchMode=singleTask`: unlock from WorkManager reuses this instance via [onNewIntent].
 * Clear must run there too — not only in [onCreate].
 */
class MpPayLockActivity : Activity() {
    private var lockTaskAttempts = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (applyClearLockIfRequested(intent)) {
            return
        }

        setContentView(R.layout.activity_mp_pay_lock)
        val model =
            LockUiModel.from(
                reason = intent.getStringExtra(EXTRA_REASON),
                statusLabel = intent.getStringExtra(EXTRA_STATUS_LABEL),
                statusLabelEn = intent.getStringExtra(EXTRA_STATUS_LABEL_EN),
                amountDue = intent.getStringExtra(EXTRA_AMOUNT_DUE),
                dueDate = intent.getStringExtra(EXTRA_DUE_DATE),
                contractRef = intent.getStringExtra(EXTRA_CONTRACT_REF),
            )
        bindLockUi(model)
        findViewById<Button>(R.id.lock_emergency).setOnClickListener {
            startActivity(EmergencyDial.intent())
        }
    }

    override fun onResume() {
        super.onResume()
        window.decorView.post { enterLockTaskIfAllowed() }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (!applyClearLockIfRequested(intent)) {
            window.decorView.post { enterLockTaskIfAllowed() }
        }
    }

    override fun onDestroy() {
        if (isFinishing) {
            LockTaskRuntime.markInactive()
        }
        super.onDestroy()
    }

    private fun enterLockTaskIfAllowed() {
        if (isFinishing) {
            return
        }
        val clear = intent?.getBooleanExtra(LockClearRequest.EXTRA_CLEAR_LOCK, false) == true
        val dpm = getSystemService(DEVICE_POLICY_SERVICE) as DevicePolicyManager
        if (
            !LockTaskStart.shouldAttempt(
                deviceOwner = dpm.isDeviceOwnerApp(packageName),
                clearLock = clear,
                lifecycle = LockTaskLifecycle.RESUME,
            )
        ) {
            return
        }
        val admin = ComponentName(this, MipDeviceAdminReceiver::class.java)
        try {
            dpm.setLockTaskPackages(admin, EmergencyDial.lockTaskPackages(packageName))
            startLockTask()
            LockTaskRuntime.markActive()
            lockTaskAttempts = 0
        } catch (error: Exception) {
            LockTaskRuntime.markInactive()
            if (LockTaskStart.shouldRetry(error) && lockTaskAttempts < MAX_LOCK_TASK_ATTEMPTS) {
                lockTaskAttempts += 1
                window.decorView.postDelayed({ enterLockTaskIfAllowed() }, LOCK_TASK_RETRY_MS)
            }
        }
    }

    /** @return true when this activity is finishing after a clear request */
    private fun applyClearLockIfRequested(intent: Intent?): Boolean {
        val clear =
            intent?.getBooleanExtra(LockClearRequest.EXTRA_CLEAR_LOCK, false)
        if (LockClearRequest.action(clear) != LockIntentAction.CLEAR) {
            return false
        }
        try {
            stopLockTask()
        } catch (_: Exception) {
            // already stopped
        }
        LockTaskRuntime.markInactive()
        finish()
        return true
    }

    private fun bindLockUi(model: LockUiModel) {
        val reasonView = findViewById<TextView>(R.id.lock_reason_detail)
        if (model.reasonDetail != null) {
            reasonView.text = model.reasonDetail
            reasonView.visibility = View.VISIBLE
        } else {
            reasonView.visibility = View.GONE
        }

        findViewById<TextView>(R.id.lock_status_th).text = model.statusTh
        findViewById<TextView>(R.id.lock_status_en).text = model.statusEn

        val amountRow = findViewById<LinearLayout>(R.id.lock_amount_row)
        if (model.showAmount) {
            amountRow.visibility = View.VISIBLE
            findViewById<TextView>(R.id.lock_amount_value).text = model.amountDisplay
            val dueView = findViewById<TextView>(R.id.lock_due_value)
            if (model.dueDisplay != null) {
                dueView.text = getString(R.string.lock_due_heading) + " " + model.dueDisplay
                dueView.visibility = View.VISIBLE
            } else {
                dueView.visibility = View.GONE
            }
        } else {
            amountRow.visibility = View.GONE
        }

        val contractRow = findViewById<LinearLayout>(R.id.lock_contract_row)
        if (model.showContract) {
            contractRow.visibility = View.VISIBLE
            findViewById<TextView>(R.id.lock_contract_value).text = model.contractRef
        } else {
            contractRow.visibility = View.GONE
        }
    }

    companion object {
        const val EXTRA_REASON = "reason"
        const val EXTRA_STATUS_LABEL = "statusLabel"
        const val EXTRA_STATUS_LABEL_EN = "statusLabelEn"
        const val EXTRA_AMOUNT_DUE = "amountDue"
        const val EXTRA_DUE_DATE = "dueDate"
        const val EXTRA_CONTRACT_REF = "contractRef"

        /** When true, exit Lock Task and finish (used from WorkManager / non-Activity context). */
        const val EXTRA_CLEAR_LOCK = LockClearRequest.EXTRA_CLEAR_LOCK
        private const val MAX_LOCK_TASK_ATTEMPTS = 20
        private const val LOCK_TASK_RETRY_MS = 150L
    }
}
