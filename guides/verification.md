# Verification

Run the build and consistency checks from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm api:generate
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter backend exec drizzle-kit check
```

## Database smoke check

Use a separate empty PostgreSQL database and supply synthetic input from outside the repository. Apply `pnpm db:migrate` and repeat it to verify that the schema and seed catalogs remain stable.

1. Create a clinician account, a workspace, and a read-only assistant assigned to that workspace.
2. Import a prepared JSON file and compare the reported counts with the file. Import the same file again and verify that the counts in the journal stay stable.
3. Sign in as the clinician and open current and completed episodes. Check calculated and actual dates separately. Edit a pregnancy's registration inputs and verify that manually recorded events survive.
4. Sign in as the assistant and check access within the assigned workspace. Try opening a different workspace, changing a record, and accessing the clinician's personal attachment directly. Verify those operations are denied.
5. Upload, download, replace, and delete a file. Check that replacement queues the previous object and that an unsupported file is rejected. Test with both a clinical and a personal note.

[Local development](development.md) · [Account and database operations](operations.md) · [Import format](import.md)

## Clinical data transfer

Pass a separate empty, unmigrated PostgreSQL database through `MEDFICHA_TEST_DATABASE_URL` and run `pnpm --filter backend test:clinical-data-transfer`. The test applies the original schema, inserts synthetic records, applies the new migrations, and exercises preview, transfer, and rerun. It also checks shared Rh permissions, historical diagnoses, scoped reference choices, and clinical event deadlines.

## Cloud smoke check

- Verify `/api/health` and the expected settings for Swagger and authenticated routes.
- Sign in and verify the secure session cookie and a reload on a deep SPA route.
- Verify direct file upload and download with the configured B2 bucket. Use a synthetic file above 5 MB and within the 20 MiB application limit to exercise the direct transfer path.
- Verify that the cleanup endpoint rejects an unauthenticated request and processes queued objects with the configured bearer secret.
