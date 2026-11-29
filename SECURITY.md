# Security Policy

## Supported Versions

Security updates and critical bug fixes are provided for the current release line:

| Version | Supported | Notes |
| :--- | :--- | :--- |
| 1.2.x | Yes | Current release line |
| < 1.2.0 | No | Superseded releases |

## Reporting a Vulnerability

Do not open a public issue or pull request for security vulnerabilities. Report issues privately through GitHub Private Vulnerability Reporting under the repository **Security** tab (**Report a vulnerability**).

Include:

- Vulnerability type (e.g., command execution, path traversal during export, parsing error, integrity bypass)
- Affected platform(s) (macOS, Windows, Linux)
- Minimal reproduction steps
- Expected vs. actual behavior

Initial acknowledgment is targeted within 48 hours and triage within 5 business days.

## Security Architecture

Wildcat Studio runs offline with no analytics or cloud accounts. Network access is restricted to opt-in update checks against GitHub Releases (`latest.json`), with installer payloads verified against the bundled Minisign public key (`BF8689070953E02C`).

Release binaries are compiled in GitHub Actions with `opt-level = 3`, `lto = true`, and symbol stripping. macOS release builds enable Hardened Runtime and support Apple Developer ID code signing and notarization. Linux releases publish GPG-signed `.rpm` headers, detached `.asc` signatures for Linux installers and `SHA256SUMS.txt`, and the armored signing key (`wildcat-studio-signing-key.asc`).

## Cryptographic Verification

Download `SHA256SUMS.txt` (and on Linux, `SHA256SUMS.txt.asc` and `wildcat-studio-signing-key.asc`) from the [GitHub Releases](https://github.com/cook0001/wildcat-studio/releases) page.

### macOS

```bash
shasum -a 256 -c SHA256SUMS.txt
codesign --verify --deep --strict "/Applications/Wildcat Studio.app"
spctl --assess --type execute --verbose "/Applications/Wildcat Studio.app"
```

### Linux (GPG + SHA-256 + RPM)

```bash
# Import the release signing key
gpg --import wildcat-studio-signing-key.asc

# Verify the signed checksum manifest and package digest
gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
sha256sum -c --ignore-missing SHA256SUMS.txt

# Verify a detached package signature (.AppImage, .deb, or .rpm)
gpg --verify Wildcat.Studio_1.2.0_amd64.AppImage.asc

# Verify a signed RPM package header
rpm --import wildcat-studio-signing-key.asc
rpm --checksig Wildcat.Studio-1.2.0-1.x86_64.rpm
```

### Windows (PowerShell)

```powershell
Get-FileHash -Algorithm SHA256 .\Wildcat.Studio_1.2.0_x64-setup.exe
certutil -hashfile .\Wildcat.Studio_1.2.0_x64-setup.exe SHA256
```

Released under the [MIT License](LICENSE). Copyright (c) 2026 Daniel Cook / Wildcat Studio.
