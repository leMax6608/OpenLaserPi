# Backup, update and disaster recovery

Use a local administrator session. Resolve alarms and interrupted work, isolate physical equipment and disconnect the laser before maintenance. The running service accepts a disconnected laser profile or an idle simulator. Check available disk space. Keep a second, offline copy of every important archive. Never attach backups, credentials, recovery keys or camera files to issues.

## Protect your data

In **System → Create backup**, wait for completion. Use **Verify & review** to check the tag, database, migrations, contents and hashes. Download the .olpb archive to a trusted location. Compare its SHA-256 using `sha256sum FILE.olpb` on Linux, `shasum -a 256 FILE.olpb` on macOS, or `Get-FileHash FILE.olpb` in PowerShell.

The first backup creates a random recovery key. Copy **private/recovery.key** from the data directory separately over a verified secure channel into encrypted offline storage. On a native installation it is /var/lib/openlaserpi/private/recovery.key, owned by openlaserpi with mode 0600. A local administrator can copy it straight to a mounted encrypted drive with `sudo install -m 0600 /var/lib/openlaserpi/private/recovery.key /media/SECURE/recovery.key`. Replace the mount path, verify the copy and unmount the drive. The key is never sent through the web interface. Losing the key loses access to the archives. An attacker with both can read and replace their contents.

Each archive contains the committed database including password hashes, profile and project revisions, processing settings, job records, referenced file contents and camera stills. Session and API credentials are removed. Machine-specific environment settings, the MQTT password file, SSH keys, recovery key and archives themselves are excluded. Keep host settings separately if needed. Never transfer `/etc/openlaserpi/commission.json` or a keyboard permission to another installation. A backup excludes the USB session and frame check. After a restore or rollback, review the installation locally from the motion stage before requesting powered work. Unresolved USB sessions block maintenance even when the service is offline. Store full host backups under access control. For data outside the application limit use the [stopped-service backup procedure](linux.md#administration-and-rollback).

There are eight ordinary slots and a ninth emergency slot. Creation, upload, verification and restore check available space. Allow at least three times the archive size plus room for a backup of the current data. The embedded database has a 384 MiB limit. The combined archive limit is the configured content quota plus 512 MiB. Keep file size and quota settings large enough for older data.

### Read the backup history

The archive date, last successful check on this server and last completed local restore are separate. A recent upload can contain an old snapshot. For an imported archive without a usable record, verify it to recover its original creation date. A missing restore date means no local restore has been recorded. Verification checks the archive with the current key. It cannot prove that a replacement machine, its permissions or the offline copy of the key will work.

A small local verification receipt is bound to the archive digest and file metadata for the archive and key. If either changes, previous checks can disappear from the list. Removing an archive removes its receipt. A receipt is optional and is never accepted as authorization for a restore. Restore always verifies the archive again.

## Restore

Before a restore, download a project file for every drawing you need to keep, including edits made since the backup. A restore replaces the server database. An editor that only exists in memory blocks restore, restart, stop and the in-app reload buttons in its own tab. Return to the drawing to protect it. The server cannot see unsaved work on another device or in a different tab.

1. On a replacement host install the same release or a compatible later one. Start in simulation and complete the initial administrator setup. Keep it isolated from other devices.
2. Before importing, stop the idle service. Preserve the target key and all data if it has been used. With the encrypted drive mounted, restore the original 32-byte key using `sudo install -o openlaserpi -g openlaserpi -m 0600 /media/SECURE/recovery.key /var/lib/openlaserpi/private/recovery.key`. Restart the service. This step is unnecessary on the original instance with its intact key.
3. In **System → Import backup** select the archive. Invalid tags, paths, schema versions, missing references and mismatched hashes fail verification. Review the report and compare the checksum. Make sure you know the original administrator credentials.
4. Type **RESTORE** and enter the current administrator password. A recovery snapshot of the current state is created before replacement. The service restores the database using SQLite's [backup interface](https://docs.python.org/3/library/sqlite3.html#sqlite3.Connection.backup). Content files are placed before the database switch. A crash can leave unused content on disk. Keep the offline copy until recovery has been checked.
5. Sign in with an account from the restored state. Sessions, API tokens and job approvals are invalidated. Review accounts and privileges because older passwords and account roles are restored. Confirm projects, files, presets and history. The instance keeps its device ID. It starts with the simulator, disabled cameras, extensions and MQTT. Re-enter or remove any local broker credentials before explicitly re-enabling integrations. Interrupted work stays interrupted. To undo, repeat with the recovery point.

The service uses the [cryptography library](https://cryptography.io/en/latest/hazmat/primitives/symmetric-encryption/) for authenticated encryption. Format 1 consists of the ASCII identifier OLP-BACKUP, byte 1, a 12-byte random nonce, AES-256-GCM ciphertext of an uncompressed restricted USTAR archive, and a 16-byte tag. The header through the nonce is authenticated. Decryption goes to private scratch space. No archive member is read before verification. The format does not protect a compromised server that holds the key.

## Updates

**System → Check GitHub** makes an explicit HTTPS request. Stable excludes previews. The preview channel also lists alpha, beta and RC releases. Results are limited to the newest 50 published records returned by GitHub. Versions with missing or malformed server assets are ignored. Review the release page, its author, notes and compatibility before approval. A digest from the [GitHub assets API](https://docs.github.com/en/rest/releases/assets) verifies artifact integrity relative to that account. It does not provide independent publisher authentication or code signing.

Review the current and target versions, newest known archive date, its last check, affected local profiles and USB setup guidance. These hints come from [explicit release metadata](../development/release.md#describe-upgrade-impact). An unknown field means the publisher supplied no usable value. Check the release notes and requirements before proceeding. A new import with an older archive date does not replace the most recent known snapshot in this summary.

On a native managed installation, entering **UPDATE** with your password stages the selected newer release after rechecking the tag, SHA-256, expansion limit, archive entries and internal manifest. It also creates a recovery point. The web service has no sudo privileges. Copy the displayed command into a trusted local shell on the Pi. It follows this structure.

```sh
sudo python3 -I /opt/openlaserpi/current/deployment/raspberry-pi/apply_update.py VERSION SHA256
```

The root-owned helper fetches the digest again, copies the fixed staged file into root-owned temporary storage, rechecks all bytes and runs the native installer. The installation guard checks machine state again before stopping the service. The installer preserves user data and never flashes controllers. Keep the previous archive, key and a full offline copy. Follow the [rollback instructions](linux.md#administration-and-rollback) on failure.

The native **Restart service** and **Stop service** actions affect only this service. Each requires your password and typed confirmation. Restart is performed by systemd. To recover after a stop use `sudo systemctl start openlaserpi` on the host. Docker and development installations handle service lifecycle and updates externally.

## Native rollback

Starting with the alpha.2 development installer, a change between managed builds saves a full encrypted checkpoint of the stopped service to `/opt/openlaserpi/before/state.olpb`. It includes all referenced programs, assets and camera stills as well as a consistent database. It records both installation paths and their checksums. The service account writes the encrypted stream, while root owns the archive and its metadata. Nothing runs an earlier schema through the newer application's migrations during rollback.

1. Before updating, export and verify a normal backup and copy `/var/lib/openlaserpi/private/recovery.key` to separate protected storage. Keep the two server packages. Check free space in /opt and /var. Each checkpoint can approach the size of all your data. Restore needs temporary room for two unencrypted copies plus the database and reserve. Keep the system on reliable power.
2. If a rollback is necessary, isolate hardware and return to an idle simulator. Inspect `sudo journalctl -u openlaserpi -n 80 --no-pager`. Preserve a stopped-service copy. Review changes in users and passwords. The rollback will replace the active database, including those accounts and password hashes.
3. From the newly installed, verified package directory run `sudo bash install.sh --rollback`. The installer checks the checkpoint digest, release pair, data lock, authentication tag, database schema and file hashes. It saves the newer state at `/opt/openlaserpi/rescue/state.olpb` before replacing the database. If the recovery key is missing or the service is busy, resolve the error locally. Never bypass these checks or edit the manifest.
4. Sign in with an administrator from the old version. Verify accounts, files, job history and presets. Sessions and tokens have been cleared. The selected profile is the simulator. MQTT, cameras and plugins are disabled. Reconfigure them after inspection. No job should start.
5. To return to the newer state, preserve a private copy of the rescue archive and its key first. Reinstall that newer build, import the archive under **System** and follow the normal restore checks. A checkpoint of an installation without an administrator is for native rollback only. Web recovery always requires an administrator in the archive.

There is one rotating `before` slot and one `rescue` slot, separate from the web backup list. A future upgrade replaces the first. A future rollback replaces the second. Uninstall with purge removes both. These slots do not protect against disk loss. If a previous installer only wrote `previous.sqlite`, use that installer's verified package and your original full host backup to recover referenced files. Do not mix the two procedures.

## Diagnostics

Open the diagnostic preview to see its event categories, range, size and complete JSON. The download uses the same snapshot with runtime versions, health, storage, machine state and up to 100 event codes. For a version question, copy just the application, build, platform, architecture, Python, SQLite and schema fields. Neither action submits a report. The database audit is bounded to approximately 2,000 events. The service limits journal output and disables request access logs. Inspect any report before sharing. User preferences can be exported under **Settings**. Machine profiles, projects and materials have separate, versioned exports.

## Content storage

`OLP_STORAGE_MB` sets a logical content budget in MiB (512 by default, minimum 32). `OLP_MAX_FILE_MB` sets the individual program and asset limit (8 by default, range 1–32). Configure the service environment before startup. The System page and `GET /api/system` show the breakdown under `storage.content`.

- **files** counts unique program and asset bytes including files retained only by history.
- **projects** counts the UTF-8 bytes of each saved editable project.
- **designs** counts unique immutable Studio design snapshots referenced by files or jobs. Deleting the final reference removes a snapshot. Completed jobs retain their inputs.

At upload time, the estimated headroom for new content uses the smaller of the remaining content quota and disk space after the host reserve. The per-file limit still applies. Deduplication, separate database and backup limits and concurrent writes can change the final result. Check System for the breakdown.

This budget excludes indices, accounts, machine metadata, encrypted backups and camera archives. Database size overlaps the project and snapshot totals. Check free disk space separately. A 320 MiB soft limit on database growth for projects, files, jobs and plugins leaves room for maintenance inside the snapshot limit. File uploads and database growth also reserve at least 32 MiB of free space. These checks cannot protect against unrelated disk use.

Migration 005 extracts old embedded designs on first startup. Keep free space for migration and a verified backup before upgrading. Existing data over the configured budget is preserved. Reduce content or increase the budget before adding new data. Recovery rejects corrupt snapshot references, incorrect size counters and archives whose content exceeds the destination quota.
