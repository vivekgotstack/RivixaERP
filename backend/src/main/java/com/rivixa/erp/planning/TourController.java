// Accept monthly plan edits and route manager reviews to TourService.
package com.rivixa.erp.planning;

import com.rivixa.erp.planning.TourPlan.Day;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.time.YearMonth;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/tours")
class TourController {
    private final TourService tours;

    TourController(TourService tours) {
        this.tours = tours;
    }

    // Each save carries the complete month and the version the rep last opened.
    record Edit(@NotNull @PositiveOrZero Integer version, @NotNull Boolean submit,
                @NotNull @Size(max = 31) List<@NotNull @Valid Day> days) {}

    record Review(@NotBlank @Size(max = 64) String owner, @NotNull @Positive Integer version,
                  @NotNull Boolean approve, @NotNull @Size(max = 500) String feedback) {}

    @GetMapping("/{month}")
    TourPlan plan(Principal user, @PathVariable YearMonth month) {
        return tours.plan(user.getName(), month);
    }

    @PutMapping("/{month}")
    TourPlan edit(Principal user, @PathVariable YearMonth month, @Valid @RequestBody Edit edit) {
        return tours.save(user.getName(), month, edit);
    }

    // A manager can see submissions from their own direct reports.
    @GetMapping("/pending")
    List<TourPlan> pending(Principal user) {
        return tours.pending(user.getName());
    }

    @PostMapping("/{month}/review")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void review(Principal user, @PathVariable YearMonth month, @Valid @RequestBody Review review) {
        tours.review(user.getName(), month, review);
    }
}
