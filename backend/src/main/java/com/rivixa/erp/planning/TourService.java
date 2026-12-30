package com.rivixa.erp.planning;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class TourService {
    private final JdbcClient db;

    TourService(JdbcClient db) {
        this.db = db;
    }

    private static final String SELECT_PLAN = """
            select p.owner_id, e.display_name, p.month_start, p.version, p.status, p.feedback,
                   d.work_date, d.work_type, d.town, d.joint_with, t.customer_id
            from tour_plan p join employee e on e.username = p.owner_id
            left join tour_day d on d.owner_id = p.owner_id and d.month_start = p.month_start
            left join tour_target t on t.owner_id = d.owner_id and t.work_date = d.work_date
            """;

    TourPlan plan(String owner, YearMonth month) {
        var result = read(db.sql(SELECT_PLAN + "where p.owner_id = ? and p.month_start = ? order by d.work_date")
                .params(owner, month.atDay(1)));
        return result.isEmpty() ? new TourPlan(owner, "", month, 0, "DRAFT", "", List.of()) : result.getFirst();
    }

    List<TourPlan> pending(String manager) {
        return read(db.sql(SELECT_PLAN + """
                where e.manager_id = ? and p.status = 'SUBMITTED'
                order by p.submitted_at, p.owner_id, d.work_date
                """).param(manager));
    }

    private List<TourPlan> read(JdbcClient.StatementSpec query) {
        record Key(String owner, YearMonth month) {}
        var plans = new LinkedHashMap<Key, TourPlan>();
        query.query(rs -> {
            var month = YearMonth.from(rs.getObject("month_start", LocalDate.class));
            var key = new Key(rs.getString("owner_id"), month);
            if (!plans.containsKey(key)) {
                plans.put(key, new TourPlan(key.owner(), rs.getString("display_name"), month,
                        rs.getInt("version"), rs.getString("status"), rs.getString("feedback"), new ArrayList<>()));
            }
            var date = rs.getObject("work_date", LocalDate.class);
            if (date != null) {
                var days = plans.get(key).days();
                if (days.isEmpty() || !days.getLast().date().equals(date)) {
                    days.add(new TourPlan.Day(date, TourPlan.WorkType.valueOf(rs.getString("work_type")),
                            rs.getString("town"), rs.getString("joint_with"), new ArrayList<>()));
                }
                if (rs.getObject("customer_id") != null) days.getLast().customerIds().add(rs.getLong("customer_id"));
            }
        });
        return List.copyOf(plans.values());
    }

    @Transactional
    public TourPlan save(String owner, YearMonth month, TourController.Edit edit) {
        var dates = new HashSet<LocalDate>();
        var allowed = new HashSet<>(db.sql("select id from customer where owner_id = ? and listed = true")
                .param(owner).query(Long.class).list());
        for (var day : edit.days()) {
            if (!month.equals(YearMonth.from(day.date())) || !dates.add(day.date())) {
                throw invalid("Use each date in the selected month only once.");
            }
            if (!allowed.containsAll(day.customerIds()) || new HashSet<>(day.customerIds()).size() != day.customerIds().size()) {
                throw invalid("Choose each listed customer from your directory once per day.");
            }
            if (day.workType() == TourPlan.WorkType.FIELD ? day.town().isBlank()
                    : !day.town().isEmpty() || !day.jointWith().isEmpty() || !day.customerIds().isEmpty()) {
                throw invalid("A town is required for field days. Leave travel details empty on other days.");
            }
        }
        if (edit.submit()) {
            if (dates.isEmpty()) throw invalid("Plan at least one day before submitting.");
            if (!db.sql("select manager_id is not null from employee where username = ?")
                    .param(owner).query(Boolean.class).single()) {
                throw invalid("A manager must be assigned before submission.");
            }
        }

        var start = month.atDay(1);
        String status = edit.submit() ? "SUBMITTED" : "DRAFT";
        if (edit.version() == 0) {
            try {
                db.sql("""
                        insert into tour_plan(owner_id, month_start, version, status, submitted_at)
                        values (?, ?, 1, ?, case when ? then current_timestamp else null end)
                        """).params(owner, start, status, edit.submit()).update();
            } catch (DuplicateKeyException conflict) {
                throw stalePlan();
            }
        } else {
            int updated = db.sql("""
                    update tour_plan set version = version + 1, status = ?,
                        submitted_at = case when ? then current_timestamp else null end,
                        reviewed_by = null, reviewed_at = null, feedback = ''
                    where owner_id = ? and month_start = ? and version = ? and status in ('DRAFT','RETURNED')
                    """).params(status, edit.submit(), owner, start, edit.version()).update();
            if (updated != 1) throw stalePlan();
            db.sql("delete from tour_day where owner_id = ? and month_start = ?").params(owner, start).update();
        }
        for (var day : edit.days()) {
            db.sql("""
                    insert into tour_day(owner_id, month_start, work_date, work_type, town, joint_with)
                    values (?, ?, ?, ?, ?, ?)
                    """).params(owner, start, day.date(), day.workType().name(), day.town().strip(),
                            day.jointWith().strip()).update();
            for (long customer : day.customerIds()) {
                db.sql("insert into tour_target(owner_id, work_date, customer_id) values (?, ?, ?)")
                        .params(owner, day.date(), customer).update();
            }
        }
        return plan(owner, month);
    }

    @Transactional
    public void review(String manager, YearMonth month, TourController.Review review) {
        if (!review.approve() && review.feedback().isBlank()) throw invalid("Explain what needs to change.");
        // Check assignment and state in the write itself so a second decision cannot win.
        int changed = db.sql("""
                update tour_plan set status = ?, version = version + 1, feedback = ?,
                        reviewed_at = current_timestamp, reviewed_by = ?
                where owner_id = ? and month_start = ? and version = ? and status = 'SUBMITTED'
                  and owner_id in (select username from employee where manager_id = ?)
                """).params(review.approve() ? "APPROVED" : "RETURNED", review.feedback().strip(),
                        manager, review.owner(), month.atDay(1), review.version(), manager).update();
        if (changed != 1) throw stalePlan();
    }

    private static ResponseStatusException stalePlan() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "This plan is no longer available for this action. Reload to check it.");
    }

    private static ResponseStatusException invalid(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }
}
