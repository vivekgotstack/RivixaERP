// Validate an uploaded image and produce a small JPEG preview entirely in memory.
package com.rivixa.media;

import jakarta.servlet.http.HttpServletRequest;
import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.Semaphore;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
class PreviewController {
    private static final int LIMIT = 1024 * 1024;
    private static final int PREVIEW_EDGE = 560;
    // Only two images can be decoded at once. Each decoded image needs more memory than the upload.
    private final Semaphore slots = new Semaphore(2);
    private final byte[] credential;

    PreviewController(@Value("${RIVIXA_MEDIA_TOKEN}") String token) {
        if (token.isBlank()) throw new IllegalArgumentException("Set RIVIXA_MEDIA_TOKEN to start the media service.");
        credential = ("Bearer " + token).getBytes(StandardCharsets.UTF_8);
    }

    record Preview(String originalType, int width, int height, byte[] thumbnail) {}

    @PostMapping(value = "/internal/v1/previews", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    Preview preview(@RequestHeader(value = "Authorization", defaultValue = "") String auth,
                    HttpServletRequest request) throws IOException {
        // Check the service token before reading the body or doing any expensive image work.
        if (!MessageDigest.isEqual(credential, auth.getBytes(StandardCharsets.UTF_8))) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        if (!slots.tryAcquire()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        try {
            // Read one byte beyond the limit to detect oversized uploads even without Content-Length.
            byte[] bytes = request.getInputStream().readNBytes(LIMIT + 1);
            if (bytes.length > LIMIT) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
            return decode(bytes);
        } finally {
            slots.release();
        }
    }

    private Preview decode(byte[] bytes) {
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw invalid();
            var reader = readers.next();
            try {
                String type = switch (reader.getFormatName().toLowerCase(Locale.ROOT)) {
                    case "png" -> MediaType.IMAGE_PNG_VALUE;
                    case "jpeg" -> MediaType.IMAGE_JPEG_VALUE;
                    default -> throw invalid();
                };
                reader.setInput(input, true, true);
                // Inspect dimensions before allocating a full pixel buffer.
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || (long) width * height > 12_000_000) throw invalid();
                var settings = reader.getDefaultReadParam();
                // Subsample during decoding so large photos do not need to be expanded at full size.
                int sample = Math.max(1, Math.max(width, height) / PREVIEW_EDGE);
                settings.setSourceSubsampling(sample, sample, 0, 0);
                return new Preview(type, width, height, thumbnail(reader.read(0, settings)));
            } finally {
                reader.dispose();
            }
        } catch (IOException | IllegalArgumentException ex) {
            throw invalid();
        }
    }

    private byte[] thumbnail(BufferedImage image) throws IOException {
        double scale = Math.min(1, (double) PREVIEW_EDGE / Math.max(image.getWidth(), image.getHeight()));
        int width = Math.max(1, (int) Math.round(image.getWidth() * scale));
        int height = Math.max(1, (int) Math.round(image.getHeight() * scale));
        var thumbnail = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        var graphics = thumbnail.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            // Fill transparent PNG pixels with white when converting to JPEG.
            graphics.drawImage(image, 0, 0, width, height, Color.WHITE, null);
        } finally {
            graphics.dispose();
        }
        var bytes = new ByteArrayOutputStream();
        try (var output = new MemoryCacheImageOutputStream(bytes)) {
            ImageIO.write(thumbnail, "jpeg", output);
        }
        return bytes.toByteArray();
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
}
