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
    @Column(columnDefinition = "bytea")
    public byte[] content;
}