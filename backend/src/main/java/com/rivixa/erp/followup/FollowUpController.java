// Expose the signed-in rep's task queue. The browser cannot select a different employee.
package com.rivixa.erp.followup;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import java.security.Principal;
import java.time.LocalDate;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/follow-ups")
class FollowUpController {
    private final FollowUpService service;

    FollowUpController(FollowUpService service) {
        this.service = service;
    }

    @GetMapping
    FollowUpService.Queue list(Principal rep, @RequestParam(defaultValue = "OPEN") FollowUpService.Bucket bucket,
                               @RequestParam(defaultValue = "1") int page) {
        return service.list(rep.getName(), bucket, page);
    }

    // dueOn belongs only to RESCHEDULE. The server supplies the timestamp for COMPLETE.
    record Change(@NotNull @Positive Integer version, @NotNull FollowUpService.Action action, LocalDate dueOn) {}

    @PatchMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void change(Principal rep, @PathVariable long id, @Valid @RequestBody Change change) {
        service.change(rep.getName(), id, change);
    }
}
