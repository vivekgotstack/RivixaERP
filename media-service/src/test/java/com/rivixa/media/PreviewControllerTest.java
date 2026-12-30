// Check service authentication, upload limits and proportional thumbnail generation.
package com.rivixa.media;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(properties = "RIVIXA_MEDIA_TOKEN=test-only")
@AutoConfigureMockMvc
class PreviewControllerTest {
    @Autowired MockMvc api;
    @Autowired ObjectMapper mapper;

    // Model the binary request sent by the ERP. The browser uses multipart only on the ERP side.
    private MockHttpServletRequestBuilder preview(byte[] bytes) {
        return post("/internal/v1/previews").contentType(MediaType.APPLICATION_OCTET_STREAM).content(bytes);
    }

    @Test
    void rejectsMissingCredentialsAndInvalidOrOversizedImages() throws Exception {
        api.perform(preview(new byte[5])).andExpect(status().isUnauthorized());
        api.perform(preview(new byte[5]).header("Authorization", "Bearer test-only")).andExpect(status().isBadRequest());
        api.perform(preview(new byte[1048577]).header("Authorization", "Bearer test-only")).andExpect(status().isPayloadTooLarge());
    }

    @Test
    void createsProportionalPreviewFromPng() throws Exception {
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(1400, 700, BufferedImage.TYPE_INT_ARGB), "png", bytes);
        var response = api.perform(preview(bytes.toByteArray()).header("Authorization", "Bearer test-only"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.originalType").value("image/png"))
                .andExpect(jsonPath("$.width").value(1400)).andReturn().getResponse();
        var result = mapper.readValue(response.getContentAsByteArray(), PreviewController.Preview.class);
        var thumb = ImageIO.read(new ByteArrayInputStream(result.thumbnail()));
        assertEquals(560, thumb.getWidth());
        assertEquals(280, thumb.getHeight());
    }
}
