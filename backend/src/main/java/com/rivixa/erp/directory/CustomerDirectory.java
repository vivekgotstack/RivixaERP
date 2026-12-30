// Keep each rep’s customer list, visit history and selection checks in one place.
package com.rivixa.erp.directory;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class CustomerDirectory {
    private final JdbcClient db;

    public CustomerDirectory(JdbcClient db) {
        this.db = db;
    }

    public record Customer(long id, String name, String kind, String locality, boolean listed, String segment) {}

    public List<Customer> forRep(String username) {
        return db.sql("""
                select id, name, kind, locality, listed, segment from customer
                where owner_id = ? order by name, id
                """).param(username).query(Customer.class).list();
    }

    record Contact(LocalDate day, LocalTime time, String notes, LocalDate dueOn, boolean completed) {}
    record History(List<Contact> visits, LocalDateTime next) {}

    // Keyset pagination skips newer entries without counting or rescanning all previous pages.
    History history(String owner, long id, LocalDateTime before) {
        int limit = 10;
        String cursor = before == null ? "" : " and (v.work_date, v.visit_time) < (:day, :time)";
        var query = db.sql("""
                select v.work_date, v.visit_time, v.notes, f.due_on, f.completed_at is not null
                from visit v join daily_report r on r.owner_id = v.owner_id and r.work_date = v.work_date
                left join follow_up f on f.owner_id = v.owner_id and f.work_date = v.work_date
                     and f.customer_id = v.customer_id and f.visit_time = v.visit_time
                where v.owner_id = :owner and v.customer_id = :id and r.submitted_at is not null
                """ + cursor + " order by v.work_date desc, v.visit_time desc limit :limit")
                .param("owner", owner).param("id", id).param("limit", limit + 1);
        if (before != null) query.param("day", before.toLocalDate()).param("time", before.toLocalTime());
        var rows = query.query((rs, n) -> new Contact(rs.getObject(1, LocalDate.class), rs.getObject(2, LocalTime.class),
                rs.getString(3), rs.getObject(4, LocalDate.class), rs.getBoolean(5))).list();
        if (rows.size() <= limit) return new History(rows, null);
        var last = rows.get(limit - 1);
        return new History(rows.subList(0, limit), last.day().atTime(last.time()));
    }

    // Validate just the IDs in this report or plan, without loading a rep's entire directory.
    public boolean ownsAll(String owner, Set<Long> ids, boolean listedOnly) {
        if (ids.isEmpty()) return true;
        String sql = "select count(*) from customer where owner_id = :owner and id in (:ids)";
        if (listedOnly) sql += " and listed = true";
        return db.sql(sql).param("owner", owner).param("ids", ids).query(Integer.class).single() == ids.size();
    }

    @Transactional
    public Customer add(String owner, CustomerController.Entry entry) {
        if (!entry.listed() && entry.kind().equals("CHEMIST")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only doctors can be unlisted.");
        }
        db.sql("select username from employee where username = ? for update").param(owner).query(String.class).single();
        String name = entry.name().strip();
        String locality = entry.locality().strip();
        if (db.sql("""
                select count(*) from customer where owner_id = ? and kind = ?
                and lower(name) = lower(?) and lower(locality) = lower(?)
                """).params(owner, entry.kind(), name, locality).query(Integer.class).single() > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This customer is already in your directory.");
        }
        db.sql("insert into customer(owner_id,name,kind,locality,listed,segment) values (?,?,?,?,?,?)")
                .params(owner, name, entry.kind(), locality, entry.listed(), entry.segment()).update();
        return db.sql("""
                select id, name, kind, locality, listed, segment from customer
                where owner_id = ? and name = ? and kind = ? and locality = ?
                """).params(owner, name, entry.kind(), locality).query(Customer.class).single();
    }
}
