package com.example.civic_sense.service;

import com.example.civic_sense.entity.Complaint;
import com.example.civic_sense.entity.Role;
import com.example.civic_sense.entity.User;
import com.example.civic_sense.realtime.RealtimeService;
import com.example.civic_sense.repository.ComplaintRepository;
import com.example.civic_sense.repository.UserRepository;
import com.example.civic_sense.repository.WorkPhotoRepository;
import com.example.civic_sense.severity.GeoUtils;
import com.example.civic_sense.severity.SeverityService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;

/**
 * Complaint lifecycle:
 *
 *   PENDING -> VERIFIED -> ASSIGNED -> IN_PROGRESS -> COMPLETED -> RESOLVED
 *
 * plus automatic duplicate merging: a new report with the same
 * category within a few metres of an open complaint is stored as
 * a child report of that complaint (mergedIntoId) and the master's
 * reportCount goes up. Officers work on the master only; every
 * status change is mirrored onto the children so each citizen
 * sees progress on their own report.
 */
@Service
public class ComplaintService {

    public static final String SUBMISSION_NEW = "NEW";
    public static final String SUBMISSION_MERGED = "MERGED";
    public static final String SUBMISSION_ALREADY_REPORTED = "ALREADY_REPORTED";

    private final ComplaintRepository complaintRepository;
    private final WorkPhotoRepository photos;
    private final EvidenceService evidence;
    private final UserRepository userRepository;
    private final ComplaintSlaService slaService;
    private final SeverityService severityService;
    private final com.example.civic_sense.severity.RoadIndex roads;
    private final RealtimeService realtimeService;

    private final double duplicateRadiusMeters;
    private final double maxDuplicateRadiusMeters;

    public ComplaintService(
            ComplaintRepository complaintRepository,
            UserRepository userRepository,
            WorkPhotoRepository photos, EvidenceService evidence,
            ComplaintSlaService slaService,
            SeverityService severityService, com.example.civic_sense.severity.RoadIndex roads,
            RealtimeService realtimeService,
            @Value("${civic.dedup.radius-meters:35}") double duplicateRadiusMeters,
            @Value("${civic.dedup.max-radius-meters:75}") double maxDuplicateRadiusMeters) {

        this.complaintRepository = complaintRepository;
        this.photos = photos;
        this.evidence = evidence;
        this.userRepository = userRepository;
        this.slaService = slaService;
        this.severityService = severityService;
        this.roads = roads;
        this.realtimeService = realtimeService;
        this.duplicateRadiusMeters = duplicateRadiusMeters;
        this.maxDuplicateRadiusMeters = maxDuplicateRadiusMeters;
    }

    // =====================================================
    // CREATE (with duplicate detection)
    // =====================================================

    @Transactional
    public Complaint create(Complaint input, User citizen) {

        LocalDateTime now = LocalDateTime.now();

        // Never trust server-managed fields coming from the browser
        if (citizen.getRole() != Role.CITIZEN) throw new IllegalArgumentException("Citizen account required");
        input.setUser(citizen);
        input.setStatus("PENDING");
        input.setCreatedAt(now);
        input.recordEvent("SUBMITTED", "Citizen");
        input.setDueAt(now.plusDays(slaService.getResolutionDays(input.getCategory())));
        input.setEscalated(false);
        input.setEscalatedAt(null);
        input.setContractor(null);
        input.setMergedIntoId(null);
        input.setReportCount(1);
        input.setLastReportedAt(now);
        input.setTrafficFactor(null);
        input.setEstimatedTrafficFactor(null);
        input.setVehicleCountSummary(null);
        input.setUsageFactor(null);
        input.setSeverityScore(null);
        input.setSeverityLevel(null);
        input.setPriority(null);
        input.setSeverityAssessment(null);
        input.setSeverityReviews(null);

        Complaint master = findDuplicate(input);
        if (master != null && hasAlreadyReported(master, citizen)) {
            master.setSubmissionResult(SUBMISSION_ALREADY_REPORTED);
            return master;
        }
        if (input.getMediaUrl() != null) {
            var photo = evidence.claim(input.getMediaUrl(), citizen, "VIDEO".equals(input.getMediaType()));
            if (photo.edges != null) {
                var samples = complaintRepository.reviewedPhotos(org.springframework.data.domain.PageRequest.of(0, 500))
                        .stream().map(row -> new PhotoReview.Example((Long) row[0], (String) row[1], (Long) row[2])).toList();
                var suggestion = PhotoReview.suggest(photo.edges, samples);
                input.reviewPhoto(photo.edges, null, suggestion.similarId(), suggestion.category());
            } else input.reviewPhoto(null, photo.qualityWarning, null, null);
        }

        if (master != null) {
            input.setMergedIntoId(master.getId());
            input.setStatus(master.getStatus());
            input.setContractor(master.getContractor());
            input.setDueAt(master.getDueAt());

            Complaint child = complaintRepository.save(input);

            master.recordEvent("REPORT_MERGED", "System");
            master.setReportCount(master.getReportCount() + 1);
            master.setLastReportedAt(now);
            severityService.considerDuplicateEvidence(master, input);

            Complaint savedMaster = severityService.recomputeAndPublish(master);

            // recomputeAndPublish synced the children, re-read this one
            child = complaintRepository.findById(child.getId()).orElse(child);
            child.setSubmissionResult(SUBMISSION_MERGED);

            realtimeService.publish("MERGED", savedMaster);
            realtimeService.publish("CREATED", child);

            return child;
        }

        // ---------------------------------------------
        // NEW ISSUE
        // ---------------------------------------------
        severityService.recompute(input);

        Complaint saved = complaintRepository.save(input);
        saved.setSubmissionResult(SUBMISSION_NEW);

        realtimeService.publish("CREATED", saved);

        return saved;
    }

    /** Nearest open complaint of the same category within the merge radius. */
    public Complaint findDuplicate(Complaint input) {
        // A GPS-only merge would notify an existing job's contractor without road review.
        if (isRoad(input)) return null;

        if (input.getLatitude() == null
                || input.getLongitude() == null
                || input.getCategory() == null) {
            return null;
        }

        double accuracy = input.getAccuracy() == null ? 0 : input.getAccuracy();
        double radius = Math.max(duplicateRadiusMeters, Math.min(accuracy, maxDuplicateRadiusMeters));

        double lat = input.getLatitude();
        double lon = input.getLongitude();
        double dLat = GeoUtils.latDelta(radius);
        double dLon = GeoUtils.lonDelta(radius, lat);

        List<Complaint> candidates = complaintRepository.findOpenDuplicateCandidates(
                input.getCategory(),
                lat - dLat, lat + dLat,
                lon - dLon, lon + dLon);

        return candidates.stream()
                .filter(c -> !Objects.equals(c.getId(), input.getId()))
                .filter(c -> GeoUtils.distanceMeters(lat, lon, c.getLatitude(), c.getLongitude()) <= radius)
                .min(Comparator.comparingDouble(
                        c -> GeoUtils.distanceMeters(lat, lon, c.getLatitude(), c.getLongitude())))
                .orElse(null);
    }

    private boolean hasAlreadyReported(Complaint master, User citizen) {
        return (master.getUser() != null && Objects.equals(master.getUser().getId(), citizen.getId()))
                || complaintRepository.existsByMergedIntoIdAndUser(master.getId(), citizen);
    }

    // =====================================================
    // MANUAL MERGE (officer marks a duplicate)
    // =====================================================

    @Transactional
    public Complaint merge(Long duplicateId, Long masterId) {

        if (Objects.equals(duplicateId, masterId)) {
            throw new RuntimeException("A complaint cannot be merged into itself");
        }

        Complaint duplicate = get(duplicateId);
        Complaint master = masterOf(get(masterId));

        if (duplicate.getMergedIntoId() != null) {
            throw new RuntimeException("Complaint #" + duplicateId + " is already merged");
        }
        if (Objects.equals(duplicate.getId(), master.getId())) {
            throw new RuntimeException("Complaint #" + duplicateId + " is already the master");
        }

        // Re-point the duplicate's own children to the new master
        List<Complaint> grandChildren = complaintRepository.findByMergedIntoIdOrderByIdAsc(duplicate.getId());
        for (Complaint gc : grandChildren) {
            gc.setMergedIntoId(master.getId());
        }
        complaintRepository.saveAll(grandChildren);

        master.recordEvent("REPORT_MERGED", "Officer");
        duplicate.setMergedIntoId(master.getId());
        complaintRepository.save(duplicate);

        master.setReportCount(master.getReportCount() + duplicate.getReportCount());
        master.setLastReportedAt(LocalDateTime.now());
        severityService.considerDuplicateEvidence(master, duplicate);

        Complaint saved = severityService.recomputeAndPublish(master);
        realtimeService.publish("MERGED", saved);

        return saved;
    }

    // =====================================================
    // STATUS TRANSITIONS
    // =====================================================

    private static boolean isRoad(Complaint c) {
        return com.example.civic_sense.severity.RoadContract.covers(c.getCategory());
    }

    private User roadContractor(Complaint c) {
        var reviews = c.getSeverityReviews();
        if (reviews.isEmpty()) return null;
        String confirmed = reviews.get(reviews.size() - 1).roadId();
        if (confirmed == null || "UNMATCHED".equals(confirmed)) return null;
        // Recheck the selected segment against the current map before notifying anyone.
        return roads.candidates(c.getLatitude(), c.getLongitude()).stream()
                .map(candidate -> candidate.road())
                .filter(road -> confirmed.equals(road.id()))
                .findFirst()
                .map(road -> roads.contractFor(road.way()))
                .flatMap(contract -> userRepository.findByEmail(contract.username() + "@road.invalid"))
                .filter(user -> user.getRole() == Role.CONTRACTOR).orElse(null);
    }

    @Transactional
    public Complaint verify(Long id) {
        return verify(id, null);
    }

    @Transactional
    public Complaint verify(Long id, Double budget) {
        Complaint c = masterOf(get(id));
        requireStatus(c, "PENDING", "verified");
        if (budget != null && Double.isFinite(budget) && budget >= 0) {
            c.setBudget(budget);
            c.recordEvent("BUDGET_ALLOCATED", "Officer");
        }
        c.setStatus("VERIFIED");
        if (isRoad(c)) {
            User contractor = roadContractor(c);
            if (contractor != null) {
                c.recordEvent("VERIFIED", "Officer");
                c.setContractor(contractor);
                c.setStatus("ASSIGNED");
                return saveAndPublish(c, false, "System");
            }
        }
        return saveAndPublish(c);
    }

    @Transactional
    public Complaint assign(Long id, Long contractorId) {
        return assign(id, contractorId, null);
    }

    @Transactional
    public Complaint assign(Long id, Long contractorId, Double budget) {
        Complaint c = masterOf(get(id));

        User contractor = userRepository.findById(contractorId)
                .orElseThrow(() -> new RuntimeException("Contractor not found"));

        if (contractor.getRole() != Role.CONTRACTOR) {
            throw new RuntimeException("Selected user is not a contractor");
        }

        // Allow re-assigning while still ASSIGNED (e.g. contractor unavailable)
        if (!"VERIFIED".equals(c.getStatus()) && !"ASSIGNED".equals(c.getStatus())) {
            throw new RuntimeException("Only VERIFIED complaints can be assigned");
        }

        if (budget != null && Double.isFinite(budget) && budget >= 0) {
            c.setBudget(budget);
            c.recordEvent("BUDGET_ALLOCATED", "Officer");
        }
        c.setContractor(contractor);
        c.setStatus("ASSIGNED");
        return saveAndPublish(c);
    }

    @Transactional
    public Complaint updateBudget(Long id, Double amount) {
        Complaint c = masterOf(get(id));
        c.setBudget(amount);
        c.recordEvent("BUDGET_UPDATED", "Officer");
        Complaint saved = complaintRepository.save(c);
        severityService.syncChildren(saved);
        realtimeService.publish("UPDATED", saved);
        return saved;
    }

    public Complaint start(Long id, User contractor) {
        Complaint c = masterOf(get(id));
        requireAssignedTo(c, contractor);
        requireStatus(c, "ASSIGNED", "started");
        c.setProofRequiredSince(LocalDateTime.now());
        c.setStatus("IN_PROGRESS");
        return saveAndPublish(c);
    }

    public record Position(double latitude, double longitude, double accuracy) {}

    public Complaint complete(Long id, User contractor, Position position) {
        Complaint c = masterOf(get(id));
        requireAssignedTo(c, contractor);
        requireStatus(c, "IN_PROGRESS", "completed");
        LocalDateTime since = c.getProofRequiredSince();
        if (!photos.existsByComplaintAndContractorAndUploadedAtGreaterThanEqual(c, contractor,
                since == null ? LocalDateTime.of(1970, 1, 1, 0, 0) : since)) {
            throw new IllegalArgumentException("Upload a new proof photo before completing this work");
        }
        if (c.getLatitude() != null && c.getLongitude() != null) {
            if (position == null || !(Math.abs(position.latitude()) <= 90 && Math.abs(position.longitude()) <= 180
                    && position.accuracy() > 0 && position.accuracy() <= 100)) {
                throw new IllegalArgumentException("Get a GPS fix with accuracy within 100 metres");
            }
            double distance = GeoUtils.distanceMeters(c.getLatitude(), c.getLongitude(),
                    position.latitude(), position.longitude());
            if (!(distance <= 100)) throw new IllegalArgumentException("Complete work within 100 metres of the issue");
            c.recordEvent("LOCATION_CHECKED", "System");
        }
        c.setStatus("COMPLETED");
        return saveAndPublish(c);
    }

    public Complaint resolve(Long id) {
        Complaint c = masterOf(get(id));
        requireStatus(c, "COMPLETED", "resolved");
        c.setStatus("RESOLVED");
        return saveAndPublish(c);
    }

    /** Officer sends completed work back to the contractor. */
    public Complaint reopen(Long id) {
        Complaint c = masterOf(get(id));
        if (!("RESOLVED".equals(c.getStatus()) && Boolean.TRUE.equals(c.getReopenRequested()))) {
            requireStatus(c, "COMPLETED", "reopened");
        }
        c.setProofRequiredSince(LocalDateTime.now());
        c.setStatus("IN_PROGRESS");
        return saveAndPublish(c, true);
    }

    // =====================================================
    // SLA ESCALATION (called by the scheduler)
    // =====================================================

    public void escalateOverdue() {
        LocalDateTime now = LocalDateTime.now();

        for (Complaint c : openMasters()) {
            boolean overdue = c.getDueAt() != null && now.isAfter(c.getDueAt());

            if (overdue && !c.isEscalated()) {
                c.recordEvent("OVERDUE", "System");
                c.setEscalated(true);
                c.setEscalatedAt(now);
                severityService.recompute(c);
                Complaint saved = complaintRepository.save(c);
                severityService.syncChildren(saved);
                realtimeService.publish("ESCALATED", saved);
            }
        }
    }

    /** Re-score every open complaint (SLA factor changes with time). */
    public int recomputeAllOpen() {
        List<Complaint> open = openMasters();
        for (Complaint c : open) {
            var before = c.getSeverityAssessment();
            String previousVehicleCount = c.getVehicleCountSummary();

            severityService.recompute(c);
            if (!Objects.equals(before, c.getSeverityAssessment())
                    || !Objects.equals(previousVehicleCount, c.getVehicleCountSummary())) {
                Complaint saved;
                try {
                    saved = complaintRepository.save(c);
                } catch (org.springframework.dao.OptimisticLockingFailureException changed) {
                    continue; // The existing periodic job will apply the newer evidence on its next pass.
                }
                severityService.syncChildren(saved);
                realtimeService.publish("SEVERITY", saved);
            }
        }
        return open.size();
    }

    public List<Complaint> openMasters() {
        return complaintRepository.findByMergedIntoIdIsNullAndStatusNotIn(List.of("COMPLETED", "RESOLVED"));
    }

    // =====================================================
    // HELPERS
    // =====================================================

    public Complaint get(Long id) {
        return complaintRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Complaint not found"));
    }

    public Complaint masterOf(Complaint complaint) {
        if (complaint.getMergedIntoId() == null) {
            return complaint;
        }
        return get(complaint.getMergedIntoId());
    }

    @Transactional
    public Complaint feedback(Long id, User user, int stars, boolean request) {
        Complaint report = get(id);
        if (!report.getUser().getId().equals(user.getId()) || user.getRole() != Role.CITIZEN)
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.FORBIDDEN, "Only the reporter can leave feedback");
        Complaint c = masterOf(report);
        requireStatus(c, "RESOLVED", "rated");
        if (stars < 1 || stars > 5) throw new IllegalArgumentException("Choose a rating from 1 to 5");
        report.rate(stars);
        if (request && !Boolean.TRUE.equals(c.getReopenRequested())) {
            c.requestReopen();
            c.recordEvent("REOPEN_REQUESTED", "Citizen");
        }
        complaintRepository.save(report);
        realtimeService.publish("UPDATED", c);
        return report;
    }

    public Complaint requestInspection(Long id) {
        Complaint c = masterOf(get(id));
        if ("RESOLVED".equals(c.getStatus())) throw new IllegalArgumentException("This issue is already resolved");
        if (!c.getHistory().isEmpty() && "INSPECTION_REQUESTED".equals(
                c.getHistory().get(c.getHistory().size() - 1).action())) return c;
        c.recordEvent("INSPECTION_REQUESTED", "Officer");
        Complaint saved = complaintRepository.save(c);
        realtimeService.publish("UPDATED", saved);
        return saved;
    }

    private Complaint saveAndPublish(Complaint c) {
        return saveAndPublish(c, false);
    }

    private Complaint saveAndPublish(Complaint c, boolean rework) {
        return saveAndPublish(c, rework, null);
    }

    private Complaint saveAndPublish(Complaint c, boolean rework, String source) {
        String actor = source != null ? source : switch (c.getStatus()) {
            case "COMPLETED", "IN_PROGRESS" -> "Contractor";
            default -> "Officer";
        };
        c.recordEvent(rework ? "REOPENED" : c.getStatus(), rework ? "Officer" : actor);
        severityService.recompute(c);
        Complaint saved = complaintRepository.save(c);
        severityService.syncChildren(saved);
        realtimeService.publish("UPDATED", saved);
        return saved;
    }

    private static void requireStatus(Complaint c, String expected, String action) {
        if (!expected.equals(c.getStatus())) {
            throw new RuntimeException(
                    "Only " + expected + " complaints can be " + action
                            + " (current status: " + c.getStatus() + ")");
        }
    }

    private static void requireAssignedTo(Complaint c, User contractor) {
        if (c.getContractor() == null || !Objects.equals(c.getContractor().getId(), contractor.getId())) {
            throw new RuntimeException("This complaint is not assigned to you");
        }
    }
}
