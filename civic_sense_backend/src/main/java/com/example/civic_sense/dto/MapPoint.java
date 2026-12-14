package com.example.civic_sense.dto;

import com.example.civic_sense.severity.SeverityAssessment;
import java.time.LocalDateTime;

public record MapPoint(Long id, Double latitude, Double longitude, String category,
                       String status, String priority, LocalDateTime createdAt,
                       Integer reportCount, Long mergedIntoId, String roadName) {
    public MapPoint(Long id, Double latitude, Double longitude, String category,
                    String status, String priority, LocalDateTime createdAt,
                    Integer reportCount, Long mergedIntoId, SeverityAssessment assessment) {
        this(id, latitude, longitude, category, status, priority, createdAt, reportCount, mergedIntoId,
                assessment == null ? null : assessment.roadName());
    }
}
