// Describe a monthly tour plan and the customer IDs scheduled on each workday.
package com.rivixa.erp.planning;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import jakarta.validation.constraints.Positive;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

record TourPlan(String owner, String repName, YearMonth month, int version,
                String status, String feedback, List<Day> days) {
    enum WorkType { FIELD, OFFICE, HOLIDAY }

    record Day(@NotNull LocalDate date, @NotNull WorkType workType,
               @NotNull @Size(max = 100) String town, @NotNull @Size(max = 100) String jointWith,
               @Size(max = 100) List<@NotNull @Positive Long> customerIds) {
        Day {
            // Older clients can omit the target list. Treat a missing list as empty.
            if (customerIds == null) customerIds = List.of();
        }
    }
}
