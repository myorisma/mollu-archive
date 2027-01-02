import org.gradle.api.tasks.testing.logging.TestExceptionFormat
import org.gradle.internal.os.OperatingSystem
import org.springframework.boot.gradle.tasks.run.BootRun

// Versions follow docs/spec.md 9.1. The Spring Boot 4.2.0 BOM decides Hibernate, Jackson, Flyway,
// jOOQ and the PostgreSQL driver. The jOOQ plugin version must stay equal to the BOM's jOOQ.
plugins {
    kotlin("jvm") version "2.4.21"
    kotlin("plugin.spring") version "2.4.21"
    kotlin("plugin.jpa") version "2.4.21"
    id("org.springframework.boot") version "4.2.0"
    id("io.spring.dependency-management") version "1.1.7"
    id("org.jooq.jooq-codegen-gradle") version "3.21.9"
    id("org.jlleitschuh.gradle.ktlint") version "14.2.0"
}

group = "mollu"
version = "0.0.1-SNAPSHOT"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(25)
    }
}

repositories {
    mavenCentral()
}

val springdocVersion = "3.2.1"
val jooqVersion = "3.21.9"

// AWS SDK for Java v2. The SDK ships a new version almost every day; this one is pinned exactly
// (plan step 4, section 9) and only the copy commands load it, never the web app.
val awsSdkVersion = "2.59.9"

// DuckDB's JDBC driver, pinned exactly (spec 9.1); checked on the sample files written by DuckDB 1.4.1.
val duckdbVersion = "1.5.6.0"

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    implementation("org.springframework.boot:spring-boot-starter-jooq")
    // Accounts (plan step 5, section 4): Spring Security, Google sign-in (OIDC; nimbus-jose-jwt
    // comes with it and checks the ID token's signature) and sessions in PostgreSQL.
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.boot:spring-boot-starter-security-oauth2-client")
    implementation("org.springframework.boot:spring-boot-starter-session-jdbc")
    // Passkeys (spec 9.1): Spring Security's WebAuthn support with webauthn4j. No Boot starter
    // pulls it in; the Boot 4.2.0 BOM manages its version (7.2.0, with webauthn4j-core 0.31.11).
    implementation("org.springframework.security:spring-security-webauthn")
    implementation("org.flywaydb:flyway-database-postgresql")
    implementation("org.jetbrains.kotlin:kotlin-reflect")
    implementation("tools.jackson.module:jackson-module-kotlin")
    // "-api" is the OpenAPI JSON endpoint only. No Swagger UI.
    implementation("org.springdoc:springdoc-openapi-starter-webmvc-api:$springdocVersion")
    runtimeOnly("org.postgresql:postgresql")

    // S3 for the asset store (S3AssetStore). The S3 module brings the Apache 5 and Netty HTTP
    // clients by default; the URLConnection client of the JDK is enough for a few hundred small
    // writes, so those are left out (apache-client too, for older SDK versions).
    implementation(platform("software.amazon.awssdk:bom:$awsSdkVersion"))
    implementation("software.amazon.awssdk:s3") {
        exclude(group = "software.amazon.awssdk", module = "netty-nio-client")
        exclude(group = "software.amazon.awssdk", module = "apache5-client")
        exclude(group = "software.amazon.awssdk", module = "apache-client")
    }
    implementation("software.amazon.awssdk:url-connection-client")
    // CloudFront invalidations of removed card pictures (CloudFrontInvalidator), loaded only in the
    // card picture worker. Same HTTP client choice as S3.
    implementation("software.amazon.awssdk:cloudfront") {
        exclude(group = "software.amazon.awssdk", module = "netty-nio-client")
        exclude(group = "software.amazon.awssdk", module = "apache5-client")
        exclude(group = "software.amazon.awssdk", module = "apache-client")
    }

    // Card pictures (Step 14b): WebP decoding in pure Java (TwelveMonkeys, BSD-3-Clause) and WebP
    // encoding through JNI libwebp 1.6.0 (usefulness webp-imageio, Apache-2.0; libwebp BSD-3-Clause).
    // PNG and JPEG are read by the JDK. Readers and writers are made from their plugin classes,
    // never looked up through ImageIO: the JNI library registers a WebP reader of its own, and the
    // native code must only ever see pixels the server decoded itself (CardPictureCodec).
    implementation("com.twelvemonkeys.imageio:imageio-webp:3.15.3")
    implementation("com.github.usefulness:webp-imageio:0.11.0")

    // Japan ranking files (japan ranking stats plan 3): DuckDB reads both the .db and the parquet.
    // One jar per platform, as the one with every platform is 85 MB: the server program holds the
    // Linux arm64 one only; tests add x86_64 Linux (CI) and Windows (this PC), bootRun adds Windows.
    implementation("org.duckdb:duckdb_jdbc:$duckdbVersion:linux_arm64")
    testRuntimeOnly("org.duckdb:duckdb_jdbc:$duckdbVersion:linux_amd64")
    testRuntimeOnly("org.duckdb:duckdb_jdbc:$duckdbVersion:windows_amd64")
    developmentOnly("org.duckdb:duckdb_jdbc:$duckdbVersion:windows_amd64")
    // The ranking source sends its .db files Brotli-encoded (Content-Encoding: br), which the JDK
    // cannot read. Google's decoder, pinned exactly (MIT, plain Java, no native code).
    implementation("org.brotli:dec:0.1.2")

    // jOOQ code generation reads the Flyway SQL files. No running database is needed.
    jooqCodegen("org.jooq:jooq-meta-extensions:$jooqVersion")

    testImplementation("org.springframework.boot:spring-boot-starter-webmvc-test")
    testImplementation("org.springframework.boot:spring-boot-starter-data-jpa-test")
    testImplementation("org.springframework.boot:spring-boot-starter-flyway-test")
    testImplementation("org.springframework.boot:spring-boot-starter-jooq-test")
    testImplementation("org.springframework.boot:spring-boot-starter-security-test")
    testImplementation("org.springframework.boot:spring-boot-starter-security-oauth2-client-test")
    testImplementation("org.springframework.boot:spring-boot-starter-session-jdbc-test")
    testImplementation("org.jetbrains.kotlin:kotlin-test-junit5")
    // A software authenticator for the passkey tests, the same version as the webauthn4j-core
    // that spring-security-webauthn 7.2.0 uses (the BOM does not manage this module).
    testImplementation("com.webauthn4j:webauthn4j-test:0.31.11.RELEASE")
    // Compile scope: TestDatabase implements LauncherSessionListener.
    testImplementation("org.junit.platform:junit-platform-launcher")
    testImplementation("org.postgresql:postgresql")
}

kotlin {
    compilerOptions {
        freeCompilerArgs.addAll("-Xjsr305=strict")
    }
}

allOpen {
    annotation("jakarta.persistence.Entity")
    annotation("jakarta.persistence.MappedSuperclass")
    annotation("jakarta.persistence.Embeddable")
}

// ---------------------------------------------------------------------------------------------
// jOOQ: code is generated from the migration SQL files on every build.
// ---------------------------------------------------------------------------------------------

jooq {
    configuration {
        generator {
            name = "org.jooq.codegen.KotlinGenerator"
            database {
                name = "org.jooq.meta.extensions.ddl.DDLDatabase"
                properties {
                    property {
                        key = "scripts"
                        value = "src/main/resources/db/migration/*.sql"
                    }
                    property {
                        key = "sort"
                        value = "flyway"
                    }
                    // Generated tables carry no schema name, so the same code runs in any schema.
                    property {
                        key = "unqualifiedSchema"
                        value = "none"
                    }
                    property {
                        key = "defaultNameCase"
                        value = "lower"
                    }
                }
            }
            target {
                packageName = "mollu.archive.jooq"
                directory = "build/generated/jooq"
            }
        }
    }
}

tasks.named("jooqCodegen") {
    inputs.files(fileTree("src/main/resources/db/migration"))
}

tasks.named("compileKotlin") {
    dependsOn("jooqCodegen")
}

// ktlint 1.8.0 parses with the Kotlin 2.2.21 compiler it was built for. The Spring dependency
// management would lift that compiler to the project's Kotlin, and ktlint then fails with
// "Extensions storage is not registered". Keep ktlint's own compiler version.
val ktlintKotlinCompilerVersion = "2.2.21"
configurations.matching { it.name.startsWith("ktlint") }.configureEach {
    resolutionStrategy.eachDependency {
        if (requested.group == "org.jetbrains.kotlin" && requested.name == "kotlin-compiler-embeddable") {
            useVersion(ktlintKotlinCompilerVersion)
        }
    }
}

ktlint {
    version = "1.8.0"
    // The generated jOOQ code is in the main source set. It is not ours to format.
    filter {
        exclude { it.file.path.contains("generated") }
    }
}

// Gradle wants the order stated, because the generated folder is one of the lint inputs.
tasks.matching { it.name.startsWith("runKtlint") }.configureEach {
    mustRunAfter("jooqCodegen")
}

// ---------------------------------------------------------------------------------------------
// Tests: the installed PostgreSQL, TEST_DB_* settings only, one throwaway schema per run.
// ---------------------------------------------------------------------------------------------

val repoRoot = layout.projectDirectory.dir("..")
val envFile = repoRoot.file(".env")
val openApiFile = layout.projectDirectory.file("openapi/openapi.json")
// The screen's copy of the tactic limits; TacticLimitsFileTest compares it with TacticLimits.
val webLimitsFile = repoRoot.file("web/src/tactic/limits.ts")

tasks.withType<Test> {
    useJUnitPlatform()
    // The WebP encoder loads a native library (JDK 25 warns without this, a later JDK refuses).
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    systemProperty("mollu.envFile", envFile.asFile.absolutePath)
    // The run signs up many members from 127.0.0.1: the write limits ×1000 (RateLimitTest sets 1).
    systemProperty("mollu.rate-limit.scale", "1000")
    systemProperty("mollu.openApiFile", openApiFile.asFile.absolutePath)
    systemProperty("mollu.webLimitsFile", webLimitsFile.asFile.absolutePath)
    inputs.file(webLimitsFile)
    testLogging {
        events("passed", "failed", "skipped")
        exceptionFormat = TestExceptionFormat.FULL
    }
}

// `test` fails when openapi/openapi.json is not what the code produces now.
tasks.test {
    inputs.file(openApiFile).optional()
    // OfficialPictureHeapTest runs with the fetch unit's JAVA_OPTS.
    inputs.file("../infra/server/mollu-fetch-official-pictures.service")
    systemProperty("mollu.openApiMode", "check")
}

// `exportOpenApi` rewrites openapi/openapi.json. No port is opened (MockMvc).
val exportOpenApi =
    tasks.register<Test>("exportOpenApi") {
        description = "Writes the OpenAPI document to openapi/openapi.json without starting a server."
        group = "documentation"
        testClassesDirs =
            sourceSets.test
                .get()
                .output.classesDirs
        classpath = sourceSets.test.get().runtimeClasspath
        filter { includeTestsMatching("mollu.archive.openapi.OpenApiFileTest") }
        systemProperty("mollu.openApiMode", "write")
        outputs.file(openApiFile)
        outputs.upToDateWhen { false }
    }

// ---------------------------------------------------------------------------------------------
// Running: .env lives in the repository root, so the app runs from there.
// ---------------------------------------------------------------------------------------------

tasks.bootRun {
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    workingDir = repoRoot.asFile
}

// `mollu import [source]`: the import command against the development database (.env), then exit.
// The command is fixed here: `--args` would replace it and start the web app instead, so the
// source comes in as -PimportSource=file:C:/tmp/schaledb. A non-zero exit code fails the task.
tasks.register<BootRun>("importBaseData") {
    description = "Imports students, bosses and seasons from SchaleDB (or -PimportSource=file:<folder>)."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("import-base-data")
    providers.gradleProperty("importSource").orNull?.let { args("--mollu.import.source=$it") }
}

// `mollu student-icons [all|source]`: copies the student icons, then the terrain and type icons
// (step 11d), into the local asset store (storage/assets/ in the repository root) and records the
// keys in the development database.
// Like importBaseData the command is fixed here; -PstudentIconsAll=true fetches every student again
// and -PstudentIconsSource=file:<folder> reads saved files instead of HTTP.
tasks.register<BootRun>("copyStudentIcons") {
    description = "Copies the student icons into the local asset store (or -PstudentIconsSource=file:<folder>)."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("copy-student-icons")
    providers.gradleProperty("studentIconsAll").orNull?.let { args("--mollu.student-icons.all=$it") }
    providers.gradleProperty("studentIconsSource").orNull?.let { args("--mollu.student-icons.source=$it") }
}

// `mollu student-art <collection|portrait> [all|source]`: copies the students' upper-body or full-body
// pictures into the local asset store. Like copyStudentIcons; the kind comes in as
// -PstudentArtKind=<kind>, and without one the command fails.
tasks.register<BootRun>("copyStudentArt") {
    description = "Copies the students' upper-body or full-body pictures (-PstudentArtKind=collection|portrait)."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("copy-student-art")
    providers.gradleProperty("studentArtKind").orNull?.let { args("--mollu.student-art.kind=$it") }
    providers.gradleProperty("studentArtAll").orNull?.let { args("--mollu.student-art.all=$it") }
    providers.gradleProperty("studentArtSource").orNull?.let { args("--mollu.student-art.source=$it") }
}

// The JAR and bootRun start the Spring application. ClassImageUpload has a main of its own (the
// upload below), so the plugin can no longer pick the one main class by itself.
springBoot {
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
}

// `mollu class-images <folder> [store]`: uploads the striker and special lettering from a local
// folder (striker.png and special.png at its top) into the asset store (step 11d, spec 11.1),
// storage/assets/ by default or s3://<bucket>/. No Spring context and no database.
// -PclassImagesFolder=<folder> is required.
tasks.register<JavaExec>("uploadClassImages") {
    description = "Uploads the class lettering from a local folder (-PclassImagesFolder=<folder>)."
    group = "application"
    mainClass = "mollu.archive.assets.ClassImageUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    providers.gradleProperty("classImagesFolder").orNull?.let { args("--folder=$it") }
    providers.gradleProperty("classImagesStore").orNull?.let { args("--store=$it") }
}

// `mollu class-images-fill`: records the uploaded class lettering in the development database
// (fill-class-images; production runs the unit mollu-fill-class-images).
tasks.register<BootRun>("fillClassImages") {
    description = "Records the uploaded class lettering in ui_icons."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("fill-class-images")
}

// `mollu ui-sprites <folder> [store]`: uploads the game UI pictures of the formation card and the
// undo buttons from a local folder (a <code>.png per picture at its top) into ui/sprite/ of the asset
// store (spec 11.1, direction.md 27), as uploadClassImages. -PuiSpritesFolder=<folder> is required.
tasks.register<JavaExec>("uploadUiSprites") {
    description = "Uploads the formation card and undo pictures from a local folder (-PuiSpritesFolder=<folder>)."
    group = "application"
    mainClass = "mollu.archive.assets.ClassImageUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("--kind=sprite")
    providers.gradleProperty("uiSpritesFolder").orNull?.let { args("--folder=$it") }
    providers.gradleProperty("uiSpritesStore").orNull?.let { args("--store=$it") }
}

// `mollu coming-soon <folder> [store]`: uploads the 준비 중 clip (soon-video.mp4 at the folder's top) into
// ui/coming-soon/ of the asset store (spec 11.1), as uploadUiSprites. -PcomingSoonFolder=<folder> is required.
tasks.register<JavaExec>("uploadComingSoon") {
    description = "Uploads the coming-soon clip from a local folder (-PcomingSoonFolder=<folder>)."
    group = "application"
    mainClass = "mollu.archive.assets.ClassImageUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("--kind=coming-soon")
    providers.gradleProperty("comingSoonFolder").orNull?.let { args("--folder=$it") }
    providers.gradleProperty("comingSoonStore").orNull?.let { args("--store=$it") }
}

// `mollu ui-gacha <folder> [store]`: uploads the 미래시 pickup zone's "Pick Up!" and "New" (pickup.png and
// new.png at the folder's top) into ui/gacha/ of the asset store (spec 11.1, design standard 55), as
// uploadUiSprites. -PgachaFolder=<folder> is required.
tasks.register<JavaExec>("uploadUiGacha") {
    description = "Uploads the 미래시 pickup zone pictures from a local folder (-PgachaFolder=<folder>)."
    group = "application"
    mainClass = "mollu.archive.assets.ClassImageUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("--kind=gacha")
    providers.gradleProperty("gachaFolder").orNull?.let { args("--folder=$it") }
    providers.gradleProperty("gachaStore").orNull?.let { args("--store=$it") }
}

// `mollu ui-gift-grade <folder> [store]`: uploads the three gift-grade faces (best.png, love.png and
// like.png at the folder's top) into ui/gift-grade/ of the asset store (design standard 68.8), as
// uploadUiGacha. -PgiftGradeFolder=<folder> is required.
tasks.register<JavaExec>("uploadUiGiftGrade") {
    description = "Uploads the gift-grade faces from a local folder (-PgiftGradeFolder=<folder>)."
    group = "application"
    mainClass = "mollu.archive.assets.ClassImageUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("--kind=gift-grade")
    providers.gradleProperty("giftGradeFolder").orNull?.let { args("--folder=$it") }
    providers.gradleProperty("giftGradeStore").orNull?.let { args("--store=$it") }
}

// `mollu ui-terrain-aptitude <folder> [store]`: uploads the six terrain aptitude faces (d.png, c.png,
// b.png, a.png, s.png and ss.png at the folder's top) into ui/icons/terrain-aptitude/ of the asset
// store (design standard 68.17), as uploadUiGiftGrade. -PterrainAptitudeFolder=<folder> is required.
tasks.register<JavaExec>("uploadUiTerrainAptitude") {
    description = "Uploads the terrain aptitude faces from a local folder (-PterrainAptitudeFolder=<folder>)."
    group = "application"
    mainClass = "mollu.archive.assets.ClassImageUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("--kind=terrain-aptitude")
    providers.gradleProperty("terrainAptitudeFolder").orNull?.let { args("--folder=$it") }
    providers.gradleProperty("terrainAptitudeStore").orNull?.let { args("--store=$it") }
}

// `mollu brand-marks <folder> [store]`: uploads the official X and YouTube marks (x-black.png,
// x-white.svg and youtube.png at the folder's top, the owners' files renamed) into brand/ of the asset
// store (spec 11.1, design standard 74), as uploadUiGiftGrade. -PbrandFolder=<folder> is required.
tasks.register<JavaExec>("uploadBrandMarks") {
    description = "Uploads the official X and YouTube marks from a local folder (-PbrandFolder=<folder>)."
    group = "application"
    mainClass = "mollu.archive.assets.ClassImageUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("--kind=brand")
    providers.gradleProperty("brandFolder").orNull?.let { args("--folder=$it") }
    providers.gradleProperty("brandStore").orNull?.let { args("--store=$it") }
}

// `mollu ui-sprites-fill`: records the uploaded UI sprites in the development database
// (fill-ui-sprites, the 준비 중 clip too; production runs the unit mollu-fill-ui-sprites).
tasks.register<BootRun>("fillUiSprites") {
    description = "Records the uploaded formation card and undo pictures in ui_icons."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("fill-ui-sprites")
}

// `mollu boss-banners <folder> [store]`: uploads the boss banners from a local folder
// (a <boss key>.png per banner at its top) into the asset store (step 11e, spec 11.1), storage/assets/ by
// default or s3://<bucket>/. No Spring context and no database. Each banner is encoded as WebP through JNI
// libwebp, which needs native access. -PbossBannersFolder=<folder> is required.
tasks.register<JavaExec>("uploadBossBanners") {
    description = "Uploads the boss banners from a local folder (-PbossBannersFolder=<folder>)."
    group = "application"
    mainClass = "mollu.archive.assets.BossBannerUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("bossBannersFolder").orNull?.let { args("--folder=$it") }
    providers.gradleProperty("bossBannersStore").orNull?.let { args("--store=$it") }
}

// `mollu boss-banners-fill`: records the uploaded boss banners in the development database
// (fill-boss-banners; production runs the unit mollu-fill-boss-banners).
tasks.register<BootRun>("fillBossBanners") {
    description = "Records the uploaded boss banners in bosses."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("fill-boss-banners")
}

// `mollu boss-art <insane|lobby-bg> <source> [store]`: uploads the My tactics card's boss pictures of one
// kind from a local folder (spec 11.1) into the asset store, storage/assets/ by default or
// s3://<bucket>/. No Spring context and no database. -PbossArtKind and -PbossArtSource are required.
// Each picture is encoded as WebP through JNI libwebp, which needs native access.
tasks.register<JavaExec>("uploadBossArt") {
    description =
        "Uploads the boss Insane art or lobby backgrounds from a local folder (-PbossArtKind, -PbossArtSource)."
    group = "application"
    mainClass = "mollu.archive.assets.BossArtUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("bossArtKind").orNull?.let { args("--kind=$it") }
    providers.gradleProperty("bossArtSource").orNull?.let { args("--source=$it") }
    providers.gradleProperty("bossArtStore").orNull?.let { args("--store=$it") }
}

// `mollu boss-art-fill <insane|lobby-bg>` (and `mollu boss-art` without a store, after the upload):
// records the uploaded boss pictures in the development database (fill-boss-insane or
// fill-boss-lobby-bg; production runs the units mollu-fill-boss-insane and mollu-fill-boss-lobby-bg).
tasks.register<BootRun>("fillBossArt") {
    description = "Records the uploaded boss Insane art or lobby backgrounds (-PbossArtKind)."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    mustRunAfter("uploadBossArt")
    val kind = providers.gradleProperty("bossArtKind").orNull
    // Without a known kind there is no command, and the app would start as the web server.
    doFirst {
        require(kind == "insane" || kind == "lobby-bg") { "-PbossArtKind must be insane or lobby-bg: $kind" }
    }
    args("fill-boss-$kind")
}

// `mollu event-pictures <banner|enter|main|logo|key_art> <folder> [store]`: uploads the event pictures of one
// kind from a local folder (spec 11.1) into the asset store, storage/assets/ by default or
// s3://<bucket>/. No Spring context and no database. -PeventPictureKind and -PeventPictureSource are
// required. A banner, round picture, main picture or key art is encoded as WebP through JNI libwebp,
// which needs native access.
tasks.register<JavaExec>("uploadEventPictures") {
    description =
        "Uploads the event banners, round pictures, main pictures, title logos or key art from a local folder " +
        "(-PeventPictureKind, -PeventPictureSource)."
    group = "application"
    mainClass = "mollu.archive.assets.EventPictureUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("eventPictureKind").orNull?.let { args("--kind=$it") }
    providers.gradleProperty("eventPictureSource").orNull?.let { args("--source=$it") }
    providers.gradleProperty("eventPictureStore").orNull?.let { args("--store=$it") }
}

// `mollu event-pictures-fill <banner|enter|main|logo|key_art>` (and `mollu event-pictures` without a store,
// after the upload): records the uploaded event pictures in the development database
// (fill-event-<kind>; production runs the units mollu-fill-event-banners, -enter, -main, -logo and -key-art).
tasks.register<BootRun>("fillEventPictures") {
    description = "Records the uploaded event pictures of one kind (-PeventPictureKind)."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    mustRunAfter("uploadEventPictures")
    val kind = providers.gradleProperty("eventPictureKind").orNull
    val command =
        mapOf(
            "banner" to "fill-event-banners",
            "enter" to "fill-event-enter",
            "main" to "fill-event-main",
            "logo" to "fill-event-logo",
            "key_art" to "fill-event-key-art",
        )[kind]
    // Without a known kind there is no command, and the app would start as the web server.
    doFirst {
        require(command != null) { "-PeventPictureKind must be banner, enter, main, logo or key_art: $kind" }
    }
    command?.let { args(it) }
}

// `mollu story-pictures main_chapter <folder> [store]`: uploads the home's main story chapter key art
// from a local folder (spec 11.1 "Main story chapter key art") into the asset store, storage/assets/ by
// default or s3://<bucket>/. No Spring context and no database. -PstoryPictureKind and
// -PstoryPictureSource are required. Each picture is encoded as WebP through JNI libwebp, which needs
// native access.
tasks.register<JavaExec>("uploadStoryPictures") {
    description =
        "Uploads the main story chapter key art from a local folder (-PstoryPictureKind, -PstoryPictureSource)."
    group = "application"
    mainClass = "mollu.archive.assets.StoryPictureUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("storyPictureKind").orNull?.let { args("--kind=$it") }
    providers.gradleProperty("storyPictureSource").orNull?.let { args("--source=$it") }
    providers.gradleProperty("storyPictureStore").orNull?.let { args("--store=$it") }
}

// `mollu coupon-picture <file> [store]`: uploads one 쿠폰 picture (spec 11.1 "쿠폰 pictures") into the
// asset store, storage/assets/ by default or s3://<bucket>/, and prints its key for the coupon draft. No
// Spring context and no database. -PcouponPictureSource is required. Encoded as WebP through JNI libwebp.
tasks.register<JavaExec>("uploadCouponPicture") {
    description = "Uploads one coupon picture from a local file (-PcouponPictureSource) and prints its key."
    group = "application"
    mainClass = "mollu.archive.assets.CouponPictureUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("couponPictureSource").orNull?.let { args("--source=$it") }
    providers.gradleProperty("couponPictureStore").orNull?.let { args("--store=$it") }
}

// `mollu story-pictures` without a store, after the upload: records the uploaded chapter key art in the
// development database (fill-story-main-chapter; production runs the unit mollu-fill-story-main-chapter).
tasks.register<BootRun>("fillStoryPictures") {
    description = "Records the uploaded main story chapter key art (-PstoryPictureKind)."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    mustRunAfter("uploadStoryPictures")
    val kind = providers.gradleProperty("storyPictureKind").orNull
    val command = mapOf("main_chapter" to "fill-story-main-chapter")[kind]
    // Without a known kind there is no command, and the app would start as the web server.
    doFirst {
        require(command != null) { "-PstoryPictureKind must be main_chapter: $kind" }
    }
    command?.let { args(it) }
}

// `mollu raid-pictures <kind> <folder> [store]`: uploads the 미래시 card pictures of one kind
// (multi-floor-raid, drill-enemy, timeattack-rule, arena-map, main-volume, treasure, boss-portrait) from a local folder
// (spec 11.1) into the
// asset store, storage/assets/ by default or s3://<bucket>/. No Spring context and no database.
tasks.register<JavaExec>("uploadRaidPictures") {
    description =
        "Uploads the future schedule card pictures of one kind from a local folder (-PraidPictureKind, -PraidPictureSource)."
    group = "application"
    mainClass = "mollu.archive.assets.RaidPictureUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    // The main story volume banners, the 제약해제결전 boss pictures, the arena maps and the treasure pictures
    // are encoded as WebP through JNI libwebp.
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("raidPictureKind").orNull?.let { args("--kind=$it") }
    providers.gradleProperty("raidPictureSource").orNull?.let { args("--source=$it") }
    providers.gradleProperty("raidPictureStore").orNull?.let { args("--store=$it") }
}

// `mollu raid-pictures-fill` (and `mollu raid-pictures` without a store, after the upload): records
// the uploaded card pictures of every kind in the development database (fill-raid-pictures; production
// runs the unit mollu-fill-raid-pictures).
tasks.register<BootRun>("fillRaidPictures") {
    description = "Records the uploaded future schedule card pictures."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    mustRunAfter("uploadRaidPictures")
    args("fill-raid-pictures")
}

// `mollu enemy-pictures <folder> [store]`: uploads the enemy pictures of the event page (spec 11.1) from
// a local folder into the asset store, storage/assets/ by default or s3://<bucket>/. No Spring context
// and no database. Each picture is encoded as WebP through JNI libwebp, which needs native access.
tasks.register<JavaExec>("uploadEnemyPictures") {
    description = "Uploads the enemy pictures from a local folder (-PenemyPictureSource)."
    group = "application"
    mainClass = "mollu.archive.assets.EnemyPictureUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("enemyPictureSource").orNull?.let { args("--source=$it") }
    providers.gradleProperty("enemyPictureStore").orNull?.let { args("--store=$it") }
}

// `mollu currency-webp <folder> <out folder>`: converts the event currency pictures (<item ID>.png each)
// to <item ID>.webp in a local folder, for the upload by hand (banner WebP plan 6.2). No store, no Spring
// context and no database. The JNI WebP encoder needs native access.
tasks.register<JavaExec>("convertEventCurrencies") {
    description = "Converts the event currency pictures to WebP (-PcurrencySource, -PcurrencyOut)."
    group = "application"
    mainClass = "mollu.archive.assets.EventCurrencyConvertKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("currencySource").orNull?.let { args("--source=$it") }
    providers.gradleProperty("currencyOut").orNull?.let { args("--out=$it") }
}

// `mollu pickup-pictures <folder> [store]`: uploads the official pickup pictures of 내 모집 기록 (spec
// 11.1) from a local folder into the asset store, storage/assets/ by default or s3://<bucket>/. No
// Spring context and no database. Each PNG is encoded as WebP through JNI libwebp, which needs native access.
tasks.register<JavaExec>("uploadPickupPictures") {
    description = "Uploads the official pickup pictures from a local folder (-PpickupPictureSource)."
    group = "application"
    mainClass = "mollu.archive.assets.PickupPictureUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("pickupPictureSource").orNull?.let { args("--source=$it") }
    providers.gradleProperty("pickupPictureStore").orNull?.let { args("--store=$it") }
}

// `mollu detail-pictures <kind> <folder> [store]`: uploads the student detail pictures of one kind
// (school, weapon, skill, equipment, gear, gift; and the boss reward kinds, spec 11.1) from a local
// folder (Step 12 plan A8) into the asset
// store, storage/assets/ by default or s3://<bucket>/. No Spring context and no database. The kinds
// stored as WebP are encoded through JNI libwebp, which needs native access.
tasks.register<JavaExec>("uploadDetailPictures") {
    description =
        "Uploads the student detail pictures of one kind from a local folder (-PdetailPictureKind, -PdetailPictureSource)."
    group = "application"
    mainClass = "mollu.archive.assets.DetailPictureUploadKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    jvmArgs("--enable-native-access=ALL-UNNAMED")
    providers.gradleProperty("detailPictureKind").orNull?.let { args("--kind=$it") }
    providers.gradleProperty("detailPictureSource").orNull?.let { args("--source=$it") }
    providers.gradleProperty("detailPictureStore").orNull?.let { args("--store=$it") }
}

// `mollu detail-pictures-fill` (and `mollu detail-pictures` without a store, after the upload):
// records the uploaded detail pictures of every kind in the development database
// (fill-detail-pictures; production runs the unit mollu-fill-detail-pictures).
tasks.register<BootRun>("fillDetailPictures") {
    description = "Records the uploaded student detail pictures."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    mustRunAfter("uploadDetailPictures")
    args("fill-detail-pictures")
}

// `mollu portrait-boxes [store]`: records the opaque box of each stored full-body picture that has
// none in the development database (fill-portrait-boxes; production runs the unit
// mollu-fill-portrait-boxes). The store is file:<folder>, storage/assets/ by default.
tasks.register<BootRun>("fillPortraitBoxes") {
    description = "Records the opaque box of each stored full-body student picture that has none."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    mustRunAfter("copyStudentArt")
    args("fill-portrait-boxes")
    providers.gradleProperty("portraitBoxStore").orNull?.let { args("--mollu.assets.store=$it") }
}

// Development: carries out the card picture jobs in the spool folder (production runs it as a systemd unit).
tasks.register<BootRun>("cardPictureWorker") {
    description = "Carries out the card picture jobs in the spool folder."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("card-picture-worker")
}

// Development: the daily card picture cleanup (production runs it as a systemd timer).
tasks.register<BootRun>("cleanCardPictures") {
    description = "Removes old unsaved card pictures and stray files, and purges old removed rows."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("clean-card-pictures")
}

// `mollu recruitment-banners`: loads the reviewed recruitment banner file into the development database.
tasks.register<BootRun>("importRecruitmentBanners") {
    description = "Loads the reviewed recruitment banner file (base-data/recruitment-banners.json)."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("import-recruitment-banners")
}

// `mollu recruitment-event-proposal`: writes the banner to event proposal of the banner file from the
// development database to storage/recruitment-event-proposal.md (old rule and banner pictures plan 4.3).
tasks.register<BootRun>("proposeRecruitmentEvents") {
    description = "Writes the proposed event run of every banner in recruitment-banners.json, for review."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("propose-recruitment-events")
}

// `mollu recruitment-event-fill`: sets the checked event runs of the banner file on the loaded banners
// of the development database, only where none is set (old rule and banner pictures plan 4.3a).
tasks.register<BootRun>("fillRecruitmentEvents") {
    description = "Sets the checked event runs of recruitment-banners.json on the loaded banners."
    group = "application"
    mainClass = "mollu.archive.MolluArchiveApplicationKt"
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = repoRoot.asFile
    args("fill-recruitment-events")
}

tasks.bootJar {
    archiveFileName = "mollu-archive.jar"
    // The WebP encoder loads a native library: `java -jar` reads this as --enable-native-access.
    manifest {
        attributes("Enable-Native-Access" to "ALL-UNNAMED")
    }
}

tasks.jar {
    enabled = false
}

// ---------------------------------------------------------------------------------------------
// Web: npm tasks, so that one Gradle command builds or checks both halves.
// ---------------------------------------------------------------------------------------------

val webDir = repoRoot.dir("web")
val npm = if (OperatingSystem.current().isWindows) listOf("cmd", "/c", "npm") else listOf("npm")

fun npmTask(
    name: String,
    text: String,
    vararg args: String,
    configure: Exec.() -> Unit = {},
) = tasks.register<Exec>(name) {
    description = text
    group = "web"
    workingDir = webDir.asFile
    commandLine(npm + args)
    configure()
}

val webInstall =
    npmTask("webInstall", "Installs the web packages exactly as locked (npm ci).", "ci") {
        inputs.files(
            webDir.file("package.json"),
            webDir.file("package-lock.json"),
            webDir.file("codegen/package.json"),
        )
        // npm writes this file last, so it tells whether node_modules matches the lock file.
        outputs.file(webDir.file("node_modules/.package-lock.json"))
    }

val webBuild =
    npmTask("webBuild", "Type-checks and builds the web app into web/dist.", "run", "build") {
        dependsOn(webInstall)
        inputs.dir(webDir.dir("src"))
        // The browser tests and playwright.config.ts are deliberately not inputs, although `tsc` reads
        // them: editing one must not rebuild the bundle or repack the JAR. checkAll type-checks them
        // in webTypecheck.
        // Vite copies web/public as it is. The folder does not have to exist.
        inputs.files(fileTree(webDir.dir("public")))
        inputs.files(
            webDir.file("index.html"),
            webDir.file("package.json"),
            webDir.file("package-lock.json"),
            webDir.file("tsconfig.json"),
            webDir.file("vite.config.ts"),
            // Run after the build, on its output (direction.md 3.4).
            webDir.file("check-built-css.mjs"),
        )
        outputs.dir(webDir.dir("dist"))
    }

val webCheckGenerated =
    npmTask(
        "webCheckGenerated",
        "Fails when web/src/generated/api.d.ts is not what openapi.json produces now.",
        "run",
        "check:generated",
    ) { dependsOn(webInstall) }

val webGenerate =
    npmTask("webGenerate", "Rewrites web/src/generated/api.d.ts from openapi.json.", "run", "generate") {
        dependsOn(webInstall)
        mustRunAfter(exportOpenApi)
    }

val webLint = npmTask("webLint", "Lints the web app (Biome).", "run", "lint") { dependsOn(webInstall) }

// No outputs, so it runs every time: it is checkAll's type check of the browser tests (see webBuild).
val webTypecheck =
    npmTask("webTypecheck", "Type-checks the web app (TypeScript 7).", "run", "typecheck") {
        dependsOn(webInstall)
    }

val webTest = npmTask("webTest", "Runs the web unit tests (Vitest).", "run", "test") { dependsOn(webInstall) }

val webFormat =
    npmTask("webFormat", "Formats the web app and applies safe lint fixes (Biome).", "run", "format") {
        dependsOn(webInstall)
    }

tasks.register("formatAll") {
    description = "Formats the server code (ktlint) and the web code (Biome)."
    group = "formatting"
    dependsOn("ktlintFormat", webFormat)
}

// The web build goes into the JAR only. `test` and `bootRun` do not need Node.
tasks.bootJar {
    from(webBuild) {
        into("BOOT-INF/classes/static")
    }
}

tasks.register("generateApi") {
    description = "Rewrites both generated files: openapi/openapi.json and web/src/generated/api.d.ts."
    group = "documentation"
    dependsOn(exportOpenApi, webGenerate)
}

// The whole check, in this order. Each step waits for the one before it. The quick web checks come
// first, so a lint, type or generated-file slip fails before the server tests. The last web step is the
// production build (tsc --noEmit, then vite build), not the type check alone: tsc accepts any
// *.css import path (vite/client), so a stylesheet that does not resolve, or CSS the minifier
// rejects, fails only in vite build.
val checkSteps =
    listOf(
        webInstall,
        webCheckGenerated,
        webLint,
        webTypecheck,
        tasks.named("ktlintCheck"),
        tasks.test,
        webBuild,
        webTest,
    )
checkSteps.zipWithNext { before, after -> after.configure { mustRunAfter(before) } }

tasks.register("checkAll") {
    description =
        "Quick web checks, server lint and tests (with the OpenAPI staleness check), web build and unit tests."
    group = "verification"
    dependsOn(checkSteps)
}

// Each pull request runs `e2e` (Chromium and WebKit). Firefox runs once, as a full run, before
// each develop → main release: `e2eRelease` sets MOLLU_E2E_FIREFOX=1, which adds the Firefox
// project in web/playwright.config.ts.
fun e2eTask(
    name: String,
    text: String,
    withFirefox: Boolean,
) = npmTask(name, text, "run", "test:e2e") {
    group = "verification"
    dependsOn(webInstall, tasks.bootJar)
    // The JAR needs JDK 25. `java` on the PATH may be older, so hand over the toolchain's.
    val launcher = javaToolchains.launcherFor(java.toolchain)
    doFirst {
        environment(
            "MOLLU_JAVA",
            launcher
                .get()
                .executablePath.asFile.absolutePath,
        )
        // Set or removed either way, so a flag left in the caller's environment does not leak in.
        if (withFirefox) environment("MOLLU_E2E_FIREFOX", "1") else environment.remove("MOLLU_E2E_FIREFOX")
    }
}

e2eTask(
    "e2e",
    "Starts the built JAR and runs the browser tests (Playwright: Chromium, WebKit).",
    withFirefox = false,
)

e2eTask(
    "e2eRelease",
    "Runs the browser tests with Firefox too (Playwright: Chromium, WebKit, Firefox), before a release.",
    withFirefox = true,
)
