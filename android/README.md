# TeamWorkspace Android client

Native Android WebView client for **https://chat.shabddtechnology.in/**.
Application ID: `com.shabdd.teamworkspace`. Minimum Android: 8.0 (API 26).

The APK opens the live application, so the Django/ASGI backend, database, mail
and meeting services continue running on the VPS. Sign in using an existing
company admin or employee account. Super Admin is available at the same web
route used on the site; this app never creates privileged sessions.

## Included

- Same live website, roles, workspace permissions and responsive UI.
- Persisted first-party login cookies; no embedded username/password.
- Native Back navigation, Reload and Open in Browser controls.
- File selection with Android's document picker.
- Camera/microphone access requested at runtime for the trusted site only.
- Full-screen HTML video, HTTPS downloads and document saving for web-generated
  blob downloads up to 20 MB. Larger downloads can use Browser.
- Connection-error screen with Retry and Android system-bar/keyboard insets.

## Build a testing APK

Install Android Studio or SDK command-line tools, JDK 17+, Android platform 35
and build tools 35.0.0. Set `ANDROID_HOME` or create an untracked local.properties:

```properties
sdk.dir=/absolute/path/to/Android/sdk
```

On Windows, open the `android` folder in Android Studio, wait for Gradle Sync,
and install SDK components if prompted. Choose the bundled JDK in
Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK.

From Android Studio's PowerShell terminal in the android folder:

```powershell
.\gradlew.bat assembleDebug
```

On macOS/Linux:

```sh
./gradlew assembleDebug
```

Output: `app/build/outputs/apk/debug/app-debug.apk`.
The Gradle wrapper and distribution checksum are included in the repository.

The debug APK is installable for testing. For public distribution, configure
an owned release keystore and build a signed release. Keep the signing key
secure and reuse it for future versions; never commit it or its passwords.
Use Android Studio's **Generate Signed App Bundle / APK** for a store release,
and review the current target SDK and store requirements before submission.

## Validation and limitations

Initial validation: manifest/resource XML and wrapper generation passed. APK
compilation was blocked on the authoring machine because the JDK compiler was
unavailable. No installable APK has been produced or device-tested yet.

A successful assembleDebug verifies compilation and packaging, not mobile
hardware behavior. Before distribution, test login/logout, roles, workspace
switching, chats/WebSockets, attachments, task assignment, meetings/audio/video,
permission denial, back navigation, rotation, keyboard resizing, offline retry,
and company subscription restrictions on real Android devices.

This version requires internet access. Camera capture from a file chooser,
background call handling, native push while the app is closed, and Android
screen sharing are not implemented. Browser is available for web features the
installed Android System WebView does not support. Meeting behavior also
depends on server configuration and the installed WebView version. Browser
sessions are separate from app sessions, so browser fallback may require login.

Normal website updates appear after VPS deployment, without rebuilding this APK.
Change HOME and the trusted host in MainActivity.java if moving the service.

## Document handling (1.1.0)

Deploy the matching web frontend and install the updated APK. Shared-file and chat PDF previews use Android PdfRenderer in the app; no external viewer or public file URL is required. Downloads retain the original filename and supported MIME type; PDF magic bytes are checked to recover a PDF extension for generic blob downloads. The existing 20 MB native blob limit remains. Password-protected or corrupt PDFs may not render. Test with an actual Android device. A debug APK built with a different signing key cannot update an existing install; use the original signing key or uninstall the test app before installing the new build.

## Phone notifications (1.2.0)

Allow Android notification permission at first launch (or use Alerts in the native toolbar). Direct/group/channel notification preferences and message sound preferences still apply. Incoming calls have a separate high-priority notification channel with ringtone and vibration; tapping opens the app to answer or decline. The native notification bridge polls an event queue from the trusted web page without exposing a JavaScript interface. This is limited to a live WebView session. Android can pause or kill background apps, so background delivery is best-effort, and a force-stopped or closed process cannot receive notifications. Reliable closed-app notifications require a native push provider such as FCM and server-side device registration/delivery, not configured in this build. No message content or caller names are exposed in the notification. Deploy the matching web frontend and install the new APK; verify on real hardware.

## Voice notes (1.3.0)

Android uses the native foreground AAC/M4A recorder, with an explicit Start confirmation, Stop & preview and Cancel. Recording is limited to two minutes and 5 MB; temporary audio is removed after completion/cancellation. The matching frontend receives only the result for its own pending recording request and still requires the user to send it. The web recorder remains unchanged apart from clearer microphone errors. Android microphone permission, system microphone privacy toggle and available microphone hardware are required. Device testing remains necessary.

## Calendar printing (1.4.0)

Deploy the matching frontend and install the updated APK. The Calendar Print action opens Android's print dialog with a readable agenda for the current calendar view and filters, including meeting title, local start/end date and status. Select Save as PDF or an available printer. A dedicated local WebView renders the snapshot with script, file and network access disabled. No additional print permission or server data storage is needed. Older Android WebViews show an upgrade/browser fallback message. Desktop browser printing is unchanged. Actual Android print preview and printer availability must be tested on a device.

## Android Back navigation (1.5.0)

Deploy the matching frontend and install the updated APK. System Back is sent to the trusted workspace page. Open dialogs and active calls are protected, chat and meeting details return to their list, and workspace modules return to the previous visited module or Overview. At Overview (or if the old frontend does not handle Back), an exit confirmation offers Stay or moving the app to the background. Android handles the on-screen keyboard and native dialogs separately. No additional permissions or database migration are needed. Verify with gesture and three-button navigation on actual Android hardware.

## Inline voice recording (1.6.0)

Deploy the matching web frontend and install the updated APK. Tapping the microphone starts the native recorder with a user gesture, without the additional confirmation or recording popup. Android permission prompts still appear when required. The chat composer displays elapsed time, live microphone levels, discard and stop controls. Stop produces an audio preview; sending remains explicit. Back, navigation, backgrounding and cancel release the microphone. Older frontend/APK combinations retain the previous recorder behavior. Real-device testing is still required.

## Branded phone notifications (1.7.0)

Install the matching APK and deploy the latest frontend. Native notification channels cover incoming calls, chat messages, meeting invitations/reminders/updates, task updates, shared files and mentions. The status-bar small icon uses the TeamWorkspace four-square mark in monochrome; supported Android versions also show the colored launcher icon in expanded notices. Android controls system styling, sound, vibration and channel permissions. The settings page has a Test phone notification action. Alerts use generic text rather than exposing private message/file/task contents on the lock screen. The live WebView session must be running; background delivery is best-effort. Reliable closed-process delivery still requires a configured native push provider. No schema migration or new permission is required.

## Cleaner native toolbar (1.8.0)

The Alerts toolbar button is removed. Use workspace Settings → Phone call alerts → Manage phone notifications to open Android's app notification settings, or use Android Settings directly. The first-launch permission prompt, existing notification channels, branded icons and test notification action are unchanged. Install the updated APK and deploy the matching frontend.
