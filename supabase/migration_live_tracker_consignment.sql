-- Live Tracker: mark a live as a consignment live. Its tables then show the consignment fee (a flat fee per card by price tier).
alter table tracker_lives add column if not exists is_consignment boolean not null default false;
