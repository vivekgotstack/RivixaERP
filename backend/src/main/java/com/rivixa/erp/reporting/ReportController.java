// Connect the My day screen to weekly reports, visit edits and final submission.
package com.rivixa.erp.reporting;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/reports")
class ReportController {
    private final ReportService reports;

    ReportController(ReportService reports) {
        this.reports = reports;
    }

    // Use one request for saving and submitting. Version zero is the first save for that date.
    record SaveReport(
            @NotNull @PositiveOrZero Integer version,
            @NotNull Boolean submit,
            ReportService.WorkType workType,
            @NotNull @Size(max = 100) List<@NotNull @Valid Visit> visits
    ) {}

    @GetMapping
    List<ReportService.Report> week(Principal rep, @RequestParam LocalDate ending) {
        return reports.week(rep.getName(), ending);
    }

    // Work type defaults to field work for clients that predate office reports.
    @PutMapping("/{day}")
    ReportService.Report save(Principal rep, @PathVariable LocalDate day, @Valid @RequestBody SaveReport request) {
        return reports.save(rep.getName(), day, request.version(), request.submit(), request.visits(),
                request.workType() == null ? ReportService.WorkType.FIELD : request.workType());
    }
}
