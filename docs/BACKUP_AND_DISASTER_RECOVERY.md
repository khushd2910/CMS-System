# MongoDB Backup and Restore

## Backup

Install MongoDB Database Tools so `mongodump` is available on `PATH`.

From `backend/`:

```powershell
npm run backup
```

The backup is written beneath `backend/backups/<timestamp>/` by default.
Set `BACKUP_DIR` to an absolute or workspace-relative destination if needed.
Do not store backups containing personal or grievance data in an unencrypted public location.

Test restores regularly, preferably in an isolated database.

## Restore

The restore command is deliberately protected:

```powershell
$env:CONFIRM_RESTORE="true"
npm run restore -- C:\absolute\path\to\backup
Remove-Item Env:CONFIRM_RESTORE
```

`mongorestore --drop` replaces collections in the configured database. Back up the target database before restoring, and verify the application after the restore.
