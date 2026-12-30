// Compare two versions of one day's visits so a small edit only writes the changed rows.
package com.rivixa.erp.reporting;

import java.time.LocalTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

record VisitChanges(List<Visit> removed, List<Visit> added, List<Visit> edited) {
    // Owner and date are fixed for this comparison. The other two columns identify the visit.
    private record Key(long customer, LocalTime time) {}

    static VisitChanges between(List<Visit> before, List<Visit> after) {
        var existing = index(before);
        var added = new ArrayList<Visit>();
        var edited = new ArrayList<Visit>();
        index(after).forEach((key, visit) -> {
            var old = existing.remove(key);
            if (old == null) added.add(visit);
            else if (!old.equals(visit)) edited.add(visit);
        });
        // Rows left in the old index were removed or moved to a different time.
        return new VisitChanges(List.copyOf(existing.values()), added, edited);
    }

    private static LinkedHashMap<Key, Visit> index(List<Visit> visits) {
        var rows = new LinkedHashMap<Key, Visit>();
        for (var visit : visits) {
            if (rows.put(new Key(visit.customerId(), visit.visitTime()), visit) != null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This customer already has a visit at that time.");
            }
        }
        return rows;
    }
}
