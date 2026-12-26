# TeamWorkspace Desktop for Windows

The desktop app keeps the signed-in workspace running in the Windows system tray.
Incoming calls ring while the app is running, even if all browser windows are
closed. Closing the desktop window with X hides it to the tray. Use the tray menu's
Quit command to stop the app and its ringing.

## Download the installer

In GitHub Actions, open **Windows desktop installer**, select **Run workflow**,
and download the **TeamWorkspace-Windows-Installer** artifact after a successful
run. A build also runs when desktop files are merged into main. Extract the ZIP
and open the installer. Artifacts are retained for seven days.

## Build the installer

Deploy the updated TeamWorkspace frontend first. The desktop app opens that
website and requires its desktop integration. On a Windows x64 computer install
Node.js 22.12 or newer, then run from the repository root in PowerShell:

```powershell
cd desktop
npm ci
npm test
npm run dist:win
```

The installer is created under `desktop\dist`. The build is unsigned unless you
configure Windows code signing, so Windows may display a SmartScreen warning.
Use a trusted code-signing certificate for organization-wide distribution.

## Connect and receive calls

1. Install and open TeamWorkspace Desktop.
2. Enter the workspace HTTPS address and sign in. The desktop app has its own
   session, separate from browser sessions.
3. Close the window with X to keep the app in the tray. Check that the tray icon
   remains visible. Turn up the app's volume in Windows Volume Mixer.
4. Optionally right-click the tray icon and enable **Start at Windows sign-in**.
5. Call the signed-in account from another account. The desktop app rings until
   the call is answered, declined or expires. Click the tray icon or notification
   to return to the call.

The computer must be awake, connected to the server, and signed in. If the
session expires, open the app and sign in again. Quitting the desktop app,
signing out, sleep, or a network outage prevents ringing. Windows notification
settings control the pop-up, while app volume controls the ringtone.

## Workspace notifications

Enable **Desktop notifications** in workspace Settings and save the preference.
The current installer supports native Windows notifications for new chat,
meeting, task and shared-file alerts while minimized or hidden in the tray.
Browser users must also grant site notification permission; general browser
alerts require a running workspace page and are not guaranteed if the browser
suspends or closes the page. The existing call push feature is separate.
Windows Do Not Disturb, notification permissions and sleep can still suppress
system banners. Install the latest Windows build to use the new native bridge.

## Development

```powershell
cd desktop
npm ci
npm start
```

Local development accepts `http://localhost:5173`. The backend and frontend must
be running. Production addresses must use HTTPS. The tray startup option is
available in packaged builds.
