// Read the small My day summary and the monthly data used by dashboard charts and exports.
package com.rivixa.erp.insights;

import java.math.BigDecimal;
import java.security.Principal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** A read-only projection. All detail queries are restricted to the same reporting hierarchy. */
@RestController
@RequestMapping("/api/insights")
class InsightsController {
    private final JdbcClient db;
    private final Clock clock;

    InsightsController(JdbcClient db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    record Overview(LocalDate lastEntry, LocalDate lastSubmission, String nextPlan, int pendingReviews, int overdue, int dueToday) {}

    // One query supplies the personal counters without downloading the whole team snapshot.
    @GetMapping("/overview")
    Overview overview(Principal principal) {
        String owner = principal.getName();
        return db.sql("""
                select max(work_date) as last_entry,
                  max(case when submitted_at is not null then work_date end) as last_submission,
                  (select status from tour_plan where owner_id = :owner and month_start = :month) as next_plan,
                  (select count(*) from field_request r join employee e on r.owner_id = e.username
                    where e.manager_id = :owner and r.status = 'SUBMITTED') +
                  (select count(*) from tour_plan p join employee e on p.owner_id = e.username
                    where e.manager_id = :owner and p.status = 'SUBMITTED') as pending_reviews,
                  (select count(*) from follow_up where owner_id = :owner and completed_at is null and due_on < :today) as overdue,
                  (select count(*) from follow_up where owner_id = :owner and completed_at is null and due_on = :today) as due_today
                from daily_report where owner_id = :owner
                """).param("owner", owner).param("month", YearMonth.now(clock).plusMonths(1).atDay(1))
                .param("today", LocalDate.now(clock)).query(Overview.class).single();
    }

    record Member(String username, String displayName, String territory, String division, String designation, LocalDate joinedOn) {}
    record Customer(String ownerId, long id, String name, String kind, String locality, boolean listed, String segment) {}
    record Day(String ownerId, LocalDate workDate, String workType, boolean submitted) {}
    record Call(String ownerId, LocalDate workDate, long customerId, String visitTime, String notes) {}
    record Plan(String ownerId, LocalDate workDate, String workType, String town, String jointWith, String status) {}
    record Target(String ownerId, LocalDate workDate, long customerId) {}
    record Claim(String ownerId, String kind, String category, LocalDate startDate, LocalDate endDate, BigDecimal amount, String status) {}
    record Trend(String ownerId, String month, int fieldDays, int doctors, int chemists) {}
    record Snapshot(List<Member> members, List<Customer> customers, List<Day> days, List<Call> calls,
                    List<Plan> plans, List<Target> targets, List<Claim> claims, List<Trend> trends) {}

    // Repeatable read keeps related totals consistent if a rep submits while the dashboard loads.
    @GetMapping("/{month}")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Snapshot month(Principal principal, @PathVariable YearMonth month) {
        if (month.getYear() < 1 || month.getYear() > 9999) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        // A regional manager sees area managers and their reps. No caller-supplied employee IDs.
        var members = db.sql("""
                select username, display_name, territory, division, designation, joined_on
                from employee where username = :user or manager_id = :user
                   or manager_id in (select username from employee where manager_id = :user)
                order by display_name
                """).param("user", principal.getName()).query(Member.class).list();
        if (members.isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var owners = members.stream().map(Member::username).toList();
        var customers = db.sql("""
                select owner_id,id,name,kind,locality,listed,segment from customer
                where owner_id in (:owners) order by name
                """).param("owners", owners).query(Customer.class).list();
        var days = inMonth("select owner_id,work_date,work_type,submitted_at is not null as submitted from daily_report",
                owners, month).query(Day.class).list();
        var calls = inMonth("select owner_id,work_date,customer_id,visit_time,notes from visit", owners, month)
                .query((rs, i) -> new Call(rs.getString(1), rs.getObject(2, LocalDate.class), rs.getLong(3),
                        rs.getTime(4).toLocalTime().toString().substring(0, 5), rs.getString(5))).list();
        var plans = db.sql("""
                select d.owner_id, d.work_date, d.work_type, d.town, d.joint_with, p.status
                from tour_day d join tour_plan p on d.owner_id = p.owner_id and d.month_start = p.month_start
                where d.owner_id in (:owners) and d.month_start = :start order by d.work_date
                """).param("owners", owners).param("start", month.atDay(1)).query(Plan.class).list();
        var targets = inMonth("select owner_id,work_date,customer_id from tour_target", owners, month)
                .query(Target.class).list();
        var claims = db.sql("""
                select owner_id,kind,category,start_date,end_date,amount,status from field_request
                where owner_id in (:owners) and start_date <= :endDate and end_date >= :startDate
                  and (owner_id = :user or status in ('SUBMITTED','APPROVED')) order by start_date
                """).param("owners", owners).param("startDate", month.atDay(1)).param("endDate", month.atEndOfMonth())
                .param("user", principal.getName()).query(Claim.class).list();
        // Group the prior twelve months in SQL so the browser only receives monthly counts.
        var trends = db.sql("""
                select r.owner_id, extract(year from r.work_date), extract(month from r.work_date),
                       count(distinct r.work_date), sum(case when c.kind = 'DOCTOR' then 1 else 0 end),
                       sum(case when c.kind = 'CHEMIST' then 1 else 0 end)
                from daily_report r left join visit v on r.owner_id = v.owner_id and r.work_date = v.work_date
                left join customer c on v.customer_id = c.id and v.owner_id = c.owner_id
                where r.owner_id in (:owners) and r.work_type = 'FIELD' and r.work_date between :first and :last
                group by r.owner_id, extract(year from r.work_date), extract(month from r.work_date)
                """).param("owners", owners).param("first", month.minusMonths(11).atDay(1)).param("last", month.atEndOfMonth())
                .query((rs, i) -> new Trend(rs.getString(1), YearMonth.of(rs.getInt(2), rs.getInt(3)).toString(),
                        rs.getInt(4), rs.getInt(5), rs.getInt(6))).list();
        return new Snapshot(members, customers, days, calls, plans, targets, claims, trends);
    }

    private JdbcClient.StatementSpec inMonth(String select, List<String> owners, YearMonth month) {
        return db.sql(select + " where owner_id in (:owners) and work_date between :startDate and :endDate order by work_date")
                .param("owners", owners).param("startDate", month.atDay(1)).param("endDate", month.atEndOfMonth());
    }
}
