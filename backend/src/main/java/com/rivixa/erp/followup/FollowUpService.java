// Turn submitted visits into private tasks and manage their due dates and completion.
package com.rivixa.erp.followup;

import com.rivixa.erp.reporting.ReportSubmitted;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class FollowUpService {
    private static final int PAGE_SIZE = 20;
    private final JdbcClient db;
    private final Clock clock;

    FollowUpService(JdbcClient db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    // MANDATORY prevents accidental use outside the transaction that saved the visits.
    @EventListener
    @Transactional(propagation = Propagation.MANDATORY)
    public void schedule(ReportSubmitted report) {
        db.sql("""
                insert into follow_up(owner_id, work_date, customer_id, visit_time, due_on)
                select owner_id, work_date, customer_id, visit_time, follow_up_on
                from visit where owner_id = ? and work_date = ? and follow_up_on is not null
                """).params(report.owner(), report.day()).update();
    }

    enum Bucket { OPEN, OVERDUE, TODAY, UPCOMING, DONE }
    record Counts(int overdue, int today, int upcoming, int done) {}
    record Task(long id, int version, long customerId, String name, String kind, String locality,
                LocalDate workDate, LocalDate dueOn, String notes) {}
    record Queue(Counts counts, List<Task> tasks, int page, int pages, LocalDate today) {}

    // Count and read from one snapshot so a concurrent completion cannot shift the final page.
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Queue list(String owner, Bucket bucket, int page) {
        var today = LocalDate.now(clock);
        var counts = db.sql("""
                select count(case when completed_at is null and due_on < :today then 1 end) as overdue,
                       count(case when completed_at is null and due_on = :today then 1 end) as today,
                       count(case when completed_at is null and due_on > :today then 1 end) as upcoming,
                       count(completed_at) as done
                from follow_up where owner_id = :owner
                """).param("today", today).param("owner", owner).query(Counts.class).single();
        int size = switch (bucket) {
            case OPEN -> counts.overdue() + counts.today() + counts.upcoming();
            case OVERDUE -> counts.overdue();
            case TODAY -> counts.today();
            case UPCOMING -> counts.upcoming();
            case DONE -> counts.done();
        };
        int pages = Math.max(1, Math.ceilDiv(size, PAGE_SIZE));
        int current = Math.clamp(page, 1, pages);
        if (size == 0) return new Queue(counts, List.of(), current, pages, today);

        // Only enum-selected SQL fragments enter the query. All request values are bound separately.
        String scope = switch (bucket) {
            case OPEN -> "f.completed_at is null";
            case OVERDUE -> "f.completed_at is null and f.due_on < :today";
            case TODAY -> "f.completed_at is null and f.due_on = :today";
            case UPCOMING -> "f.completed_at is null and f.due_on > :today";
            case DONE -> "f.completed_at is not null";
        };
        String order = bucket == Bucket.DONE ? "f.completed_at desc, f.id desc" : "f.due_on, f.id";
        var tasks = db.sql("""
                select f.id, f.version, f.customer_id, c.name, c.kind, c.locality, f.work_date, f.due_on, v.notes
                from follow_up f join customer c on c.owner_id = f.owner_id and c.id = f.customer_id
                join visit v on v.owner_id = f.owner_id and v.work_date = f.work_date
                    and v.customer_id = f.customer_id and v.visit_time = f.visit_time
                where f.owner_id = :owner and
                """ + scope + " order by " + order + " limit :size offset :skip")
                .param("owner", owner).param("today", today).param("size", PAGE_SIZE)
                .param("skip", (current - 1) * PAGE_SIZE).query(Task.class).list();
        return new Queue(counts, tasks, current, pages, today);
    }

    enum Action { COMPLETE, REOPEN, RESCHEDULE }

    // One conditional write checks ownership, the previous state and the version seen by this browser.
    void change(String owner, long id, FollowUpController.Change change) {
        boolean reschedule = change.action() == Action.RESCHEDULE;
        var date = change.dueOn();
        if (reschedule != (date != null) || date != null && (date.isBefore(LocalDate.now(clock)) || date.getYear() > 9999)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "To reschedule, choose today or a future date.");
        }
        String update = switch (change.action()) {
            case COMPLETE -> "completed_at = current_timestamp";
            case REOPEN -> "completed_at = null";
            case RESCHEDULE -> "due_on = :due";
        };
        String required = change.action() == Action.REOPEN ? "is not null" : "is null";
        var query = db.sql("update follow_up set version = version + 1, " + update
                + " where owner_id = :owner and id = :id and version = :version and completed_at " + required)
                .param("owner", owner).param("id", id).param("version", change.version());
        if (reschedule) query.param("due", date);
        if (query.update() != 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Follow-up changed or is unavailable. Refresh the queue.");
        }
    }
}
