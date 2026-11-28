#!/bin/sh
# Applies pending Prisma migrations to the PRODUCTION database (Neon).
#   npm run db:deploy:prod
# 1. downloads the production variables from Vercel into a temporary file,
# 2. runs `prisma migrate deploy` over the direct (unpooled) connection,
# 3. always deletes the temporary file (it contains the database password).
# Migrations only run forward; nothing is dropped unless a migration says so.
set -u
ENV_FILE=".env.production.migrate.local"
cleanup() { rm -f "$ENV_FILE"; }
trap cleanup EXIT INT TERM

vercel env pull "$ENV_FILE" --environment=production --yes >/dev/null || { echo "Could not download the production variables (vercel login / vercel link?)."; exit 1; }

URL=$(npx --yes dotenv -e "$ENV_FILE" -- sh -c 'printf %s "${DATABASE_URL_UNPOOLED:-}"')
case "$URL" in
  "" | *SENSITIVE*) echo "DATABASE_URL_UNPOOLED is missing in Vercel (or marked Sensitive). Copy the direct connection string from Neon and run:"; echo "  DATABASE_URL='<direct url>' npx prisma migrate deploy"; exit 1 ;;
esac
case "$URL" in *\?*) URL="$URL&connect_timeout=30" ;; *) URL="$URL?connect_timeout=30" ;; esac

echo "Migration status of the production database:"
STATUS=$(DATABASE_URL="$URL" npx prisma migrate status 2>&1)
printf '%s\n\n' "$STATUS"
case "$STATUS" in
  *"exceeded the quota"*)
    echo "STOP: Neon has blocked the database (monthly quota exceeded). Upgrade the plan in Neon Console -> Billing or wait for the quota to reset, then run this again. Nothing was changed."
    exit 1 ;;
  *P1001* | *P1000* | *P1017* | *"Schema engine error"*)
    echo "STOP: the database cannot be reached (see the error above). Nothing was changed."
    exit 1 ;;
  *"Database schema is up to date"*)
    echo "All migrations are already applied. Nothing to do."
    exit 0 ;;
esac
if [ "${1:-}" != "--yes" ]; then
  printf "Apply the pending migrations to PRODUCTION? Type yes: "
  read -r answer || answer=""
  [ "$answer" = "yes" ] || { echo "Cancelled, nothing changed. (Without a prompt: npm run db:deploy:prod -- --yes)"; exit 1; }
fi
DATABASE_URL="$URL" npx prisma migrate deploy
