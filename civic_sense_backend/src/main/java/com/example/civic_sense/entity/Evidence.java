package com.example.civic_sense.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
public class Evidence {
    @Id public UUID id;
    @Version public long version;
    public Long ownerId;
    public Instant uploaded;
    public boolean claimed;
    public String mime;
    public Long edges;
    public String qualityWarning;
    public record Outline(int width, int height, java.util.List<java.util.List<Double>> polygon, String source) {}
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.JSON)
    public Outline outline;
    @Column(columnDefinition = "bytea")
    public byte[] content;
}
