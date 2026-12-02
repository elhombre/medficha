# Local development

Use Node.js 26, the pnpm version declared in `package.json`, and Docker with Compose support. Run the commands from the repository root.

```sh
pnpm install --frozen-lockfile
cp conf/example.env .env
```

Set the local database password in `DATABASE_URL`. URL-encode special characters in the password. Set random values for `BETTER_AUTH_SECRET` and `CRON_SECRET`. Keep `APP_ORIGIN` aligned with the Vite origin, which defaults to `http://localhost:5173` in the example. Set `ATTACHMENT_DIR` to an absolute writable directory outside the repository when using local file storage.

```sh
pnpm services:up
pnpm db:migrate
pnpm dev
```

The Compose wrapper derives the PostgreSQL connection parameters from `DATABASE_URL`. It accepts `localhost` and `127.0.0.1` and publishes the port on loopback. Stop the apps with Ctrl+C. `pnpm services:down` stops the database container and preserves its volume. The volume uses the database credentials set during its first initialization.

Open [MedFicha](http://localhost:5173/) after creating a [clinician account](operations.md#accounts-and-workspaces). The frontend calls the relative `/api` prefix. Vite proxies these requests to the local Hono server and preserves the original origin. A build-time `VITE_API_BASE` can override the prefix.

Set `ENABLE_API_DOCS=true` for [Swagger UI](http://localhost:5173/api/docs) and the [OpenAPI document](http://localhost:5173/api/docs-json). Sign in on the same origin to use authenticated operations in Swagger.

## Workspace

| Package | Purpose |
| --- | --- |
| `apps/frontend` | React and Mantine client built by Vite |
| `apps/backend` | Hono API, Better Auth, Drizzle schema and migrations, storage adapters, and operator CLI |
| `libs/medlib` | Calendar and pregnancy timeline calculations |
| `tools/seed` | Importer for prepared patient journal data |

Turborepo builds the backend after the calculation library and the importer after the backend. The frontend uses generated OpenAPI types. Run `pnpm api:generate` after changing the HTTP contract. See [verification](verification.md) for the build and smoke checks.

## Application version

The root `package.json` stores the MedFicha version shown in About. Run `pnpm bump-version patch`, `pnpm bump-version minor`, or `pnpm bump-version major` from the repository root to update it. Vite reads the version at startup, so restart the dev server or rebuild the frontend to display the new number.
