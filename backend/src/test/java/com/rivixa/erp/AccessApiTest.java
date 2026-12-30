// Verify admin provisioning, password changes and revocation of existing sessions.
package com.rivixa.erp;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles({"local", "test"})
@Transactional
class AccessApiTest {
    @Autowired MockMvc api;

    // Use real login cookies here because mocking a user would skip session invalidation.
    private MockHttpSession login(String username, String password) throws Exception {
        var result = api.perform(post("/api/login").with(csrf()).param("username", username).param("password", password))
                .andExpect(status().isNoContent()).andReturn();
        return (MockHttpSession) result.getRequest().getSession(false);
    }

    @Test
    void onlyAdminsCanProvisionAndDisableAccountsAndOldSessionsStopWorking() throws Exception {
        api.perform(get("/api/employees").with(user("demo"))).andExpect(status().isForbidden());
        var admin = login("manager", "rivixa-demo");
        api.perform(post("/api/employees").session(admin).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"username":"field.01","displayName":"Test Rep","designation":"MR","managerId":"manager",
                        "division":"Rivixa","territory":"Agra","temporaryPassword":"new-employee-123"}
                        """)).andExpect(status().isNoContent());
        var setup = login("field.01", "new-employee-123");
        api.perform(get("/api/session").session(setup)).andExpect(jsonPath("$.user.mustChangePassword").value(true));
        api.perform(get("/api/customers").session(setup)).andExpect(status().isForbidden());
        api.perform(post("/api/password").session(setup).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"current":"new-employee-123","replacement":"different-password-123"}
                        """)).andExpect(status().isNoContent());
        var signedIn = login("field.01", "different-password-123");
        api.perform(get("/api/customers").session(signedIn)).andExpect(status().isOk());
        api.perform(put("/api/employees/field.01").session(admin).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"version":2,"enabled":false,"managerId":"manager"}
                        """)).andExpect(status().isNoContent());
        api.perform(get("/api/customers").session(signedIn)).andExpect(status().isUnauthorized());
        api.perform(post("/api/login").with(csrf()).param("username","field.01").param("password","different-password-123"))
                .andExpect(status().isUnauthorized());
    }
}
