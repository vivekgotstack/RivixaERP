package com.rivixa.erp;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ArchitectureTest {
    @Test
    void modulesHaveNoCyclesOrInternalDependencies() {
        ApplicationModules.of(RivixaApplication.class).verify();
    }
}
