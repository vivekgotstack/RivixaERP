// Exercise the whole journey from draft report to scheduled, completed and reopened task.
package com.rivixa.erp;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Clock;
import java.time.LocalDate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles({"local", "test"})
@Transactional
class FollowUpApiTest {
    @Autowired MockMvc api;
    @Autowired Clock clock;
    @Autowired JdbcClient db;
    private long customer;
    private LocalDate today;

    @BeforeEach
    void prepare() {
        // The manager has a separate directory and no seeded reports, so the queue starts empty.
        today = LocalDate.now(clock);
        customer = db.sql("select min(id) from customer where owner_id = 'manager'").query(Long.class).single();
    }

    private MockHttpServletRequestBuilder save(int version, boolean submit, LocalDate due) {
        return put("/api/reports/{day}", today).with(user("manager")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content("""
                {"version":%d,"submit":%s,"visits":[{"customerId":%d,"visitTime":"10:30",
                  "notes":"Check stock","followUpOn":"%s"}]}
                """.formatted(version, submit, customer, due));
    }

    private MockHttpServletRequestBuilder change(long id, int version, String action, LocalDate due) {
        return patch("/api/follow-ups/{id}", id).with(user("manager")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content("""
                {"version":%d,"action":"%s","dueOn":%s}
                """.formatted(version, action, due == null ? "null" : "\"" + due + "\""));
    }

    @Test
    void onlySubmissionSchedulesAndAnotherRepCannotReadOrChangeIt() throws Exception {
        api.perform(save(0, false, today.plusDays(7))).andExpect(status().isOk());
        api.perform(get("/api/follow-ups").with(user("manager"))).andExpect(jsonPath("$.tasks").isEmpty());
        api.perform(save(1, true, today)).andExpect(status().isOk());
        api.perform(save(1, true, today)).andExpect(status().isConflict());
        api.perform(get("/api/follow-ups?bucket=TODAY").with(user("manager")))
                .andExpect(jsonPath("$.counts.today").value(1)).andExpect(jsonPath("$.tasks[0].notes").value("Check stock"));
        long id = db.sql("select id from follow_up where owner_id = 'manager'").query(Long.class).single();
        api.perform(change(id, 1, "COMPLETE", null).with(user("demo"))).andExpect(status().isConflict());
        api.perform(get("/api/customers/{id}/history", customer).with(user("demo")))
                .andExpect(jsonPath("$.visits").isEmpty());

        // Two tabs start with version 1. A successful reschedule makes the second tab stale.
        api.perform(change(id, 1, "RESCHEDULE", today.minusDays(1))).andExpect(status().isBadRequest());
        api.perform(change(id, 1, "RESCHEDULE", today.plusDays(3))).andExpect(status().isNoContent());
        api.perform(change(id, 1, "COMPLETE", null)).andExpect(status().isConflict());
        api.perform(change(id, 2, "COMPLETE", null)).andExpect(status().isNoContent());
        api.perform(get("/api/follow-ups?bucket=DONE").with(user("manager")))
                .andExpect(jsonPath("$.tasks[0].dueOn").value(today.plusDays(3).toString()));
        api.perform(get("/api/customers/{id}/history", customer).with(user("manager")))
                .andExpect(jsonPath("$.visits[0].completed").value(true));
        api.perform(change(id, 3, "REOPEN", null)).andExpect(status().isNoContent());
        api.perform(get("/api/insights/overview").with(user("manager"))).andExpect(jsonPath("$.dueToday").value(0));
        api.perform(get("/api/follow-ups?bucket=UPCOMING").with(user("manager")))
                .andExpect(jsonPath("$.tasks[0].version").value(4));
    }

    @Test
    void sameDayHistoryUsesTimeToAvoidRepeatsBetweenPages() throws Exception {
        db.sql("insert into daily_report(owner_id, work_date, version, submitted_at) values ('manager', ?, 1, current_timestamp)")
                .param(today).update();
        for (int hour = 8; hour <= 18; hour++) {
            db.sql("insert into visit(owner_id, work_date, customer_id, visit_time, notes) values ('manager', ?, ?, ?, ?)")
                    .params(today, customer, java.time.LocalTime.of(hour, 0), "Call " + hour).update();
        }
        var path = "/api/customers/" + customer + "/history";
        api.perform(get(path).with(user("manager"))).andExpect(jsonPath("$.visits.length()").value(10))
                .andExpect(jsonPath("$.visits[9].notes").value("Call 9"))
                .andExpect(jsonPath("$.next").value(today + "T09:00:00"));
        api.perform(get(path).param("before", today + "T09:00:00").with(user("manager")))
                .andExpect(jsonPath("$.visits.length()").value(1)).andExpect(jsonPath("$.visits[0].notes").value("Call 8"));
    }
}
