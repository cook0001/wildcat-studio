## Summary
<!-- Briefly describe what changed and why. -->

## Type of Change
- [ ] Bug fix
- [ ] Cartridge / CAD feature or preset correction
- [ ] Geometry / volumetric calculation change
- [ ] UI / rendering update
- [ ] Build, CI, or dependency update

## Verification Checklist
- [ ] Ran `npm run verify` (version sync, `tsc --noEmit`, Vitest, Vite build, `cargo check`, `cargo clippy -- -D warnings`, `cargo test`, CSS vendor prefix checks) with zero errors.
- [ ] Updated `docs/data/cartridges.json` if any built-in cartridge preset changed.
- [ ] Verified changes keep the application fully offline with no added telemetry or external network requirements.
- [ ] Updated `CHANGELOG.md` when applicable.
