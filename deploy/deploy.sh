#!/usr/bin/env bash
# Build, verify and publish build/ to S3 (+ CloudFront invalidation). Run via `npm run deploy`.
# Settings come from the environment or an untracked .env.deploy (see deploy/deploy.env.example).
set -euo pipefail

cd "$(dirname "$0")/.."

SITE_URL="${SITE_URL:-https://grs.gravex.app/}"

if [ -f .env.deploy ]; then
	set -a
	# shellcheck disable=SC1091
	. ./.env.deploy
	set +a
fi

if [ -z "${SITE_BUCKET:-}" ]; then
	echo "error: SITE_BUCKET is not set." >&2
	echo "Set it in the environment or in .env.deploy (copy deploy/deploy.env.example)." >&2
	echo "SITE_DISTRIBUTION_ID is optional: when set, the CloudFront cache is invalidated after upload." >&2
	exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
	echo "error: the working tree is not clean; commit or remove changes before deploying." >&2
	exit 1
fi

# Tag enforcement (deploy only tagged commits) is added in a later task.
git fetch --quiet origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
	echo "error: HEAD is not origin/main; deploy only the merged main commit." >&2
	exit 1
fi

npm ci
npm run test
npm run check
npm run build

# Upload order matters: a client that installs the new service worker mid-deploy precaches
# everything it lists, so every file must already exist when the worker itself appears.
# 1. Hashed bundles. Never --delete here: old bundles stay on the bucket so tabs that are
#    still open on the previous build keep loading their chunks.
aws s3 sync build/_app/immutable/ "s3://${SITE_BUCKET}/_app/immutable/" \
	--cache-control 'public,max-age=31536000,immutable'
# 2. Everything else except HTML and the worker (icons, manifest, version.json).
aws s3 sync build/ "s3://${SITE_BUCKET}/" \
	--exclude '_app/immutable/*' --exclude '*.html' --exclude 'service-worker.js' \
	--cache-control 'no-cache'
# 3. HTML, so a page never references a bundle that is not uploaded yet.
aws s3 sync build/ "s3://${SITE_BUCKET}/" --exclude '*' --include '*.html' \
	--cache-control 'no-cache'
# 4. The service worker last: it is what makes clients precache the new build.
aws s3 cp build/service-worker.js "s3://${SITE_BUCKET}/service-worker.js" \
	--cache-control 'no-cache' --content-type 'text/javascript'

if [ -n "${SITE_DISTRIBUTION_ID:-}" ]; then
	aws cloudfront create-invalidation --distribution-id "$SITE_DISTRIBUTION_ID" --paths '/*' >/dev/null
fi

# Health check: the page is up and the deployed build is this commit (invalidations take a moment).
expected="$(git rev-parse HEAD)"
base="${SITE_URL%/}"
for _ in 1 2 3 4 5 6; do
	if curl -fsS "$base/" | grep -q '<title>' \
		&& [ "$(curl -fsS -H 'Cache-Control: no-cache' "$base/_app/version.json" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')" = "$expected" ]; then
		echo "deployed $(git rev-parse --short HEAD) to ${SITE_URL}"
		exit 0
	fi
	sleep 5
done
echo "error: ${SITE_URL} does not serve build ${expected} after deploy." >&2
exit 1
