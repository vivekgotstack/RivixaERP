// Test login, data ownership and the daily report lifecycle through HTTP.
package com.rivixa.erp;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.jayway.jsonpath.JsonPath;
import java.time.Clock;
import java.time.LocalDate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles({"local", "test"})
class ReportApiTest {
    @Autowired MockMvc api;
    @Autowired Clock clock;
    @Autowired JdbcClient db;

    private long customer;
    private LocalDate day;

    @BeforeEach
    void prepare() {
        // Use a day outside the seeded demo week so tests do not rewrite sample visits.
        day = LocalDate.now(clock).minusDays(12);
        db.sql("delete from visit where owner_id = 'demo' and work_date = ?").param(day).update();
        db.sql("delete from daily_report where owner_id = 'demo' and work_date = ?").param(day).update();
        customer = db.sql("select min(id) from customer where owner_id = 'demo'").query(Long.class).single();
    }

    private String visit() {
        return """
                {"customerId":%d,"visitTime":"09:30","notes":"Follow up next week"}
                """.formatted(customer);
    }

    private MockHttpServletRequestBuilder save(int version, boolean submit, String visits) {
        return put("/api/reports/{day}", day).with(user("demo").roles("EMPLOYEE")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"version":%d,"submit":%s,"visits":[%s]}
                        """.formatted(version, submit, visits));
    }

    @Test
    void loginSessionAndLogout() throws Exception {
        api.perform(get("/api/customers")).andExpect(status().isUnauthorized());
        // The browser gets its login CSRF token from the public session endpoint.
        var anonymous = api.perform(get("/api/session")).andExpect(status().isOk()).andReturn();
        var browser = (MockHttpSession) anonymous.getRequest().getSession(false);
        String token = JsonPath.read(anonymous.getResponse().getContentAsString(), "$.csrf");
        api.perform(post("/api/login").with(csrf()).param("username", "demo").param("password", "incorrect"))
                .andExpect(status().isUnauthorized());
        var login = api.perform(post("/api/login").session(browser).header("X-CSRF-TOKEN", token)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .param("username", "demo").param("password", "rivixa-demo"))
                .andExpect(status().isNoContent()).andReturn();
        var session = (MockHttpSession) login.getRequest().getSession(false);
        var profile = api.perform(get("/api/session").session(session))
                .andExpect(jsonPath("$.user.territory").value("Lucknow"))
                .andExpect(jsonPath("$.user.hasManager").value(true))
                .andExpect(jsonPath("$.user.managesTeam").value(false)).andReturn();
        String refreshed = JsonPath.read(profile.getResponse().getContentAsString(), "$.csrf");
        api.perform(get("/api/customers").session(session)).andExpect(jsonPath("$[0].name").isNotEmpty());
        api.perform(put("/api/reports/{day}", day).session(session)).andExpect(status().isForbidden());
        api.perform(post("/api/logout").session(session).header("X-CSRF-TOKEN", refreshed)).andExpect(status().isNoContent());
    }

    @Test
    void onlyCurrentDraftCanChangeAndSubmissionIsFinal() throws Exception {
        api.perform(save(0, false, visit())).andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));
        api.perform(save(0, false, visit())).andExpect(status().isConflict());
        api.perform(save(1, false, visit())).andExpect(jsonPath("$.version").value(2));
        api.perform(save(1, true, visit())).andExpect(status().isConflict());
        api.perform(save(2, true, visit())).andExpect(jsonPath("$.submittedAt").isNotEmpty());
        api.perform(save(3, false, "")).andExpect(status().isConflict());
        api.perform(get("/api/reports").param("ending", day.toString()).with(user("demo").roles("EMPLOYEE")))
                .andExpect(jsonPath("$[0].visits[0].visitTime").value("09:30"))
                .andExpect(jsonPath("$[0].submittedAt").isNotEmpty());
    }

    @Test
    void scopesCustomersAndReportsToTheSignedInRep() throws Exception {
        api.perform(save(0, false, visit())).andExpect(status().isOk());
        api.perform(get("/api/reports").param("ending", day.toString()).with(user("other").roles("EMPLOYEE")))
                .andExpect(content().json("[]"));
        api.perform(save(0, false, visit()).with(user("other").roles("EMPLOYEE"))).andExpect(status().isBadRequest());
    }

    @Test
    void rejectedDuplicateLeavesThePreviousVersionIntact() throws Exception {
        api.perform(save(0, false, visit())).andExpect(status().isOk());
        api.perform(save(1, true, visit() + "," + visit())).andExpect(status().isBadRequest());
        api.perform(save(1, true, visit())).andExpect(status().isOk());
    }

    @Test
    void rejectsInvalidVisitsAndEmptyOrFutureSubmissions() throws Exception {
        api.perform(save(0, true, "")).andExpect(status().isBadRequest());
        api.perform(save(0, true, "null")).andExpect(status().isBadRequest());
        api.perform(save(0, false, visit().replace("09:30", "32:00"))).andExpect(status().isBadRequest());
        day = LocalDate.now(clock).plusDays(1);
        api.perform(save(0, false, visit())).andExpect(status().isBadRequest());
    }
}
