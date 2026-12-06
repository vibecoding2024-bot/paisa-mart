#!/usr/bin/env bash
# Signed Google Play AAB build of one exact commit, inside WSL. Production API only.
# Usage: bash build-play-aab.sh <full-commit-sha> <expected-versionCode>
# Prints no secrets (no `set -x`; passwords go only into env vars read by Gradle).
set -euo pipefail
COMMIT="${1:?full commit sha required}"
EXPECT_VC="${2:?expected versionCode required}"
SHORT="${COMMIT:0:8}"
SRC_REPO="/mnt/c/Users/Swetha Anusha/Pictures/CHAITANYA/paisa mart/paisa-mart"
SIGN_DIR="$SRC_REPO/release"
EXPECT_CERT="94:F3:38:2D:58:5C:E5:92:7F:2A:A7:9A:0E:97:C4:B6:BB:12:17:D2:D6:A1:E8:CE:0E:36:E1:CA:DA:12:65:B5"
BASE="$HOME/pm-play"; SDK="$BASE/android-sdk"
WORK="$BASE/aab-$SHORT"
OUT_WIN="$SRC_REPO/release/play-aab-$SHORT-vc$EXPECT_VC"
step(){ echo; echo "=== $(date +%T) $*"; }
die(){ echo "STOP: $*"; exit 1; }

export JAVA_HOME="$BASE/opt/jdk17" ANDROID_HOME="$SDK" ANDROID_SDK_ROOT="$SDK"
export PATH="$JAVA_HOME/bin:$PATH"
# Production build: never inherit test/dev API settings.
unset EXPO_PUBLIC_API_URL EXPO_PUBLIC_BACKEND_URL EXPO_PUBLIC_VIBECODE_BACKEND_URL EXPO_PUBLIC_TEST_ENV CLEARTEXT_LOCAL || true

[ -e "$OUT_WIN" ] && die "output folder already exists: $OUT_WIN"

step "Source: clean clone at $COMMIT"
rm -rf "$WORK"
git clone -q --no-checkout "$SRC_REPO" "$WORK"
git -C "$WORK" checkout -q --detach "$COMMIT"
[ "$(git -C "$WORK" rev-parse HEAD)" = "$COMMIT" ] || die "HEAD is not $COMMIT"
git -C "$WORK" log --oneline -1
[ -z "$(git -C "$WORK" status --porcelain)" ] || die "clone is not clean"

step "pnpm frozen install"
mkdir -p "$WORK/node_modules"   # Metro watches <repo>/node_modules (npm workspaces); empty dir only.
cd "$WORK/mobile"
pnpm install --frozen-lockfile 2>&1 | tail -3

step "expo prebuild (android)"
CI=1 npx expo prebuild --platform android --no-install --clean 2>&1 | grep -v EDGE_TO_EDGE | tail -3
grep -nE 'applicationId|versionCode|versionName' android/app/build.gradle
grep -qE "applicationId ['\"]com\.paisamart\.app['\"]" android/app/build.gradle || die "applicationId is not com.paisamart.app"
grep -qE "versionCode $EXPECT_VC\b" android/app/build.gradle || die "versionCode is not $EXPECT_VC"

step "Release signing with the upload key (build-only change, not committed)"
python3 - android/app/build.gradle <<'PY'
import re, sys
p = sys.argv[1]; s = open(p).read()
release_cfg = """        release {
            storeFile file(System.getenv('PM_UPLOAD_STORE_FILE'))
            storePassword System.getenv('PM_UPLOAD_STORE_PASSWORD')
            keyAlias System.getenv('PM_UPLOAD_KEY_ALIAS')
            keyPassword System.getenv('PM_UPLOAD_KEY_PASSWORD')
        }
"""
assert s.count("signingConfigs {") == 1, "signingConfigs block not unique"
s = s.replace("signingConfigs {\n", "signingConfigs {\n" + release_cfg, 1)
i = s.index("buildTypes {"); j = s.index("release {", i)
k = s.index("signingConfig signingConfigs.debug", j)
s = s[:k] + "signingConfig signingConfigs.release" + s[k+len("signingConfig signingConfigs.debug"):]
open(p, "w").write(s)
print("release buildType now signs with signingConfigs.release")
PY
prop(){ grep -E "^$1=" "$SIGN_DIR/keystore.properties" | head -1 | cut -d= -f2- | tr -d '\r'; }
export PM_UPLOAD_STORE_FILE="$SIGN_DIR/paisa-mart-upload.keystore"
export PM_UPLOAD_STORE_PASSWORD="$(prop storePassword)"
export PM_UPLOAD_KEY_ALIAS="$(prop keyAlias)"
export PM_UPLOAD_KEY_PASSWORD="$(prop keyPassword)"
[ -f "$PM_UPLOAD_STORE_FILE" ] && [ -n "$PM_UPLOAD_STORE_PASSWORD" ] && [ -n "$PM_UPLOAD_KEY_ALIAS" ] || die "signing inputs missing"

step "gradle bundleRelease (all default ABIs)"
cd android
echo "sdk.dir=$SDK" > local.properties
set +e
# 15 GB WSL VM: 12 workers + 8g heap was OOM-killed (R8 alongside parallel native builds).
NODE_ENV=production ./gradlew bundleRelease --no-daemon --console=plain --max-workers="${GRADLE_WORKERS:-4}" \
  "-Dorg.gradle.jvmargs=-Xmx${GRADLE_XMX:-6g} -XX:MaxMetaspaceSize=1g" > "$BASE/gradle-aab-$SHORT.log" 2>&1
rc=$?
set -e
tail -15 "$BASE/gradle-aab-$SHORT.log"
[ $rc -eq 0 ] || die "GRADLE FAILED rc=$rc (full log: $BASE/gradle-aab-$SHORT.log)"
unset PM_UPLOAD_STORE_PASSWORD PM_UPLOAD_KEY_PASSWORD

AAB="app/build/outputs/bundle/release/app-release.aab"
ls -la "$AAB"

step "Signature check"
jarsigner -verify "$AAB" 2>&1 | tail -1
CERT="$(keytool -printcert -jarfile "$AAB" 2>/dev/null | grep -m1 'SHA256:' | awk '{print $2}')"
echo "signed by SHA-256 $CERT"
[ "$CERT" = "$EXPECT_CERT" ] || die "AAB is NOT signed with the upload key"

step "Manifest check"
MF="$(find app/build/intermediates -path '*release*' -name AndroidManifest.xml | xargs grep -l 'versionCode' | head -1)"
grep -oE '(package|android:versionCode|android:versionName)="[^"]*"' "$MF" | sort -u

step "Bundle check (production API, no test settings)"
python3 - "$AAB" <<'PY'
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
js = z.read("base/assets/index.android.bundle").decode("utf-8", "replace")
prod = js.count("https://paisa-mart.com")
assert "refusing to start" in js, "api-base guard missing from bundle"
assert "127.0.0.1" not in js and "10.0.2.2" not in js, "local test URL found in bundle"
abis = sorted({n.split("/")[2] for n in z.namelist() if n.startswith("base/lib/")})
print(f"production API occurrences={prod}; native ABIs={abis}")
assert prod >= 1, "production API missing"
PY

step "Copy to Windows: $OUT_WIN"
mkdir -p "$OUT_WIN"
NAME="Paisa-Mart-1.0.0-vc$EXPECT_VC-$SHORT.aab"
cp "$AAB" "$OUT_WIN/$NAME"
MAP="app/build/outputs/mapping/release/mapping.txt"
[ -f "$MAP" ] && cp "$MAP" "$OUT_WIN/mapping.txt"
cd "$OUT_WIN"
sha256sum "$NAME" $( [ -f mapping.txt ] && echo mapping.txt ) > SHA256SUMS.txt
cat > BUILD_INFO.txt <<EOF
Paisa Mart Google Play upload bundle
Source commit : $COMMIT (origin/main)
Package       : com.paisamart.app
versionName   : 1.0.0
versionCode   : $EXPECT_VC
API           : https://paisa-mart.com (production)
Signed with   : upload key paisa-mart-upload.keystore, SHA-256 $CERT
Built         : $(date -u +%Y-%m-%dT%H:%M:%SZ) in WSL clean clone, pnpm --frozen-lockfile, expo prebuild --clean
Upload        : $NAME -> Play Console, Internal testing first
mapping.txt   : R8 deobfuscation file (Play Console > App bundle explorer > Downloads > ReTrace mapping file)
EOF
cat SHA256SUMS.txt
echo "BUILD-AAB-OK $OUT_WIN/$NAME"
