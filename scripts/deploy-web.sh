#!/usr/bin/env bash
# Build and deploy the static inspector to Cloudflare Pages.
# Requires an authenticated `wrangler` (see DECISIONS.md D12).
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm web:build
if ! wrangler pages project list 2>/dev/null | grep -q 'sponsorproof'; then
  wrangler pages project create sponsorproof --production-branch main
fi
wrangler pages deploy web/dist --project-name sponsorproof --branch main --commit-dirty=true
