-- Migration 0054: Deduplicate the draft expert X accounts.
--
-- x-draft-* and a set of accidental duplicate source rows read the same handles
-- (x-draftexpress ↔ x-draft-givony, x-jeremy-woo ↔ x-draft-woo, x-noceilings-nba ↔
-- x-draft-noceilings, x-sam-vecenie ↔ x-draft-vecenie). Tweet dedup is global
-- (articles.identity_key = 'x:<tweetId>'), so each tweet becomes one article owned by
-- whichever source stored it first. The non-draft duplicates usually won, so the
-- articles were categorized beat_tweets and never reached the draft feed.
--
-- Disable the duplicates and re-home their articles + publications to the x-draft-*
-- source, categorizing them as draft. On a database without the duplicate rows this
-- migration is a no-op, and re-running it changes nothing.

-- 1. Disable the duplicate sources.
UPDATE sources
SET enabled = false, next_fetch_at = NULL, updated_at = now()
WHERE id IN ('x-draftexpress', 'x-jeremy-woo', 'x-noceilings-nba', 'x-sam-vecenie');

-- 2. Re-home articles to the corresponding draft source.
UPDATE articles SET source_id = 'x-draft-givony',     updated_at = now() WHERE source_id = 'x-draftexpress';
UPDATE articles SET source_id = 'x-draft-woo',        updated_at = now() WHERE source_id = 'x-jeremy-woo';
UPDATE articles SET source_id = 'x-draft-noceilings', updated_at = now() WHERE source_id = 'x-noceilings-nba';
UPDATE articles SET source_id = 'x-draft-vecenie',    updated_at = now() WHERE source_id = 'x-sam-vecenie';

-- 3. Re-home publications and move them into the draft category.
UPDATE publications
SET source_id = 'x-draft-givony', category = 'draft', updated_at = now()
WHERE source_id = 'x-draftexpress';

UPDATE publications
SET source_id = 'x-draft-woo', category = 'draft', updated_at = now()
WHERE source_id = 'x-jeremy-woo';

UPDATE publications
SET source_id = 'x-draft-noceilings', category = 'draft', updated_at = now()
WHERE source_id = 'x-noceilings-nba';

UPDATE publications
SET source_id = 'x-draft-vecenie', category = 'draft', updated_at = now()
WHERE source_id = 'x-sam-vecenie';
