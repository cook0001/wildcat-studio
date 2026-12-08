#!/usr/bin/env bash
# Wildcat Studio local verification pipeline.
# Runs version sync, frontend typecheck/build, Rust check/clippy/test, and CSS prefix checks.

set -eo pipefail

BOLD='\033[1m'
GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$ROOT_DIR"

echo -e "${BOLD}${CYAN}Wildcat Studio — Local Verification${NC}\n"

START_TIME=$(date +%s)

# 1. Version Synchronization & Immutability Check
echo -e "${BOLD}[1/8] Verifying Version Synchronization & Lock Status...${NC}"
PKG_VER=$(node -p "require('./package.json').version")
TAURI_VER=$(node -p "require('./src-tauri/tauri.conf.json').version")
CARGO_VER=$(grep -E '^version\s*=' src-tauri/Cargo.toml | head -1 | tr -d ' "' | cut -d= -f2)

if [ "$PKG_VER" != "$TAURI_VER" ] || [ "$PKG_VER" != "$CARGO_VER" ]; then
  echo -e "${RED}[ERROR] Version Mismatch Detected!${NC}"
  echo "  package.json:              $PKG_VER"
  echo "  src-tauri/tauri.conf.json: $TAURI_VER"
  echo "  src-tauri/Cargo.toml:      $CARGO_VER"
  exit 1
fi
echo -e "${GREEN}[OK] All package versions synchronized at ${PKG_VER}${NC}"

node -e '
const fs = require("fs");
const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
const cargo = fs.readFileSync("src-tauri/Cargo.lock", "utf8");
const rustVers = new Map();
for (const m of cargo.matchAll(/name = "([^"]+)"\r?\nversion = "([^"]+)"/g)) {
  if (m[1] === "tauri" || m[1].startsWith("tauri-plugin-")) {
    rustVers.set(m[1], m[2]);
  }
}
const pairs = [
  ["@tauri-apps/api", "tauri"],
  ["@tauri-apps/plugin-dialog", "tauri-plugin-dialog"],
  ["@tauri-apps/plugin-fs", "tauri-plugin-fs"],
  ["@tauri-apps/plugin-opener", "tauri-plugin-opener"],
  ["@tauri-apps/plugin-updater", "tauri-plugin-updater"],
];
let failed = false;
for (const [npmPkg, crate] of pairs) {
  const npmVer = lock.packages["node_modules/" + npmPkg]?.version;
  const crateVer = rustVers.get(crate);
  const mm = (v) => (v ? v.split(".").slice(0, 2).join(".") : "missing");
  if (!npmVer || !crateVer || mm(npmVer) !== mm(crateVer)) {
    console.error(`ERROR: Tauri package version mismatch: ${crate} (${crateVer || "missing"}) vs ${npmPkg} (${npmVer || "missing"})`);
    failed = true;
  }
}
if (failed) process.exit(1);
'
echo -e "${GREEN}[OK] Tauri npm and Cargo lockfile minor versions aligned${NC}\n"

# 2. Frontend TypeScript Typecheck
echo -e "${BOLD}[2/8] Running TypeScript Strict Typecheck (tsc --noEmit)...${NC}"
npm run typecheck
echo -e "${GREEN}[OK] TypeScript compilation passed with 0 type errors${NC}\n"

# 3. Frontend Calculation Engine Unit Tests
echo -e "${BOLD}[3/8] Running Calculation Engine Unit Tests (vitest)...${NC}"
npm test
echo -e "${GREEN}[OK] Calculation engine tests passed${NC}\n"

# 4. Frontend Production Bundle Build
echo -e "${BOLD}[4/8] Verifying Frontend Production Build (vite build)...${NC}"
npm run build
echo -e "${GREEN}[OK] Frontend production build passed${NC}\n"

# 5-7. Rust Backend Checks
if ! command -v cargo >/dev/null 2>&1; then
  echo -e "${RED}[ERROR] Cargo toolchain not found on PATH; cannot run Rust QC checks.${NC}"
  exit 1
fi

echo -e "${BOLD}[5/8] Running Cargo Check (src-tauri)...${NC}"
cargo check --manifest-path src-tauri/Cargo.toml
echo -e "${GREEN}[OK] Cargo check passed with 0 errors${NC}\n"

echo -e "${BOLD}[6/8] Running Cargo Clippy with Strict Warnings (-D warnings)...${NC}"
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
echo -e "${GREEN}[OK] Cargo clippy passed with 0 warnings${NC}\n"

echo -e "${BOLD}[7/8] Running Rust Backend Unit Tests...${NC}"
cargo test --manifest-path src-tauri/Cargo.toml --verbose
echo -e "${GREEN}[OK] All Rust unit and integration tests passed${NC}\n"

# 8. CSS & TSX Vendor Prefix Hygiene Check
echo -e "${BOLD}[8/8] Checking CSS Vendor Prefix Protocol (-webkit-backdrop-filter / WebkitBackdropFilter)...${NC}"
MISSING_PREFIXES=0
while IFS= read -r file; do
  if awk '/^[[:space:]]*backdrop-filter:/ && prev !~ /-webkit-backdrop-filter:/ { found=1 } /^[[:space:]]*backdropFilter:/ && prev !~ /WebkitBackdropFilter:/ { found=1 } { prev=$0 } END { exit !found }' "$file"; then
    echo -e "${YELLOW}[WARN] Missing preceding Webkit backdrop-filter prefix in $file${NC}"
    MISSING_PREFIXES=$((MISSING_PREFIXES + 1))
  fi
done < <(find src -type f \( -name "*.css" -o -name "*.tsx" -o -name "*.ts" \))

if [ "$MISSING_PREFIXES" -eq 0 ]; then
  echo -e "${GREEN}[OK] All CSS vendor prefixes verified${NC}\n"
else
  echo -e "${RED}[ERROR] Detected $MISSING_PREFIXES file(s) with missing backdrop-filter vendor prefix ordering${NC}\n"
  exit 1
fi

END_TIME=$(date +%s)
DURATION=$((END_TIME - START_TIME))

echo -e "${BOLD}${GREEN}All checks passed (${DURATION}s).${NC}"
