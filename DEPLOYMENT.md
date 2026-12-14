# Deploying to Railway

This deploys three services from this one repo: the Postgres database, the
`server` API, and the `client` frontend. Railway builds each from the
Dockerfiles already in this repo, so there's very little platform-specific
config - the same Dockerfiles would work on Render or Fly.io with minor
adjustments to these steps.

**Time**: ~15 minutes. **Cost**: free trial credit covers this comfortably to
start; Railway is usage-based after that (no fixed monthly minimum).

## 1. Create the project and database

1. Sign up at [railway.app](https://railway.app) and connect your GitHub account.
2. **New Project → Deploy from GitHub repo** → select `splitfinance`.
3. Railway will try to auto-detect a service from the repo root; delete
   whatever it creates automatically - we're going to add the three services
   by hand instead so each one points at the right subdirectory.
4. In the project, click **+ New → Database → Add PostgreSQL**. Nothing else
   needed here - Railway provisions it and exposes a `DATABASE_URL` you'll
   reference below.

## 2. Deploy the backend (`server`)

1. **+ New → GitHub Repo** → select `splitfinance` again (a project can have
   multiple services from the same repo).
2. In that service's **Settings**:
   - **Root Directory**: `server`
   - **Dockerfile Path**: `Dockerfile` (the existing one - its entrypoint,
     `scripts/migrate-and-start.sh`, applies pending migrations before
     `npm start`, taking a `pg_dump` first and restoring it automatically if
     a migration fails)

     Two caveats that apply to Railway specifically, since the script was
     built for the AWS deployment. The dumps are written inside the
     container, which on Railway is ephemeral unless you attach a volume at
     `/var/backups/splitfinance`, so they won't survive a redeploy. And the
     image ships `postgresql16-client`: `pg_dump` refuses to dump from a
     *newer* Postgres major than itself, so if Railway's database is newer
     than 16 the pre-migration backup fails - and the script deliberately
     refuses to migrate without one, which fails the deploy. Match the
     client version in `server/Dockerfile` to your database if so, and
     check the image's pinned Alpine release still packages it.
3. In **Variables**, add:
   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | Click "Add Reference" → select the Postgres service's `DATABASE_URL` (don't hardcode it - Railway keeps it in sync if the DB ever moves) |
   | `JWT_SECRET` | A long random string - generate one with `openssl rand -base64 32` **on your own machine** and paste the result; don't reuse any example value you've seen in chat or docs |
   | `COHERE_API_KEY` | Your Cohere key (optional - omit it and auto-categorization just falls back to "Other") |
   | `RESEND_API_KEY` | Your Resend key (optional - omit it and password reset links are only logged server-side instead of emailed, so "forgot password" won't actually reach real users until this is set) |
   | `RESEND_FROM_ADDRESS` | Optional - once a domain is verified in Resend, set this to an address on it, e.g. `SplitFinance <noreply@splitfinance.org>`. Omit it and emails send from `onboarding@resend.dev` instead, which works but isn't meant for production. |
   | `CLIENT_URL` | Leave unset for now - you'll come back and set this in step 4 once the frontend has a URL |
4. **Settings → Networking → Generate Domain** to get a public URL like
   `https://splitfinance-server-production.up.railway.app`. Copy it - the
   frontend needs it next.
5. Deploy. Check the build logs for `Server running on http://localhost:$PORT`
   and confirm `https://<your-server-domain>/health` returns `{"status":"ok"}`.

## 3. Deploy the frontend (`client`)

1. **+ New → GitHub Repo** → `splitfinance` again.
2. In that service's **Settings**:
   - **Root Directory**: `client`
   - **Dockerfile Path**: `Dockerfile.prod` (**not** the default `Dockerfile`
     - that one runs Vite's dev server, which isn't meant for production;
     `Dockerfile.prod` builds a static bundle and serves it with `serve`)
3. In **Variables**, add:
   | Variable | Value |
   |---|---|
   | `VITE_API_URL` | `https://<your-server-domain-from-step-2>/api` |

   This **must** be marked as a build-time variable (Railway calls this a
   "Build Variable" in the service's Variables tab, alongside the normal
   runtime ones) - Vite bakes `VITE_API_URL` into the compiled JS at build
   time, so setting it as a plain runtime env var has no effect.
4. **Settings → Networking → Generate Domain** to get the frontend's public
   URL, e.g. `https://splitfinance-client-production.up.railway.app`.
5. Deploy.

## 4. Close the loop: tell the backend about the frontend's URL

Now that the frontend has a real URL, go back to the **server** service →
**Variables** → set `CLIENT_URL` to the frontend's domain from step 3
(e.g. `https://splitfinance-client-production.up.railway.app` - no trailing
slash). This is what the server's CORS check allows requests from
(`server/src/app.js`); without it, the deployed frontend's API calls will be
blocked by the browser. Redeploy the server service for the change to take
effect.

## 5. Verify

Open the frontend's URL, sign up, create a group, add an expense. If
anything fails, check in this order:

- **Frontend loads but API calls fail / CORS errors in the browser console**
  → `CLIENT_URL` on the server doesn't match the frontend's actual URL
  exactly (check for a trailing slash or `http` vs `https` mismatch).
- **"Failed to fetch" / network error** → `VITE_API_URL` was set as a runtime
  variable instead of a build variable, or wasn't set before the frontend's
  last build - fix it and trigger a redeploy (a variable change alone
  doesn't rebuild the frontend, since it's baked in at build time).
- **500 errors from the API** → check the server's deploy logs; usually a
  missing `DATABASE_URL` reference or `JWT_SECRET`.

## Updating the deployment later

Every push to the branch each service is connected to (typically `main`)
triggers an automatic redeploy on Railway - migrations, category list
changes, everything ships automatically. The one exception is
`VITE_API_URL`: because it's baked in at build time, changing it requires a
new frontend build, not just a redeploy of the existing one (Railway does
this automatically on a redeploy, since a redeploy rebuilds the image).

# Deploying via Terraform (AWS)

An alternative to the Railway steps above: [`terraform/`](terraform/)
provisions a single free-tier-eligible EC2 instance that boots, installs
Docker, clones this repo, and runs `docker compose up --build` - no Railway
account needed. See the comments in `terraform/main.tf` and
`terraform/variables.tf` to get started (`terraform init`, `terraform plan
-out=tfplan`, `terraform apply "tfplan"`); `terraform destroy` tears it back
down. **This is what's actually running the live deploy** at
https://splitfinance.org.

A few things the AWS setup adds beyond the bare instance:
- **The real production build** - unlike local `docker-compose up` (which
  runs `client/Dockerfile`, Vite's dev server, for fast local iteration),
  the AWS deploy overrides the client service to build
  [`client/Dockerfile.prod`](client/Dockerfile.prod) instead: a real
  `vite build` served as static files by `serve`, on port 4173. Vite's dev
  server was never meant to be internet-facing (its own `vite.config.js`
  has an `allowedHosts: true` setting that says so directly) - shipping it
  to a public URL would have been a real vulnerability.
- **HTTPS via Caddy** - a Caddy reverse proxy container gets automatic
  Let's Encrypt certs for `domain_name`/`api_domain_name` (set in
  `terraform/variables.tf` or `terraform.tfvars`; default
  `splitfinance.org`/`api.splitfinance.org`) as long as their DNS A
  records already point at the instance's Elastic IP before it boots.
  The raw `http://<elastic-ip>:4173` / `:5000` URLs (this repo's
  `direct_app_url`/`direct_api_url` Terraform outputs) still work as a
  plaintext debugging fallback, e.g. during DNS cutover - but they're
  restricted to `allowed_ssh_cidr` in the security group, not open to the
  public internet, since anyone hitting them directly would be submitting
  login/signup credentials unencrypted.
- **A persistent Postgres volume** - database data lives on a separate
  EBS volume (`aws_ebs_volume.postgres_data`), not the instance's own
  root disk. This matters because `user_data_replace_on_change = true`
  means nearly any config change replaces the instance outright, which
  destroys its root volume - without a separate volume, that would
  silently wipe every user account on every `terraform apply`. The
  volume has `prevent_destroy` set, so removing it from config takes a
  deliberate extra step rather than an accidental `terraform apply`.

Rolling back a bad migration in production (`rollback-migration.sh`) is
covered in [docs/DATABASE.md](docs/DATABASE.md#migrations), since it's the
same runbook whether the instance was provisioned by Terraform or not.

# Continuous Deployment via GitHub Actions (AWS only)

This section only applies if you're running the [Terraform/AWS](terraform/)
deployment instead of Railway - Railway already auto-deploys on push (see
above) with no GitHub Actions setup needed.

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs four jobs on
every push and pull request to `main`: backend lint + unit tests, the
Postgres-backed integration suite, frontend lint/tests/build, and the
Playwright end-to-end suite. On a **push** to `main` - i.e. after a PR
merges - and only if all four pass, a deploy job runs via **AWS Systems
Manager**: it does the same update you'd otherwise do by hand (pull the
latest code, `docker compose up -d --build`) as a command sent to the
instance through AWS's API, not over SSH.

Not every push deploys. A `changes` job diffs the push and skips the deploy
when everything touched is `*.md`, `.github/`, `docs/`, `e2e/` or
`.gitignore` - none of which can reach a container, and a rebuild for them
would take the site down for half a minute to ship nothing. It fails open:
anything it can't work out (a force push, a rewritten history) deploys.
`.gitattributes` is deliberately not skipped, because it controls line
endings at checkout and a shell script arriving with CRLF breaks the server
image. To redeploy unchanged code, or recover from a skipped deploy, run the
workflow manually from the Actions tab - a manual run on `main` always
deploys.

This is deliberate, not incidental: the instance's security group only
allows SSH from one trusted IP (`allowed_ssh_cidr` in
`terraform/variables.tf`) - a GitHub-hosted runner's IP changes on every run
and will never match it, so an SSH-based deploy step would always fail at
the network level regardless of any secret. SSM sidesteps this entirely -
no inbound port needs to open for it, ever. This works because
`terraform/main.tf` attaches an IAM role
(`aws_iam_instance_profile.ec2_ssm`) to the instance with the
`AmazonSSMManagedInstanceCore` policy, and the Canonical Ubuntu AMI ships
with the SSM agent already installed and running.

The deploy job authenticates to AWS via **GitHub OIDC**
(`terraform/github_oidc.tf`), not a stored access-key secret - no
`AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` repo secret to create or
rotate at all. Each run mints a short-lived credential by exchanging a
GitHub-issued OIDC token for the `splitfinance-github-actions-deploy` IAM
role, which trusts *only* this repo's own workflow runs on the `main`
branch - a push, or a manual run from the Actions tab - enforced by the
role's trust policy (its `sub` condition is the `main` ref), not just
convention; pull-request runs can't assume it. The role can
do nothing beyond `ec2:DescribeInstances`/`ssm:SendCommand`/
`ssm:GetCommandInvocation` - it has no access to any other AWS resource or
service in the account. `terraform apply` (with the OIDC provider/role in
`github_oidc.tf` applied) is the only setup step; there's nothing to
configure on the GitHub side.

The workflow looks up the instance by its `Name=splitfinance-app` tag at
deploy time, so there's no host/IP secret to keep in sync if the instance
is ever replaced.

Every merge to `main` deploys automatically once the OIDC role exists -
check progress under the repo's **Actions** tab. Manual deploys (SSH still
works fine for troubleshooting, using `terraform/splitfinance-key.pem` from
your own trusted IP) work alongside this; the workflow just automates the
routine case.
