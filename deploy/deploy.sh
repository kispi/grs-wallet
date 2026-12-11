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

git fetch --quiet origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
	echo "error: HEAD is not origin/main; deploy only the merged main commit." >&2
	exit 1
fi

npm ci
npm run test
npm run check
npm run build

# Hashed bundles are immutable; everything else must be revalidated.
aws s3 sync build/ "s3://${SITE_BUCKET}/" --delete \
	--exclude '*.html' --exclude '_app/immutable/*' \
	--cache-control 'no-cache'
aws s3 sync build/_app/immutable/ "s3://${SITE_BUCKET}/_app/immutable/" \
	--cache-control 'public,max-age=31536000,immutable'
# HTML last, so a page never references a bundle that is not uploaded yet.
aws s3 sync build/ "s3://${SITE_BUCKET}/" --exclude '*' --include '*.html' \
	--cache-control 'no-cache'

if [ -n "${SITE_DISTRIBUTION_ID:-}" ]; then
	aws cloudfront create-invalidation --distribution-id "$SITE_DISTRIBUTION_ID" --paths '/*' >/dev/null
fi

curl -fsS "$SITE_URL" | grep -q '<title>'
echo "deployed $(git rev-parse --short HEAD) to ${SITE_URL}"
