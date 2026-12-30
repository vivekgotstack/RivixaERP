// Give the browser the business date, CSRF token and current employee profile.
package com.rivixa.erp.identity;

import java.security.Principal;
import java.time.Clock;
import java.time.LocalDate;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class SessionController {
    private final JdbcClient db;
    private final Clock clock;
    private final boolean demo;

    SessionController(JdbcClient db, Clock clock, Environment env) {
        this.db = db;
        this.clock = clock;
        this.demo = env.matchesProfiles("demo", "local");
    }

    record Profile(String displayName, String territory, boolean hasManager, boolean managesTeam,
                   String username, String division, String designation, String managerName,
                   boolean administrator, boolean mustChangePassword) {}
    record Session(String csrf, LocalDate today, boolean demo, Profile user) {}

    // The login screen needs a CSRF token even when there is no signed-in employee yet.
    @GetMapping("/api/session")
    Session session(Principal principal, CsrfToken csrf) {
        Profile profile = principal == null ? null : db.sql("""
                select display_name, territory, manager_id is not null as has_manager,
                       exists(select 1 from employee r where r.manager_id = e.username) as manages_team,
                       e.username, e.division, e.designation,
                       (select m.display_name from employee m where m.username = e.manager_id) as manager_name,
                       e.administrator, e.must_change_password
                from employee e where username = ?
                """).param(principal.getName()).query(Profile.class).single();
        return new Session(csrf.getToken(), LocalDate.now(clock), demo, profile);
    }
}
