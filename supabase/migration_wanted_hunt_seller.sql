-- Wanted cards: a buyer asks a specific seller to hunt for the card.
-- Run once in the Supabase SQL editor (Project -> SQL Editor -> New query). Safe to run more than once.
--
-- seller_id is the admin the request is addressed to. Only that seller sees the request and is alerted about it.
-- Requests made before this column existed (seller_id empty) belong to the shop owner(s) - the accounts in
-- WISHLIST_NOTIFY_EMAILS - exactly as the old shared list was theirs to answer. If the seller's account is
-- ever deleted the request goes back to that empty state instead of disappearing.

alter table wanted_cards add column if not exists seller_id uuid references auth.users (id) on delete set null;
create index if not exists wanted_cards_seller_idx on wanted_cards (seller_id, status, created_at desc);
