plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.esd.doorlock"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.esd.doorlock"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    sourceSets {
        getByName("main") {
            // The UI is shared with the web app: DoorLock-Web/public is packaged as app assets.
            assets.srcDirs("src/main/assets", "../../DoorLock-Web/public")
        }
    }
}
