> **Email inbox:** Core email workflows, local workspace mail and delegated Gmail/Outlook connections are implemented. See [Email setup](docs/EMAIL_SETUP.md) for configuration and [validation notes](docs/EMAIL_VALIDATION.md) for testing limits.

# TeamWorkspace — Multi-company collaboration SaaS

**Development milestone:** Starter implementation, Phase 0 + first part of Phases 1–2.

This is a runnable **React + TypeScript frontend** and **Python Django + Django REST Framework backend** with a **MySQL** data model, **Redis + Django Channels** real-time channel feed, and organization-scoped REST API. Laravel is **not** used.

## Implemented now

- Company/workspace registration creates an organization and owner account.
- Email + password login, CSRF-protected session authentication, logout and active workspace switching.
- Signed-in employees can change their password after entering the current password, preserving the current session while invalidating other old-password sessions.
- Account security now lists active browser sessions used since the session-tracking upgrade, shows approximate browser/device labels and last activity, and lets users sign out a selected device or every other session (including pre-upgrade sessions not displayed).
- New accounts receive a signed, expiring email-verification link; existing accounts are marked verified during migration 0007 to preserve access. Invitation redemption verifies its invited address.
- Request a password reset without revealing whether an account exists; use an expiring, single-use reset link to choose a new password.
- Company membership roles: **owner**, **admin**, and **member**.
- Employee invitations: hashed, expiring single-use links; email content goes to backend logs during local development.
- Organization member listing, role updates (owner only), and removal with cross-tenant restrictions; administrators can remove regular members.
- Workspace administrators may invite regular members; only the owner may invite or promote another administrator. Team owners must transfer team ownership before being removed from a workspace.
- Create teams and `General` channels. Team owners can add channels and existing company employees to a team.
- Post/read channel messages with membership checks; real-time WebSocket notification of new messages.
- Start one-to-one chats or private group chats with employees in the active workspace; receive messages live through membership-scoped WebSockets.
- Edit or delete your own private chat messages (deletions replace content with a tombstone); real-time updates reach authorized participants.
- Group owners can add/remove employees and transfer ownership before leaving; other members can leave voluntarily. Newly added participants only see messages sent after they joined the group.
- Private and group chat history can load older messages in 50-message pages with stable timestamp/UUID cursors; legacy API responses remain supported.
- Private/group chats show unread message counts and participant read receipts; read position advances only when the browser submits an explicitly viewed message.
- Live typing indicators use authenticated, rate-limited WebSocket signals; the workspace bell shows unread-chat notifications, refreshed periodically (approximately 20 seconds).
- Team channels now have independent per-member unread badges and explicit read cursors, scoped to current team and organization membership.
- The notification bell includes unread team channels alongside private/group chats; clicking a channel notice opens the appropriate team and channel.
- A per-user, per-company authenticated WebSocket now sends **refresh-only** signals for newly sent direct/group/channel messages. It refreshes the bell and channel unread sidebar immediately, with automatic reconnect and 20-second polling fallback. Notification events carry no message text or private data.
- **Search messages** sidebar page: keyword search in current-company direct/group chats and accessible team channels, with chat/channel filters, newest-first results and navigation to the conversation. Deleted private messages, inaccessible conversations and pre-join message history are excluded.
- A real Settings page lets employees choose direct-chat, group-chat and channel alert visibility separately for each organization. Muting a bell category does not erase unread counts or disable messaging.
- Removing a workspace member revokes their chat participation; if re-invited later, they start a new direct conversation rather than regaining previous private history.
- Responsive React screens for registration, login, workspace, team navigation, channels, messages, member management, and invitations.
- First automated Django API tests for registration/CSRF/logout, invitations, and cross-company isolation.

**Still planned:** Background Gmail/Outlook synchronization and push webhooks, rich HTML email editing, chat attachment enhancements, native video meetings, recurring calendar events, files, standalone tasks, MFA, payments, audit trails, distributed login throttling and advanced admin workflows. See the email setup guide for the implemented mail features.

## Requirements

- Docker Desktop with Docker Compose (recommended, including Windows 10 with WSL2)
- A working internet connection when Docker builds dependencies the first time
- Browser: Chrome/Edge/Firefox

## Start locally (Windows PowerShell)

```powershell
# Unzip this project and open the extracted folder.
cd team-collaboration-saas
Copy-Item .env.example .env
# Edit .env to replace sample development passwords and DJANGO_SECRET_KEY.
docker compose up --build -d
# Optionally observe backend startup and invitation emails:
docker compose logs -f api
```

Open **http://localhost:5173**. Select **Create workspace**, enter your name, email, organization name and password. Sign in as owner, create a team and invite another member.

The backend health check is **http://localhost:8000/api/health/**.

**Check tests and migrations:**

```powershell
docker compose exec api python manage.py test workspace --verbosity 2
docker compose exec api python manage.py makemigrations --check --dry-run
docker compose exec api python manage.py createsuperuser
```

Stop: `docker compose down`. This preserves the MySQL volume. **Be careful:** `docker compose down -v` deletes the development database volume.

## Fix local MySQL test database permissions (one time)

The normal application MySQL account is intentionally limited to the `teamworkspace` database. Django's test runner creates **another** database, `test_teamworkspace`, which needs its own permissions. If you see:

```
Access denied for user 'teamworkspace'@'%' to database 'test_teamworkspace'
```

grant permissions **only on the test database**. You do **not** need to reset Docker or delete the main database.

In the project directory, start a shell in the MySQL container:

```powershell
docker compose exec mysql sh
```

Inside the container's shell (not PowerShell), start MySQL as root using the container's existing root password:

```sh
MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot
```

At the `mysql>` prompt, run the following SQL. The backslash escapes the underscore so the grant matches the literal test schema rather than a wildcard pattern:

```sql
GRANT ALL PRIVILEGES ON `test\_teamworkspace`.* TO 'teamworkspace'@'%';
SHOW GRANTS FOR 'teamworkspace'@'%';
EXIT;
```

Back at the container shell, type `exit` to return to PowerShell. Then run:

```powershell
docker compose exec api python manage.py test workspace --verbosity 2
```

This grant only allows the existing application user to create and remove its isolated test schema; it does **not** grant global MySQL access. For a custom `MYSQL_USER` or `MYSQL_DATABASE`, adjust the account and test-schema names accordingly. This fix persists in the existing MySQL Docker volume.

## New chat migration and local verification

After pulling new chat or channel unread functionality, rebuild the backend to copy the migration into its image:

```powershell
git pull origin main
docker compose up --build -d api frontend
docker compose exec api python manage.py migrate
docker compose exec api python manage.py makemigrations --check --dry-run
```

Use the **Chats & Groups** sidebar item to start a direct chat or create a group with at least two other employees. Existing workspaces and messages are preserved. If the local test account has permission on `test_teamworkspace`, run `docker compose exec api python manage.py test workspace`.

## Channel unread upgrade notes

Migration `0006_channel_read_cursors` records each team member's join date and adds a per-user channel read cursor. Existing team memberships had no join timestamp: their date is initialized to the time the migration is applied, so old messages are not incorrectly marked unread on upgrade. Existing messages remain in the database.

Channel unread counts exclude a user's own messages and messages before joining a team. The browser marks a channel read only after it has loaded a displayed message. Channel notifications currently refresh about every 20 seconds; live delivery continues for an open channel over WebSockets. System alerts, desktop pushes and notification preferences are future enhancements.

## Email verification and password recovery

New registrations send a verification email. In local development, the configured console mail backend prints the complete message (including the one-time link) to:

```powershell
docker compose logs api --tail=100
```

If an account is unverified, sign in and use the **Resend verification** banner. Visit the email link, click **Verify email**, and return to the workspace. For forgotten passwords, use **Forgot password?** from sign in; the reset link opens a form to enter a replacement password. Reset emails expire in 1 hour; verification emails expire in 24 hours. Password resets invalidate existing authenticated sessions because Django binds sessions to the password hash.

**Upgrade:** Rebuild `api` and `frontend` and apply `workspace.0007_user_email_verified_at`. To prevent accidental lockout, accounts created before this migration are marked verified. New accounts start unverified. **Current policy:** unverified accounts can still access the workspace; a banner encourages verification, and mandatory verification for external mailbox connections remains a planned security gate.

Production requires real SMTP or an approved transactional email provider, HTTPS `FRONTEND_ORIGIN`, an external/shared authentication rate-limit cache, valid SPF/DKIM/DMARC, and proper monitoring of email failures. The local console mail backend is for development only. Secret keys and SMTP passwords belong in server secrets/`.env`, never in Git.

## Settings, notifications and account security

Use **Settings** in the left sidebar. Under **In-app notifications**, toggle direct messages, group chats and team channels, then save. Preferences are separate for each company membership and only affect the notification bell; unread message badges and messages remain available. Notification refresh currently runs approximately every 20 seconds.

Under **Account security**, check your verified email status and change your password by entering your current password and a new password. The current browser remains signed in; sessions authenticated with the old password are invalidated. Use **Forgot password** on the sign-in screen if you don't know your existing password.

The update includes migration `0008_notification_preferences`. Run `git pull origin main`, rebuild `api` and `frontend`, and apply `python manage.py migrate` using Docker Compose. Existing users, messages, workspaces and notification counts are preserved.

This is not a full notification-delivery service: desktop push, sound alerts, email digests, session management and MFA are still planned.

## Live notification feed (Phase 2)

The notification bell establishes `/ws/notifications/` after login. On a new private or team channel message, the backend pushes a small `refresh` event to members of the same organization/chat or team. The browser re-fetches existing protected APIs to calculate unread counts. Event payloads carry no message text, email address or sensitive metadata. Personal notification settings still determine which categories appear in the bell.

The socket authenticates with the existing Django session, validates the current company membership, checks session revocation, and revalidates on delivery. A socket becomes unauthorized if the active workspace changes in another tab. On temporary disconnect the client retries with exponential backoff while retaining the 20-second polling fallback.

This is an ephemeral **in-app update channel**, not persistent push notifications, device OS alerts or email delivery. Open messages and all notification history still use the existing database-backed APIs.

## Workspace message search (Phase 2)

Open **Search messages** in the sidebar. Enter a phrase of 2–100 characters and choose All messages, Department, Active chats & groups, or Deleted chats & groups. Department searches department-associated group conversations and department teams' channels. Deleted chat history search is available to workspace admins and opens the matching record in Deleted group history. Results are scoped to the current organization; active conversation results are limited to chats/channels the user can access, and deleted history results are limited to admin-visible retained records. The legacy API scopes `chats` and `channels` remain supported for existing clients.

Clicking an active conversation result opens that conversation; clicking a deleted-history result opens the matching retained record. Active conversation search excludes deleted messages and messages sent before the user's join time. Search is bounded to 50 results per request.

Search uses the current MySQL database and Django REST API; **no new migration** is required.

## Account-wide active sessions and device management

Migration `0009_account_sessions` adds per-user session metadata and a session-generation counter. The session-generation counter ensures that **Sign out other devices** invalidates even login sessions created before this release. It applies to all organizations for an account. Revoked sessions can no longer access API resources or receive new private/channel messages on their old WebSocket connections. Individual sign-outs delete the underlying database-backed Django session.

Open **Settings → Active sessions & devices** to see browser information, last activity, and **This device**. The device label is only a best-effort approximation from the User-Agent string; IP address comes from the request's direct connection and may be a reverse proxy's address. The device list shows sessions that have interacted with the application since this version was deployed, not an exhaustive historical list. `Sign out other devices` invalidates all older sessions, including untracked ones.

Django **database-backed sessions** are required for per-device sign-out in this implementation. Changing to a different session backend (cache-only or cookie-based sessions) requires updating the revocation implementation. No browser session keys are sent in API responses. Session passwords and private company data are not included in metadata.

Apply the migration by running `git pull origin main`, rebuilding the API and frontend, and running `docker compose exec api python manage.py migrate`. This migration preserves all users and company data. Password reset and password change also rotate session authorization so previous HTTP and WebSocket connections are rejected.

## Run without Docker (advanced)

Run MySQL 8.4 and Redis first; create a MySQL database and user. Create `.env`, change `MYSQL_HOST=127.0.0.1`, `REDIS_URL=redis://127.0.0.1:6379/0`.

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\Activate.ps1
# Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 8000
```

In a second terminal:

```bash
cd frontend
npm install
# When not inside Docker, point the Vite proxy at the local API.
# PowerShell: $env:API_PROXY_TARGET="http://127.0.0.1:8000"
# bash: export API_PROXY_TARGET=http://127.0.0.1:8000
npm run dev
```

For WebSocket support, the backend must use ASGI (Daphne is installed and exposes the ASGI application). Run `daphne -b 0.0.0.0 -p 8000 config.asgi:application` instead of the standard development server if websocket updates are unavailable.

## API routes (implemented)

| Method | Endpoint | Usage |
|---|---|---|
| GET | `/api/auth/csrf/` | Get browser CSRF token |
| POST | `/api/auth/register/` | Create account + organization |
| POST | `/api/auth/login/` | Session login |
| POST | `/api/auth/logout/` | Session logout |
| GET | `/api/auth/me/` | Logged-in user and memberships |
| POST | `/api/auth/password-change/` | Verify current password, update password and preserve current session |
| GET | `/api/auth/sessions/` | List current and other tracked account sessions (no session keys exposed) |
| DELETE | `/api/auth/sessions/{id}/` | Sign out a selected other device |
| POST | `/api/auth/sessions/sign-out-others/` | Invalidate all other account sessions, including pre-upgrade ones |
| GET/PATCH | `/api/notification-preferences/` | Active company's personal in-app alert preferences |
| POST | `/api/auth/verify-email/` | Confirm one-time signed verification token (24-hour expiry) |
| POST | `/api/auth/verify-email/resend/` | Signed-in user: resend verification email (rate-limited) |
| POST | `/api/auth/password-reset/request/` | Request reset link with non-enumerating response |
| POST | `/api/auth/password-reset/confirm/` | Set new password using expiring reset token |
| POST | `/api/organizations/{id}/activate/` | Select active company membership |
| GET | `/api/organizations/{id}/members/` | List active company's members |
| PATCH | `/api/organizations/{id}/members/{member_id}/` | Owner: promote/demote member (admin/member) |
| DELETE | `/api/organizations/{id}/members/{member_id}/` | Owner/admin: revoke workspace access (role limited) |
| POST | `/api/organizations/{id}/invitations/` | Invite company employee (admin/owner) |
| GET | `/api/invitations/{token}/` | Preview an invitation |
| POST | `/api/invitations/{token}/accept/` | Join company; existing accounts must log in |
| GET | `/api/search/messages/?q=term&scope=all` | Search accessible chat/channel messages (`scope`: all, chats, channels; latest 50 matches) |
| GET/POST | `/api/chats/` | List participating chats / create direct or group chat |
| GET/POST | `/api/chats/{id}/messages/` | Read latest 50 / send private message |
| PATCH/DELETE | `/api/chats/{id}/messages/{message_id}/` | Author edits or soft-deletes own message |
| POST | `/api/chats/{id}/read/` | Mark an explicitly displayed message as read; broadcasts receipt |
| POST | `/api/chats/{id}/participants/` | Group creator adds a workspace member |
| DELETE | `/api/chats/{id}/participants/{user_id}/` | Group creator removes a group member |
| WS | `/ws/chats/{id}/` | Receive chat messages (members only) |
| GET/POST | `/api/teams/` | List joined teams / create a team |
| GET/POST | `/api/teams/{id}/channels/` | List channels / create channel (owner) |
| GET/POST | `/api/teams/{id}/members/` | List / add existing company teammate (owner) |
| GET/POST | `/api/channels/{id}/messages/` | Read latest 50 / send message |
| GET | `/api/channel-notifications/` | List accessible team channels with unread counts |
| POST | `/api/channels/{id}/read/` | Advance cursor to a displayed channel message |
| WS | `/ws/channels/{id}/` | Receive new messages (member-only) |

JSON writes use `X-CSRFToken` with a first-party session cookie and the same-origin Vite proxy. Passwords are never returned by an API. Invitations save a SHA-256 hash, not the plaintext invite token. Team and channel membership are checked on each protected request and before every WebSocket delivery.

## Architecture

```text
Web browser (React SPA)
  ├─ /api/*  -> Vite proxy -> Django REST / sessions / CSRF
  └─ /ws/*   -> Vite proxy -> Django Channels WebSocket
                             ├─ MySQL (users, organizations, teams, channels, private chats, messages)
                             ├─ Redis (WebSocket event fanout)
                             └─ console email (dev only)
```

MySQL uses a **shared database, tenant-scoped foreign-key records**. Users can belong to multiple organizations. For MVP only the team-joined channel history is visible.

## Security and release checklist

This is a **development starter, not a production-ready secure messaging or email product**. Before exposing it to the public:

- Set strong `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=false`, HTTPS reverse proxy, strict allowed hosts/origins, and secure cookie/HSTS settings.
- Replace console email with a verified SMTP/transactional sender; add verified-email enrollment, password reset, MFA and session/device management.
- Configure distributed Redis login/signup throttling, IP reputation, abuse controls, structured audit logging and alerts.
- Add organization membership lifecycle (revoke/leave/role changes, owner transfer) and close revoked WebSocket sessions.
- Create private-file scanning, backups and automated restore tests, observability and CI integration tests.
- Perform penetration testing and rigorous cross-tenant test coverage before introducing other company customers.
- Connect Gmail and Outlook only with narrow **delegated OAuth** scopes, encrypted token storage and provider review/verification.
- Use a real production frontend build served behind HTTPS/Nginx rather than the Vite development server.

## Next milestones

See [docs/ROADMAP.md](docs/ROADMAP.md) for the phase-by-phase implementation plan and the first development backlog.

## GitHub

A dedicated repository was not specified for this project, so this archive does **not** modify any existing repositories. To push into a newly created private GitHub repository:

```bash
git init
git add .
git commit -m "Initial TeamWorkspace Django React multi-tenant starter"
git branch -M main
git remote add origin https://github.com/<your-account>/<new-private-repository>.git
git push -u origin main
```

Do not push the `.env` file or reuse the unrelated LMS repository.

## Real mailbox setup helper

To configure Gmail or Outlook locally after creating your OAuth application, run `./tools/setup-mail.ps1 -Provider gmail` or `-Provider outlook` in VS Code PowerShell. The helper preserves existing settings, generates the mail encryption key when needed, securely prompts for provider credentials and checks the restarted API configuration. See [Real mail quickstart](docs/REAL_MAIL_QUICKSTART.md). Provider registration and user consent are required before live delivery can be tested.




## Meetings and Calendar

Meetings now supports workspace-private scheduling, channel/team invitations, RSVP,
rescheduling/cancellation, in-app reminders, notes and assigned action items.
Calendar uses the same meeting records with day, week and month views.
See [Meetings quickstart](docs/MEETINGS_QUICKSTART.md) for local setup and testing.

Meetings includes native in-app voice/video calls for invited participants without a fixed application admission cap,
with microphone/camera controls and organizer end-for-everyone. Production calling
requires HTTPS and a configured TURN relay; see the Meetings quickstart.

Native calls currently use browser-to-browser mesh media. Actual participant capacity
depends on devices and network bandwidth; large-group scaling requires an SFU media server.

## Teams, chats and message search verification

See [release verification checklist](docs/COLLABORATION_VALIDATION.md) for automated and two-browser acceptance checks, private-channel permissions, and current limitations.
