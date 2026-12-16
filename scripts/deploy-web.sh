#!/bin/sh
set -eu

fail() {
  printf 'deploy-web: %s\n' "$*" >&2
  exit 1
}

dry_run=false
force=false
local_dev=false
for arg do
  case "$arg" in
    --dry-run) dry_run=true ;;
    --force) force=true ;;
    --local-dev) local_dev=true ;;
    *) fail 'usage: scripts/deploy-web.sh [--dry-run] [--force] [--local-dev]' ;;
  esac
done

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
commit=$(git rev-parse HEAD)

check_source() {
  [ "$(git rev-parse HEAD)" = "$commit" ] || fail 'HEAD changed during the build'
  changes=$(git status --porcelain=v1 --untracked-files=all -- apps/web packages \
    scripts/deploy-web.sh scripts/deploy-web-worker.mjs scripts/phone-pad-worker.mjs scripts/deploy-web-assets.mjs)
  if [ -n "$changes" ]; then
    printf '%s\n' "$changes" >&2
    fail 'uncommitted changes in the web build or deploy scripts (override with --force)'
  fi
  git merge-base --is-ancestor "$commit" refs/remotes/origin/main ||
    fail 'HEAD is not known to be contained in origin/main (run git fetch origin or override with --force)'
}

if ! "$force" && ! "$local_dev"; then check_source; fi

scratch=$(mktemp -d "${TMPDIR:-/tmp}/cubehaus-deploy.XXXXXXXX")
trap 'rm -rf "$scratch"' 0
trap 'exit 1' HUP INT TERM
assets="$scratch/assets"
helper="$root/scripts/deploy-web-assets.mjs"
site=https://cubehaus.app
old_site=https://cubehaus.imslide.workers.dev
www_site=https://www.cubehaus.app

if "$local_dev"; then
  ln -s "$root/apps/web/dist" "$assets"
else
  (cd apps/web && pnpm exec vite build --outDir "$assets" --emptyOutDir)
  # The algorithm export goes in after the offline manifest is sealed, as in the web build.
  pnpm -C packages/algs release:algs
  node apps/web/scripts/include-algs.mjs "$assets"
  entry=$(node "$helper" prepare "$assets" "$old_site")
fi

if ! "$force" && ! "$local_dev"; then check_source; fi

# The Worker is bundled from the repository: /api imports the shared sync package.
node --input-type=module - "$scratch/wrangler.json" "$root" <<'EOF'
import { readFileSync, writeFileSync } from "node:fs";
const [, , output, root] = process.argv;
const api = JSON.parse(readFileSync(`${root}/apps/web/server/wrangler.json`, "utf8"));
const { workerPaths } = await import(`${root}/apps/web/server/site.ts`);
writeFileSync(output, JSON.stringify({
  name: "cubehaus",
  main: `${root}/scripts/deploy-web-worker.mjs`,
  compatibility_date: api.compatibility_date,
  workers_dev: true,
  keep_vars: true,
  d1_databases: api.d1_databases.map((db) => ({
    ...db,
    migrations_dir: `${root}/apps/web/server/${db.migrations_dir}`,
  })),
  // Cloudflare Email Sending is enabled for cubehaus.app; set CUBEHAUS_EMAIL=resend to send
  // through the RESEND_API_KEY secret instead.
  ...(process.env.CUBEHAUS_EMAIL !== "resend" && {
    send_email: [{ name: "EMAIL", allowed_sender_addresses: ["no-reply@cubehaus.app"] }],
  }),
  durable_objects: {
    bindings: [{ name: "PHONE_PAD", class_name: "PhonePad" }],
  },
  migrations: [{ tag: "phone-pad-v1", new_sqlite_classes: ["PhonePad"] }],
  routes: [
    { pattern: "cubehaus.app", zone_name: "cubehaus.app", custom_domain: true },
    { pattern: "www.cubehaus.app", zone_name: "cubehaus.app", custom_domain: true },
  ],
  // Only the Worker's own addresses run it (each run counts against the plan's daily
  // requests); Cloudflare serves the files, _headers, _redirects and 404.html itself.
  assets: {
    directory: "assets",
    binding: "ASSETS",
    run_worker_first: workerPaths,
    not_found_handling: "404-page",
    html_handling: "auto-trailing-slash",
  },
  // Expired sign-in links, sessions, rate buckets and unverified accounts go every hour.
  triggers: { crons: ["17 * * * *"] },
}, null, 2));
EOF

if "$local_dev"; then
  # The devtools port follows the page's port: left to wrangler, two at once both see
  # 9229 free, and the second fails with "Address already in use".
  # The Worker sees the local address it is called on, not cubehaus.app over http, which
  # it would redirect to https like the live site does.
  port=${PW_PORT:-4173}
  (cd "$scratch" && pnpm dlx wrangler@4.167.0 dev --local --config wrangler.json \
    --ip 127.0.0.1 --port "$port" --inspector-port "$((port + 10000))" --var DEV_EMAIL:1 \
    --infer-origin-from-routes=false --show-interactive-dev-session=false)
  exit
fi

set -- deploy --config wrangler.json
# The App ID prefix is public association metadata. Preserve an existing Worker value
# when deploy runs on a machine without the release signing identity.
if [ -n "${APPLE_TEAM_ID:-}" ]; then
  set -- "$@" --var "APPLE_TEAM_ID:$APPLE_TEAM_ID"
fi
# Google's OAuth client ID is public (it is in every sign-in address). Given once, it stays:
# keep_vars preserves it on later deploys. Its secret is a Worker secret, never a var.
if [ -n "${GOOGLE_CLIENT_ID:-}" ]; then
  set -- "$@" --var "GOOGLE_CLIENT_ID:$GOOGLE_CLIENT_ID"
fi
if "$dry_run"; then
  set -- "$@" --dry-run
else
  # Migrations only add; the running Worker keeps working against the newer schema.
  (cd "$scratch" && pnpm dlx wrangler@4.167.0 d1 migrations apply cubehaus-db --remote --config wrangler.json)
fi
(cd "$scratch" && pnpm dlx wrangler@4.167.0 "$@")

if "$dry_run"; then
  printf 'Dry run would deploy entry %s from commit %s\n' "$entry" "$commit"
else
  # The old host lives in another Cloudflare account and keeps the move build; only the new domain is checked.
  node "$helper" verify "$assets" "$site" "$entry" "" "$www_site"
  printf 'Live entry %s from commit %s on %s\n' "$entry" "$commit" "$site"
fi
