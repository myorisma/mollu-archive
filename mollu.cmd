@echo off
rem One entry point for the commands in README.md. Usage: mollu <command>
setlocal
set "ROOT=%~dp0"
set "GRADLE=%ROOT%server\gradlew.bat"

if "%~1"=="" goto usage
if /i "%~1"=="check"    goto gradle_checkAll
if /i "%~1"=="test"     goto gradle_test
if /i "%~1"=="e2e"      goto gradle_e2e
if /i "%~1"=="e2e-release" goto gradle_e2eRelease
if /i "%~1"=="build"    goto gradle_bootJar
if /i "%~1"=="generate" goto gradle_generateApi
if /i "%~1"=="format"   goto gradle_formatAll
if /i "%~1"=="server"   goto gradle_bootRun
if /i "%~1"=="web"      goto web
if /i "%~1"=="run"      goto run
if /i "%~1"=="import"   goto gradle_importBaseData
if /i "%~1"=="student-icons" goto gradle_copyStudentIcons
if /i "%~1"=="student-art" goto gradle_copyStudentArt
if /i "%~1"=="class-images" goto gradle_uploadClassImages
if /i "%~1"=="class-images-fill" goto gradle_fillClassImages
if /i "%~1"=="ui-sprites" goto gradle_uploadUiSprites
if /i "%~1"=="ui-sprites-fill" goto gradle_fillUiSprites
if /i "%~1"=="coming-soon" goto gradle_uploadComingSoon
if /i "%~1"=="ui-gacha" goto gradle_uploadUiGacha
if /i "%~1"=="ui-gift-grade" goto gradle_uploadUiGiftGrade
if /i "%~1"=="ui-terrain-aptitude" goto gradle_uploadUiTerrainAptitude
if /i "%~1"=="brand-marks" goto gradle_uploadBrandMarks
if /i "%~1"=="boss-banners" goto gradle_uploadBossBanners
if /i "%~1"=="boss-banners-fill" goto gradle_fillBossBanners
if /i "%~1"=="boss-art" goto gradle_bossArt
if /i "%~1"=="boss-art-fill" goto gradle_fillBossArt
if /i "%~1"=="event-pictures" goto gradle_eventPictures
if /i "%~1"=="event-pictures-fill" goto gradle_fillEventPictures
if /i "%~1"=="raid-pictures" goto gradle_raidPictures
if /i "%~1"=="raid-pictures-fill" goto gradle_fillRaidPictures
if /i "%~1"=="story-pictures" goto gradle_storyPictures
if /i "%~1"=="coupon-picture" goto gradle_couponPicture
if /i "%~1"=="enemy-pictures" goto gradle_enemyPictures
if /i "%~1"=="pickup-pictures" goto gradle_pickupPictures
if /i "%~1"=="currency-webp" goto gradle_currencyWebp
if /i "%~1"=="detail-pictures" goto gradle_detailPictures
if /i "%~1"=="detail-pictures-fill" goto gradle_fillDetailPictures
if /i "%~1"=="portrait-boxes" goto gradle_fillPortraitBoxes
if /i "%~1"=="card-picture-worker" goto gradle_cardPictureWorker
if /i "%~1"=="clean-card-pictures" goto gradle_cleanCardPictures
if /i "%~1"=="recruitment-banners" goto gradle_importRecruitmentBanners
if /i "%~1"=="recruitment-event-proposal" goto gradle_proposeRecruitmentEvents
if /i "%~1"=="recruitment-event-fill" goto gradle_fillRecruitmentEvents
if /i "%~1"=="restore-test" goto restore_test
goto usage

:gradle_checkAll
call "%GRADLE%" -p "%ROOT%server" --console=plain checkAll
exit /b %ERRORLEVEL%

:gradle_test
call "%GRADLE%" -p "%ROOT%server" --console=plain test webTest
exit /b %ERRORLEVEL%

:gradle_e2e
call "%GRADLE%" -p "%ROOT%server" --console=plain e2e
exit /b %ERRORLEVEL%

:gradle_e2eRelease
call "%GRADLE%" -p "%ROOT%server" --console=plain e2eRelease
exit /b %ERRORLEVEL%

:gradle_bootJar
call "%GRADLE%" -p "%ROOT%server" --console=plain bootJar
exit /b %ERRORLEVEL%

:gradle_generateApi
call "%GRADLE%" -p "%ROOT%server" --console=plain generateApi
exit /b %ERRORLEVEL%

:gradle_formatAll
call "%GRADLE%" -p "%ROOT%server" --console=plain formatAll
exit /b %ERRORLEVEL%

:gradle_bootRun
call "%GRADLE%" -p "%ROOT%server" --console=plain bootRun
exit /b %ERRORLEVEL%

:gradle_importBaseData
rem cmd splits arguments at an unquoted "=", so the source is wrapped here, not passed as --key=value.
if "%~2"=="" goto gradle_importBaseData_default
call "%GRADLE%" -p "%ROOT%server" --console=plain importBaseData "-PimportSource=%~2"
exit /b %ERRORLEVEL%

:gradle_importBaseData_default
call "%GRADLE%" -p "%ROOT%server" --console=plain importBaseData
exit /b %ERRORLEVEL%

:gradle_copyStudentIcons
rem "all" fetches every student again; anything else is a source folder (file:<folder>), wrapped as for import.
if "%~2"=="" goto gradle_copyStudentIcons_default
if /i "%~2"=="all" goto gradle_copyStudentIcons_all
call "%GRADLE%" -p "%ROOT%server" --console=plain copyStudentIcons "-PstudentIconsSource=%~2"
exit /b %ERRORLEVEL%

:gradle_copyStudentIcons_all
call "%GRADLE%" -p "%ROOT%server" --console=plain copyStudentIcons -PstudentIconsAll=true
exit /b %ERRORLEVEL%

:gradle_copyStudentIcons_default
call "%GRADLE%" -p "%ROOT%server" --console=plain copyStudentIcons
exit /b %ERRORLEVEL%

:gradle_copyStudentArt
rem The kind (collection or portrait) is required; the third argument is as for student-icons.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_copyStudentArt_default
if /i "%~3"=="all" goto gradle_copyStudentArt_all
call "%GRADLE%" -p "%ROOT%server" --console=plain copyStudentArt "-PstudentArtKind=%~2" "-PstudentArtSource=%~3"
exit /b %ERRORLEVEL%

:gradle_copyStudentArt_all
call "%GRADLE%" -p "%ROOT%server" --console=plain copyStudentArt "-PstudentArtKind=%~2" -PstudentArtAll=true
exit /b %ERRORLEVEL%

:gradle_copyStudentArt_default
call "%GRADLE%" -p "%ROOT%server" --console=plain copyStudentArt "-PstudentArtKind=%~2"
exit /b %ERRORLEVEL%

:gradle_uploadClassImages
rem The local folder (with striker.png and special.png) is required; the store is storage\assets by default, or s3://<bucket>/.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_uploadClassImages_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadClassImages "-PclassImagesFolder=%~2" "-PclassImagesStore=%~3"
exit /b %ERRORLEVEL%

:gradle_uploadClassImages_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadClassImages "-PclassImagesFolder=%~2"
exit /b %ERRORLEVEL%

:gradle_fillClassImages
call "%GRADLE%" -p "%ROOT%server" --console=plain fillClassImages
exit /b %ERRORLEVEL%

:gradle_uploadUiSprites
rem The local folder (with a <code>.png per picture) is required; the store is storage\assets by default, or s3://<bucket>/.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_uploadUiSprites_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadUiSprites "-PuiSpritesFolder=%~2" "-PuiSpritesStore=%~3"
exit /b %ERRORLEVEL%

:gradle_uploadUiSprites_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadUiSprites "-PuiSpritesFolder=%~2"
exit /b %ERRORLEVEL%

:gradle_fillUiSprites
call "%GRADLE%" -p "%ROOT%server" --console=plain fillUiSprites
exit /b %ERRORLEVEL%

:gradle_uploadComingSoon
rem The local folder (with soon-video.mp4) is required; the store is storage\assets by default, or s3://<bucket>/.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_uploadComingSoon_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadComingSoon "-PcomingSoonFolder=%~2" "-PcomingSoonStore=%~3"
exit /b %ERRORLEVEL%

:gradle_uploadComingSoon_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadComingSoon "-PcomingSoonFolder=%~2"
exit /b %ERRORLEVEL%

:gradle_uploadUiGacha
rem The local folder (with pickup.png and new.png) is required; the store is storage\assets by default, or s3://<bucket>/.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_uploadUiGacha_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadUiGacha "-PgachaFolder=%~2" "-PgachaStore=%~3"
exit /b %ERRORLEVEL%

:gradle_uploadUiGacha_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadUiGacha "-PgachaFolder=%~2"
exit /b %ERRORLEVEL%

:gradle_uploadUiGiftGrade
rem The local folder (with best.png, love.png and like.png) is required; the store is storage\assets by default, or s3://<bucket>/.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_uploadUiGiftGrade_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadUiGiftGrade "-PgiftGradeFolder=%~2" "-PgiftGradeStore=%~3"
exit /b %ERRORLEVEL%

:gradle_uploadUiGiftGrade_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadUiGiftGrade "-PgiftGradeFolder=%~2"
exit /b %ERRORLEVEL%

:gradle_uploadUiTerrainAptitude
rem The local folder (with d.png, c.png, b.png, a.png, s.png and ss.png) is required; the store is storage\assets by default, or s3://<bucket>/.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_uploadUiTerrainAptitude_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadUiTerrainAptitude "-PterrainAptitudeFolder=%~2" "-PterrainAptitudeStore=%~3"
exit /b %ERRORLEVEL%

:gradle_uploadUiTerrainAptitude_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadUiTerrainAptitude "-PterrainAptitudeFolder=%~2"
exit /b %ERRORLEVEL%

:gradle_uploadBrandMarks
rem The local folder (with x-black.png, x-white.svg and youtube.png) is required; the store is storage\assets by default, or s3://<bucket>/.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_uploadBrandMarks_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadBrandMarks "-PbrandFolder=%~2" "-PbrandStore=%~3"
exit /b %ERRORLEVEL%

:gradle_uploadBrandMarks_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadBrandMarks "-PbrandFolder=%~2"
exit /b %ERRORLEVEL%

:gradle_uploadBossBanners
rem The local folder (with a <boss key>.png per banner) is required; the store is storage\assets by default, or s3://<bucket>/.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_uploadBossBanners_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadBossBanners "-PbossBannersFolder=%~2" "-PbossBannersStore=%~3"
exit /b %ERRORLEVEL%

:gradle_uploadBossBanners_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadBossBanners "-PbossBannersFolder=%~2"
exit /b %ERRORLEVEL%

:gradle_fillBossBanners
call "%GRADLE%" -p "%ROOT%server" --console=plain fillBossBanners
exit /b %ERRORLEVEL%

:gradle_bossArt
rem The kind (insane or lobby-bg) and the source folder (file:<folder>) are required. Without a store it
rem uploads to storage\assets and records the pictures in the dev database; with s3://<bucket>/ it only uploads.
if "%~2"=="" goto usage
if "%~3"=="" goto usage
if "%~4"=="" goto gradle_bossArt_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadBossArt "-PbossArtKind=%~2" "-PbossArtSource=%~3" "-PbossArtStore=%~4"
exit /b %ERRORLEVEL%

:gradle_bossArt_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadBossArt fillBossArt "-PbossArtKind=%~2" "-PbossArtSource=%~3"
exit /b %ERRORLEVEL%

:gradle_fillBossArt
if "%~2"=="" goto usage
call "%GRADLE%" -p "%ROOT%server" --console=plain fillBossArt "-PbossArtKind=%~2"
exit /b %ERRORLEVEL%

:gradle_eventPictures
rem The kind (banner, enter, main, logo or key_art) and the folder (<event ID>.png each) are required. Without a store it
rem uploads to storage\assets and records the pictures in the dev database; with s3://<bucket>/ it only uploads.
if "%~2"=="" goto usage
if "%~3"=="" goto usage
if "%~4"=="" goto gradle_eventPictures_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadEventPictures "-PeventPictureKind=%~2" "-PeventPictureSource=%~3" "-PeventPictureStore=%~4"
exit /b %ERRORLEVEL%

:gradle_eventPictures_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadEventPictures fillEventPictures "-PeventPictureKind=%~2" "-PeventPictureSource=%~3"
exit /b %ERRORLEVEL%

:gradle_fillEventPictures
if "%~2"=="" goto usage
call "%GRADLE%" -p "%ROOT%server" --console=plain fillEventPictures "-PeventPictureKind=%~2"
exit /b %ERRORLEVEL%

:gradle_storyPictures
rem The kind (main_chapter) and the folder (<name>.png or <name>.jpg each) are required. Without a store it
rem uploads to storage\assets and records the pictures in the dev database; with s3://<bucket>/ it only uploads.
if "%~2"=="" goto usage
if "%~3"=="" goto usage
if "%~4"=="" goto gradle_storyPictures_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadStoryPictures "-PstoryPictureKind=%~2" "-PstoryPictureSource=%~3" "-PstoryPictureStore=%~4"
exit /b %ERRORLEVEL%

:gradle_storyPictures_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadStoryPictures fillStoryPictures "-PstoryPictureKind=%~2" "-PstoryPictureSource=%~3"
exit /b %ERRORLEVEL%

:gradle_couponPicture
rem The file (.png or .jpg) is required; the store is storage\assets by default, or s3://<bucket>/.
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_couponPicture_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadCouponPicture "-PcouponPictureSource=%~2" "-PcouponPictureStore=%~3"
exit /b %ERRORLEVEL%

:gradle_couponPicture_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadCouponPicture "-PcouponPictureSource=%~2"
exit /b %ERRORLEVEL%

:gradle_enemyPictures
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_enemyPictures_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadEnemyPictures "-PenemyPictureSource=%~2" "-PenemyPictureStore=%~3"
exit /b %ERRORLEVEL%

:gradle_enemyPictures_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadEnemyPictures "-PenemyPictureSource=%~2"
exit /b %ERRORLEVEL%

:gradle_currencyWebp
rem The folder (<item ID>.png each) and the out folder are required. Writes <item ID>.webp files only.
if "%~2"=="" goto usage
if "%~3"=="" goto usage
call "%GRADLE%" -p "%ROOT%server" --console=plain convertEventCurrencies "-PcurrencySource=%~2" "-PcurrencyOut=%~3"
exit /b %ERRORLEVEL%

:gradle_pickupPictures
if "%~2"=="" goto usage
if "%~3"=="" goto gradle_pickupPictures_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadPickupPictures "-PpickupPictureSource=%~2" "-PpickupPictureStore=%~3"
exit /b %ERRORLEVEL%

:gradle_pickupPictures_default
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadPickupPictures "-PpickupPictureSource=%~2"
exit /b %ERRORLEVEL%

:gradle_raidPictures
rem The kind (multi-floor-raid, drill-enemy, timeattack-rule or arena-map) and the folder (<name>.png
rem each) are required. Without a store it uploads to storage\assets and records the pictures in the dev
rem database; with s3://<bucket>/ it only uploads.
if "%~2"=="" goto usage
if "%~3"=="" goto usage
if "%~4"=="" goto gradle_raidPictures_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadRaidPictures "-PraidPictureKind=%~2" "-PraidPictureSource=%~3" "-PraidPictureStore=%~4"
exit /b %ERRORLEVEL%

:gradle_raidPictures_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadRaidPictures fillRaidPictures "-PraidPictureKind=%~2" "-PraidPictureSource=%~3"
exit /b %ERRORLEVEL%

:gradle_fillRaidPictures
call "%GRADLE%" -p "%ROOT%server" --console=plain fillRaidPictures
exit /b %ERRORLEVEL%

:gradle_detailPictures
rem The kind (school, weapon, skill, equipment, gear, gift, reward_item, reward_equipment,
rem reward_currency, reward_furniture, raid_grade or boss_skill) and the folder (<code>.png each) are
rem required. Without a store it uploads to storage\assets and records the pictures in the dev database;
rem with s3://<bucket>/ it only uploads.
if "%~2"=="" goto usage
if "%~3"=="" goto usage
if "%~4"=="" goto gradle_detailPictures_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadDetailPictures "-PdetailPictureKind=%~2" "-PdetailPictureSource=%~3" "-PdetailPictureStore=%~4"
exit /b %ERRORLEVEL%

:gradle_detailPictures_dev
call "%GRADLE%" -p "%ROOT%server" --console=plain uploadDetailPictures fillDetailPictures "-PdetailPictureKind=%~2" "-PdetailPictureSource=%~3"
exit /b %ERRORLEVEL%

:gradle_fillDetailPictures
call "%GRADLE%" -p "%ROOT%server" --console=plain fillDetailPictures
exit /b %ERRORLEVEL%

:gradle_fillPortraitBoxes
rem The store (file:<folder>) is optional: storage\assets by default.
if "%~2"=="" goto gradle_fillPortraitBoxes_default
call "%GRADLE%" -p "%ROOT%server" --console=plain fillPortraitBoxes "-PportraitBoxStore=%~2"
exit /b %ERRORLEVEL%

:gradle_fillPortraitBoxes_default
call "%GRADLE%" -p "%ROOT%server" --console=plain fillPortraitBoxes
exit /b %ERRORLEVEL%

:gradle_cardPictureWorker
call "%GRADLE%" -p "%ROOT%server" --console=plain cardPictureWorker
exit /b %ERRORLEVEL%

:gradle_cleanCardPictures
call "%GRADLE%" -p "%ROOT%server" --console=plain cleanCardPictures
exit /b %ERRORLEVEL%

:gradle_importRecruitmentBanners
call "%GRADLE%" -p "%ROOT%server" --console=plain importRecruitmentBanners
exit /b %ERRORLEVEL%

:gradle_proposeRecruitmentEvents
call "%GRADLE%" -p "%ROOT%server" --console=plain proposeRecruitmentEvents
exit /b %ERRORLEVEL%

:gradle_fillRecruitmentEvents
call "%GRADLE%" -p "%ROOT%server" --console=plain fillRecruitmentEvents
exit /b %ERRORLEVEL%

:web
cd /d "%ROOT%web"
if not exist node_modules call npm ci
if errorlevel 1 exit /b %ERRORLEVEL%
call npm run dev
exit /b %ERRORLEVEL%

:run
rem .env is read from the working directory, so run from the repository root.
cd /d "%ROOT%"
if not exist "server\build\libs\mollu-archive.jar" (
  echo server\build\libs\mollu-archive.jar does not exist. Run: mollu build
  exit /b 1
)
java -jar "server\build\libs\mollu-archive.jar"
exit /b %ERRORLEVEL%

:restore_test
cd /d "%ROOT%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%infra\scripts\restore-test.ps1" %2 %3
exit /b %ERRORLEVEL%

:usage
echo Usage: mollu ^<command^>
echo.
echo   server    Start the API server for development (port 8080, reads .env)
echo   web       Start the Vite dev server (port 5173, hands /api, /images and the login paths to port 8080)
echo   test      Server tests and web unit tests
echo   check     The whole check: lint, tests, generated files, type check and web build
echo   e2e       Build the JAR and run the browser test against it (Chromium, WebKit)
echo   e2e-release  The browser test with Firefox too: run once before each develop to main release
echo   generate  Rewrite openapi.json and the TypeScript types
echo   format    Format the server and web code
echo   build     Build the web app into the server JAR
echo   run       Run the built JAR (http://localhost:8080)
echo   import [source]  Import students, bosses and seasons from SchaleDB into the dev database (source: file:^<folder^>)
echo   student-icons [all^|source]  Copy the student icons, then the terrain and type icons, into storage\assets after import (all: fetch every student again, source: file:^<folder^>)
echo   student-art ^<collection^|portrait^> [all^|source]  Copy the upper-body or full-body pictures into storage\assets after import
echo   class-images ^<folder^> [store]  Upload the striker and special lettering from a local folder (striker.png, special.png) (store: file:^<folder^> or s3://^<bucket^>/, default storage\assets)
echo   class-images-fill  Record the uploaded lettering in the dev database
echo   ui-sprites ^<folder^> [store]  Upload the formation card and undo pictures from a local folder (^<code^>.png each) (store: file:^<folder^> or s3://^<bucket^>/, default storage\assets)
echo   ui-sprites-fill  Record the uploaded formation card and undo pictures, the coming-soon clip, the pickup zone pictures, the gift-grade faces, the terrain aptitude faces and the official X and YouTube marks in the dev database
echo   coming-soon ^<folder^> [store]  Upload the coming-soon clip from a local folder (soon-video.mp4) (store: file:^<folder^> or s3://^<bucket^>/, default storage\assets)
echo   ui-gacha ^<folder^> [store]  Upload the future page pickup zone pictures from a local folder (pickup.png, new.png, first.png, first-word.png) (store: file:^<folder^> or s3://^<bucket^>/, default storage\assets)
echo   ui-gift-grade ^<folder^> [store]  Upload the student detail gift-grade faces from a local folder (best.png, love.png, like.png) (store: file:^<folder^> or s3://^<bucket^>/, default storage\assets)
echo   ui-terrain-aptitude ^<folder^> [store]  Upload the student detail terrain aptitude faces from a local folder (d.png, c.png, b.png, a.png, s.png, ss.png) (store: file:^<folder^> or s3://^<bucket^>/, default storage\assets)
echo   brand-marks ^<folder^> [store]  Upload the home official X and YouTube marks from a local folder (x-black.png, x-white.svg, youtube.png) (store: file:^<folder^> or s3://^<bucket^>/, default storage\assets)
echo   boss-banners ^<folder^> [store]  Upload the boss banners from a local folder (^<boss key^>.png each, stored as WebP) (store: file:^<folder^> or s3://^<bucket^>/, default storage\assets)
echo   boss-banners-fill  Record the uploaded boss banners in the dev database
echo   boss-art ^<insane^|lobby-bg^> ^<source^> [store]  Upload the My tactics card boss pictures from a local folder (source: file:^<folder^> with ^<boss key^>.png or ^<boss key^>-^<terrain^>.png each, stored as WebP; store: s3://^<bucket^>/ uploads only, default storage\assets and the dev database)
echo   boss-art-fill ^<insane^|lobby-bg^>  Record the uploaded boss pictures in the dev database
echo   event-pictures ^<banner^|enter^|main^|logo^|key_art^> ^<folder^> [store]  Upload the event banners and round pictures (stored as WebP), home main pictures or key art (scaled to a WebP at most 1600px wide) or title logos from a local folder (^<event ID^>.png each; store: s3://^<bucket^>/ uploads only, default storage\assets and the dev database)
echo   event-pictures-fill ^<banner^|enter^|main^|logo^|key_art^>  Record the uploaded event pictures in the dev database
echo   raid-pictures ^<multi-floor-raid^|drill-enemy^|timeattack-rule^|arena-map^|main-volume^|treasure^|boss-portrait^> ^<folder^> [store]  Upload the future schedule's card pictures, the home's main story volume banners, the treasure hunt pictures or the boss page's tall boss pictures of one kind from a local folder (^<name^>.png each, the multi floor raid bosses, arena maps, volume banners, treasure pictures and tall boss pictures stored as WebP, the multi floor raid background lobby-bg.webp; store: s3://^<bucket^>/ uploads only, default storage\assets and the dev database)
echo   raid-pictures-fill  Record the uploaded card pictures in the dev database
echo   story-pictures main_chapter ^<folder^> [store]  Upload the home's main story chapter key art from a local folder (^<name^>.png or ^<name^>.jpg each, scaled to a 1600px WebP; store: s3://^<bucket^>/ uploads only, default storage\assets and the dev database)
echo   coupon-picture ^<file^> [store]  Upload one coupon picture (.png or .jpg, scaled to a WebP at most 1600px wide) and print its key for the coupon draft (store: file:^<folder^> or s3://^<bucket^>/, default storage\assets)
echo   enemy-pictures ^<folder^> [store]  Upload the event page's enemy pictures from a local folder (^<icon code^>.png each, stored as WebP; store: s3://^<bucket^>/ or file:^<folder^>, default storage\assets)
echo   currency-webp ^<folder^> ^<out folder^>  Convert the event currency pictures (^<item ID^>.png each) to ^<item ID^>.webp in a local folder, for the upload by hand
echo   pickup-pictures ^<folder^> [store]  Upload the official pickup pictures of the recruitment record from a local folder (^<notice^>-^<student^>.png or .jpg each, PNG stored as WebP; store: s3://^<bucket^>/ or file:^<folder^>, default storage\assets)
echo   detail-pictures ^<school^|weapon^|skill^|equipment^|gear^|gift^|reward_item^|reward_equipment^|reward_currency^|reward_furniture^|raid_grade^|boss_skill^> ^<folder^> [store]  Upload the student detail, boss reward or boss skill pictures of one kind from a local folder (^<code^>.png each; weapon, item and reward pictures stored as WebP; store: s3://^<bucket^>/ uploads only, default storage\assets and the dev database)
echo   detail-pictures-fill  Record the uploaded student detail pictures in the dev database
echo   portrait-boxes [store]  Record the opaque box of each stored full-body picture that has none in the dev database (store: file:^<folder^>, default storage\assets)
echo   card-picture-worker  Carry out the card picture jobs in the spool folder (storage\card-picture-spool)
echo   clean-card-pictures  Remove old unsaved card pictures and stray files, and purge old removed rows
echo   recruitment-banners  Load the reviewed recruitment banner file into the dev database after import
echo   recruitment-event-proposal  Write the proposed event of every banner in the banner file, for review
echo   recruitment-event-fill  Set the checked events of the banner file on the loaded banners, never over a set one
echo   restore-test  Restore the newest production backup into a throwaway local database
exit /b 1
