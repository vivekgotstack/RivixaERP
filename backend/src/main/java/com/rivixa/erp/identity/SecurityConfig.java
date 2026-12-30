// Define login, logout, access rules and session invalidation for the ERP.
package com.rivixa.erp.identity;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;

@Configuration(proxyBeanMethods = false)
class SecurityConfig {
    @Bean
    PasswordEncoder passwords() {
        return new BCryptPasswordEncoder();
    }

    // Keep the access version captured at login for comparison with the current database row.
    private static final class Employee extends User {
        final int version;
        final boolean temporary;

        Employee(String username, String hash, boolean enabled, boolean admin, boolean temporary, int version) {
            super(username, hash, enabled, true, true, true, AuthorityUtils.createAuthorityList(
                    admin ? new String[]{"ROLE_EMPLOYEE", "ROLE_ADMIN"} : new String[]{"ROLE_EMPLOYEE"}));
            this.version = version;
            this.temporary = temporary;
        }
    }

    @Bean
    // Spring uses this lookup during login, then compares the submitted password to its hash.
    UserDetailsService accounts(JdbcClient db) {
        return username -> db.sql("""
                select password_hash, enabled, administrator, must_change_password, access_version
                from employee where username = ?
                """).param(username)
                .query((rs, index) -> new Employee(username, rs.getString(1), rs.getBoolean(2),
                        rs.getBoolean(3), rs.getBoolean(4), rs.getInt(5))).optional()
                .orElseThrow(() -> new UsernameNotFoundException("Unknown account"));
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, JdbcClient db) throws Exception {
        return http
                .addFilterBefore(new AccessCheck(db), AuthorizationFilter.class)
                // Check the admin-only routes before the broader rule for signed-in employees.
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/session", "/actuator/health", "/error").permitAll()
                        .requestMatchers("/api/employees", "/api/employees/**").hasRole("ADMIN")
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().denyAll())
                .requestCache(cache -> cache.disable())
                .exceptionHandling(errors -> errors.authenticationEntryPoint(
                        (req, res, ex) -> res.setStatus(HttpServletResponse.SC_UNAUTHORIZED)))
                .formLogin(login -> login
                        .loginProcessingUrl("/api/login")
                        .successHandler((req, res, auth) -> res.setStatus(HttpServletResponse.SC_NO_CONTENT))
                        .failureHandler((req, res, ex) -> res.setStatus(HttpServletResponse.SC_UNAUTHORIZED)))
                .logout(logout -> logout.logoutUrl("/api/logout")
                        .logoutSuccessHandler((req, res, auth) -> res.setStatus(HttpServletResponse.SC_NO_CONTENT)))
                .build();
    }
    // Check the version captured at authentication so password resets and deactivation revoke old sessions.
    private static final class AccessCheck extends OncePerRequestFilter {
        private final JdbcClient db;

        AccessCheck(JdbcClient db) {
            this.db = db;
        }

        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                throws IOException, ServletException {
            var auth = SecurityContextHolder.getContext().getAuthentication();
            String path = request.getRequestURI().substring(request.getContextPath().length());
            if (path.startsWith("/api/") && auth != null && auth.getPrincipal() instanceof Employee employee) {
                boolean valid = db.sql("select count(*) from employee where username = ? and enabled = true and access_version = ?")
                        .params(employee.getUsername(), employee.version).query(Integer.class).single() == 1;
                if (!valid) {
                    SecurityContextHolder.clearContext();
                    var session = request.getSession(false);
                    if (session != null) session.invalidate();
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    return;
                }
                // A new employee may view their profile and replace their temporary password before using the ERP.
                if (employee.temporary && !path.equals("/api/password") && !path.equals("/api/session")) {
                    response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                    return;
                }
            }
            chain.doFilter(request, response);
        }
    }
}
