// Count the row changes required for common edits at the 100-visit report limit.
package com.rivixa.erp.reporting;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalTime;
import java.util.ArrayList;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class VisitChangesTest {
    @Test
    void onlyTheChangedVisitIsWritten() {
        var before = IntStream.rangeClosed(1, 100).mapToObj(id -> new Visit(id, LocalTime.NOON, "", null)).toList();
        var after = new ArrayList<>(before);
        after.set(0, new Visit(1, LocalTime.NOON, "Updated", null));
        var changes = VisitChanges.between(before, after);
        assertThat(changes.removed()).isEmpty();
        assertThat(changes.added()).isEmpty();
        assertThat(changes.edited()).containsExactly(after.getFirst());

        // The time forms part of the database key, so moving a call replaces exactly one row.
        after.set(0, new Visit(1, LocalTime.NOON.plusHours(1), "Updated", null));
        var moved = VisitChanges.between(before, after);
        assertThat(moved.removed()).containsExactly(before.getFirst());
        assertThat(moved.added()).containsExactly(after.getFirst());
        assertThat(moved.edited()).isEmpty();
    }
}
