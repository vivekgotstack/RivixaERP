// Test approvals, team access, monthly reports and the media failure path.
package com.rivixa.erp;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Clock;
import java.time.LocalDate;
import java.time.YearMonth;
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
import org.springframework.transaction.annotation.Propagation;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles({"local", "test"})
@Transactional
class OperationsApiTest {
    @Autowired MockMvc api;
    @Autowired JdbcClient db;
    @Autowired Clock clock;

    private MockHttpServletRequestBuilder write(String path, String username, String body) {
        return post("/api/" + path).with(user(username)).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    @Test
    void leaveIsScopedVersionedAndExcludesApprovedDaysFromReporting() throws Exception {
        var day = LocalDate.now(clock).minusDays(15);
        String leave = """
                {"version":0,"kind":"LEAVE","category":"Casual","startDate":"%s","endDate":"%s",
                 "remarks":"Family visit","submit":true}
                """.formatted(day, day);
        api.perform(write("requests", "demo", leave)).andExpect(status().isNoContent());
        api.perform(write("requests", "demo", leave)).andExpect(status().isBadRequest());
        long id = db.sql("select id from field_request where kind = 'LEAVE'").query(Long.class).single();
        String review = "requests/" + id + "/review";
        String decision = """
                {"version":1,"approve":true,"feedback":""}
                """;
        api.perform(write(review, "demo", decision)).andExpect(status().isConflict());
        api.perform(write(review, "manager", decision)).andExpect(status().isNoContent());
        api.perform(write(review, "manager", decision)).andExpect(status().isConflict());
        api.perform(put("/api/reports/" + day).with(user("demo")).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"workType\":\"OFFICE\",\"visits\":[],\"submit\":true}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void canSaveAndSubmitExpenseWithoutAllowingForeignEdits() throws Exception {
        String day = LocalDate.now(clock).toString();
        String body = """
                {"kind":"EXPENSE","category":"Meals","amount":"150.50","startDate":"%s","endDate":"%s",
                 "remarks":"Field lunch","version":0,"submit":false}
                """.formatted(day, day);
        api.perform(write("requests", "demo", body)).andExpect(status().isNoContent());
        long id = db.sql("select id from field_request where category = 'Meals'").query(Long.class).single();
        String submit = body.replace("\"version\":0", "\"id\":" + id + ",\"version\":1").replace("false", "true");
        api.perform(write("requests", "manager", submit)).andExpect(status().isConflict());
        api.perform(write("requests", "demo", submit)).andExpect(status().isNoContent());
        api.perform(get("/api/requests?inbox=true").with(user("manager")))
                .andExpect(jsonPath("$[0].amount").value(150.50));
        api.perform(write("requests/" + id + "/review", "manager",
                "{\"version\":2,\"approve\":false,\"feedback\":\"Add receipt reference\"}"))
                .andExpect(status().isNoContent());
        api.perform(get("/api/requests").with(user("demo"))).andExpect(jsonPath("$[0].status").value("RETURNED"));
    }

    @Test
    // Each HTTP request must finish its own transaction before the retry observes the database.
    // Use a real commit boundary to check that one stale expense rolls back the whole batch.
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void monthlySubmissionRollsBackIfAnyDraftIsStale() throws Exception {
        var day = LocalDate.now(clock);
        api.perform(write("requests", "demo", """
                {"kind":"EXPENSE","category":"Other","amount":35,"startDate":"%s","endDate":"%s",
                 "remarks":"Printing","version":0,"submit":false}
                """.formatted(day, day))).andExpect(status().isNoContent());
        long id = db.sql("select id from field_request where category = 'Other'").query(Long.class).single();
        String body = """
                {"month":"%s","drafts":[{"id":%d,"version":1}]}
                """.formatted(YearMonth.from(day), id);
        String bad = body.replace("]}", ",{\"id\":9999999,\"version\":1}]}");
        try {
            api.perform(write("requests/submit-expenses", "demo", bad)).andExpect(status().isConflict());
            org.junit.jupiter.api.Assertions.assertEquals("DRAFT",
                    db.sql("select status from field_request where id = ?").param(id).query(String.class).single());
            api.perform(write("requests/submit-expenses", "demo", body)).andExpect(status().isNoContent());
            api.perform(write("requests/submit-expenses", "demo", body)).andExpect(status().isConflict());
        } finally {
            db.sql("delete from field_request where id = ? and owner_id = 'demo'").param(id).update();
        }
    }

    @Test
    void directoryAndReportsRespectHierarchy() throws Exception {
        String entry = """
                {"name":"Dr. Example","locality":"Gomti Nagar","kind":"DOCTOR","listed":false,"segment":"C"}
                """;
        api.perform(write("customers", "demo", entry)).andExpect(status().isCreated()).andExpect(jsonPath("$.listed").value(false));
        api.perform(write("customers", "demo", entry)).andExpect(status().isConflict());
        var path = "/api/insights/" + YearMonth.now(clock);
        api.perform(get(path).with(user("demo"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.members.length()").value(1))
                .andExpect(jsonPath("$.targets.length()").value(4))
                .andExpect(jsonPath("$.calls[0].visitTime").isNotEmpty());
        api.perform(get(path).with(user("manager"))).andExpect(jsonPath("$.members.length()").value(2));
        api.perform(get("/api/insights/overview").with(user("demo"))).andExpect(jsonPath("$.lastEntry").isNotEmpty());
        api.perform(put("/api/reports/" + LocalDate.now(clock).minusDays(13)).with(user("demo")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"workType\":\"OFFICE\",\"visits\":[],\"submit\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.workType").value("OFFICE"));
    }

    @Test
    void onlyManagersPublishAndOnlyAssigneesAnswerTickets() throws Exception {
        String message = """
                {"kind":"BULLETIN","title":"Reminder","body":"Submit your plan"}
                """;
        api.perform(write("team", "demo", message)).andExpect(status().isForbidden());
        api.perform(write("team", "manager", message)).andExpect(status().isNoContent());
        api.perform(get("/api/team?kind=BULLETIN").with(user("demo"))).andExpect(jsonPath("$[0].title").value("Reminder"));
        api.perform(write("team", "demo", message.replace("BULLETIN", "SUPPORT"))).andExpect(status().isNoContent());
        long id = db.sql("select id from team_post where kind = 'SUPPORT'").query(Long.class).single();
        String answer = "team/" + id + "/answer";
        api.perform(write(answer, "demo", "{\"reply\":\"Done\"}")).andExpect(status().isConflict());
        api.perform(write(answer, "manager", "{\"reply\":\"Done\"}")).andExpect(status().isNoContent());
    }
}
