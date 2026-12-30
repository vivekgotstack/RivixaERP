// Serve team notices, visual aids and private support requests.
package com.rivixa.erp.team;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.security.Principal;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.http.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/team")
class TeamController {
    private final JdbcClient db;

    private final MediaClient media;

    TeamController(JdbcClient db, MediaClient media) {
        this.media = media;
        this.db = db;
    }

    enum Kind { BULLETIN, SUPPORT, AID }
    record Entry(long id, String author, String displayName, String title, String body,
                 OffsetDateTime createdAt, String reply, String answeredBy) {}
    record Message(@NotNull Kind kind, @NotBlank @Size(max = 120) String title,
                   @NotBlank @Size(max = 1500) String body) {}
    record Answer(@NotBlank @Size(max = 1000) String reply) {}

    // Notices flow down from the manager. Support tickets flow up to the manager. Authors see their own posts.
    private static final String SCOPE = """
            (p.author = :viewer
              or (p.kind = 'SUPPORT' and e.manager_id = :viewer)
              or (p.kind <> 'SUPPORT' and p.author = (select manager_id from employee where username = :viewer)))
            """;

    @GetMapping
    List<Entry> list(Principal user, @RequestParam Kind kind) {
        return db.sql("""
                select p.id, p.author, e.display_name, p.title, p.body, p.created_at, p.reply, p.answered_by
                from team_post p join employee e on e.username = p.author where p.kind = :kind and
                """ + SCOPE + " order by p.created_at desc, p.id desc")
                .param("viewer", user.getName()).param("kind", kind.name()).query(Entry.class).list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void post(Principal user, @Valid @RequestBody Message message) {
        if (message.kind() == Kind.AID) throw invalid("Upload an image for a visual aid.");
        if (message.kind() == Kind.BULLETIN) requireManager(user);
        else if (!db.sql("select manager_id is not null from employee where username = ?")
                .param(user.getName()).query(Boolean.class).single()) throw invalid("No support manager assigned.");
        db.sql("insert into team_post(author,kind,title,body) values(?,?,?,?)")
                .params(user.getName(), message.kind().name(), message.title().strip(), message.body().strip()).update();
    }

    @PostMapping("/{id}/answer")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void answer(Principal user, @PathVariable long id, @Valid @RequestBody Answer answer) {
        if (db.sql("""
                update team_post set reply = ?, answered_by = ? where kind = 'SUPPORT' and id = ? and reply is null
                  and author in (select username from employee where manager_id = ?)
                """).params(answer.reply().strip(), user.getName(), id, user.getName()).update() != 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Ticket already answered or unavailable.");
        }
    }

    // Validate and build the preview before inserting either image, avoiding half-saved slides.
    @PostMapping(value = "/aids", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void upload(Principal user, @RequestParam String title, @RequestParam MultipartFile image) throws IOException {
        requireManager(user);
        if (title.isBlank() || title.length() > 120 || image.isEmpty() || image.getSize() > 1048576) {
            throw invalid("Include a title and an image up to 1 MB.");
        }
        byte[] original = image.getBytes();
        var preview = media.prepare(original);
        db.sql("""
                insert into team_post(author,kind,title,body,image_type,image_bytes,preview_bytes)
                values (?,'AID',?,'',?,?,?)
                """).params(user.getName(), title.strip(), preview.originalType(), original, preview.thumbnail()).update();
    }

    // Reuse the feed permissions when someone requests a slide by ID.
    @GetMapping("/aids/{id}")
    ResponseEntity<byte[]> image(Principal user, @PathVariable long id,
                                 @RequestParam(defaultValue = "false") boolean preview) {
        // Older slides remain available without a backfill or a live media service.
        return db.sql("""
                select case when :preview and p.preview_bytes is not null then 'image/jpeg' else p.image_type end,
                       case when :preview and p.preview_bytes is not null then p.preview_bytes else p.image_bytes end
                from team_post p join employee e on e.username = p.author
                where p.id = :id and p.kind = 'AID' and
                """ + SCOPE).param("viewer", user.getName()).param("id", id).param("preview", preview)
                .query((rs, n) -> ResponseEntity.ok().cacheControl(CacheControl.noStore())
                        .contentType(MediaType.parseMediaType(rs.getString(1))).body(rs.getBytes(2)))
                .optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void remove(Principal user, @PathVariable long id) {
        if (db.sql("delete from team_post where id = ? and author = ? and kind <> 'SUPPORT'")
                .params(id, user.getName()).update() == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private void requireManager(Principal user) {
        if (db.sql("select count(*) from employee where manager_id = ?").param(user.getName())
                .query(Integer.class).single() == 0) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
