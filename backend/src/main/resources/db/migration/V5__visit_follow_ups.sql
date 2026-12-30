-- Keep the original promise on the visit, even if the rep reschedules the task later.
alter table visit add column follow_up_on date;
alter table visit add constraint visit_follow_up_date check (follow_up_on >= work_date);
create index visit_customer_history on visit(owner_id, customer_id, work_date, visit_time);

-- A submitted visit can produce at most one task. The composite key keeps both records under one owner.
create table follow_up (
    id bigint generated always as identity primary key,
    owner_id varchar(64) not null,
    work_date date not null,
    customer_id bigint not null,
    visit_time time not null,
    due_on date not null check (due_on >= work_date),
    completed_at timestamp with time zone,
    version integer not null default 1 check (version > 0),
    unique (owner_id, work_date, customer_id, visit_time),
    foreign key (owner_id, work_date, customer_id, visit_time)
        references visit(owner_id, work_date, customer_id, visit_time)
);

-- Match the open queue's owner, completion filter and stable due-date order.
create index follow_up_queue on follow_up(owner_id, completed_at, due_on, id);
