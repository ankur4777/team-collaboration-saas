# Backup and recovery

Super Admin → Backup & recovery now provides on-demand snapshots, checksum verification, isolated recovery tests, password-confirmed restores, daily/weekly schedules, retention, activity history, and optional encrypted S3-compatible copies. These controls use a private durable queue. They do not run Docker from an HTTP request or expose the Docker socket to the API.

## Enable the server agent once

Run from this deployment's repository directory after pulling main. Rebuild the API and backup image before starting the agent:

```sh
docker compose build api backup frontend
docker compose up -d api frontend
```

The updated Compose file adds the persistent `backup_control` volume. The API continues to mount `backup_data` read-only; only the offline backup service can change snapshots. Its upload volume is writable because recovery must restore uploads.

Edit the two `/srv/teamworkspace` paths in `deploy/teamworkspace-backup.service` to this repository's **absolute** server path. Install that reviewed unit:

```sh
sudo install -m 644 deploy/teamworkspace-backup.service /etc/systemd/system/teamworkspace-backup.service
sudo systemctl daemon-reload
sudo systemctl enable --now teamworkspace-backup
sudo systemctl status teamworkspace-backup --no-pager
```

If the deployment uses a custom Compose project name, persist the same `COMPOSE_PROJECT_NAME` in its private `.env` before enabling the agent. The service needs permission to manage this Docker Compose project. Keep the repository and unit writable only by trusted operators. It stops/starts **this project's `api` service only**; it does not run `docker compose down`, delete production volumes, or affect other projects. The standard deployment's only application writer is the API. If additional queue workers, integrations, external database writers, or upload writers are added, extend the agent's stop/start group before enabling snapshots.

Within about 15 seconds, the dashboard shows Agent online. Without this service, actions remain disabled and the page clearly reports the offline agent. An enabled schedule alone cannot run backups without the agent.

A foreground diagnostic poll is also available while the systemd agent is stopped:

```sh
python3 tools/backup_agent.py --project-dir "$PWD" --once
```

Only one agent can run per repository directory. Its filesystem lock prevents a second local agent.

## Create and verify a backup

Click **Create backup**, acknowledge the brief interruption, and confirm. The dashboard retains the queued request while the agent pauses the API, dumps the database, captures private uploads, records table counts and migration history, and verifies SHA-256 checksums. It restarts the API even if ordinary backup creation fails. The page reconnects automatically and shows results in Activity. Allocate enough free disk space for the dump, upload archive and temporary packaging.

Existing backup ZIP downloads still contain the database, private uploads, manifest and sensitive account records. Downloads are authenticated and reverified, but **downloaded ZIPs are not encrypted**; protect them separately. Legacy version-1 snapshots can still be listed, verified and downloaded. Dashboard restore requires a new version-2 snapshot with an inventory and successful recovery test.

Manual offline commands remain available:

```sh
docker compose stop api
docker compose --profile backup run --rm --no-deps backup python manage.py platform_backup create --writers-stopped
docker compose start api
```

Always restart the API after a failed manual create. The create command prints JSON containing `backup_id`.

```sh
docker compose --profile backup run --rm --no-deps backup python manage.py platform_backup verify BACKUP_ID
```

## Schedule and retention

Under **Schedule & retention**, choose daily/weekly, local time, an IANA timezone (for example `Asia/Kolkata` or `America/Edmonton`), and weekday for weekly schedules. Defaults are disabled, daily 02:00 Asia/Kolkata, 14-day retention and at least 3 recent completed snapshots.

Retention only runs after a new verified backup succeeds. Backups must be both older than the retention period **and** outside the protected recent minimum before deletion. Active restore/test targets are protected. Unverified completed local snapshots are retained for operator review. Remote retention likewise preserves the minimum verified copies and only touches exact backup filenames with successful verification receipts under the configured prefix. A failed remote copy prevents retention during that run. Remote retention is applied on successful creation; retrieval and restore do not prune.

The agent persists the next run and never loops on the same failed scheduled backup. Operations are serialized. Schedule changes take effect on the next agent poll. After a server restart, an overdue scheduled run is processed once. Monitor Activity and disk space; no email/SMS alert service is bundled.

## Recovery tests

Click **Test recovery**. The agent starts an isolated `mysql:8.4` recovery container with a freshly generated password, a separate database/user and an internal network with no published ports. It imports the selected snapshot, checks every table count and migration record, restores/uploads into a temporary directory, verifies upload bytes, and invalidates recovered sessions. It then removes only that test service and its temporary data. The live API stays available.

This container-based dashboard drill targets the standard MySQL deployment. For SQLite development, use an explicitly separate database path ending in `-recovery.sqlite3` and `BACKUP_DRILL_MODE=1` with the `platform_backup drill BACKUP_ID` management command. The command refuses ordinary live database settings. Do not change production `.env` to point at a drill database.

## Restore from the dashboard

1. Run a successful recovery test within the previous seven days.
2. Select Restore. Enter the **current Super Admin password**, type `RESTORE ` followed by the complete backup ID, and acknowledge the outage. Passwords are checked in the API and never stored in the queue or audit records. Five failed password attempts impose a one-hour cooldown.
3. The agent pauses the API and verifies the source again. Database engine and migration history must match the running application, and recovery verification requires at least one active Super Admin account. Use the corresponding application version in isolation for older/different schemas.
4. A fresh safety snapshot is created and verified first. If off-site storage is configured, its encrypted safety copy must succeed before changing live data.
5. The snapshot is imported and checked; uploads are staged and validated before database changes. Restored login sessions and pending password changes are revoked, and old password-reset links are invalidated. All users sign in again, using credentials from the restored snapshot.
6. If the restore fails, the agent attempts to restore the fresh safety snapshot. If both restoration and rollback fail, the API remains stopped for operator recovery. An interrupted/unknown restore also leaves the API stopped rather than serving a partially restored database.

A safety snapshot ID is recorded in a successful restore result or rollback error. Keep independently protected off-site copies and deployment secrets; the local Docker volume is not sufficient for host-loss recovery.

## Optional S3-compatible off-site storage

No destination is enabled by default. The dashboard shows **Not configured** until the operator chooses storage and supplies environment values. The implementation supports AWS S3 and HTTPS S3-compatible endpoints such as R2/Backblaze; credentials and encryption keys are server-only. A real destination connection must be tested after configuration.

Set in this deployment's private `.env`:

```dotenv
BACKUP_S3_BUCKET=your-private-bucket
BACKUP_S3_ENDPOINT=https://your-compatible-endpoint
BACKUP_S3_REGION=us-east-1
BACKUP_S3_PREFIX=teamworkspace/this-deployment
BACKUP_ENCRYPTION_KEY=your-base64-encoded-32-byte-key
AWS_ACCESS_KEY_ID=your-key
AWS_SECRET_ACCESS_KEY=your-secret
```

For AWS, leave `BACKUP_S3_ENDPOINT` empty to use the region's endpoint. Instance/task role credentials can replace access-key environment variables. Limit bucket permissions to `ListBucket` for the chosen prefix and object `GetObject`, `PutObject`, `DeleteObject` within it. Use a private bucket; the application does not create buckets or public ACLs.

Generate the encryption key once and keep a separately secured recovery copy:

```sh
python3 -c "import base64,secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
```

Recreate the API container after changing `.env` so dashboard configuration status updates. Backup service invocations automatically read the current `.env`. Keep the prefix unique to this deployment. Do not change keys while retaining backups encrypted with an older key without keeping a secure mapping and recovery copy of each key.

Snapshots are packaged and streamed through AES-256-GCM encryption before upload. The agent reads back the ciphertext and compares SHA-256 before publishing a verification receipt. The encryption key is not uploaded. Remote objects are named `PREFIX/BACKUP_ID.zip.aes` with a small `.verified.json` receipt. Wrong keys and tampered ciphertext fail authentication; partially decrypted files are removed.

Use **Retrieve an off-site backup** with its saved 32-character ID to download, decrypt, inspect the ZIP filenames, and verify both artifacts. The recovered snapshot appears in history; run Test recovery before Restore. After complete server loss, rebuild the matching deployment/configuration and fetch with the same original key:

```sh
docker compose --profile backup run --rm --no-deps backup python manage.py platform_backup fetch BACKUP_ID
```

Store backup IDs outside the server alongside the recovery key and deployment commit. Bucket versioning/object locking and independent long-term retention can be configured with the storage provider, outside this dashboard.

## Interrupted operations

Activity remains durable when the API is unavailable. A previously running operation is never silently replayed after an agent crash. Inspect its status and database/uploads first. Check service logs:

```sh
sudo journalctl -u teamworkspace-backup -n 100 --no-pager
```

Command stderr, including worker failure diagnostics, is saved privately in `.backup-agent-error.log` (mode 0600), outside dashboard responses. Restrict that file to server operators; it may contain deployment details.

After an operator has resolved the interruption, mark the exact job as acknowledged:

```sh
docker compose --profile backup run --rm --no-deps backup python manage.py platform_backup abandon JOB_ID --confirm JOB_ID
```

If an interrupted restore left the API stopped, verify/recover the database and uploads **before** starting it. Do not abandon and restart blindly. For an emergency manual restore, the command enforces the same tested-backup, schema, safety-snapshot and rollback checks:

```sh
docker compose --profile backup run --rm --no-deps backup python manage.py platform_backup restore BACKUP_ID --writers-stopped --confirm BACKUP_ID
```

Run only after all writers are confirmed stopped. Keep secrets/mail encryption keys and the matching deployment commit separately from data backups.

## Development verification

```sh
cd backend
python manage.py test workspace.tests.test_platform_backups workspace.tests.test_backup_workflows --settings=config.test_settings
cd ..
python -m unittest discover -s tools/tests -p test_backup_agent.py
python tools/tests/backup_roundtrip.py
npm --prefix frontend run test:mail -- src/PlatformBackups.test.tsx
npm --prefix frontend run build
```

The roundtrip script creates a full migrated Django SQLite database in a temporary directory, restores a separate drill database, then verifies safety rollback prerequisites, real company/user records, uploaded bytes and session/reset-token invalidation. It never uses a deployment database. The MySQL container drill still needs to be run on the Docker host before the first production restore; local tests cannot prove a different server/client version or storage-provider connection.
