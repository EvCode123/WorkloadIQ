#!/usr/bin/env bash
# Joins supabase/migrations/*.sql (in filename order) into supabase/setup.sql,
# a single script to paste into the Supabase SQL editor for a new project.
set -euo pipefail
cd "$(dirname "$0")/.."
out=supabase/setup.sql
{
  cat <<'HDR'
-- =============================================================================
-- WorkloadIQ — complete database setup for a NEW Supabase project
--
-- How to run:
--   Supabase dashboard → SQL Editor → New query → paste this whole file → Run.
--   Run it ONCE, on an empty project. It creates every table, the Row Level
--   Security policies, functions, triggers and plan limits the app needs.
--
-- This file is the four files in supabase/migrations/ joined in order.
-- If you use the Supabase CLI instead, run `npx supabase db push` and skip this.
-- Regenerate with: npm run db:bundle
-- =============================================================================

HDR
  for f in supabase/migrations/*.sql; do
    printf -- '\n-- ---------------------------------------------------------------------------\n-- %s\n-- ---------------------------------------------------------------------------\n\n' "$(basename "$f")"
    cat "$f"
  done
} > "$out.tmp"
mv "$out.tmp" "$out"
echo "Wrote $out"
