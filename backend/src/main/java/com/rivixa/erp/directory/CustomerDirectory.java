package com.rivixa.erp.directory;

import java.util.List;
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
