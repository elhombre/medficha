# Cloud deployment

Vercel serves the React application and the Hono API on one HTTPS origin. Neon provides PostgreSQL. The browser transfers attachments directly to and from a private Backblaze B2 bucket using signed URLs.

## PostgreSQL

Copy both connection strings from Neon. Set `DATABASE_URL` to the pooled URL in Vercel for the API and the cleanup job. Set `DATABASE_URL_DIRECT` to the direct URL in the local operator environment and run `pnpm db:migrate` from the repository root. For account and workspace commands, set the local `DATABASE_URL` to the target database and supply the account password through `MEDFICHA_ACCOUNT_PASSWORD`. Create a clinician account and a workspace for the initial sign-in. [Database and account operations](operations.md)

The server pool defaults to five connections per function instance. Adjust it with `PG_POOL_MAX` if needed. Use a separate Neon branch or database for Preview, with synthetic records and test accounts.

## File storage

Provision a private B2 bucket and a bucket-scoped application key with `readFiles`, `writeFiles`, and `deleteFiles` capabilities. The API copies uploaded objects from staging to their final keys, validates the final copies, and queues obsolete objects for cleanup. Use a separate test bucket and its own key for Preview. `S3_FORCE_PATH_STYLE` defaults to `false` for B2. [B2 S3-compatible application key capabilities](https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys)

## Vercel project

1. Import the MedFicha code repository in Vercel. Leave **Root Directory** at `./`, where `vercel.json`, `package.json`, and `pnpm-lock.yaml` are located. Select **Other** as the preset, including when Vercel detects **Services**.
2. Set `ENABLE_EXPERIMENTAL_COREPACK=1` for Production and Preview to use the pnpm version pinned in the root `package.json` under `packageManager`. Vercel gets the Node.js major version from `engines.node`. Check the installer in the build logs against the pnpm pin. To print both versions during troubleshooting, temporarily prefix the configured build command with `node --version && pnpm --version &&`. [Vercel build configuration](https://vercel.com/docs/builds/configure-a-build#corepack) · [Vercel Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
3. Set the environment variables below and deploy. Use the canonical HTTPS address in the Production `APP_ORIGIN`. If you are using a Vercel domain that is assigned on first deploy, copy the stable project domain once it is available, set `APP_ORIGIN`, and redeploy. Environment variable changes apply to new deployments. [Vercel environment variable management](https://vercel.com/docs/environment-variables/managing-environment-variables)
4. Apply the [bucket CORS rule](#configure-bucket-cors) for the chosen origin and run the [post-deploy smoke check](#post-deploy-smoke-check).

Keep the build and rewrites defined in `vercel.json`. It runs `TURBO_PLATFORM_ENV_DISABLED=true pnpm build`, serves `apps/frontend/dist`, routes `/api/*` to `api/index.mjs`, and serves `index.html` for frontend routes. The frontend uses `/api` by default. Set `VITE_API_BASE` at build time if the API base needs to change.

The root `package.json` declares `"type": "module"`, which keeps the API bundle in ESM. If `/api/health` returns `500 FUNCTION_INVOCATION_FAILED` and the function log says `vercel.js` has no default export, check that Vercel builds from the repository root and sees that declaration.

### Runtime environment

Configure Production and Preview separately. For Preview, you can leave `APP_ORIGIN` unset and enable **Automatically expose System Environment Variables**. The API then uses `https://$VERCEL_URL`, so open the generated deployment URL. To use a stable Preview alias instead, set `APP_ORIGIN` for that branch to the alias origin. Use the same origin in the bucket CORS rule. [Vercel system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)

| Variable | Value |
| --- | --- |
| `APP_ORIGIN` | Canonical HTTPS origin, such as `https://medficha.example.test` |
| `DATABASE_URL` | Pooled Neon connection |
| `BETTER_AUTH_SECRET` | Random secret for sessions and upload tokens |
| `CRON_SECRET` | Separate random secret for the Production cleanup job |
| `ATTACHMENT_STORAGE` | `s3` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | B2 endpoint such as `https://s3.us-west-004.backblazeb2.com`, matching signing region such as `us-west-004`, and bucket name |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Bucket-scoped B2 application key ID and application key |
| `ENABLE_API_DOCS` | Unset or `false` to disable Swagger and the OpenAPI endpoint |

Generate each secret locally with `openssl rand -hex 32`.

Vercel schedules `GET /api/cron/cleanup-attachments` on Production at `03:00` UTC daily (`0 3 * * *`) and sends `Authorization: Bearer <CRON_SECRET>`. [Managing Vercel Cron Jobs](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs)

## Configure bucket CORS

After deploying to Vercel, copy the HTTPS origin you will open in the browser. For Preview, use the generated deployment origin or the branch alias configured in `APP_ORIGIN`. Add a custom rule that allows `PUT`, `GET`, and `HEAD` for that exact origin. Check all three methods when inspecting rules created by the B2 web console. [Backblaze CORS rules](https://www.backblaze.com/docs/cloud-storage-cross-origin-resource-sharing-rules)

Use the B2 CLI with a local operator key that has `listBuckets`, `writeBuckets`, and `readBucketEncryption`. Enter the credentials at the prompts and read the existing bucket configuration. [B2 CLI authentication](https://b2-command-line-tool.readthedocs.io/en/master/subcommands/account_authorize.html)

```sh
b2 account authorize
b2 bucket get '<bucket-name>'
```

Save the `corsRules` array as `cors.json`. Add or update the following rule in that array, replacing the example origin with yours. The update replaces the complete rule set, so retain the other rules in the array.

```json
[
  {
    "corsRuleName": "medficha-direct-uploads",
    "allowedOrigins": ["https://medficha.example.test"],
    "allowedOperations": ["s3_put", "s3_get", "s3_head"],
    "allowedHeaders": ["*"],
    "exposeHeaders": ["etag"],
    "maxAgeSeconds": 3600
  }
]
```

Apply the complete array and read it back to confirm the origin, methods, and private bucket type (`allPrivate`).

```sh
b2 bucket update --cors-rules "$(cat cors.json)" '<bucket-name>'
b2 bucket get '<bucket-name>'
```

[Backblaze CORS CLI instructions](https://www.backblaze.com/docs/cloud-storage-enable-cors-with-the-cli)

## Post-deploy smoke check

Run the checks against the configured HTTPS origin. For the attachment check, use a deployment connected to the test Neon database and test B2 bucket, with a test account and synthetic records.

1. In a session without application cookies, request `/api/health` and `/api/workspaces`. Expect `200` and `401`, respectively. With `ENABLE_API_DOCS` disabled, `/api/docs` and `/api/docs-json` should both return `404`.
2. Sign in and open the journal at `/workspaces/<workspace-id>/patients`. Reload the page and confirm the journal opens again. In browser developer tools, check that `__Secure-medficha.session_token` has `Secure`, `HttpOnly`, and `SameSite=Lax`.
3. Attach a synthetic PDF, JPEG, or PNG above 5 MB and within the 20 MiB limit. In the Network panel, expect `upload-intent` to return `200`, the signed `PUT` to B2 to succeed, and `/commit` to return `201` for the new attachment. Download it and compare it with the original. For a CORS error on `PUT`, check the bucket's allowed origins and methods. For a failed `/commit` after a successful `PUT`, check the response body and confirm the bucket key can read and write objects for the server-side copy.
4. On Production, request `/api/cron/cleanup-attachments` without a bearer token. Expect `401` with `CRON_SECRET` configured. Trigger the job manually under **Schedules → Cron Jobs** and confirm `200` under **View Logs**. The alternative from a linked project is `vercel crons run /api/cron/cleanup-attachments`. An authorized response of `{"pending":0}` means the run had no deletion failures. [Vercel Cron CLI](https://vercel.com/docs/cli/crons)

[Additional verification](verification.md)
