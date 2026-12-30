create table employee (
    username varchar(64) primary key,
    password_hash varchar(100) not null,
    display_name varchar(100) not null,
    territory varchar(100) not null
);

create table customer (
    owner_id varchar(64) not null references employee(username),
    id bigint generated always as identity,
    name varchar(100) not null,
    kind varchar(16) not null check (kind in ('DOCTOR', 'CHEMIST')),
    locality varchar(100) not null,
    primary key (owner_id, id)
);

create table daily_report (
    owner_id varchar(64) not null references employee(username),
    work_date date not null,
    version integer not null check (version > 0),
    submitted_at timestamp with time zone,
    primary key (owner_id, work_date)
);

create table visit (
    owner_id varchar(64) not null,
    work_date date not null,
    customer_id bigint not null,
    visit_time time not null,
    notes varchar(500) not null,
    primary key (owner_id, work_date, customer_id, visit_time),
    foreign key (owner_id, work_date) references daily_report(owner_id, work_date),
    foreign key (owner_id, customer_id) references customer(owner_id, id)
);
