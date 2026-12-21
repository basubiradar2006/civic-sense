package com.example.civic_sense.service;

import com.example.civic_sense.entity.Complaint;
import com.example.civic_sense.entity.Evidence;
import com.example.civic_sense.repository.EvidenceRepository;
import com.example.civic_sense.repository.WorkPhotoRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@Service
public class PotholeVision {
    public record Detection(Double confidence, List<List<Double>> polygon, long areaPx, double fraction) {}
    public record Result(String model, int width, int height, List<Detection> detections) {}

    private final WorkPhotoRepository photos;
    private final EvidenceRepository evidence;
    private final RestClient client;

    public PotholeVision(WorkPhotoRepository photos, EvidenceRepository evidence,
                         @Value("${CIVIC_VISION_URL:http://127.0.0.1:8091}") String url) {
        this.photos = photos;
        this.evidence = evidence;
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(2500);
        factory.setReadTimeout(30000);
        client = RestClient.builder().baseUrl(url).requestFactory(factory).build();
    }

    private Evidence photo(Complaint complaint, Long proofId) {
        String ref = complaint.getMediaUrl();
        if (proofId != null) {
            var proof = photos.findById(proofId)
                    .filter(p -> p.getComplaint().getId().equals(complaint.getId()))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Repair photo not found"));
            ref = proof.getPhotoUrl();
        }
        // Never fetch a user-controlled URL or send reporter information to the model.
        if (ref == null || !ref.startsWith("evidence:")) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Local analysis needs a private evidence photo. Older external links need migration.");
        }
        return evidence.findById(UUID.fromString(ref.substring(9)))
                .filter(item -> item.claimed && item.mime.startsWith("image/"))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "Choose a stored photo. Video analysis is unavailable."));
    }

    public Evidence.Outline outline(Complaint complaint) {
        return photo(complaint, null).outline;
    }

    @org.springframework.transaction.annotation.Transactional
    public Evidence.Outline save(Complaint complaint, Evidence.Outline outline) {
        int width = outline.width(), height = outline.height();
        var points = outline.polygon();
        if (width < 1 || height < 1 || (long) width*height > 40000000 ||
                points == null || points.size() < 3 || points.size() > 1500 ||
                points.stream().anyMatch(p -> p == null || p.size() != 2 || p.contains(null) ||
                        !(p.get(0) >= 0 && p.get(0) <= width && p.get(1) >= 0 && p.get(1) <= height)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid outline coordinates");
        double area = 0;
        for (int i = 0; i < points.size(); i++) {
            var a = points.get(i);
            var b = points.get((i+1) % points.size());
            area += a.get(0)*b.get(1) - b.get(0)*a.get(1);
        }
        if (Math.abs(area) < 2 || Math.abs(area) > 2.0*width*height)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Outline a visible region");
        var image = photo(complaint, null);
        image.outline = new Evidence.Outline(width, height, points,
                "MobileSAM".equals(outline.source()) ? "MobileSAM" : "Manual");
        return image.outline;
    }

    public Result analyze(Complaint complaint, Long proofId, String points) {
        var image = photo(complaint, proofId);
        if (points.length() > 500 || !points.matches("[0-9.,;]*"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid selection");
        try {
            Result result = client.post().uri("/segment?points={points}", points).contentType(MediaType.APPLICATION_OCTET_STREAM)
                    .body(image.content).retrieve().body(Result.class);
            if (result == null || result.detections() == null || result.width() <= 0 || result.height() <= 0)
                throw new RestClientException("Missing analysis");
            return result;
        } catch (RestClientResponseException e) {
            if (!points.isEmpty() && e.getStatusCode().value() == 503)
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "MobileSAM is unavailable. Trace manually.");
            if (e.getStatusCode().value() == 422 || e.getStatusCode().value() == 413)
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Cannot analyse this image.");
            throw unavailable();
        } catch (RestClientException e) {
            throw unavailable();
        }
    }

    private ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "YOLO service unavailable. Retry or review the evidence manually.");
    }
}
