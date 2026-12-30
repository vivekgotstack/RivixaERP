// Call the separate image processor without sharing database access or credentials with the browser.
package com.rivixa.erp.team;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

@Component
class MediaClient {
    record Preview(String originalType, int width, int height, byte[] thumbnail) {}

    private final RestClient client;
    private final String token;

    MediaClient(RestClient.Builder builder,
                @Value("${RIVIXA_MEDIA_URL:http://127.0.0.1:8220}") String url,
                @Value("${RIVIXA_MEDIA_TOKEN:}") String token) {
        this.token = token;
        // Bound network waits so a sleeping media service cannot tie up ERP request threads indefinitely.
        var transport = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
        var factory = new JdkClientHttpRequestFactory(transport);
        factory.setReadTimeout(Duration.ofSeconds(6));
        client = builder.baseUrl(url).requestFactory(factory).build();
    }

    Preview prepare(byte[] bytes) {
        // Uploads are optional. Other ERP features continue working without this service.
        if (token.isBlank()) throw unavailable();
        try {
            var preview = client.post().uri("/internal/v1/previews")
                    .headers(h -> h.setBearerAuth(token))
                    .contentType(MediaType.APPLICATION_OCTET_STREAM)
                    .body(bytes).retrieve().body(Preview.class);
            if (preview == null || preview.thumbnail() == null || preview.thumbnail().length == 0
                    || !Set.of("image/png", "image/jpeg").contains(preview.originalType())) {
                throw unavailable();
            }
            return preview;
        } catch (RestClientResponseException ex) {
            // Keep invalid-file errors separate from temporary service failures.
            if (ex.getStatusCode().value() == 400 || ex.getStatusCode().value() == 413) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a valid PNG or JPEG up to 1 MB and 12 megapixels.");
            }
            throw unavailable();
        } catch (RestClientException ex) {
            throw unavailable();
        }
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Slide processing is unavailable. Your file was not saved. Try uploading again later.");
    }
}
