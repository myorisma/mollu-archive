// Maven Central first: the plugin portal answers some plugin markers (jOOQ's among them) with a
// redirect to Maven Central, and that redirect sometimes fails on CI runners. The portal stays as
// the fallback for plugins that live only there.
pluginManagement {
    repositories {
        mavenCentral()
        gradlePluginPortal()
    }
}

rootProject.name = "mollu-archive"
