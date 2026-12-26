# Encryption key rotation

Back up the database and retain the old keys securely. Configure a new unique
ENCRYPTION_KEY_ID and ENCRYPTION_MASTER_KEY on every application and worker.
Set ENCRYPTION_LEGACY_KEYS to comma-separated old-id:old-secret entries.
Duplicate IDs are rejected by the versioned encryption service.

From a trusted environment with the variables securely injected, run:

    node scripts/rotate-encryption.mjs --database=postfly

This dry run scans collections except the expiring social cache and reports counts
only. Schedule it during low traffic. Resolve any errors before writing. After
reviewing the dry run, run:

    node scripts/rotate-encryption.mjs --database=postfly --apply --confirm-database=postfly

Updates compare the original encrypted fields before writing. Concurrent changes
are reported as conflicts and left untouched. Repeat the dry run until no old
fields remain. Keep old keys until all workers use the new configuration, temporary
OAuth selections have expired, and application reads have been verified.

For rollback, restore the previous application configuration with both keys
available, or restore the database backup under maintenance. Retain keys needed
by backups. The script does not migrate plaintext fields.
