# --- Caches -----------------------------------------------------------------
# Try these in order: clean-cache first, clean-metro if that wasn't enough,
# clean-watchman for the recrawl warning. clean-all does the lot.

# Delete Metro's on-disk caches outright. For when --reset-cache wasn't enough:
# a bundle that keeps serving stale modules, or "Unable to resolve module" for
# a file that demonstrably exists. Stop the packager first.
clean-metro:
	rm -rf "$$TMPDIR"metro-cache "$$TMPDIR"metro-file-map-*

# Drop watchman's watches and stop its server; the next Metro start re-crawls
# from scratch. Useful after a big npm install
clean-watchman:
	watchman watch-del-all && watchman shutdown-server

# Reinstall the iOS pods from scratch. For native-side breakage only — a pod
# that won't link, a stale xcframework, Podfile.lock drift after a dependency
# change. Unrelated to the JS caches above, and by far the slowest of these.
ios-clean:
	cd ios && rm Podfile.lock && rm -rf Pods && pod install && cd ..

# Every clean above, in dependency order
clean:
	$(MAKE) clean-watchman
	$(MAKE) clean-metro
	npm install
	$(MAKE) ios-clean


# --- Android release builds -------------------------------------------------

apk:
	export JAVA_HOME=$$(/usr/libexec/java_home -v 21) && \
	cd android && ./gradlew assembleRelease
	open android/app/build/outputs/apk/release/

apk-install:
	adb install android/app/build/outputs/apk/release/app-release.apk

aab:
	export JAVA_HOME=$$(/usr/libexec/java_home -v 21) && \
	cd android && ./gradlew bundleRelease
	open android/app/build/outputs/bundle/release/

.PHONY: clean-cache clean-metro clean-watchman ios-clean clean-all \
	apk aab


# --- Store screenshots (see screenshots/README.md) --------------------------

SCREENSHOT_IOS_APP = ios/build/screenshots/Build/Products/Release-iphonesimulator/reffen.app
SCREENSHOT_APK = android/app/build/outputs/apk/release/app-release.apk

# Release build for the simulator (no dev banner, no Metro needed).
# arm64 only: a generic Release build also compiles x86_64, where the SDK's
# _CoreSpotlight_FoundationModels overlay has no swiftinterface (canImport
# still passes), so @react-native-ai/apple fails on SpotlightSearchTool.
screenshots-ios-build:
	cd ios && SENTRY_DISABLE_AUTO_UPLOAD=true xcodebuild -workspace reffen.xcworkspace \
		-scheme Prod -configuration Release -sdk iphonesimulator \
		-destination 'generic/platform=iOS Simulator' ARCHS=arm64 \
		-derivedDataPath build/screenshots build

screenshots-android-build:
	export JAVA_HOME=$$(/usr/libexec/java_home -v 21) && \
	cd android && ./gradlew assembleRelease

# Raw captures, every device × language × scene. Narrow it down with ARGS,
# e.g. make screenshots-capture ARGS="--devices iphone-air --locales fr"
screenshots-capture:
	python3 screenshots/capture.py --ios-app $(SCREENSHOT_IOS_APP) \
		--android-apk $(SCREENSHOT_APK) $(ARGS)

# Frames + gradient + captions → screenshots/output/
screenshots-compose:
	python3 screenshots/compose.py $(ARGS)

# Everything, from scratch: build, capture and compose every device × language.
# The iPhone Duo simulator must be unfolded.
screenshots: screenshots-ios screenshots-android

# iPhone Air, iPad 13" and iPhone Duo, every language
screenshots-ios: screenshots-ios-build
	python3 screenshots/capture.py --platform ios --ios-app $(SCREENSHOT_IOS_APP) $(ARGS)
	python3 screenshots/compose.py --platform ios $(ARGS)

# Pixel, every language
screenshots-android: screenshots-android-build
	python3 screenshots/capture.py --platform android --android-apk $(SCREENSHOT_APK) $(ARGS)
	python3 screenshots/compose.py --platform android $(ARGS)

# Replace the photo of the image conversation (screenshot 3): save it as
# screenshots/fixtures/photo.jpg, run this, then rebuild (make screenshots-ios ...)
screenshots-replace-chat-photo:
	python3 screenshots/scripts/embed_photo.py

.PHONY: screenshots-ios-build screenshots-android-build screenshots-capture \
	screenshots-compose screenshots screenshots-ios screenshots-android \
	screenshots-replace-chat-photo
