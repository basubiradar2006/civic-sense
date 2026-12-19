package com.example.civic_sense.repository;

import com.example.civic_sense.entity.Complaint;
import com.example.civic_sense.entity.User;
import com.example.civic_sense.dto.MapPoint;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

public interface ComplaintRepository
        extends JpaRepository<Complaint, Long> {

    List<Complaint> findByMergedIntoIdIsNullAndLatitudeBetweenAndLongitudeBetween(
            double south, double north, double west, double east);

    @Query("""
        select c.id, c.category, c.photoEdges from Complaint c
        where c.photoEdges is not null and c.mergedIntoId is null and c.status <> 'PENDING'
        order by c.id desc
        """)
    List<Object[]> reviewedPhotos(org.springframework.data.domain.Pageable page);

    interface LocationMedia {
        Long getId();
        String getMediaUrl();
        String getMediaType();
    }

    @Query("""
        select c.id as id, c.mediaUrl as mediaUrl, c.mediaType as mediaType
        from Complaint c
        where c.id = :master or c.mergedIntoId = :master
           or (c.latitude = :latitude and c.longitude = :longitude)
        order by c.id
        """)
    List<LocationMedia> locationMedia(Long master, Double latitude, Double longitude);

    // Complaints created by a citizen (includes merged child reports)
    List<Complaint> findByUser(User user);

    List<Complaint> findByUserOrderByIdDesc(User user);

    // Complaints assigned to a contractor
    List<Complaint> findByContractor(User contractor);

    List<Complaint> findByContractorAndMergedIntoIdIsNull(User contractor);

    List<Complaint> findTop10ByOrderByIdDesc();

    // =====================================================
    // MASTER COMPLAINTS ONLY (duplicates are hidden)
    // =====================================================

    List<Complaint> findByMergedIntoIdIsNull();

    @Query("""
        SELECT new com.example.civic_sense.dto.MapPoint(
            c.id, c.latitude, c.longitude, c.category, c.status,
            upper(coalesce(nullif(trim(c.severityLevel), ''), nullif(trim(c.priority), ''), 'UNASSESSED')),
            c.createdAt, c.reportCount, c.mergedIntoId, c.severityAssessment)
        FROM Complaint c
        ORDER BY c.id DESC
    """)
    List<MapPoint> findMapPoints();

    List<Complaint> findTop20ByMergedIntoIdIsNullOrderByIdDesc();

    List<Complaint> findByMergedIntoIdIsNullAndStatusNotIn(
            Collection<String> statuses
    );

    // Child reports merged into a master complaint
    List<Complaint> findByMergedIntoIdOrderByIdAsc(Long mergedIntoId);

    boolean existsByMergedIntoIdAndUser(Long mergedIntoId, User user);

    // =====================================================
    // DUPLICATE DETECTION
    // Open master complaints of the same category inside a
    // small bounding box. The exact distance check
    // (Haversine) happens in Java afterwards.
    // =====================================================

    @Query("""
        SELECT c FROM Complaint c
        WHERE c.mergedIntoId IS NULL
          AND LOWER(c.category) = LOWER(:category)
          AND (c.status IS NULL OR c.status NOT IN ('COMPLETED', 'RESOLVED'))
          AND c.latitude BETWEEN :minLat AND :maxLat
          AND c.longitude BETWEEN :minLon AND :maxLon
    """)
    List<Complaint> findOpenDuplicateCandidates(
            @Param("category") String category,
            @Param("minLat") double minLat,
            @Param("maxLat") double maxLat,
            @Param("minLon") double minLon,
            @Param("maxLon") double maxLon
    );

    // =====================================================
    // AREA ACTIVITY (used as a "usage" signal)
    // Number of distinct issues reported around a point.
    // =====================================================

    @Query("""
        SELECT COUNT(c) FROM Complaint c
        WHERE c.mergedIntoId IS NULL
          AND c.latitude BETWEEN :minLat AND :maxLat
          AND c.longitude BETWEEN :minLon AND :maxLon
          AND c.createdAt >= :since
    """)
    long countIssuesInArea(
            @Param("minLat") double minLat,
            @Param("maxLat") double maxLat,
            @Param("minLon") double minLon,
            @Param("maxLon") double maxLon,
            @Param("since") LocalDateTime since
    );
}
