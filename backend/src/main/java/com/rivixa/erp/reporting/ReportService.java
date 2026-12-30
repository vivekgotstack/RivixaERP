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

    ReportService(JdbcClient db, CustomerDirectory customers, Clock clock) {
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
                select r.work_date, r.version, r.submitted_at, r.work_type, v.customer_id, v.visit_time, v.notes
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
                                rs.getObject("visit_time", LocalTime.class), rs.getString("notes")));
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
        var allowed = customers.forRep(owner).stream().map(CustomerDirectory.Customer::id).collect(Collectors.toSet());
        if (visits.stream().anyMatch(visit -> !allowed.contains(visit.customerId()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a customer from your directory.");
        }

        db.sql("select username from employee where username = ? for update").param(owner).query(String.class).single();
        if (db.sql("""
                select count(*) from field_request where owner_id = ? and kind = 'LEAVE'
                and status = 'APPROVED' and ? between start_date and end_date
                """).params(owner, day).query(Integer.class).single() > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "You have approved leave on this day.");
        }
        var submittedAt = submit ? OffsetDateTime.now(clock) : null;
        // Claim the version before replacing the visit list. A competing save must reload.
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
            db.sql("delete from visit where owner_id = ? and work_date = ?").params(owner, day).update();
        }

        try {
            for (var visit : visits) {
                db.sql("""
                        insert into visit(owner_id, work_date, customer_id, visit_time, notes)
                        values (?, ?, ?, ?, ?)
                        """).params(owner, day, visit.customerId(), visit.visitTime(), visit.notes()).update();
            }
        } catch (DuplicateKeyException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This customer already has a visit at that time.");
        }
        return new Report(day, version + 1, submittedAt, workType, visits);
    }

    private static ResponseStatusException staleDraft() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Report changed or already submitted. Reload to review it.");
    }
}
