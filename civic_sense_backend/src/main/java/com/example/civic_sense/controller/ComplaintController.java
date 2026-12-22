package com.example.civic_sense.controller;

import com.example.civic_sense.dto.NearbyComplaintResponse;
import com.example.civic_sense.dto.MapPoint;
import com.example.civic_sense.entity.Complaint;
import com.example.civic_sense.entity.Role;
import com.example.civic_sense.entity.User;
import com.example.civic_sense.entity.WorkPhoto;
import com.example.civic_sense.repository.ComplaintRepository;
import com.example.civic_sense.repository.LikeRepository;
import com.example.civic_sense.repository.UserRepository;
import com.example.civic_sense.repository.WorkPhotoRepository;
import com.example.civic_sense.service.ComplaintService;
import com.example.civic_sense.service.PotholeVision;
import com.example.civic_sense.severity.SeverityService;
import com.example.civic_sense.severity.SeverityReview;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Complaint REST API.
 *
 * Every write goes through {@link ComplaintService} which handles
 * duplicate merging, severity scoring and real-time broadcasting.
 */
@RestController
@RequestMapping("/api/complaints")
public class ComplaintController {

    private final com.example.civic_sense.service.EvidenceService evidence;
    private final ComplaintRepository complaintRepository;
    private final UserRepository userRepository;
    private final LikeRepository likeRepository;
    private final WorkPhotoRepository workPhotoRepository;
    private final PotholeVision vision;
    private final ComplaintService complaintService;
    private final SeverityService severityService;

    public ComplaintController(
            com.example.civic_sense.service.EvidenceService evidence,
            ComplaintRepository complaintRepository,
            UserRepository userRepository,
            LikeRepository likeRepository,
            WorkPhotoRepository workPhotoRepository,
            PotholeVision vision,
            ComplaintService complaintService,
            SeverityService severityService) {

        this.evidence = evidence;
        this.complaintRepository = complaintRepository;
        this.userRepository = userRepository;
        this.likeRepository = likeRepository;
        this.workPhotoRepository = workPhotoRepository;
        this.vision = vision;
        this.complaintService = complaintService;
        this.severityService = severityService;
    }

    // =====================================================
    // CREATE COMPLAINT
    // Duplicates (same category, same spot) are merged
    // automatically - see ComplaintService#create.
    // Response field "submissionResult": NEW | MERGED | ALREADY_REPORTED
    // =====================================================

    @PostMapping
    public Complaint createComplaint(
            @RequestBody Complaint complaint,
            Principal principal) {

        return complaintService.create(complaint, currentUser(principal));
    }

    // =====================================================
    // GET ALL COMPLAINTS (master complaints only,
    // highest severity first)
    // ?includeMerged=true also returns child reports
    // =====================================================

    @GetMapping
    public List<Complaint> getComplaints(
            @RequestParam(defaultValue = "false") boolean includeMerged,
            Principal principal) {

        List<Complaint> complaints = new ArrayList<>(
                includeMerged
                        ? complaintRepository.findAll()
                        : complaintRepository.findByMergedIntoIdIsNull());

        complaints.sort(BY_SEVERITY);

        addLikeInformation(complaints, currentUser(principal));

        return complaints;
    }

    // =====================================================
    // GET MY COMPLAINTS (including the ones merged
    // into somebody else's report)
    // =====================================================

    @GetMapping("/my")
    public List<Complaint> getMyComplaints(Principal principal) {

        User user = currentUser(principal);

        List<Complaint> complaints = complaintRepository.findByUserOrderByIdDesc(user);

        addLikeInformation(complaints, user);

        return complaints;
    }

    // =====================================================
    // GET CONTRACTOR ASSIGNED COMPLAINTS
    // =====================================================

    @GetMapping("/assigned")
    public List<Complaint> getAssignedComplaints(Principal principal) {

        List<Complaint> complaints = new ArrayList<>(
                complaintRepository.findByContractorAndMergedIntoIdIsNull(currentUser(principal)));

        complaints.sort(BY_SEVERITY);

        return complaints;
    }

    // =====================================================
    // GET RECENT COMPLAINTS (community feed)
    // =====================================================

    @GetMapping("/recent")
    public List<Complaint> getRecentComplaints(Principal principal) {

        List<Complaint> complaints = complaintRepository.findTop20ByMergedIntoIdIsNullOrderByIdDesc();

        addLikeInformation(complaints, currentUser(principal));

        return complaints;
    }

    // =====================================================
    // MERGED REPORTS OF A COMPLAINT
    // Who else reported the same issue
    // =====================================================

    @GetMapping("/{id}/reports")
    public List<Complaint> getMergedReports(@PathVariable Long id) {

        Complaint master = complaintService.masterOf(complaintService.get(id));

        List<Complaint> reports = new ArrayList<>();
        reports.add(master);
        reports.addAll(complaintRepository.findByMergedIntoIdOrderByIdAsc(master.getId()));

        return reports;
    }

    // =====================================================
    // SEVERITY
    // =====================================================

    @GetMapping("/{id}/potholes/outline")
    public ResponseEntity<com.example.civic_sense.entity.Evidence.Outline> outline(@PathVariable Long id, Principal principal) {
        requireOfficer(principal);
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(vision.outline(complaintService.get(id)));
    }

    @PutMapping("/{id}/potholes/outline")
    public com.example.civic_sense.entity.Evidence.Outline saveOutline(@PathVariable Long id,
            @RequestBody com.example.civic_sense.entity.Evidence.Outline outline, Principal principal) {
        requireOfficer(principal);
        return vision.save(complaintService.get(id), outline);
    }

    @PostMapping("/{id}/potholes")
    public ResponseEntity<PotholeVision.Result> potholes(@PathVariable Long id,
            @RequestParam(defaultValue = "") String points,
            @RequestParam(required = false) Long proofId, Principal principal) {
        requireOfficer(principal);
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(vision.analyze(complaintService.get(id), proofId, points));
    }

    @PostMapping("/{id}/inspection")
    public Complaint requestInspection(@PathVariable Long id, Principal principal) {
        requireOfficer(principal);
        return complaintService.requestInspection(id);
    }

    @PostMapping("/{id}/severity/refresh")
    public Map<String, Object> refreshSeverity(@PathVariable Long id, Principal principal) {

        requireOfficer(principal);
        Complaint master = complaintService.masterOf(complaintService.get(id));

        severityService.refreshAsync(master.getId());

        return Map.of(
                "message", "Severity analysis started",
                "complaintId", master.getId());
    }

    // Re-score every open complaint
    @PostMapping("/severity/recompute")
    public Map<String, Object> recomputeAll(Principal principal) {

        requireOfficer(principal);
        int count = complaintService.recomputeAllOpen();

        return Map.of(
                "message", "Severity recomputed",
                "complaints", count);
    }

    @GetMapping("/{id}/severity/roads")
    public SeverityReview.Options severityRoads(@PathVariable Long id, Principal principal) {
        requireOfficer(principal);
        return severityService.reviewOptions(complaintService.masterOf(complaintService.get(id)));
    }

    @PutMapping("/{id}/severity/review")
    public Complaint reviewSeverity(@PathVariable Long id, @RequestBody SeverityReview.Request request, Principal principal) {
        User officer = requireOfficer(principal);
        return severityService.review(complaintService.masterOf(complaintService.get(id)), request, officer.getId());
    }

    // =====================================================
    // MANUAL MERGE
    // PUT /api/complaints/{duplicateId}/merge/{masterId}
    // =====================================================

    @PutMapping("/{duplicateId}/merge/{masterId}")
    public Complaint mergeComplaint(
            @PathVariable Long duplicateId,
            @PathVariable Long masterId, Principal principal) {

        requireOfficer(principal);
        return complaintService.merge(duplicateId, masterId);
    }

    // =====================================================
    // GET NEARBY COMPLAINTS
    //
    // /api/complaints/nearby
    // ?latitude=12.9786
    // &longitude=77.364
    // &radius=5
    //
    // radius = kilometers
    // =====================================================

    @GetMapping("/nearby")
    public List<NearbyComplaintResponse> getNearbyComplaints(
            @RequestParam double latitude,
            @RequestParam double longitude,
            @RequestParam(defaultValue = "5") double radius,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "50") int size,
            Principal principal) {
        if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && radius > 0 && radius <= 100)
                || page < 0 || size < 1 || size > 100) {
            throw new IllegalArgumentException("Check coordinates, radius (up to 100 km), page and size");
        }
        double delta = Math.toDegrees(radius / 6371.0);
        double span = Math.abs(latitude) + delta >= 90 ? 180 :
                Math.toDegrees(Math.asin(Math.sin(Math.toRadians(delta)) / Math.cos(Math.toRadians(latitude))));
        boolean wraps = Math.abs(longitude) + span >= 180;
        var candidates = complaintRepository.findByMergedIntoIdIsNullAndLatitudeBetweenAndLongitudeBetween(
                latitude - delta, latitude + delta, wraps ? -180 : longitude - span, wraps ? 180 : longitude + span);
        record Match(Complaint report, double distance) {}
        var matches = candidates.stream()
                .map(c -> new Match(c, calculateDistance(latitude, longitude, c.getLatitude(), c.getLongitude())))
                .filter(m -> m.distance() <= radius)
                .sorted(Comparator.comparingDouble(Match::distance).thenComparing(m -> m.report().getId()))
                .skip((long) page * size).limit(size).toList();
        addLikeInformation(matches.stream().map(Match::report).toList(), currentUser(principal));
        return matches.stream().map(m -> {
            Complaint c = m.report();
            return new NearbyComplaintResponse(c.getId(), c.getCategory(), c.getDescription(),
                    c.getLatitude(), c.getLongitude(), c.getAddress(), c.getMediaUrl(), c.getMediaType(),
                    c.getStatus(), c.getPriority(), c.getSeverityScore(), c.getCapturedAt(),
                    m.distance(), c.getLikeCount(), c.isLiked());
        }).toList();
    }

    // =====================================================
    // GET SINGLE COMPLAINT
    // =====================================================

    public record MapMedia(Long reportId, String mediaUrl, String mediaType, boolean workPhoto) {}

    @GetMapping("/{id}/map-media")
    public List<MapMedia> mapMedia(@PathVariable Long id) {
        Complaint selected = complaintService.get(id);
        Long master = selected.getMergedIntoId() == null ? id : selected.getMergedIntoId();
        var reports = complaintRepository.locationMedia(master, selected.getLatitude(), selected.getLongitude());
        Map<String, MapMedia> gallery = new java.util.LinkedHashMap<>();
        // Start with the clicked pin even when it is a child of an older issue.
        if (selected.getMediaUrl() != null && !selected.getMediaUrl().isBlank()) {
            gallery.put(selected.getMediaUrl(), new MapMedia(id, selected.getMediaUrl(), selected.getMediaType(), false));
        }
        for (var report : reports) {
            String url = report.getMediaUrl();
            if (url != null && !url.isBlank()) {
                gallery.putIfAbsent(url, new MapMedia(report.getId(), url, report.getMediaType(), false));
            }
        }
        var ids = reports.stream().map(ComplaintRepository.LocationMedia::getId).toList();
        for (var proof : workPhotoRepository.locationProof(ids)) {
            String url = proof.getPhotoUrl();
            if (url != null && !url.isBlank()) {
                gallery.putIfAbsent(url, new MapMedia(proof.getReportId(), url, "PHOTO", true));
            }
        }
        return List.copyOf(gallery.values());
    }

    @GetMapping("/map")
    public List<MapPoint> mapPoints(Principal principal) {
        if (principal == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        currentUser(principal);
        return complaintRepository.findMapPoints();
    }

    public record Feedback(int stars, boolean requestReopen) {}

    @PutMapping("/{id}/feedback")
    public Complaint feedback(@PathVariable Long id, @RequestBody Feedback feedback, Principal principal) {
        return complaintService.feedback(id, currentUser(principal), feedback.stars(), feedback.requestReopen());
    }

    @GetMapping("/{id}")
    public Complaint getComplaint(@PathVariable Long id) {

        return complaintService.get(id);
    }

    // =====================================================
    // STATUS TRANSITIONS
    // PENDING -> VERIFIED -> ASSIGNED -> IN_PROGRESS
    //         -> COMPLETED -> RESOLVED
    // =====================================================

    @PutMapping("/{id}/verify")
    public Complaint verifyComplaint(
            @PathVariable Long id,
            @RequestParam(required = false) Double budget,
            Principal principal) {

        requireOfficer(principal);
        if (budget != null && (!Double.isFinite(budget) || budget < 0)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Budget cannot be negative");
        }
        return complaintService.verify(id, budget);
    }

    @PutMapping("/{complaintId}/assign/{contractorId}")
    public Complaint assignContractor(
            @PathVariable Long complaintId,
            @PathVariable Long contractorId,
            @RequestParam(required = false) Double budget,
            Principal principal) {

        requireOfficer(principal);
        if (budget != null && (!Double.isFinite(budget) || budget < 0)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Budget cannot be negative");
        }
        return complaintService.assign(complaintId, contractorId, budget);
    }

    public record BudgetUpdate(Double amount) {}

    @PutMapping("/{id}/budget")
    public Complaint updateBudget(
            @PathVariable Long id,
            @RequestBody BudgetUpdate request,
            Principal principal) {

        requireOfficer(principal);
        if (request == null || request.amount() == null || !Double.isFinite(request.amount()) || request.amount() < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid non-negative budget amount");
        }
        return complaintService.updateBudget(id, request.amount());
    }

    @PutMapping("/{id}/start")
    public Complaint startComplaint(
            @PathVariable Long id,
            Principal principal) {

        return complaintService.start(id, currentUser(principal));
    }

    @PutMapping("/{id}/complete")
    public Complaint completeComplaint(
            @PathVariable Long id,
            @RequestBody(required = false) ComplaintService.Position position,
            Principal principal) {

        return complaintService.complete(id, currentUser(principal), position);
    }

    @PutMapping("/{id}/resolve")
    public Complaint resolveComplaint(@PathVariable Long id, Principal principal) {

        requireOfficer(principal);
        return complaintService.resolve(id);
    }

    // Officer rejects the completed work -> back to IN_PROGRESS
    @PutMapping("/{id}/reopen")
    public Complaint reopenComplaint(@PathVariable Long id, Principal principal) {

        requireOfficer(principal);
        return complaintService.reopen(id);
    }

    // =====================================================
    // HELPERS
    // =====================================================

    private static final Comparator<Complaint> BY_SEVERITY =
            Comparator.comparingInt(ComplaintController::priorityRank)
                    .thenComparing(c -> c.getSeverityScore() == null ? -1.0 : c.getSeverityScore())
                    .reversed()
                    .thenComparing(Complaint::getId, Comparator.reverseOrder());

    private static int priorityRank(Complaint complaint) {
        return List.of("UNASSESSED", "LOW", "MEDIUM", "HIGH", "CRITICAL")
                .indexOf(complaint.getPriority() == null ? "UNASSESSED" : complaint.getPriority());
    }

    private User requireOfficer(Principal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in as an officer");
        }
        User user = currentUser(principal);
        if (user.getRole() != Role.OFFICER) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Officer access is required");
        }
        return user;
    }

    private User currentUser(Principal principal) {

        if (principal == null) {
            throw new RuntimeException("Please sign in again");
        }

        return userRepository
                .findByEmail(principal.getName())
                .orElseThrow(() -> new RuntimeException("User not found"));
    }

    private void addLikeInformation(List<Complaint> complaints, User currentUser) {

        if (complaints == null || complaints.isEmpty()) {
            return;
        }

        List<Long> complaintIds = complaints.stream().map(Complaint::getId).toList();

        Map<Long, Long> likeCounts = new HashMap<>();
        for (Object[] row : likeRepository.countLikesForComplaints(complaintIds)) {
            likeCounts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
        }

        Set<Long> likedIds = new HashSet<>(
                likeRepository.findLikedComplaintIds(currentUser.getId(), complaintIds));

        for (Complaint complaint : complaints) {
            complaint.setLikeCount(likeCounts.getOrDefault(complaint.getId(), 0L));
            complaint.setLiked(likedIds.contains(complaint.getId()));
        }
    }

    // =====================================================
    // UPLOAD / SAVE CONTRACTOR WORK PHOTOS
    //
    // POST
    // /api/complaints/{complaintId}/work-photos
    // =====================================================

    @PostMapping(
            "/{complaintId}/work-photos"
    )
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> saveWorkPhotos(
            @PathVariable Long complaintId,
            @RequestBody
            Map<String, List<String>> request,
            Principal principal) {

        // =============================================
        // GET COMPLAINT
        // =============================================

        Complaint complaint =
                complaintRepository
                        .findById(complaintId)
                        .orElseThrow(() ->
                                new RuntimeException(
                                        "Complaint not found"
                                ));

        // =============================================
        // GET LOGGED-IN CONTRACTOR
        // =============================================

        String email =
                principal.getName();

        User contractor =
                userRepository
                        .findByEmail(email)
                        .orElseThrow(() ->
                                new RuntimeException(
                                        "Contractor not found"
                                ));

        // =============================================
        // CHECK ASSIGNMENT
        // =============================================

        if (complaint.getContractor() == null ||
                !complaint
                        .getContractor()
                        .getId()
                        .equals(
                                contractor.getId()
                        )) {

            return ResponseEntity
                    .status(403)
                    .body(
                            "Complaint is not assigned to you"
                    );
        }

        // =============================================
        // MUST BE IN PROGRESS
        // =============================================

        if (!"IN_PROGRESS".equals(
                complaint.getStatus())) {

            return ResponseEntity
                    .badRequest()
                    .body(
                            "Work photos can only be uploaded when work is in progress"
                    );
        }

        // =============================================
        // GET PHOTO URLS
        // =============================================

        List<String> photoUrls =
                request.get(
                        "photoUrls"
                );

        if (photoUrls == null ||
                photoUrls.isEmpty()) {

            return ResponseEntity
                    .badRequest()
                    .body(
                            "No photos provided"
                    );
        }

        // =============================================
        // SAVE EACH PHOTO
        // =============================================

        for (String photoUrl : photoUrls) {

            var evidenceItem = evidence.claim(photoUrl, contractor, false);
            WorkPhoto workPhoto =
                    new WorkPhoto();

            workPhoto.setReviewNote(complaint.resembles(evidenceItem.edges)
                    ? "Looks similar to the original report. Check the repair manually." : evidenceItem.qualityWarning);
            workPhoto.setPhotoUrl(
                    photoUrl
            );

            workPhoto.setUploadedAt(
                    LocalDateTime.now()
            );

            workPhoto.setComplaint(
                    complaint
            );

            workPhoto.setContractor(
                    contractor
            );

            workPhotoRepository.save(
                    workPhoto
            );
        }

        // =============================================
        // RETURN ALL PHOTOS FOR COMPLAINT
        // =============================================

        return ResponseEntity.ok(
                workPhotoRepository
                        .findByComplaintId(
                                complaintId
                        )
        );
    }

    // =====================================================
    // GET CONTRACTOR WORK PHOTOS
    //
    // GET
    // /api/complaints/{complaintId}/work-photos
    // =====================================================

    @GetMapping(
            "/{complaintId}/work-photos"
    )
    public ResponseEntity<?> getWorkPhotos(
            @PathVariable Long complaintId) {

        // Make sure complaint exists
        if (!complaintRepository
                .existsById(complaintId)) {

            return ResponseEntity
                    .notFound()
                    .build();
        }

        List<WorkPhoto> photos =
                workPhotoRepository
                        .findByComplaintId(
                                complaintService.masterOf(complaintService.get(complaintId)).getId()
                        );

        return ResponseEntity.ok(
                photos
        );
    }

    // =====================================================
    // HAVERSINE DISTANCE CALCULATION
    // =====================================================

    private double calculateDistance(
            double lat1,
            double lon1,
            double lat2,
            double lon2) {

        final double EARTH_RADIUS_KM =
                6371.0;

        double latDistance =
                Math.toRadians(
                        lat2 - lat1
                );

        double lonDistance =
                Math.toRadians(
                        lon2 - lon1
                );

        double a =
                Math.sin(
                        latDistance / 2
                )
                        *
                        Math.sin(
                                latDistance / 2
                        )

                        +

                        Math.cos(
                                Math.toRadians(lat1)
                        )
                                *
                                Math.cos(
                                        Math.toRadians(lat2)
                                )
                                *
                                Math.sin(
                                        lonDistance / 2
                                )
                                *
                                Math.sin(
                                        lonDistance / 2
                                );

        double c =
                2
                        *
                        Math.atan2(
                                Math.sqrt(a),
                                Math.sqrt(
                                        1 - a
                                )
                        );

        return EARTH_RADIUS_KM * c;
    }
}
