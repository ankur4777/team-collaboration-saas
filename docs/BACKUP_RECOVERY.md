# Backup and recovery (operator runbook)

The Super Admin Backup & Recovery page lists backup manifests and lets an authenticated Super Admin download a completed snapshot as a ZIP. A download is allowed only after the database dump and private-upload archive pass SHA-256 verification. The ZIP contains all tenant data, including authentication-related database records; it is not encrypted. Restrict dashboard, server and Docker access, use HTTPS, and store downloaded archives in an access-controlled encrypted location. The dashboard does not create snapshots because this deployment's consistent backup procedure requires stopping application writers.

## Docker backup creation

From the repository folder, after rebuilding the images, ensure there is sufficient disk space and schedule downtime. Stop all application writers, including any separate workers or integrations. The standard Compose stack has the API as its writer. Keep MySQL running.

```sh
docker compose stop api
docker compose --profile backup run --rm backup python manage.py platform_backup create --writers-stopped
docker compose start api
```

Always restart the API after the command, even if backup creation fails. The command prints the backup ID. The backup service stores files in the persistent backup_data volume; the API mounts this volume read-only. Each completed snapshot includes a database dump and a gzip tar of private uploads plus manifest.json with SHA-256 checksums. Failed attempts that can write a manifest appear in history; interruptions, disk exhaustion or permissions failures may leave an incomplete directory with no manifest. Inspect server logs and storage if no record appears. The MySQL dump uses the image's default MySQL-compatible client and application database credentials; validate compatibility with your deployed MySQL version before relying on it.

## Verification

```sh
docker compose --profile backup run --rm --no-deps backup python manage.py platform_backup verify BACKUP_ID
```

Replace BACKUP_ID with the printed 32-character ID. This verifies file size and SHA-256 for both artifacts, and records the verification time. It does not prove restorability. Store an encrypted off-site copy with restricted access and retention; local Docker volumes are vulnerable to host loss and `docker compose down -v`. Preserve the corresponding deployment configuration, secret keys and any mail encryption keys separately in a secure vault, and record the exact application commit.

## Recovery drill (isolated environment only)

1. Verify the selected backup, record the app commit, and provision an isolated stack with a separate database and upload volume. Disable outbound mail, external integrations and public ingress. Never point the drill at production credentials.
2. Using a compatible database client and a freshly initialized empty database, import database.sql (for MySQL), or place the SQLite snapshot at the isolated application's configured SQLite database path. Confirm the destination explicitly. Use the backup's matching application version and necessary protected configuration.
3. Inspect the upload archive before extraction, rejecting unexpected paths, links or special files. Extract into the isolated upload volume so private_uploads contains the original relative file names, with the correct runtime ownership. Do not overwrite a live volume.
4. Clear restored Django sessions and account-session records in the isolated database before enabling any access. Verify schema compatibility, company and membership counts, billing, chat and file integrity. Test representative accounts and attachments; document results.
5. Only after a successful drill, an approved outage, an independent fresh backup of the current system and a rollback plan should an authorized operator design a production restore. Production recovery is deployment-specific and intentionally not exposed as an automatic command.

This initial module does not schedule backups, encrypt archives, ship off-site copies or perform automatic restores. Schedule/retention and recovery drills must be arranged with the infrastructure operator. SQLite backup creation is supported by the management command when the actual SQLite file is accessible; the standard Compose backup service targets the MySQL setup.
