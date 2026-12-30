alter table employee add column division varchar(80) not null default 'Rivixa';
alter table employee add column designation varchar(30) not null default 'MR';
alter table employee add column joined_on date not null default current_date;
update employee set designation = 'ASM' where username in (select manager_id from employee);
update employee set joined_on = (select min(work_date) from daily_report where owner_id = employee.username)
    where exists (select 1 from daily_report where owner_id = employee.username);

alter table customer add column listed boolean not null default true;
alter table customer add column segment varchar(3) not null default 'NOP' check (segment in ('A','B','C','D','NOP'));
alter table daily_report add column work_type varchar(10) not null default 'FIELD' check (work_type in ('FIELD','OFFICE'));

create table tour_target (
    owner_id varchar(64) not null,
    work_date date not null,
    customer_id bigint not null,
    primary key (owner_id, work_date, customer_id),
    foreign key (owner_id, work_date) references tour_day(owner_id, work_date) on delete cascade,
    foreign key (owner_id, customer_id) references customer(owner_id, id)
);

create table field_request (
    id bigint generated always as identity primary key,
    owner_id varchar(64) not null references employee(username),
    kind varchar(10) not null check (kind in ('LEAVE','EXPENSE')),
    category varchar(32) not null,
    start_date date not null,
    end_date date not null check (end_date >= start_date),
    amount numeric(12,2),
    remarks varchar(500) not null,
    version integer not null default 1,
    status varchar(12) not null check (status in ('DRAFT','SUBMITTED','APPROVED','RETURNED')),
    feedback varchar(500) not null default '',
    submitted_at timestamp with time zone,
    reviewed_at timestamp with time zone,
    reviewed_by varchar(64) references employee(username),
    check (reviewed_by <> owner_id),
    check ((kind = 'LEAVE' and amount is null) or (kind = 'EXPENSE' and amount is not null and amount > 0 and start_date = end_date)),
    check ((status in ('RETURNED','APPROVED')) = (reviewed_by is not null)),
    check (status <> 'RETURNED' or length(trim(feedback)) > 0)
);
create index request_inbox on field_request(owner_id, status, start_date);

create table team_post (
    id bigint generated always as identity primary key,
    author varchar(64) not null references employee(username),
    kind varchar(10) not null check (kind in ('BULLETIN','AID','SUPPORT')),
    title varchar(120) not null,
    body varchar(1500) not null,
    created_at timestamp with time zone not null default current_timestamp,
    reply varchar(1000),
    answered_by varchar(64) references employee(username),
    image_type varchar(16),
    image_bytes bytea,
    check ((kind = 'AID') = (image_bytes is not null))
);
create index team_feed on team_post(author,kind,created_at);
