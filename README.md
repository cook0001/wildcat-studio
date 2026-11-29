# Wildcat Studio

Desktop cartridge CAD, chamber reamer specification, and internal volumetrics suite built with Tauri 2, Rust, React 19, TypeScript, and Three.js.

This repository is the public home for source code and signed release builds, documented on the PatchCraft 2A & Ballistics Suite site at [2a.patchcraft.dev/#wildcat-studio](https://2a.patchcraft.dev/#wildcat-studio).

## Downloads and Signing

Installers for macOS (Universal: Apple Silicon and Intel), Windows (x64 and ARM64), and Linux (x64 and ARM64: AppImage, `.deb`, `.rpm`) are published on [GitHub Releases](https://github.com/cook0001/wildcat-studio/releases) alongside `SHA256SUMS.txt`.

- In-app updates check `latest.json` via `@tauri-apps/plugin-updater`, verify payloads against the bundled Minisign public key, and relaunch natively.
- macOS Universal builds use Hardened Runtime (`minimumSystemVersion: "10.15"`, bundle identifier `com.wildcatstudio.desktop`) and are Developer ID signed locally via `npm run build:macos:signed -- --target universal-apple-darwin` before uploading to GitHub Releases.
- Windows (x64 & ARM64) and Linux (x64 & ARM64) installers are built in GitHub Actions (`.github/workflows/release.yml`). Linux releases sign `.rpm` package headers with `rpmsign`, publish detached `.asc` signatures for Linux packages and `SHA256SUMS.txt`, and attach `wildcat-studio-signing-key.asc` when `GPG_PRIVATE_KEY` (or `LAUNCHPAD_GPG_KEY`) is configured. After uploading a locally signed macOS bundle, run the workflow with `finalize_only: true` to regenerate `SHA256SUMS.txt`, `SHA256SUMS.txt.asc`, and `latest.json`.

## Architecture

- `src/engine/`: Shared TypeScript geometry and ballistics library covering 1,000-slice composite Simpson volumetric integration, SAAMI/C.I.P. datum headspace and chamber clearance analysis, barrel setback solving, Miller gyroscopic stability and spin drift, beveled extractor grooves, belted case geometry, and parametric projectile profiles (spitzer, tangent, secant, hybrid, round-nose, flat-nose, heeled rimfire, hollow-point cavities, polymer tips, cannelures, and driving bands).
- `src/components/`: Interactive 2D SVG blueprint and cutaway canvas with direct dimension editing, 1:1 physical screen calibration, Three.js PBR 3D viewport with longitudinal cutaway and binary STL export, and print-ready shop drawing sheets.
- `src/data/`: 396 cartridge presets across 11 categories and factory projectile library.
- `src-tauri/`: Tauri 2 Rust host handling async Typst PDF generation, OS print/preview bridges, native file dialogs, desktop document associations, and Minisign-verified auto-updates.

Supported interchange formats include `.wildcat` / `.wcs`, Gordon's Reloading Tool `.grtload`, QuickLOAD `.vol` / `.bul` / `.qdf`, LoadBench `.loadbench` / `.ldb`, RangeStudio `.rsb`, AutoCAD `.dxf`, and binary `.stl`.

## Local Development and Verification

```bash
npm ci
npm run tauri dev
```

Run the full pre-flight check suite (version sync, TypeScript, Vitest, Vite build, `cargo check`, `cargo clippy -D warnings`, `cargo test`, and CSS vendor prefix checks):

```bash
npm run verify
```

To create local signed updater bundles, set `TAURI_SIGNING_PRIVATE_KEY` (generated via `npx tauri signer generate`) before running `npm run tauri build`.

To build and verify a Developer ID codesigned macOS bundle locally using your installed Keychain certificate (and optional notarization environment variables):

```bash
npm run build:macos:signed
```

## Security and Verification

See [SECURITY.md](SECURITY.md) for vulnerability disclosure instructions and SHA-256, Apple Developer ID, Minisign, and Linux GPG verification commands.

## Reloading and Tooling Safety Notice

All dimensions, water capacity calculations, forming notes, and predicted pressures or trajectories are mathematical approximations for drafting, chamber comparison, and reference. Always verify chamber headspace with physical GO, NO-GO, and FIELD gauges and consult published reloading manuals before chambering barrels or assembling live ammunition.

## Related Projects

- [PatchCraft 2A & Ballistics Suite](https://2a.patchcraft.dev/) — Documentation and release index for ArmoryVault, LoadBench, and Wildcat Studio.
- [ArmoryVault](https://2a.patchcraft.dev/#armoryvault) ([GitHub](https://github.com/cook0001/armoryvault-source)) — Local-first encrypted firearm, ammunition, and compliance vault.
- [LoadBench](https://2a.patchcraft.dev/#loadbench) ([GitHub](https://github.com/cook0001/loadbench-source)) — Desktop RK4 interior ballistics simulator and reloading workbench.

## License

Released under the [BSD 3-Clause License](LICENSE). Copyright (c) 2026 Daniel Cook (cook0001).
