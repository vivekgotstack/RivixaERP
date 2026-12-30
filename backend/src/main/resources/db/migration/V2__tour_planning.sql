alter table employee add column manager_id varchar(64) references employee(username);
alter table employee add constraint separate_manager check (manager_id <> username);
create index employee_manager on employee(manager_id);

create table tour_plan (
    owner_id varchar(64) not null references employee(username),
    month_start date not null check (extract(day from month_start) = 1),
    version integer not null check (version > 0),
    status varchar(12) not null check (status in ('DRAFT','SUBMITTED','RETURNED','APPROVED')),
    submitted_at timestamp with time zone,
    reviewed_at timestamp with time zone,
    reviewed_by varchar(64) references employee(username),
    feedback varchar(500) not null default '',
    primary key (owner_id, month_start),
    check (owner_id <> reviewed_by),
    check ((status = 'DRAFT') = (submitted_at is null)),
    check ((status in ('RETURNED','APPROVED')) = (reviewed_by is not null)),
    check ((reviewed_at is null) = (reviewed_by is null)),
    check (status <> 'RETURNED' or length(trim(feedback)) > 0)
);

create table tour_day (
    owner_id varchar(64) not null,
    month_start date not null,
    work_date date not null,
    work_type varchar(12) not null check (work_type in ('FIELD','OFFICE','HOLIDAY')),
    town varchar(100) not null,
    joint_with varchar(100) not null,
    primary key (owner_id, work_date),
    foreign key (owner_id, month_start) references tour_plan(owner_id, month_start),
    check (extract(year from month_start) = extract(year from work_date)
       and extract(month from month_start) = extract(month from work_date)),
    check ((work_type = 'FIELD' and length(trim(town)) > 0)
        or (work_type <> 'FIELD' and town = '' and joint_with = ''))
);
