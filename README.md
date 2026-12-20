<div align="center">

<img src="assets/logo.png" alt="Study Yaar SY Logo" width="88" />

<h1>Study Yaar</h1>

<p><strong>Make space for better focus — Offline-first study companion for Web, Android &amp; Chrome.</strong></p>

<p>
  <img src="https://img.shields.io/badge/Version-3.0.3-E0006B?style=flat-square" alt="Version 3.0.3" />
  <a href="https://studyyaar.vercel.app/"><img src="https://img.shields.io/badge/Live-studyyaar.vercel.app-000000?style=flat-square&logo=vercel&logoColor=white" alt="Live on Vercel" /></a>
  <img src="https://img.shields.io/badge/Android-8.0%2B-3DDC84?style=flat-square&logo=android&logoColor=white" alt="Android 8.0+" />
  <img src="https://img.shields.io/badge/Focus%20Guard-v3.2.0%20MV3-0066FF?style=flat-square&logo=googlechrome&logoColor=white" alt="Focus Guard v3.2.0" />
  <img src="https://img.shields.io/badge/Privacy-100%25%20Offline-F59E0B?style=flat-square" alt="100% Offline" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-A371F7?style=flat-square" alt="MIT License" /></a>
</p>

<p>
  <a href="#features">Features</a> &nbsp;·&nbsp;
  <a href="#ecosystem">Ecosystem</a> &nbsp;·&nbsp;
  <a href="#download--setup">Download &amp; Setup</a> &nbsp;·&nbsp;
  <a href="#repository-structure">Structure</a> &nbsp;·&nbsp;
  <a href="#contributing">Contributing</a> &nbsp;·&nbsp;
  <a href="#license">License</a>
</p>

<p>
  <a href="https://studyyaar.vercel.app/"><img src="assets/btn-webapp.svg" alt="Launch Study Yaar Web App" height="54" /></a>
  &nbsp;
  <a href="https://github.com/creativestack-design/study-yaar/releases/latest"><img src="assets/btn-android.svg" alt="Download Study Yaar Android APK" height="54" /></a>
  &nbsp;
  <a href="releases/study-yaar-focus-guard-v3.2.0.zip"><img src="assets/btn-extension.svg" alt="Download Focus Guard Extension" height="54" /></a>
</p>

</div>

> [!IMPORTANT]
> **Built for uninterrupted focus:** Study Yaar runs 100% locally with zero accounts, zero ads, and zero telemetry. Scheduled study slots trigger exact-alarm floating mini-timers across desktop tabs and Android apps—even when the main app is completely closed.

<div align="center">
  <img src="assets/hero-banner.jpg" alt="Study Yaar — Desktop Experience, Mobile App & Mini-Player States" width="100%" />
</div>

<p align="center"><img src="assets/divider.svg" width="100%" alt="" /></p>

<h2 align="center" id="features">Features</h2>

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Focus &amp; Mindful Sessions</h3>
      <ul>
        <li><strong>Flexible Focus Timers</strong> — Run structured Pomodoro or custom study blocks with smooth live countdown progress.</li>
        <li><strong>In-Flow Quick Adjustments</strong> — Extend or trim active sessions on the fly using <code>−5m</code> and <code>+5m</code> pills without breaking flow.</li>
        <li><strong>1-Minute Box Breathing</strong> — Reset between sessions via the Break bar, Menu, or <code>B</code> keyboard shortcut.</li>
        <li><strong>Exact-Alarm Time Slots</strong> — Schedule daily study blocks with drift-compensated countdowns and automatic catch-up.</li>
      </ul>
      <h3>Always-On Mini-Timers</h3>
      <ul>
        <li><strong>Desktop Cross-Tab Overlays</strong> — Focus Guard (<code>v3.2.0</code> MV3) uses standalone <code>chrome.alarms</code> to spawn floating mini-timers across open tabs even if the web app is closed.</li>
        <li><strong>Android Floating Widget</strong> — Native Android (<code>v3.0.3</code>) uses exact <code>AlarmManager</code> scheduling and a persistent overlay service over any app.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>Wardrobe Studio &amp; Companions</h3>
      <ul>
        <li><strong>Dual Companions (Sakhi &amp; Sakha)</strong> — Switch between female and male study partners with reactive UI theming and expressive states (<code>Idle</code>, <code>Happy</code>, <code>Study</code>, <code>Wave</code>, <code>Sleepy</code>).</li>
        <li><strong>5 Natural Skin Tones</strong> — Choose from <em>Porcelain</em>, <em>Warm Ivory</em>, <em>Golden Wheat</em>, <em>Warm Caramel</em>, and <em>Rich Espresso</em> with adaptive contour and blush shading.</li>
        <li><strong>Collision-Aware Layering Physics</strong> — Forehead markings sit beneath front bangs with ornament clearance, neckwear respects chin/beard layers, headwear resolves ear conflicts, and the open-front wireless neckband features collarbone pods and sway cables.</li>
        <li><strong>Searchable Saved Collections</strong> — Save, filter, and switch complete looks instantly.</li>
      </ul>
      <h3>Engineering &amp; Privacy</h3>
      <ul>
        <li><strong>96-Entry LRU SVG Cache</strong> — Sub-millisecond character re-renders with dirty-checked clock updates and CSS layout containment.</li>
        <li><strong>Tuned Android WebView</strong> — Pre-rasterized rendering and overscroll tuning for smooth performance on low-spec hardware.</li>
        <li><strong>Zero Cloud Tracking</strong> — Every schedule, timer, and wardrobe look stays strictly on your device.</li>
      </ul>
    </td>
  </tr>
</table>

<p align="center"><img src="assets/divider.svg" width="100%" alt="" /></p>

<h2 align="center" id="ecosystem">Ecosystem</h2>

| Platform | Version | Runtime & Architecture | Access |
| :--- | :---: | :--- | :--- |
| **Web App** | `v3.0.3` | Single-file HTML5 (`index.html`), zero external build step | [studyyaar.vercel.app](https://studyyaar.vercel.app/) |
| **Android App** | `v3.0.3` | Native Java wrapper, `AlarmManager` exact alarms, floating overlay (`API 26–34`) | [StudyYaar-v3.0.3.apk](releases/StudyYaar-v3.0.3.apk) |
| **Focus Guard** | `v3.2.0` | Chrome Manifest V3 extension, standalone `chrome.alarms`, cross-tab overlay | [study-yaar-focus-guard-v3.2.0.zip](releases/study-yaar-focus-guard-v3.2.0.zip) |

<p align="center"><img src="assets/divider.svg" width="100%" alt="" /></p>

<h2 align="center" id="download--setup">Download &amp; Setup</h2>

<div align="center">
  <p>
    <a href="https://studyyaar.vercel.app/"><img src="assets/btn-webapp.svg" alt="Launch Study Yaar Web App" height="50" /></a>
    &nbsp;
    <a href="releases/StudyYaar-v3.0.3.apk"><img src="assets/btn-android.svg" alt="Download Study Yaar Android APK" height="50" /></a>
    &nbsp;
    <a href="releases/study-yaar-focus-guard-v3.2.0.zip"><img src="assets/btn-extension.svg" alt="Download Focus Guard Extension" height="50" /></a>
  </p>
</div>

<details>
  <summary><strong>Android App Installation (v3.0.3 APK)</strong></summary>
  <br />
  <ol>
    <li>Download <a href="releases/StudyYaar-v3.0.3.apk"><code>StudyYaar-v3.0.3.apk</code></a> (or grab it from <a href="https://github.com/creativestack-design/study-yaar/releases">GitHub Releases</a>).</li>
    <li>Open the APK on Android 8.0+ and allow installation from your browser/file manager if prompted.</li>
    <li>Grant <strong>Display over other apps</strong> and <strong>Alarms &amp; reminders</strong> inside Android Settings so scheduled mini-timers spawn accurately even when the app is closed.</li>
  </ol>
</details>

<details>
  <summary><strong>Focus Guard Chrome Extension Setup (v3.2.0 MV3)</strong></summary>
  <br />
  <ol>
    <li>Download and unzip <a href="releases/study-yaar-focus-guard-v3.2.0.zip"><code>study-yaar-focus-guard-v3.2.0.zip</code></a> (or use the unpacked <code>extension/</code> folder directly).</li>
    <li>Open <code>chrome://extensions</code> in Chrome, Brave, or Edge and enable <strong>Developer mode</strong>.</li>
    <li>Click <strong>Load unpacked</strong> and select the extracted extension folder.</li>
    <li>Open <a href="https://studyyaar.vercel.app/">studyyaar.vercel.app</a> once so your scheduled slots sync to the extension's background alarms.</li>
  </ol>
</details>

<details>
  <summary><strong>Run Locally or Deploy Your Own Copy</strong></summary>
  <br />
  <ul>
    <li><strong>Instant Offline Use:</strong> Double-click <code>index.html</code> to open Study Yaar directly in any modern browser—no <code>npm install</code> or server required.</li>
    <li><strong>Deploy to Vercel:</strong> Fork this repository and import it at <a href="https://vercel.com/new">vercel.com/new</a>—<code>vercel.json</code> configures clean URLs and security headers automatically.</li>
  </ul>
</details>

<p align="center"><img src="assets/divider.svg" width="100%" alt="" /></p>

<h2 align="center" id="repository-structure">Repository Structure</h2>

```text
study-yaar/
├── index.html                               # Standalone Study Yaar v3.0.3 Web App
├── vercel.json                              # Vercel clean URLs & security headers
├── assets/                                  # SY logo, custom 1280×640 banner, divider & SVG buttons
├── releases/
│   ├── StudyYaar-v3.0.3.apk                 # Signed Android APK (versionCode 35)
│   └── study-yaar-focus-guard-v3.2.0.zip    # Focus Guard Chrome MV3 extension package
├── android/                                 # Native Android Java source, manifest & resources
├── extension/                               # Unpacked Focus Guard v3.2.0 MV3 source
└── .github/ISSUE_TEMPLATE/                  # Bug report & feature request templates
```

<p align="center"><img src="assets/divider.svg" width="100%" alt="" /></p>

<h2 align="center" id="contributing">Contributing</h2>

<div align="center">
  <p>
    Bug reports, physics refinements, and new wardrobe or focus ideas are always welcome!<br />
    Please read our <a href="CONTRIBUTING.md">Contributing Guide</a>, <a href="CODE_OF_CONDUCT.md">Code of Conduct</a>, and <a href="SECURITY.md">Security Policy</a> before opening a pull request.
  </p>
  <p>
    <a href="https://github.com/creativestack-design/study-yaar/issues/new?template=bug_report.md">Report a Bug</a> &nbsp;·&nbsp;
    <a href="https://github.com/creativestack-design/study-yaar/issues/new?template=feature_request.md">Request a Feature</a> &nbsp;·&nbsp;
    <a href="CHANGELOG.md">Changelog</a>
  </p>
</div>

<br />

<h2 align="center">Privacy &amp; Offline Commitment</h2>

- **Zero Telemetry:** Study Yaar does not collect analytics, crash reports, usage metrics, or personal identifiers.
- **No Accounts Required:** All schedules, saved Collections, and companion settings stay strictly in local browser or Android device storage.
- **Transparent Permissions:** Android overlay and exact-alarm permissions—and Chrome extension `alarms` permissions—exist solely to spawn your own scheduled focus timers on time.

<p align="center"><img src="assets/divider.svg" width="100%" alt="" /></p>

<h2 align="center" id="license">License</h2>

<div align="center">
  <p>
    Copyright &copy; 2026 <a href="https://github.com/creativestack-design">@creativestack-design</a>.<br />
    Licensed under the <a href="LICENSE">MIT License</a>.
  </p>
</div>
