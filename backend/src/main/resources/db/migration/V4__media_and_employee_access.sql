alter table team_post add column preview_bytes bytea;
alter table employee add column administrator boolean not null default false;
alter table employee add column enabled boolean not null default true;
alter table employee add column must_change_password boolean not null default false;
alter table employee add column access_version integer not null default 1;
