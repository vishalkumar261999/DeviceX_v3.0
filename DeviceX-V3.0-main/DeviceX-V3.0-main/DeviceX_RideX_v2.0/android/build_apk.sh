#!/bin/bash
# Builds the APK without Android Studio, on Ubuntu/Debian:
#   sudo apt install aapt apksigner zipalign dalvik-exchange android-sdk-platform-23 openjdk-21-jdk-headless
# Set KEYSTORE and KEYPASS to use your own signing key.
set -e; cd "$(dirname "$0")"; unset _JAVA_OPTIONS JAVA_TOOL_OPTIONS
M=app/src/main; B=build_cli; JAR=$(readlink -f /usr/lib/android-sdk/platforms/android-23/android.jar); KEYSTORE=${KEYSTORE:-devicex-app.jks}; KEYPASS=${KEYPASS:-devicex101}
rm -rf $B; mkdir -p $B/gen $B/cls
[ -f "$KEYSTORE" ] || keytool -genkeypair -keystore "$KEYSTORE" -storepass "$KEYPASS" -keypass "$KEYPASS" -alias devicex -keyalg RSA -keysize 3072 -validity 12000 -dname "CN=DeviceX"
# Android Studio takes these values from build.gradle, so they are added here for the command-line build
sed 's|<manifest |<manifest package="com.devicex.app" android:versionCode="10100" android:versionName="1.01.0" |; s|<application |<uses-sdk android:minSdkVersion="23" android:targetSdkVersion="34" /><application |' $M/AndroidManifest.xml > $B/AndroidManifest.xml
aapt package -f -m -J $B/gen -M $B/AndroidManifest.xml -S $M/res -I "$JAR"
javac -nowarn -Xlint:-options -encoding UTF-8 -source 8 -target 8 -bootclasspath "$JAR" -d $B/cls $(find $M/java $B/gen -name '*.java')
dalvik-exchange --dex --min-sdk-version=23 --output=$B/classes.dex $B/cls
aapt package -f -M $B/AndroidManifest.xml -S $M/res -A $M/assets -I "$JAR" -0 arsc -0 woff2 -F $B/raw.apk
(cd $B && aapt add raw.apk classes.dex >/dev/null)
zipalign -f -p 4 $B/raw.apk $B/aligned.apk
apksigner sign --ks "$KEYSTORE" --ks-pass "pass:$KEYPASS" --min-sdk-version 23 --out DeviceX_1.01.0.apk $B/aligned.apk
rm -rf $B; echo "Built DeviceX_1.01.0.apk"
