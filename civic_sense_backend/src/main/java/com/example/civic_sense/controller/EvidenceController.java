package com.example.civic_sense.controller;

import com.example.civic_sense.repository.*;
import com.example.civic_sense.service.EvidenceService;
import io.jsonwebtoken.*;
import java.io.IOException;
import java.security.Principal;
import java.util.*;
import javax.crypto.SecretKey;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/evidence")
public class EvidenceController {
    private final EvidenceRepository evidence;
    private final EvidenceService service;
    private final UserRepository users;
    private final SecretKey signingKey = Jwts.SIG.HS256.key().build();

    public EvidenceController(EvidenceRepository evidence, EvidenceService service, UserRepository users) {
        this.evidence = evidence;
        this.service = service;
        this.users = users;
    }

    @PostMapping
    public Map<String, String> upload(@RequestParam MultipartFile file, Principal principal) throws IOException {
        return Map.of("reference", service.upload(file, users.findByEmail(principal.getName()).orElseThrow()));
    }

    @GetMapping("/{id}/link")
    public ResponseEntity<Map<String, String>> link(@PathVariable UUID id) {
        if (!evidence.existsByIdAndClaimedTrue(id)) return ResponseEntity.notFound().build();
        String ticket = Jwts.builder().subject(id.toString())
                .expiration(new Date(System.currentTimeMillis() + 300000)).signWith(signingKey).compact();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("path", "/api/evidence/content/" + id + "?ticket=" + ticket));
    }

    @GetMapping("/content/{id}")
    public ResponseEntity<byte[]> content(@PathVariable UUID id, @RequestParam String ticket) {
        try {
            Jwts.parser().verifyWith(signingKey).requireSubject(id.toString()).build().parseSignedClaims(ticket);
        } catch (JwtException | IllegalArgumentException invalid) {
            return ResponseEntity.status(403).build();
        }
        var item = evidence.findById(id).orElseThrow();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(item.mime)).body(item.content);
    }
}
