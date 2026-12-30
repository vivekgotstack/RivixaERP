package com.rivixa.erp.reporting;

import com.fasterxml.jackson.annotation.JsonFormat;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.time.LocalTime;

record Visit(
        @Positive long customerId,
        @NotNull @JsonFormat(pattern = "HH:mm") LocalTime visitTime,
        @NotNull @Size(max = 500) String notes
) {}
