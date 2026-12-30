// Apply leave and expense rules from draft creation through manager review.
package com.rivixa.erp.requests;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class RequestService {
    private final JdbcClient db;
    private final Clock clock;

    RequestService(JdbcClient db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    record Item(long id, String repName, String kind, String category, LocalDate startDate, LocalDate endDate,
                BigDecimal amount, String remarks, int version, String status, String feedback) {}

    List<Item> list(String user, boolean inbox) {
        // The inbox is limited to direct reports. The personal view includes private drafts.
        String scope = inbox ? "e.manager_id = ? and r.status = 'SUBMITTED'" : "r.owner_id = ?";
        return db.sql("""
                select r.id, e.display_name as rep_name, r.kind, r.category, r.start_date, r.end_date,
                       r.amount, r.remarks, r.version, r.status, r.feedback
                from field_request r join employee e on e.username = r.owner_id where
                """ + scope + " order by r.start_date desc, r.id desc").param(user).query(Item.class).list();
    }

    @Transactional
    public void save(String owner, RequestController.Edit edit) {
        boolean leave = edit.kind() == RequestController.Kind.LEAVE;
        if ((edit.id() == null) != (edit.version() == 0)) throw stale();
        if (leave) {
            if (!Set.of("Casual", "Sick", "Earned", "Unpaid").contains(edit.category())
                    || edit.amount() != null || edit.endDate().isBefore(edit.startDate())
                    || edit.endDate().isAfter(edit.startDate().plusDays(365))) {
                throw invalid("Choose a leave type and a valid date range of up to one year.");
            }
        } else if (!Set.of("Travel", "Meals", "Lodging", "Daily allowance", "Other").contains(edit.category())
                || edit.amount() == null || !edit.startDate().equals(edit.endDate())
                || edit.startDate().isAfter(LocalDate.now(clock))) {
            throw invalid("Enter a valid expense category, amount and date up to today.");
        }

        // Serialize requests for this employee so simultaneous submissions cannot reserve overlapping leave.
        db.sql("select username from employee where username = ? for update").param(owner).query(String.class).single();
        if (edit.id() != null && db.sql("""
                select count(*) from field_request where id = ? and owner_id = ? and version = ?
                  and kind = ? and status in ('DRAFT','RETURNED')
                """).params(edit.id(), owner, edit.version(), edit.kind().name()).query(Integer.class).single() == 0) {
            throw stale();
        }
        if (edit.submit()) requireManager(owner);
        if (leave && edit.submit()) {
            // Two ranges overlap if each starts on or before the other one ends.
            boolean overlap = db.sql("""
                    select count(*) from field_request where owner_id = ? and kind = 'LEAVE'
                    and status in ('SUBMITTED','APPROVED') and start_date <= ? and end_date >= ?
                    """).params(owner, edit.endDate(), edit.startDate()).query(Integer.class).single() > 0;
            if (overlap) throw invalid("These dates overlap an approved or pending leave request.");
            if (hasReport(owner, edit.startDate(), edit.endDate())) {
                throw invalid("A daily report already exists for these dates.");
            }
        }

        String status = edit.submit() ? "SUBMITTED" : "DRAFT";
        OffsetDateTime sent = edit.submit() ? OffsetDateTime.now(clock) : null;
        if (edit.id() == null) {
            db.sql("""
                    insert into field_request (owner_id,kind,category,start_date,end_date,amount,remarks,status,submitted_at)
                    values (?,?,?,?,?,?,?,?,?)
                    """).params(owner, edit.kind().name(), edit.category(), edit.startDate(), edit.endDate())
                    .param(edit.amount()).params(edit.remarks().strip(), status).param(sent).update();
        } else {
            int changed = db.sql("""
                    update field_request set category = ?, start_date = ?, end_date = ?, amount = ?, remarks = ?,
                      status = ?, submitted_at = ?, version = version + 1, feedback = '', reviewed_by = null, reviewed_at = null
                    where id = ? and owner_id = ? and version = ? and kind = ? and status in ('DRAFT','RETURNED')
                    """).params(edit.category(), edit.startDate(), edit.endDate()).param(edit.amount())
                    .params(edit.remarks().strip(), status).param(sent)
                    .params(edit.id(), owner, edit.version(), edit.kind().name()).update();
            if (changed != 1) throw stale();
        }
    }

    @Transactional
    public void submitExpenses(String owner, RequestController.Batch batch) {
        requireManager(owner);
        // Each update must match its expected version. One stale row rolls the entire month back.
        var now = OffsetDateTime.now(clock);
        for (var row : batch.drafts()) {
            int changed = db.sql("""
                    update field_request set status = 'SUBMITTED', version = version + 1, submitted_at = ?
                    where owner_id = ? and id = ? and version = ? and status = 'DRAFT' and kind = 'EXPENSE'
                      and start_date between ? and ?
                    """).params(now, owner, row.id(), row.version(), batch.month().atDay(1), batch.month().atEndOfMonth()).update();
            if (changed != 1) throw stale();
        }
    }

    private void requireManager(String owner) {
        if (!db.sql("""
                select count(*) from employee e join employee m on e.manager_id = m.username
                where e.username = ? and m.enabled = true
                """).param(owner).query(Integer.class).single().equals(1)) {
            throw invalid("An active manager must be assigned before submission.");
        }
    }

    void discard(String owner, long id, int version) {
        if (db.sql("delete from field_request where owner_id = ? and id = ? and version = ? and status = 'DRAFT'")
                .params(owner, id, version).update() != 1) throw stale();
    }

    @Transactional
    public void review(String manager, long id, RequestController.Decision decision) {
        if (!decision.approve() && decision.feedback().isBlank()) throw invalid("Enter a reason for the return.");
        // Lock the employee and request together. An approved leave must never overlap a daily report.
        record Subject(String ownerId, String kind, LocalDate startDate, LocalDate endDate) {}
        var subject = db.sql("""
                select r.owner_id, r.kind, r.start_date, r.end_date from employee e
                join field_request r on e.username = r.owner_id
                where r.id = ? and e.manager_id = ? and r.version = ? and r.status = 'SUBMITTED' for update
                """).params(id, manager, decision.version()).query(Subject.class).optional().orElseThrow(RequestService::stale);
        if (decision.approve() && subject.kind().equals("LEAVE")
                && hasReport(subject.ownerId(), subject.startDate(), subject.endDate())) {
            throw invalid("A report now exists for these dates. Return the request for correction.");
        }
        int changed = db.sql("""
                update field_request set status = ?, version = version + 1, feedback = ?, reviewed_by = ?,
                    reviewed_at = current_timestamp where id = ? and version = ? and status = 'SUBMITTED'
                    and owner_id in (select username from employee where manager_id = ?)
                """).params(decision.approve() ? "APPROVED" : "RETURNED", decision.feedback().strip(),
                        manager, id, decision.version(), manager).update();
        if (changed != 1) throw stale();
    }

    private boolean hasReport(String owner, LocalDate start, LocalDate end) {
        return db.sql("select count(*) from daily_report where owner_id = ? and work_date between ? and ?")
                .params(owner, start, end).query(Integer.class).single() > 0;
    }

    private static ResponseStatusException stale() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Request has changed or is unavailable. Refresh the list.");
    }

    private static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
