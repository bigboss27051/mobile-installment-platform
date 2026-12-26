package com.mip.dpc

import android.content.Context
import android.util.Log
import com.google.android.gms.tasks.Tasks
import com.google.firebase.remoteconfig.FirebaseRemoteConfig
import com.google.firebase.remoteconfig.FirebaseRemoteConfigSettings
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Fetches channel-scoped USB debug / factory reset flags.
 * Never throws into Application.onCreate. Fetch failure keeps cache or flavor defaults.
 */
object RecoveryRemoteConfig {
    fun refreshBlocking(context: Context): RecoveryFlags {
        val app = context.applicationContext
        return try {
            fetchAndCache(app)
        } catch (error: Exception) {
            Log.w(TAG, "Remote Config refresh skipped", error)
            RecoveryFlagsReader.current(app)
        }
    }

    fun refreshAsync(context: Context, after: () -> Unit = {}) {
        val app = context.applicationContext
        thread(name = "mip-remote-config") {
            refreshBlocking(app)
            after()
        }
    }

    private fun fetchAndCache(app: Context): RecoveryFlags {
        val config = FirebaseRemoteConfig.getInstance()
        Tasks.await(
            config.setConfigSettingsAsync(
                FirebaseRemoteConfigSettings.Builder()
                    .setMinimumFetchIntervalInSeconds(MIN_FETCH_SECONDS)
                    .build(),
            ),
            TASK_TIMEOUT_SECONDS,
            TimeUnit.SECONDS,
        )
        Tasks.await(
            config.setDefaultsAsync(R.xml.remote_config_defaults),
            TASK_TIMEOUT_SECONDS,
            TimeUnit.SECONDS,
        )
        Tasks.await(
            config.fetchAndActivate(),
            TASK_TIMEOUT_SECONDS,
            TimeUnit.SECONDS,
        )
        val channel = BuildConfig.MIP_CHANNEL
        val flavor = RecoveryFlagsPolicy.flavorDefaults(channel)
        val resolved =
            RecoveryFlagsPolicy.resolve(
                flavor = flavor,
                remoteDeveloperMode = config.getBoolean(RecoveryFlagsPolicy.developerModeKey(channel)),
                remoteFactoryReset = config.getBoolean(RecoveryFlagsPolicy.factoryResetKey(channel)),
                cached = RecoveryFlagsStore(app).load(),
            )
        RecoveryFlagsStore(app).save(resolved)
        Log.i(
            TAG,
            "applied channel=$channel developer=${resolved.allowDeveloperMode} factoryReset=${resolved.allowFactoryReset}",
        )
        return resolved
    }

    private const val TAG = "RecoveryRemoteConfig"
    private const val MIN_FETCH_SECONDS = 60L
    private const val TASK_TIMEOUT_SECONDS = 8L
}
