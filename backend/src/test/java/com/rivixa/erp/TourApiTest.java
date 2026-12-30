// Exercise tour planning and manager decisions through the secured endpoints.
package com.rivixa.erp;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Clock;
import java.time.YearMonth;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles({"local", "test"})
@Transactional
class TourApiTest {
    @Autowired MockMvc api;
    @Autowired Clock clock;

    // Build a repeatable field day and vary the version and submission flag across requests.
    private MockHttpServletRequestBuilder save(YearMonth month, int version, boolean submit) {
        return put("/api/tours/{month}", month).with(user("demo")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"version":%d,"submit":%s,"days":[{"date":"%s-07","workType":"FIELD",
                        "town":"Lucknow","jointWith":"Mira Jain"}]}
                        """.formatted(version, submit, month));
    }

    private MockHttpServletRequestBuilder review(YearMonth month, String reviewer, int version, boolean approve) {
        return post("/api/tours/{month}/review", month).with(user(reviewer)).with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"owner":"demo","version":%d,"approve":%s,"feedback":"%s"}
                        """.formatted(version, approve, approve ? "" : "Confirm the date"));
    }

    @Test
    void repCanReviseReturnedPlanAndOnlyAssignedManagerCanApprove() throws Exception {
        var month = YearMonth.now(clock).plusMonths(1);
        api.perform(save(month, 0, false)).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("DRAFT"));
        api.perform(save(month, 1, true)).andExpect(jsonPath("$.status").value("SUBMITTED"));
        api.perform(get("/api/tours/pending").with(user("demo"))).andExpect(content().json("[]"));
        api.perform(get("/api/tours/pending").with(user("manager")))
                .andExpect(jsonPath("$[0].days[0].town").value("Lucknow"));
        api.perform(review(month, "demo", 2, true)).andExpect(status().isConflict());
        api.perform(review(month, "another-manager", 2, true)).andExpect(status().isConflict());
        api.perform(review(month, "manager", 2, false)).andExpect(status().isNoContent());
        api.perform(get("/api/tours/{month}", month).with(user("demo")))
                .andExpect(jsonPath("$.feedback").value("Confirm the date"))
                .andExpect(jsonPath("$.month").value(month.toString()));
        api.perform(save(month, 3, true)).andExpect(jsonPath("$.version").value(4));
        api.perform(review(month, "manager", 2, true)).andExpect(status().isConflict());
        api.perform(review(month, "manager", 4, true)).andExpect(status().isNoContent());
        api.perform(save(month, 5, false)).andExpect(status().isConflict());
        api.perform(get("/api/tours/{month}", month).with(user("demo")))
                .andExpect(jsonPath("$.status").value("APPROVED"));
    }
}
