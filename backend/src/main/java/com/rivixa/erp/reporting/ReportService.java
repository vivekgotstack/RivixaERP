// Read daily reports and save a rep’s visits and follow-ups as one transaction.
package com.rivixa.erp.reporting;

import com.rivixa.erp.directory.CustomerDirectory;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class ReportService {
    private final JdbcClient db;
    private final CustomerDirectory customers;
    private final Clock clock;
    private final JdbcTemplate batch;
    private final ApplicationEventPublisher events;

    ReportService(JdbcClient db, CustomerDirectory customers, Clock clock, JdbcTemplate batch,
                  ApplicationEventPublisher events) {
        this.batch = batch;
        this.events = events;
        this.db = db;
        this.customers = customers;
        this.clock = clock;
    }

    enum WorkType { FIELD, OFFICE }

    record Report(LocalDate day, int version, OffsetDateTime submittedAt, WorkType workType, List<Visit> visits) {}

    List<Report> week(String owner, LocalDate ending) {
        var reports = new LinkedHashMap<LocalDate, Report>();
        // Read header and visits in one snapshot, including drafts with zero visits.
        db.sql("""
                select r.work_date, r.version, r.submitted_at, r.work_type, v.customer_id, v.visit_time, v.notes, v.follow_up_on
                from daily_report r left join visit v
                  on r.owner_id = v.owner_id and r.work_date = v.work_date
                where r.owner_id = ? and r.work_date between ? and ?
                order by r.work_date, v.visit_time, v.customer_id
                """).params(owner, ending.minusDays(6), ending).query(rs -> {
                    var day = rs.getObject("work_date", LocalDate.class);
                    var submitted = rs.getObject("submitted_at", OffsetDateTime.class);
                    int version = rs.getInt("version");
                    var workType = WorkType.valueOf(rs.getString("work_type"));
                    var report = reports.computeIfAbsent(day, key -> new Report(key, version,
                            submitted, workType, new ArrayList<>()));
                    if (rs.getObject("customer_id") != null) {
                        report.visits().add(new Visit(rs.getLong("customer_id"),
                                rs.getObject("visit_time", LocalTime.class), rs.getString("notes"),
                                rs.getObject("follow_up_on", LocalDate.class)));
                    }
                });
        return List.copyOf(reports.values());
    }

    @Transactional
    public Report save(String owner, LocalDate day, int version, boolean submit, List<Visit> visits, WorkType workType) {
        if (day.isAfter(LocalDate.now(clock))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose today or an earlier date.");
        }
        if (workType == WorkType.OFFICE && !visits.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only field days can have visits.");
        }
        if (submit && workType == WorkType.FIELD && visits.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Add a visit before submitting.");
        }
        // The task reuses the visit notes so the rep only enters the next step once.
        for (var visit : visits) {
            if (visit.followUpOn() != null && (visit.followUpOn().isBefore(day)
                    || visit.followUpOn().getYear() > 9999 || visit.notes().isBlank())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Add a next step in Notes and choose a follow-up date on or after the visit.");
            }
        }
        var ids = visits.stream().map(Visit::customerId).collect(Collectors.toSet());
        if (!customers.ownsAll(owner, ids, false)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a customer from your directory.");
        }

        // Leave approval takes the same employee lock, so the two checks cannot race.
        db.sql("select username from employee where username = ? for update").param(owner).query(String.class).single();
        if (db.sql("""
                select count(*) from field_request where owner_id = ? and kind = 'LEAVE'
                and status = 'APPROVED' and ? between start_date and end_date
                """).params(owner, day).query(Integer.class).single() > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "You have approved leave on this day.");
        }
        var submittedAt = submit ? OffsetDateTime.now(clock) : null;
        // Claim the version before reading the previous visits. A competing edit loses with HTTP 409.
        if (version == 0) {
            try {
                db.sql("insert into daily_report(owner_id, work_date, version, submitted_at, work_type) values (?, ?, 1, ?, ?)")
                        .params(owner, day).param(submittedAt).param(workType.name()).update();
            } catch (DuplicateKeyException ex) {
                throw staleDraft();
            }
        } else {
            int updated = db.sql("""
                    update daily_report set version = version + 1, submitted_at = ?, work_type = ?
                    where owner_id = ? and work_date = ? and version = ? and submitted_at is null
                    """).param(submittedAt).params(workType.name(), owner, day, version).update();
            if (updated != 1) throw staleDraft();
        }

        // Compare against the saved day only after acquiring its version. New days need no lookup.
        var previous = version == 0 ? List.<Visit>of() : db.sql("""
                select customer_id, visit_time, notes, follow_up_on from visit where owner_id = ? and work_date = ?
                """).params(owner, day).query(Visit.class).list();
        apply(owner, day, VisitChanges.between(previous, visits));

        // Synchronous listeners run before commit. If a follow-up fails, this report stays editable.
        if (submit) events.publishEvent(new ReportSubmitted(owner, day));
        return new Report(day, version + 1, submittedAt, workType, visits);
    }

    // JDBC batches send one group per operation. An unchanged submission only updates its header.
    private void apply(String owner, LocalDate day, VisitChanges changes) {
        if (!changes.removed().isEmpty()) {
            batch.batchUpdate("delete from visit where owner_id = ? and work_date = ? and customer_id = ? and visit_time = ?",
                    changes.removed().stream().map(v -> new Object[]{owner, day, v.customerId(), v.visitTime()}).toList());
        }
        if (!changes.added().isEmpty()) {
            batch.batchUpdate("""
                    insert into visit(owner_id, work_date, customer_id, visit_time, notes, follow_up_on)
                    values (?, ?, ?, ?, ?, ?)
                    """, changes.added().stream().map(v -> new Object[]{owner, day, v.customerId(), v.visitTime(),
                            v.notes(), v.followUpOn()}).toList());
        }
        if (!changes.edited().isEmpty()) {
            batch.batchUpdate("""
                    update visit set notes = ?, follow_up_on = ?
                    where owner_id = ? and work_date = ? and customer_id = ? and visit_time = ?
                    """, changes.edited().stream().map(v -> new Object[]{v.notes(), v.followUpOn(), owner, day,
                            v.customerId(), v.visitTime()}).toList());
        }
    }

    private static ResponseStatusException staleDraft() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Report changed or already submitted. Reload to review it.");
    }
}
