// Manage employee accounts, reporting lines and password changes.
package com.rivixa.erp.identity;

import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
class EmployeeController {
    private final JdbcClient db;
    private final PasswordEncoder passwords;
    private final Clock clock;

    EmployeeController(JdbcClient db, PasswordEncoder passwords, Clock clock) {
        this.db = db;
        this.passwords = passwords;
        this.clock = clock;
    }

    // Run once on startup for an empty production database. Never promote an existing account.
    @Bean
    @Profile("prod")
    ApplicationRunner firstAdministrator(Environment env) {
        return args -> {
            if (db.sql("select count(*) from employee").query(Integer.class).single() != 0) return;
            String temporary = env.getRequiredProperty("RIVIXA_BOOTSTRAP_PASSWORD");
            db.sql("""
                    insert into employee(username,password_hash,display_name,territory,designation,
                        administrator,must_change_password,joined_on)
                    values ('admin',?,'Rivixa Admin','Head office','RSM',true,true,?)
                    """).params(hash(temporary), LocalDate.now(clock)).update();
        };
    }

    // These are the only account details the employee list can return. Keep password hashes out.
    record Person(String username, String displayName, String designation, String division, String territory,
                  String managerId, boolean enabled, boolean administrator, boolean mustChangePassword, int accessVersion) {}
    record NewPerson(@NotBlank @Pattern(regexp = "[a-z0-9][a-z0-9._-]{2,63}") String username,
                     @NotBlank @Size(max = 100) String displayName, @NotBlank @Size(max = 80) String division,
                     @NotBlank @Size(max = 100) String territory, @NotNull @Pattern(regexp = "MR|ASM|RSM") String designation,
                     @Size(max = 64) String managerId, @NotBlank @Size(max = 72) String temporaryPassword) {}
    record Access(@NotNull @Positive Integer version, @NotNull Boolean enabled, @Size(max = 72) String temporaryPassword,
                  @Size(max = 64) String managerId) {}
    record Password(@NotBlank @Size(max = 72) String current, @NotBlank @Size(max = 72) String replacement) {}

    @GetMapping("/api/employees")
    List<Person> employees() {
        return db.sql("""
                select username, display_name, designation, division, territory, manager_id, enabled,
                       administrator, must_change_password, access_version from employee order by display_name
                """).query(Person.class).list();
    }

    @PostMapping("/api/employees")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void create(@Valid @RequestBody NewPerson person) {
        String manager = manager(person.designation(), person.managerId());
        try {
            db.sql("""
                    insert into employee(username,password_hash,display_name,division,territory,designation,
                      manager_id,must_change_password,joined_on) values (?,?,?,?,?,?,?,true,?)
                    """).params(person.username(), hash(person.temporaryPassword()), person.displayName().strip(),
                    person.division().strip(), person.territory().strip(), person.designation())
                    .param(manager).param(LocalDate.now(clock)).update();
        } catch (DuplicateKeyException taken) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Employee ID is already in use.");
        }
    }

    // The admin sends the last access version. A reset or reassignment also revokes old sessions.
    @PutMapping("/api/employees/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void access(@PathVariable String id, @Valid @RequestBody Access edit) {
        var level = db.sql("""
                select designation from employee where username = ? and administrator = false and access_version = ? for update
                """).params(id, edit.version()).query(String.class).optional().orElseThrow(EmployeeController::changed);
        if (!edit.enabled() && db.sql("select count(*) from employee where manager_id = ? and enabled = true")
                .param(id).query(Integer.class).single() > 0) {
            throw invalid("Reassign active team members before disabling their manager.");
        }
        String manager = manager(level, edit.managerId());
        boolean reset = edit.temporaryPassword() != null && !edit.temporaryPassword().isEmpty();
        int count = db.sql("""
                update employee set enabled = ?, manager_id = ?, access_version = access_version + 1,
                  password_hash = coalesce(?, password_hash),
                  must_change_password = case when ? then true else must_change_password end
                where username = ? and access_version = ?
                """).param(edit.enabled()).param(manager).param(reset ? hash(edit.temporaryPassword()) : null)
                .params(reset, id, edit.version()).update();
        if (count != 1) throw changed();
    }

    // Employees can change only their own password and must sign in again afterward.
    @PostMapping("/api/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changePassword(Principal user, HttpSession session, @Valid @RequestBody Password input) {
        String current = db.sql("select password_hash from employee where username = ?")
                .param(user.getName()).query(String.class).single();
        if (!passwords.matches(input.current(), current)) throw invalid("The current password is incorrect.");
        if (input.current().equals(input.replacement())) throw invalid("Choose a different password.");
        int changed = db.sql("""
                update employee set password_hash = ?, must_change_password = false, access_version = access_version + 1
                where username = ? and password_hash = ? and enabled = true
                """).params(hash(input.replacement()), user.getName(), current).update();
        if (changed != 1) throw changed();
        session.invalidate();
    }

    // Lock the proposed manager while checking the reporting hierarchy.
    private String manager(String level, String id) {
        if (level.equals("RSM") && (id == null || id.isBlank())) return null;
        if (id == null || id.isBlank()) throw invalid("Select a reporting manager.");
        String parent = db.sql("select designation from employee where username = ? and enabled = true for update")
                .param(id).query(String.class).optional().orElseThrow(() -> invalid("Select an active manager."));
        if (level.equals("ASM") && parent.equals("RSM") ||
                level.equals("MR") && (parent.equals("ASM") || parent.equals("RSM"))) return id;
        throw invalid("Choose a manager above this employee's level.");
    }

    // BCrypt limits input by bytes, which matters for passwords containing multibyte characters.
    private String hash(String raw) {
        if (raw.isBlank() || raw.length() < 12 || raw.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw invalid("Use at least 12 characters and no more than 72 UTF-8 bytes.");
        }
        return passwords.encode(raw);
    }

    private static ResponseStatusException changed() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "This account has changed or cannot be edited. Refresh the list.");
    }

    private static ResponseStatusException invalid(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }
}
