import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
    id("com.google.firebase.crashlytics")
}

val mipApiProp = project.findProperty("mipApiBaseUrl") as String?
// Shared DigitalOcean dev API. Local emulator Nest: -PmipApiBaseUrl=http://10.0.2.2:3000/api/v1
val labApiBaseUrl = mipApiProp ?: "https://api-dev.mb-pay.net/api/v1"
// Shop builds must pass -PmipApiBaseUrl=https://…/api/v1 (no lab default).
val shopApiBaseUrl = mipApiProp ?: ""

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties()
if (keystorePropertiesFile.exists()) {
    keystorePropertiesFile.inputStream().use { keystoreProperties.load(it) }
}

android {
    namespace = "com.mip.dpc"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.mip.dpc"
        minSdk = 26
        targetSdk = 34
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    flavorDimensions += "channel"
    productFlavors {
        create("lab") {
            dimension = "channel"
            versionCode = 34
            versionName = "0.1.34-lab"
            buildConfigField("String", "API_BASE_URL", "\"$labApiBaseUrl\"")
            buildConfigField("boolean", "ALLOW_DEVELOPER_MODE", "true")
            buildConfigField("boolean", "ALLOW_FACTORY_RESET", "true")
            buildConfigField("String", "MIP_CHANNEL", "\"lab\"")
        }
        create("shop") {
            dimension = "channel"
            versionCode = 26
            versionName = "0.2.6-shop"
            buildConfigField("String", "API_BASE_URL", "\"$shopApiBaseUrl\"")
            buildConfigField("boolean", "ALLOW_DEVELOPER_MODE", "true")
            buildConfigField("boolean", "ALLOW_FACTORY_RESET", "false")
            buildConfigField("String", "MIP_CHANNEL", "\"shop\"")
        }
    }

    signingConfigs {
        if (keystorePropertiesFile.exists()) {
            create("shopRelease") {
                keyAlias = keystoreProperties["keyAlias"] as String
                keyPassword = keystoreProperties["keyPassword"] as String
                storeFile = rootProject.file(keystoreProperties["storeFile"] as String)
                storePassword = keystoreProperties["storePassword"] as String
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            if (keystorePropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("shopRelease")
            }
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-messaging-ktx")
    implementation("com.google.firebase:firebase-crashlytics-ktx")
    implementation("com.google.firebase:firebase-config-ktx")
    testImplementation("junit:junit:4.13.2")
}

/** Prints Android base64url SHA-256 for Zero-touch / QR checksum (same as scripts/dpc-apk-checksum.sh). */
tasks.register<Exec>("printApkChecksum") {
    group = "mip"
    description =
        "SHA-256 base64url of an APK. Example: ./gradlew :app:printApkChecksum -PapkPath=app/build/outputs/apk/shop/release/app-shop-release.apk"
    val apkPath = project.findProperty("apkPath") as String?
    // rootProject = apps/android-dpc → ../../scripts is repo scripts/
    val script = rootProject.file("../../scripts/dpc-apk-checksum.sh")
    onlyIf {
        if (apkPath.isNullOrBlank()) {
            logger.error("Pass -PapkPath=/path/to/app.apk (relative to apps/android-dpc or absolute)")
            false
        } else if (!script.exists()) {
            logger.error("Missing ${script.absolutePath}")
            false
        } else {
            true
        }
    }
    doFirst {
        val apkFile = rootProject.file(apkPath!!)
        require(apkFile.isFile) { "APK not found: ${apkFile.absolutePath}" }
        commandLine("bash", script.absolutePath, apkFile.absolutePath)
    }
}
