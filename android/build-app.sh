#!/bin/sh
# Builds the racket app and puts it where the Mac offers it for download.
set -e
cd "$(dirname "$0")"
if [ -z "$JAVA_HOME" ] && [ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]; then
  export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
fi
[ -z "$ANDROID_HOME" ] && [ -d "$HOME/Library/Android/sdk" ] && export ANDROID_HOME="$HOME/Library/Android/sdk"
./gradlew --console=plain assembleRelease "$@"
cp app/build/outputs/apk/release/app-release.apk racket.apk
ls -l racket.apk
