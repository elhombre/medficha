# Database and account operations

Run operator commands from the repository root. `DATABASE_URL` identifies the database for normal commands. Migration uses `DATABASE_URL_DIRECT` when present and falls back to `DATABASE_URL`. Supply connection strings and secrets through the local environment.

## Initialize the database

Apply the baseline to an empty PostgreSQL database.

```sh
pnpm db:migrate
```

The command applies Drizzle migrations and inserts the bundled reference rows. The current set covers obstetrics and gynecology. It contains diagnoses and event types with localized labels. Repeat runs restore missing reference rows while preserving edits to existing rows.

## Upgrade existing clinical data

Back up the database and stop writes from the old application. Point both database URLs at the target database. Apply the schema and transfer existing clinical data before starting the new application.

```sh
pnpm db:migrate
pnpm db:port:clinical --dry-run
pnpm db:port:clinical
```

The preview reports the proposed changes and rolls back the transaction. The command copies recorded diagnoses and parameters to shared clinical findings, moves each patient's Rh factor to the shared clinical profile, assigns catalog entries to their specialty, and fills event uniqueness keys for school lessons. It preserves existing relationships and event identifiers.

The lowest card UUID with a recorded Rh factor provides the value. Warnings print the patient's name, the relevant identifiers, and the conflicting values. The registry administrator can correct the shared value after the transfer. A completed transfer is recorded in the same transaction, and subsequent runs preserve the shared values and historical records.

## Accounts and workspaces

Replace the angle-bracket placeholders before running the examples. Set the password through `MEDFICHA_ACCOUNT_PASSWORD` for the command only. The CLI accepts passwords of 12–128 characters and prints the new account ID.

```sh
read -rs account_password
MEDFICHA_ACCOUNT_PASSWORD="$account_password" pnpm account:create \
  --role doctor --email '<email>' --name '<display-name>'
unset account_password

pnpm account:grant-registry-admin --owner '<doctor-id>'
pnpm workspace:create --owner '<doctor-id>' --name '<workspace-name>' \
  --specialty obgyn --default-case-type pregnancy --minimum-patient-age 0
```

A clinician can also create a workspace after signing in. Use `--clinic '<clinic-id>'` to link an existing active clinic. The registry administrator manages shared patient profiles, clinics, and reference catalogs. Workspace access controls clinical records separately.

Create an assistant with the ID of the workspace they can read.

```sh
read -rs account_password
MEDFICHA_ACCOUNT_PASSWORD="$account_password" pnpm account:create \
  --role assistant --email '<email>' --name '<display-name>' --workspace '<workspace-id>'
unset account_password
```

## Clear application data

Both commands apply to the entire database specified in `DATABASE_URL`. Verify the connection before running either command.

| Command | Effect |
| --- | --- |
| `pnpm db:clear:data` | Clears workspaces, assignments, patient data, notes, attachments, and import records. Preserves accounts, sessions, clinics, and dictionaries |
| `pnpm db:clear:all` | Clears all application data. Preserves the database schema and migration history. Run `pnpm db:migrate` again to populate the default references |

Clearing data queues file keys in the same transaction as the database changes. The configured storage adapter then attempts to delete the files. A failed file deletion stays queued for another attempt.

## Attachments and backups

In local mode, the Node server checks the cleanup queue once a minute. In cloud mode, the scheduled cleanup runs once a day. A soft-deleted card retains its notes and files for recovery.

Back up PostgreSQL and the attachment store together. A restore needs matching database metadata and file objects. [Cloud storage configuration](deployment.md#file-storage)
