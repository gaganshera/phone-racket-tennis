plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "tennis.racket"
    compileSdk = 36
    defaultConfig {
        applicationId = "tennis.racket"
        minSdk = 29
        // 37 would need a permission to reach the local network.
        targetSdk = 36
        versionCode = 1
        versionName = "1"
    }
    // One test key, kept in this private repo, so a build from any machine installs over the last one.
    signingConfigs {
        create("test") {
            storeFile = rootProject.file("test-key.jks")
            storePassword = "racket-test"
            keyAlias = "racket"
            keyPassword = "racket-test"
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs.getByName("test") }
        debug { signingConfig = signingConfigs.getByName("test") }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies { implementation("com.google.android.gms:play-services-code-scanner:16.1.0") }
