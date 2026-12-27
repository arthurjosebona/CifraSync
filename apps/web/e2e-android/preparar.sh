#!/usr/bin/env bash
# Gera, em apps/web/test-results/android, o que atualizacao.mjs instala e serve:
# APK 9.0.1 (instalado primeiro), telas 9.0.2, telas 9.0.3 quebradas e APK 9.1.0.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
out="$PWD/apps/web/test-results/android"
mkdir -p "$out"
native=$(node apps/android/scripts/nativo.mjs)
echo "$native" > "$out/nativo.txt"

# o servidor do teste é http, no próprio computador; o app publicado só aceita https
debug=apps/android/android/app/src/debug
mkdir -p "$debug"
cat > "$debug/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:usesCleartextTraffic="true" />
</manifest>
XML

screens() {
  (cd apps/web && npm pkg set version="$1" && pnpm build:native)
}
apk() {
  pnpm --filter @cifrasync/android exec cap sync android
  (cd apps/android/android && ./gradlew assembleDebug --no-daemon \
    -PcifrasyncVersionName="$1+$native" -PcifrasyncVersionCode="$2")
  cp apps/android/android/app/build/outputs/apk/debug/app-debug.apk "$out/$1.apk"
}

pnpm turbo run build --filter=@cifrasync/web^...
screens 9.0.1 && apk 9.0.1 90001
screens 9.0.2 && bash apps/android/scripts/telas.sh "$out/telas-9.0.2.zip"
screens 9.1.0 && apk 9.1.0 90100

broken=$(mktemp -d)
echo '<!doctype html><title>quebrado</title><script>throw new Error("não abre")</script>' > "$broken/index.html"
(cd "$broken" && zip -q "$out/telas-9.0.3.zip" index.html)
git checkout -- apps/web/package.json
