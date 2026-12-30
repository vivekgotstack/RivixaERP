// Check the module boundaries on every build.
package com.rivixa.erp;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ArchitectureTest {
    @Test
    void modulesHaveNoCyclesOrInternalDependencies() {
        // Reject circular dependencies and direct use of another module’s internal classes.
        ApplicationModules.of(RivixaApplication.class).verify();
    }
}
