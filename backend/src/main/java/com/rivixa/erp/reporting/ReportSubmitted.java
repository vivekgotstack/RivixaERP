// The reporting module publishes this event when a draft becomes a final report.
package com.rivixa.erp.reporting;

import java.time.LocalDate;

// Only send the report key. Listeners can read the saved visits inside the same transaction.
public record ReportSubmitted(String owner, LocalDate day) {}
