#!/usr/bin/env bash
# 一键构建 Android APK（本机无需预装 Java/Android SDK）
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TOOLS="$ROOT/tools"
JDKDIR=$(ls -d "$TOOLS"/jdk-* 2>/dev/null | head -1)
SDKROOT="$TOOLS/android-sdk"
GRADLE_DIR=$(ls -d "$TOOLS"/gradle-*/bin 2>/dev/null | head -1)

if [ -z "$JDKDIR" ]; then echo "缺少 JDK：$TOOLS/jdk-*"; exit 1; fi
export JAVA_HOME="$JDKDIR"
export PATH="$JAVA_HOME/bin:$PATH"

# 同步最新 Web 资源到 Android assets
rm -rf "$ROOT/android/app/src/main/assets/www"
mkdir -p "$ROOT/android/app/src/main/assets/www"
cp -r "$ROOT/www/." "$ROOT/android/app/src/main/assets/www/"

cd "$ROOT/android"

# 写入 SDK 路径（Gradle 通过此文件定位 SDK，必须用 Windows 盘符格式）
SDK_WIN=$(cd "$SDKROOT" && pwd -W)
printf 'sdk.dir=%s\n' "$(echo "$SDK_WIN" | sed 's/\\/\\\\/g')" > local.properties
echo "sdk.dir = $SDK_WIN"

# 优先用已解压的 Gradle，否则用 wrapper
if [ -n "$GRADLE_DIR" ]; then
  GRADLE_BIN="$GRADLE_DIR/gradle"
else
  chmod +x ./gradlew 2>/dev/null || true
  GRADLE_BIN="./gradlew"
fi

"$GRADLE_BIN" assembleDebug \
  --no-daemon \
  -Dorg.gradle.java.home="$JAVA_HOME" \
  -Dandroid.sdk.path="$SDKROOT" \
  -Pandroid.sdkDirectory="$SDKROOT"

APK="$ROOT/android/app/build/outputs/apk/debug/app-debug.apk"
if [ -f "$APK" ]; then
  OUT="$ROOT/投硬币_v1.2.0.apk"
  cp "$APK" "$OUT"
  echo "APK 已生成: $OUT ($(du -h "$OUT" | cut -f1))"
else
  echo "构建失败：未找到 APK"; exit 1
fi
