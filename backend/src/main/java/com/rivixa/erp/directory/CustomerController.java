// Handle requests from the Customers screen and the visit history dialog.
package com.rivixa.erp.directory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/customers")
class CustomerController {
    private final CustomerDirectory directory;

    CustomerController(CustomerDirectory directory) {
        this.directory = directory;
    }

    // Validate the client input here. Ownership always comes from the signed-in user.
    record Entry(@NotBlank @Size(max = 100) String name,
                 @NotNull @Pattern(regexp = "DOCTOR|CHEMIST") String kind,
                 @NotBlank @Size(max = 100) String locality,
                 @NotNull Boolean listed, @NotNull @Pattern(regexp = "A|B|C|D|NOP") String segment) {}

    @GetMapping
    List<CustomerDirectory.Customer> customers(Principal principal) {
        return directory.forRep(principal.getName());
    }

    // A timestamp uniquely identifies a visit within one rep's customer history.
    @GetMapping("/{id}/history")
    CustomerDirectory.History history(Principal user, @PathVariable long id,
                                      @RequestParam(required = false) LocalDateTime before) {
        return directory.history(user.getName(), id, before);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    CustomerDirectory.Customer add(Principal user, @Valid @RequestBody Entry entry) {
        return directory.add(user.getName(), entry);
    }
}
