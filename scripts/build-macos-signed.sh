#!/usr/bin/env bash
# Builds and verifies a macOS Developer ID codesigned Wildcat Studio release bundle.
# Uses APPLE_SIGNING_IDENTITY from the environment, or auto-detects a single valid
# "Developer ID Application" identity from the local Keychain.

set -euo pipefail

if [ "$(uname -s)" != "Darwin" ]; then
  echo "Error: build-macos-signed.sh must be run on macOS." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

if [ -z "${APPLE_SIGNING_IDENTITY:-}" ]; then
  mapfile_identities=()
  while IFS= read -r line; do
    if [ -n "$line" ]; then
      mapfile_identities+=("$line")
    fi
  done < <(
    security find-identity -v -p codesigning 2>/dev/null \
      | sed -n 's/^[[:space:]]*[0-9]*)[[:space:]]*[A-F0-9]*[[:space:]]*"\(Developer ID Application: [^"]*\)".*/\1/p'
  )

  if [ "${#mapfile_identities[@]}" -eq 0 ]; then
    echo "Error: No valid 'Developer ID Application' certificate found in Keychain." >&2
    echo "Install your Developer ID Application certificate or set APPLE_SIGNING_IDENTITY explicitly." >&2
    exit 1
  elif [ "${#mapfile_identities[@]}" -gt 1 ]; then
    echo "Error: Multiple 'Developer ID Application' identities found:" >&2
    printf '  - %s\n' "${mapfile_identities[@]}" >&2
    echo "Set APPLE_SIGNING_IDENTITY explicitly to choose one." >&2
    exit 1
  fi

  export APPLE_SIGNING_IDENTITY="${mapfile_identities[0]}"
fi

echo "Using macOS signing identity: $APPLE_SIGNING_IDENTITY"

BUILD_ARGS=()
TARGET_DIR="src-tauri/target/release"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --target)
      if [ "$#" -lt 2 ]; then
        echo "Error: --target requires a Rust target triple (e.g. universal-apple-darwin)." >&2
        exit 1
      fi
      BUILD_ARGS+=("--target" "$2")
      TARGET_DIR="src-tauri/target/$2/release"
      shift 2
      ;;
    *)
      BUILD_ARGS+=("$1")
      shift
      ;;
  esac
done

if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  echo "Notice: TAURI_SIGNING_PRIVATE_KEY not set; building signed .app and .dmg without updater .tar.gz.sig artifacts."
  BUILD_ARGS+=("--config" '{"bundle":{"createUpdaterArtifacts":false}}')
fi

NOTARIZE_CONFIGURED=false
NOTARY_VIA_KEYCHAIN=false
if [ -n "${APPLE_API_KEY:-}" ] && [ -n "${APPLE_API_ISSUER:-}" ] && [ -n "${APPLE_API_KEY_PATH:-}" ]; then
  NOTARIZE_CONFIGURED=true
  echo "Notarization enabled via App Store Connect API key ($APPLE_API_KEY)."
elif [ -n "${APPLE_ID:-}" ] && [ -n "${APPLE_PASSWORD:-}" ] && [ -n "${APPLE_TEAM_ID:-}" ]; then
  NOTARIZE_CONFIGURED=true
  echo "Notarization enabled via Apple ID ($APPLE_ID)."
elif [ -n "${NOTARY_PROFILE:-}" ]; then
  NOTARIZE_CONFIGURED=true
  NOTARY_VIA_KEYCHAIN=true
  echo "Notarization enabled via notarytool keychain profile ($NOTARY_PROFILE)."
else
  echo "Notice: Notarization credentials not set; bundle will be Developer ID signed with Hardened Runtime + secure timestamp, but not notarized."
fi

# CI=true skips Finder AppleScript layout in bundle_dmg.sh, preventing macOS hdiutil unmount "Resource busy" races.
CI="${CI:-true}" npx tauri build "${BUILD_ARGS[@]}"

APP_PATH="$TARGET_DIR/bundle/macos/Wildcat Studio.app"
if [ ! -d "$APP_PATH" ]; then
  echo "Error: Expected app bundle not found at $APP_PATH" >&2
  exit 1
fi

echo ""
echo "Verifying .app code signature..."
codesign --verify --deep --strict --verbose=2 "$APP_PATH"
codesign -dv --verbose=4 "$APP_PATH" 2>&1 | grep -E '^(Identifier|Format|CodeDirectory|Authority|Timestamp|TeamIdentifier|Sealed Resources)=' || true

DMG_PATH=$(find "$TARGET_DIR/bundle/dmg" -maxdepth 1 -name "*.dmg" 2>/dev/null | head -n 1 || true)
if [ -n "$DMG_PATH" ]; then
  echo ""
  echo "Verifying .dmg code signature: $DMG_PATH"
  if ! codesign --verify --strict --verbose=2 "$DMG_PATH" 2>/dev/null; then
    codesign --force --sign "$APPLE_SIGNING_IDENTITY" --timestamp "$DMG_PATH"
    codesign --verify --strict --verbose=2 "$DMG_PATH"
  else
    codesign --verify --strict --verbose=2 "$DMG_PATH"
  fi
fi

if [ "$NOTARY_VIA_KEYCHAIN" = "true" ]; then
  if [ -z "$DMG_PATH" ]; then
    echo "Error: NOTARY_PROFILE is set but no .dmg bundle was found to submit for notarization." >&2
    exit 1
  fi
  echo ""
  echo "Submitting .dmg for Apple notarization via keychain profile '$NOTARY_PROFILE'..."
  xcrun notarytool submit "$DMG_PATH" --keychain-profile "$NOTARY_PROFILE" --wait
  xcrun stapler staple "$DMG_PATH"
  xcrun stapler staple "$APP_PATH"
fi

echo ""
echo "Gatekeeper assessment (spctl):"
if [ "$NOTARIZE_CONFIGURED" = "true" ]; then
  spctl --assess --type execute -vv "$APP_PATH"
  xcrun stapler validate "$APP_PATH"
  if [ -n "$DMG_PATH" ]; then
    xcrun stapler validate "$DMG_PATH"
  fi
else
  spctl --assess --type execute -vv "$APP_PATH" || echo "(Expected until notarized with Apple notarytool / App Store Connect API credentials.)"
fi

echo ""
echo "Signed macOS artifacts:"
echo "  App: $APP_PATH"
if [ -n "$DMG_PATH" ]; then
  echo "  DMG: $DMG_PATH"
fi
