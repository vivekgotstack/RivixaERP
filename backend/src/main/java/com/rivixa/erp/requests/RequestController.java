// Handle expense and leave forms, monthly expense submission and approval requests.
package com.rivixa.erp.requests;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/requests")
class RequestController {
    private final RequestService service;

    RequestController(RequestService service) {
        this.service = service;
    }

    enum Kind { LEAVE, EXPENSE }
    record Edit(@Positive Long id, @NotNull @PositiveOrZero Integer version, @NotNull Kind kind,
                @NotBlank @Size(max = 32) String category, @NotNull LocalDate startDate, @NotNull LocalDate endDate,
                @Positive @Digits(integer = 10, fraction = 2) BigDecimal amount,
                @NotBlank @Size(max = 500) String remarks, @NotNull Boolean submit) {}
    record Decision(@NotNull @Positive Integer version, @NotNull Boolean approve, @NotNull @Size(max = 500) String feedback) {}

    @GetMapping
    List<RequestService.Item> list(Principal user, @RequestParam(defaultValue = "false") boolean inbox) {
        return service.list(user.getName(), inbox);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void save(Principal user, @Valid @RequestBody Edit edit) {
        service.save(user.getName(), edit);
    }

    // For bulk submission the server needs only IDs and versions. Amounts stay in the database.
    record Draft(@NotNull @Positive Long id, @NotNull @Positive Integer version) {}
    record Batch(@NotNull java.time.YearMonth month, @NotEmpty @Size(max = 500) List<@Valid @NotNull Draft> drafts) {}

    @PostMapping("/submit-expenses")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void submitExpenses(Principal user, @Valid @RequestBody Batch batch) {
        service.submitExpenses(user.getName(), batch);
    }

    // Only an unchanged draft owned by the caller may be discarded.
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void discard(Principal user, @PathVariable long id, @RequestParam int version) {
        service.discard(user.getName(), id, version);
    }

    @PostMapping("/{id}/review")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void decide(Principal user, @PathVariable long id, @Valid @RequestBody Decision decision) {
        service.review(user.getName(), id, decision);
    }
}
