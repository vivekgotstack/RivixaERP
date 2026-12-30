// Starts the ERP API and supplies a common clock to the business modules.
package com.rivixa.erp;

import java.time.Clock;
import java.time.ZoneId;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
public class RivixaApplication {
    public static void main(String[] args) {
        SpringApplication.run(RivixaApplication.class, args);
    }

    // Use India business dates even when the server runs in a different timezone.
    @Bean
    Clock businessClock() {
        return Clock.system(ZoneId.of("Asia/Kolkata"));
    }
}
