plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "tm.gapjyk"
    compileSdk = 34

    defaultConfig {
        applicationId = "tm.gapjyk"
        minSdk = 26
        targetSdk = 34
        versionCode = 3
        versionName = "1.3"
    }

    // Hemişelik gol açary: ähli täze APK-lar öňkiniň üstünden gurnalar ýaly şu açar bilen gol çekilýär.
    signingConfigs {
        create("gapjyk") {
            storeFile = rootProject.file("keystore/gapjyk.jks")
            storePassword = "gapjyk-masgala-2026"
            keyAlias = "gapjyk"
            keyPassword = "gapjyk-masgala-2026"
        }
    }

    buildTypes {
        debug { signingConfig = signingConfigs.getByName("gapjyk") }
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("gapjyk")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true }
    testOptions { unitTests.isIncludeAndroidResources = true }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
    val composeBom = platform("androidx.compose:compose-bom:2024.09.00")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.2")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.6")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    // Telefonyň içinde işleýän kiçi HTTP serwer
    implementation("org.nanohttpd:nanohttpd:2.3.1")
    // Programma ýapyk wagty hem işleýän sinhron nobaty
    implementation("androidx.work:work-runtime-ktx:2.9.1")
}
