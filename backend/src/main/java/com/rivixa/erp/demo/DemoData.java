// Populate an empty development database with a fictional team, customers and visits.
package com.rivixa.erp.demo;

import com.rivixa.erp.reporting.ReportSubmitted;
import org.springframework.context.ApplicationEventPublisher;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Fictional accounts and visits for local development. */
@Component
// Production bootstraps a separate administrator in EmployeeController.
@Profile({"demo", "local"})
class DemoData implements ApplicationRunner {
    private final JdbcClient db;
    private final PasswordEncoder passwords;
    private final Clock clock;

    private final ApplicationEventPublisher events;

    DemoData(JdbcClient db, PasswordEncoder passwords, Clock clock, ApplicationEventPublisher events) {
        this.events = events;
        this.db = db;
        this.passwords = passwords;
        this.clock = clock;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        // A restart must preserve any records already saved in the local PostgreSQL database.
        if (db.sql("select count(*) from employee").query(Long.class).single() != 0) return;

        db.sql("""
                insert into employee (username, password_hash, display_name, territory)
                values ('manager', ?, 'Mira Jain', 'Lucknow')
                """).param(passwords.encode("rivixa-demo")).update();
        db.sql("""
                insert into employee (username, password_hash, display_name, territory, manager_id)
                values ('demo', ?, 'Aarav Sharma', 'Lucknow', 'manager')
                """)
                .param(passwords.encode("rivixa-demo")).update();
        db.sql("""
                insert into customer (owner_id, name, kind, locality) values
                ('demo', 'Dr. Naina Kapoor', 'DOCTOR', 'Gomti Nagar'),
                ('demo', 'Vista Pharmacy', 'CHEMIST', 'Hazratganj'),
                ('demo', 'Dr. Kabir Mehta', 'DOCTOR', 'Hazratganj'),
                ('demo', 'Dr. Isha Verma', 'DOCTOR', 'Aliganj'),
                ('demo', 'Green Cross Chemist', 'CHEMIST', 'Aliganj'),
                ('demo', 'Dr. Rohan Sinha', 'DOCTOR', 'Indira Nagar'),
                ('demo', 'Dr. Meera Rao', 'DOCTOR', 'Indira Nagar'),
                ('demo', 'City Care Pharmacy', 'CHEMIST', 'Gomti Nagar'),
                ('manager', 'Dr. Sara Roy', 'DOCTOR', 'Lucknow'),
                ('manager', 'Metro Pharmacy', 'CHEMIST', 'Lucknow')
                """).update();

        // Build the sample week relative to today so the dashboard stays useful.
        var today = LocalDate.now(clock);
        db.sql("update employee set joined_on = ?").param(today.minusDays(10)).update();
        db.sql("update employee set designation = 'ASM', administrator = true where username = 'manager'").update();
        db.sql("update customer set segment = 'A' where locality = 'Gomti Nagar'").update();
        db.sql("update customer set segment = 'B' where locality = 'Hazratganj'").update();
        db.sql("update customer set segment = 'C' where locality = 'Aliganj'").update();
        db.sql("update customer set listed = false where name = 'Dr. Meera Rao'").update();
        db.sql("""
                insert into team_post(author,kind,title,body) values
                ('manager','BULLETIN','Monthly tour plans','Select the doctors and chemists for each field day before submitting the plan for next month.'),
                ('manager','BULLETIN','Expense review','Include the route and purpose when submitting a travel claim.')
                """).update();
        db.sql("""
                insert into field_request(owner_id,kind,category,start_date,end_date,amount,remarks,status,submitted_at)
                values ('demo','EXPENSE','Travel',?,?,340.00,'Gomti Nagar to Aliganj round trip','SUBMITTED',current_timestamp)
                """).params(today.minusDays(1), today.minusDays(1)).update();
        db.sql("insert into tour_plan (owner_id, month_start, version, status) values ('demo', ?, 1, 'DRAFT')")
                .param(today.withDayOfMonth(1)).update();
        db.sql("insert into tour_day values ('demo', ?, ?, 'FIELD', 'Lucknow', 'Mira Jain')")
                .params(today.withDayOfMonth(1), today).update();

        var ids = db.sql("select id from customer where owner_id = 'demo' order by id").query(Long.class).list();
        for (int index : new int[]{0, 1, 2, 4}) {
            db.sql("insert into tour_target values ('demo', ?, ?)").params(today, ids.get(index)).update();
        }
        String[] notes = {"Left product literature", "Reviewed stock availability",
                "Follow up next week", "Discussed the new visual aid"};
        // Two days ago the rep promised three next steps. Include each urgency on a fresh demo.
        String[] tasks = {"Send the requested product brochure", "Confirm shelf availability",
                "Arrange a joint visit with the area manager"};
        int[] counts = {4, 6, 5, 7, 3, 6, 5};
        for (int i = 0; i < counts.length; i++) {
            LocalDate day = today.minusDays(i);
            OffsetDateTime submitted = i == 0 ? null : day.atTime(18, 0).atZone(clock.getZone()).toOffsetDateTime();
            db.sql("insert into daily_report(owner_id,work_date,version,submitted_at) values ('demo', ?, 1, ?)").param(day).param(submitted).update();
            for (int n = 0; n < counts[i]; n++) {
                boolean scheduled = i == 2 && n < tasks.length;
                String note = scheduled ? tasks[n] : i == 0 ? notes[n] : "";
                db.sql("""
                        insert into visit(owner_id, work_date, customer_id, visit_time, notes, follow_up_on)
                        values ('demo', ?, ?, ?, ?, ?)
                        """).params(day, ids.get(n), LocalTime.of(9, 15).plusMinutes(55L * n), note)
                        .param(scheduled ? today.plusDays(n * n - 1L) : null).update();
            }
            if (i == 2) events.publishEvent(new ReportSubmitted("demo", day));
        }
    }
}
