# Privacy Policy for Study Yaar

**Effective Date:** December 23, 2026  
**Last Updated:** December 23, 2026  
**App Name:** Study Yaar  
**Package Name:** `com.studyyaar.app`  
**Version:** 3.57  

## 1. Overview
Study Yaar ("the App") is an offline-first study companion designed to help you focus, build habits, and track hydration. Your privacy is central to how the App is built: **Study Yaar does not collect, transmit, sell, or share any personal data.**

The Android app does not request the `INTERNET` permission, does not include advertisements, does not use third-party analytics or crash-reporting SDKs, and does not require an account or sign-in.

## 2. Data Storage
All data created inside Study Yaar is stored **locally on your device only**, including:
- Study timer sessions and focus settings
- Habit Journal entries, streaks, and reminders
- Water Reminder logs and targets
- Companion wardrobe outfits, collections, and customization preferences

Cloud backup (`allowBackup`) is disabled in the App manifest so your local data is not automatically uploaded to external servers by the operating system.

### Data Sharing Features (User-Initiated)
When you explicitly choose to share an Outfit Postcard or export a backup file, the App generates an image or file locally and opens your device's standard share sheet. You control where and with whom it is shared. Study Yaar does not upload anything on its own.

## 3. Permissions Used & Why
Study Yaar requests only the permissions required to deliver its on-device features:

- **Display over other apps (`SYSTEM_ALERT_WINDOW`):** Used to show the optional floating study companion and timer overlay while you study.
- **Foreground service (`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`):** Keeps the floating timer widget running reliably without being abruptly closed during study sessions.
- **Notifications (`POST_NOTIFICATIONS`):** Delivers local study, habit, and water reminders.
- **Alarms & boot (`SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`):** Ensures reminders fire on time and are restored automatically after your phone restarts.
- **Battery optimization exemption (`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`):** Optional, user-triggered setting that helps prevent aggressive battery savers from stopping timers or reminders in the background.
- **Usage access (`PACKAGE_USAGE_STATS`):** Optional permission used strictly on-device to detect distracting apps during focus sessions. Usage data is never stored remotely or transmitted.
- **Installed apps visibility (`QUERY_ALL_PACKAGES`):** Used strictly on-device to let you select which installed apps to monitor or guard during focus sessions. Your app list never leaves your device.

## 4. Children's Privacy
Study Yaar does not collect personal information from anyone, including children. All functionality runs locally on the device.

## 5. Data Control & Deletion
Because all data is stored locally on your device, you have full control over it:
- You can edit or delete entries directly inside the App.
- Clearing the App's storage or uninstalling Study Yaar permanently removes all locally stored App data from your device.

## 6. Changes to This Policy
If future versions of Study Yaar introduce new features or permissions that affect privacy, this document will be updated with a new "Last Updated" date before those changes are released.

## 7. Contact
If you have questions, feedback, or privacy inquiries regarding Study Yaar, please contact:

- **Developer:** Krishna Agarwal  
- **Support Email:** [YOUR_SUPPORT_EMAIL]