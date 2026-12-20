# Security Policy

## Privacy & Offline Architecture

**Study Yaar** is designed to run entirely on your device:

- All study schedules, timer states, and Wardrobe Studio preferences are stored locally in browser `localStorage` or Android `SharedPreferences`.
- No personal data, analytics, or telemetry is transmitted to external servers.
- The Focus Guard browser extension (`v3.2.0`) operates locally using Manifest V3 `chrome.alarms` and content scripts strictly for scheduled focus overlays.

## Supported Versions

| Component | Supported Version |
| :--- | :--- |
| Web App (`index.html`) | `v3.0.3` |
| Android APK | `v3.0.3` (Android 8.0+ / API 26–34) |
| Focus Guard Extension | `v3.2.0` (Manifest V3) |

## Reporting a Vulnerability

If you discover a security or privacy issue, please submit a private report via [GitHub Security Advisories](https://github.com/creativestack-design/study-yaar/security/advisories/new) or contact [@creativestack-design](https://github.com/creativestack-design) before disclosing it publicly. Include steps to reproduce and the affected platform.
