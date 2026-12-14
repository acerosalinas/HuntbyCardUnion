-- Seller profile: a TikTok page buyers can message the shop through (most of them come from TikTok).
alter table seller_profiles add column if not exists tiktok_username text;
