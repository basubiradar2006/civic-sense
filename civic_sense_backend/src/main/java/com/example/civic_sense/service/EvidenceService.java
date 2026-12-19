package com.example.civic_sense.service;

import com.example.civic_sense.entity.*;
import com.example.civic_sense.repository.EvidenceRepository;
import java.io.*;
import java.time.Instant;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

@Service
public class EvidenceService {
    private final EvidenceRepository repository;

    public EvidenceService(EvidenceRepository repository) {
        this.repository = repository;
    }

    public String upload(MultipartFile file, User owner) throws IOException {
        byte[] bytes = file.getBytes();
        if (bytes.length < 12 || bytes.length > 25 * 1024 * 1024) {
            throw new IllegalArgumentException("Choose a photo or video up to 25 MB");
        }
        String header = HexFormat.of().formatHex(bytes, 0, 12);
        Evidence item = new Evidence();
        String mime;
        if (header.startsWith("ffd8ff")) mime = "image/jpeg";
        else if (header.startsWith("89504e470d0a1a0a")) mime = "image/png";
        else if (header.startsWith("52494646") && header.endsWith("57454250")) mime = "image/webp";
        else if (header.startsWith("1a45dfa3")) mime = "video/webm";
        else if (header.startsWith("66747970", 8)) mime = "video/mp4";
        else throw new IllegalArgumentException("Use JPEG, PNG, WebP, WebM or MP4");
        if (mime.startsWith("image/") && !mime.equals("image/webp")) {
            try (var input = javax.imageio.ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
                var readers = javax.imageio.ImageIO.getImageReaders(input);
                if (!readers.hasNext()) throw new IllegalArgumentException("Unreadable photo");
                var reader = readers.next();
                try {
                    reader.setInput(input);
                    if ((long) reader.getWidth(0) * reader.getHeight(0) > 40000000)
                        throw new IllegalArgumentException("Photo resolution above 40 MP");
                    var features = PhotoReview.inspect(reader.read(0));
                    item.qualityWarning = features.warning();
                    if (item.qualityWarning == null) item.edges = features.edges();
                } finally {
                    reader.dispose();
                }
            }
        }
        item.id = UUID.randomUUID();
        item.ownerId = owner.getId();
        item.uploaded = Instant.now();
        item.content = bytes;
        item.mime = mime;
        repository.save(item);
        return "evidence:" + item.id;
    }

    // Runs in the same transaction as the report or work-photo insert.
    public Evidence claim(String reference, User owner, boolean video) {
        if (reference == null || !reference.startsWith("evidence:"))
            throw new IllegalArgumentException("Upload the evidence first");
        var item = repository.findById(UUID.fromString(reference.substring(9))).orElseThrow();
        if (item.claimed || !item.ownerId.equals(owner.getId()) || video != item.mime.startsWith("video/"))
            throw new IllegalArgumentException("Upload new evidence of the requested type");
        item.claimed = true;
        return item;
    }

    @Scheduled(fixedDelay = 3600000)
    public void cleanUp() {
        repository.removeExpired(Instant.now().minusSeconds(86400));
    }
}
