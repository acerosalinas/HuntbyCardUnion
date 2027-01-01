-- The set's printed total (the "165" in "025/165"), so a number read off a photo in the Live Tracker can be matched to one card.
-- A number is the printed total; 0 = known to have no numeric total (promos print letters: "001/SV-P"), so it is never offered
-- for a number with a total; null = not known, so it is offered but blocks filling a card in automatically.
-- Filled by scripts/import-pokemon-catalog.mjs: run this first, then the importer for English and for Japanese (--lang=ja),
-- then add-japanese-cards-from-tcgplayer.mjs and add-japanese-sets-from-tcgplayer.mjs.
-- Run once in the Supabase SQL editor. Safe to paste and run more than once.

alter table pokemon_catalog_cards add column if not exists set_official integer;
create index if not exists pokemon_catalog_cards_number_idx on pokemon_catalog_cards (lang, local_id);
