#!/usr/bin/env bash
# Build, publish build/ to S3, verify the live site, then publish the GitHub Release (+ CloudFront invalidation). Run via `npm run deploy`.
# Settings come from the environment or an untracked .env.deploy (see deploy/deploy.env.example).
set -euo pipefail

cd "$(dirname "$0")/.."

SITE_URL="${SITE_URL:-https://wallet.gravex.app/}"

# Plain `source` (no `set -a`): the values stay shell variables and are not handed to npm, tests or the
# build. Only variables named AWS_* are passed on, and only to aws (see the wrapper below).
if [ -f .env.deploy ]; then
	# shellcheck disable=SC1091
	. ./.env.deploy
fi

aws() {
	local pass=() v
	for v in $(compgen -v AWS_); do
		if [ -n "${!v:-}" ]; then pass+=("$v=${!v}"); fi
	done
	env ${pass[@]+"${pass[@]}"} aws "$@"
}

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

git fetch --quiet --tags origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
	echo "error: HEAD is not origin/main; deploy only the merged main commit." >&2
	exit 1
fi

# Only tagged releases are deployed, and the tag must already be on origin (the GitHub Release points at it).
if ! TAG="$(git describe --exact-match --tags --match 'v*' HEAD 2>/dev/null)"; then
	echo "error: HEAD has no v* tag; tag the release (git tag vX.Y.Z) before deploying." >&2
	exit 1
fi
if [ "$TAG" != "v$(node -p "require('./package.json').version")" ]; then
	echo "error: tag ${TAG} does not match the package.json version; the release tag must be v<version>." >&2
	exit 1
fi
if [ "$(git ls-remote --tags origin "refs/tags/${TAG}^{}" "refs/tags/${TAG}" | awk 'END { print $1 }')" != "$(git rev-parse HEAD)" ]; then
	echo "error: tag ${TAG} is not pushed to origin (or points elsewhere); push it first." >&2
	exit 1
fi

# Fail before any work, not after the site is live: the build is only reproducible on the pinned Node, and the
# upload and the release need working credentials.
want_node="v$(tr -d 'v \r\n' < .nvmrc)"
if [ "$(node -v)" != "$want_node" ]; then
	echo "error: Node $(node -v) is running but .nvmrc pins ${want_node}; switch (nvm use) before deploying." >&2
	exit 1
fi
if ! aws sts get-caller-identity >/dev/null 2>&1; then
	echo "error: aws sts get-caller-identity failed; fix the AWS credentials before deploying." >&2
	exit 1
fi
if ! gh auth status >/dev/null 2>&1; then
	echo "error: gh is not logged in (gh auth status failed); the release step needs it." >&2
	exit 1
fi

npm ci
npm run test
npm run check
npm run build
# build/release.json (commit, tag, SHA-256 of every file) and dist/ (single-file build + SHA256SUMS).
npm run make-release

# Upload order matters: a client that installs the new service worker mid-deploy precaches
# everything it lists, so every file must already exist when the worker itself appears.
# 1. Hashed bundles. Never --delete here: old bundles stay on the bucket so tabs that are
#    still open on the previous build keep loading their chunks.
aws s3 sync build/_app/immutable/ "s3://${SITE_BUCKET}/_app/immutable/" \
	--cache-control 'public,max-age=31536000,immutable'
# 2. Everything else except HTML, the release declaration and the worker (icons, manifest, version.json).
aws s3 sync build/ "s3://${SITE_BUCKET}/" \
	--exclude '_app/immutable/*' --exclude '*.html' --exclude 'service-worker.js' --exclude 'release.json' \
	--cache-control 'no-cache'
# 3. HTML, so a page never references a bundle that is not uploaded yet.
aws s3 sync build/ "s3://${SITE_BUCKET}/" --exclude '*' --include '*.html' \
	--cache-control 'no-cache'
# 4. The release declaration, never cached: verifiers read it to learn what is deployed.
aws s3 cp build/release.json "s3://${SITE_BUCKET}/release.json" \
	--cache-control 'no-cache' --content-type 'application/json'
# 5. The service worker last: it is what makes clients precache the new build.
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
		healthy=1
		break
	fi
	sleep 5
done
if [ "${healthy:-0}" != 1 ]; then
	echo "error: ${SITE_URL} does not serve build ${expected} after deploy." >&2
	exit 1
fi

# Check the deployed site against a fresh build of this commit. This comes before the GitHub Release on purpose:
# a failed verification (set -e stops here) must not leave a published release that vouches for the site.
npm run verify-deployment -- "${SITE_URL%/}"

# Publish the release artifacts: the declaration and the single-file build with its checksum.
if gh release view "$TAG" >/dev/null 2>&1; then
	gh release upload "$TAG" build/release.json dist/* --clobber
else
	gh release create "$TAG" build/release.json dist/* --title "$TAG" --notes "Release $TAG. Verify it with: npm run verify-deployment"
fi
