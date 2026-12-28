#!/usr/bin/env bash
# 码坞 DevDock —— 安卓安装包构建脚本（不依赖 gradle，直接用 SDK 工具链）
set -euo pipefail

ANDROID_JAR="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-35/android.jar}"
BT="${BT:-/usr/lib/android-sdk/build-tools/35.0.0}"
ROOT="$(cd "$(dirname "$0")" && pwd)"
APP="$ROOT/app/src/main"
BUILD="$ROOT/build"
DIST="${DIST:-$ROOT/../devdock-app/dist}"
OUT_NAME="${1:-devdock-1.0.0.apk}"

rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/classes" "$BUILD/dex" "$BUILD/assets"

echo "[1/7] 拷贝网页产物到 assets"
cp -r "$DIST"/. "$BUILD/assets"/
cp -r "$BUILD/assets" "$APP/assets"

echo "[2/7] 编译资源"
"$BT/aapt2" compile --dir "$APP/res" -o "$BUILD/res.zip"

echo "[3/7] 链接资源与清单"
"$BT/aapt2" link \
  -o "$BUILD/app-unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$APP/AndroidManifest.xml" \
  -A "$BUILD/assets" \
  --java "$BUILD/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --auto-add-overlay \
  "$BUILD/res.zip"

echo "[4/7] 编译 Java"
find "$BUILD/gen" "$APP/java" -name '*.java' > "$BUILD/sources.txt"
javac -nowarn -source 8 -target 8 -bootclasspath "$ANDROID_JAR" \
  -d "$BUILD/classes" @"$BUILD/sources.txt"

echo "[5/7] 生成 dex"
find "$BUILD/classes" -name '*.class' > "$BUILD/classes.txt"
"$BT/d8" --lib "$ANDROID_JAR" --min-api 24 --output "$BUILD/dex" @"$BUILD/classes.txt"
[ -f "$BUILD/dex/classes.dex" ] || { echo "DEX_MISSING"; exit 1; }
(cd "$BUILD/dex" && zip -q -j "$BUILD/app-unsigned.apk" classes.dex)

unzip -l "$BUILD/app-unsigned.apk" | grep -q "classes.dex" || { echo "NO_DEX_IN_APK"; exit 1; }

echo "[5.5/7] 本地推理 native 库（可选，需 NDK+CMake+llama.cpp 源码）"
# 前置：git clone https://github.com/ggml-org/llama.cpp cpp/llama.cpp（需支持 qwen35 架构的新版）
# 并装 Android NDK（ANDROID_NDK_HOME 指向它）与 CMake。缺任一则跳过，APK 仍可装，
# 只是本地模型会提示「推理库未编译」；填 Key 接口与网页版不受影响。
if [ -n "${ANDROID_NDK_HOME:-}" ] && [ -d "$ROOT/cpp/llama.cpp" ] && command -v cmake >/dev/null; then
  for ABI in arm64-v8a; do
    cmake -S "$ROOT/cpp" -B "$BUILD/native-$ABI"       -DCMAKE_TOOLCHAIN_FILE="$ANDROID_NDK_HOME/build/cmake/android.toolchain.cmake"       -DANDROID_ABI="$ABI" -DANDROID_PLATFORM=android-24 -DCMAKE_BUILD_TYPE=Release
    cmake --build "$BUILD/native-$ABI" -j
    mkdir -p "$BUILD/apk-lib/lib/$ABI"
    cp "$BUILD/native-$ABI"/libdevdock_llama.so "$BUILD/apk-lib/lib/$ABI/"
    # llama/ggml 若为动态库一并打包
    find "$BUILD/native-$ABI" -name 'libllama*.so' -o -name 'libggml*.so' | while read -r so; do cp "$so" "$BUILD/apk-lib/lib/$ABI/"; done
  done
  (cd "$BUILD/apk-lib" && zip -q -r "$BUILD/app-unsigned.apk" lib)
  echo "native 库已打包"
else
  echo "跳过 native 编译（缺 ANDROID_NDK_HOME / cpp/llama.cpp / cmake），本地模型不可用，其余功能正常"
fi

echo "[6/7] 对齐"
"$BT/zipalign" -f -p 4 "$BUILD/app-unsigned.apk" "$BUILD/app-aligned.apk"

echo "[7/7] 签名"
KS="$ROOT/devdock-release.jks"
PASS_FILE="$ROOT/.keystore-pass"
# 口令来源：环境变量 DEVDOCK_KS_PASS 优先，其次本地文件 .keystore-pass（600，只存本机，勿随包外传）
if [ -n "${DEVDOCK_KS_PASS:-}" ]; then
  KS_PASS="$DEVDOCK_KS_PASS"
elif [ -f "$PASS_FILE" ]; then
  KS_PASS="$(cat "$PASS_FILE")"
else
  KS_PASS="$(head -c 24 /dev/urandom | base64 | tr -d '/+=' | head -c 24)"
  (umask 077 && printf '%s' "$KS_PASS" > "$PASS_FILE")
  chmod 600 "$PASS_FILE"
  echo "已生成本机签名口令并存入 $PASS_FILE（600 权限）。请自行备份，丢了将无法签同签名升级包。"
fi
if [ ! -f "$KS" ]; then
  echo "未找到签名证书，正在本机生成新证书 $KS（旧证书已作废，装过旧版的手机需先卸载再装新版）"
  keytool -genkeypair -keystore "$KS" -alias devdock -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=DevDock, OU=Zaka, O=Zaka, L=Hangzhou, ST=Zhejiang, C=CN" >/dev/null
  chmod 600 "$KS"
fi
"$BT/apksigner" sign --ks "$KS" --ks-key-alias devdock \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out "$ROOT/$OUT_NAME" "$BUILD/app-aligned.apk"

"$BT/apksigner" verify --print-certs "$ROOT/$OUT_NAME" | head -4
ls -la "$ROOT/$OUT_NAME"
echo "BUILD_OK $ROOT/$OUT_NAME"
