package com.example.civic_sense.controller;

import com.example.civic_sense.entity.BudgetAllocation;
import com.example.civic_sense.entity.Complaint;
import com.example.civic_sense.entity.Role;
import com.example.civic_sense.entity.User;
import com.example.civic_sense.repository.BudgetAllocationRepository;
import com.example.civic_sense.repository.ComplaintRepository;
import com.example.civic_sense.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.format.TextStyle;
import java.util.*;

@RestController
@RequestMapping("/api")
public class AnalyticsController {

    private final ComplaintRepository complaintRepository;
    private final UserRepository userRepository;
    private final BudgetAllocationRepository allocationRepository;
    private final com.example.civic_sense.service.AiAnalysisService aiAnalysisService;

    public AnalyticsController(
            ComplaintRepository complaintRepository,
            UserRepository userRepository,
            BudgetAllocationRepository allocationRepository,
            com.example.civic_sense.service.AiAnalysisService aiAnalysisService) {
        this.complaintRepository = complaintRepository;
        this.userRepository = userRepository;
        this.allocationRepository = allocationRepository;
        this.aiAnalysisService = aiAnalysisService;
    }

    // =====================================================
    // AI ANALYSIS & BUDGET SUGGESTION ENGINE
    // =====================================================

    @GetMapping("/complaints/{id}/ai-analysis")
    public Map<String, Object> aiAnalysis(@PathVariable Long id, Principal principal) {
        User caller = requireUser(principal);
        Complaint c = complaintRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Complaint not found"));
        if (c.getMergedIntoId() != null) {
            c = complaintRepository.findById(c.getMergedIntoId()).orElse(c);
        }
        return aiAnalysisService.analyze(c, caller.getRole());
    }

    // =====================================================
    // CONTRACTOR RANKINGS & AI RECOMMENDATIONS (OFFICER)
    // =====================================================

    @GetMapping("/contractors/rankings")
    public List<Map<String, Object>> contractorRankings(
            @RequestParam(required = false) Long complaintId,
            Principal principal) {
        requireOfficer(principal);

        String targetCategory = null;
        String targetSeverity = null;
        if (complaintId != null) {
            Complaint target = complaintRepository.findById(complaintId).orElse(null);
            if (target != null) {
                targetCategory = target.getCategory();
                targetSeverity = target.getSeverityLevel() != null ? target.getSeverityLevel() : target.getPriority();
            }
        }

        List<User> contractors = userRepository.findByRole(Role.CONTRACTOR);
        List<Complaint> allMasters = complaintRepository.findByMergedIntoIdIsNull();
        List<Complaint> allComplaints = complaintRepository.findAll();

        // Collect all ratings (including merged children) grouped by master complaint
        Map<Long, List<Integer>> masterRatings = new HashMap<>();
        for (Complaint c : allComplaints) {
            if (c.getRating() != null && c.getRating() >= 1 && c.getRating() <= 5) {
                Long key = c.getMergedIntoId() == null ? c.getId() : c.getMergedIntoId();
                masterRatings.computeIfAbsent(key, k -> new ArrayList<>()).add(c.getRating());
            }
        }

        // Group master complaints by contractor id
        Map<Long, List<Complaint>> byCtr = new HashMap<>();
        for (Complaint c : allMasters) {
            if (c.getContractor() != null) {
                byCtr.computeIfAbsent(c.getContractor().getId(), k -> new ArrayList<>()).add(c);
            }
        }

        LocalDateTime now = LocalDateTime.now();
        List<Map<String, Object>> rows = new ArrayList<>();

        for (User ctr : contractors) {
            List<Complaint> jobs = byCtr.getOrDefault(ctr.getId(), List.of());
            int resolved = 0, active = 0, awaiting = 0, overdue = 0, timed = 0, onTime = 0, catSolved = 0;
            double totalBudget = 0, resolvedBudget = 0;
            List<Integer> stars = new ArrayList<>();

            for (Complaint c : jobs) {
                double b = c.getBudget() == null ? 0.0 : c.getBudget();
                totalBudget += b;
                if ("RESOLVED".equals(c.getStatus())) {
                    resolved++;
                    resolvedBudget += b;
                    if (targetCategory != null && targetCategory.equalsIgnoreCase(c.getCategory())) {
                        catSolved++;
                    }
                    if (c.getDueAt() != null && c.getResolvedAt() != null) {
                        timed++;
                        if (!c.getResolvedAt().isAfter(c.getDueAt())) onTime++;
                    }
                    stars.addAll(masterRatings.getOrDefault(c.getId(), List.of()));
                } else if ("COMPLETED".equals(c.getStatus())) {
                    awaiting++;
                } else {
                    active++;
                    if (c.isEscalated() || (c.getDueAt() != null && now.isAfter(c.getDueAt()))) {
                        overdue++;
                    }
                }
            }

            Double avgRating = stars.isEmpty()
                    ? null
                    : round2(stars.stream().mapToInt(Integer::intValue).average().orElse(0));
            Integer onTimeRate = timed == 0 ? null : (int) Math.round(100.0 * onTime / timed);

            String tier = "New";
            if (avgRating != null) {
                if (avgRating >= 4.5) tier = "Top Rated";
                else if (avgRating >= 3.8) tier = "Reliable";
                else if (avgRating >= 2.8) tier = "Average";
                else tier = "Needs Attention";
            }

            // Composite recommendation score (0..100)
            double ratingPts = avgRating != null ? (avgRating / 5.0) * 52.0 : 26.0;
            double slaPts = onTimeRate != null ? (onTimeRate / 100.0) * 20.0 : 10.0;
            double expPts = Math.min(12.0, resolved * 3.0);
            double catPts = Math.min(10.0, catSolved * 5.0);
            double loadPenalty = Math.min(12.0, active * 2.5) + Math.min(15.0, overdue * 5.0);
            double score = round1(Math.max(0.0, Math.min(100.0, ratingPts + slaPts + expPts + catPts - loadPenalty)));

            List<String> reasons = new ArrayList<>();
            if (avgRating != null && avgRating >= 4.5) {
                reasons.add(String.format("excellent %.1f★ citizen rating (%d review%s)", avgRating, stars.size(), stars.size() == 1 ? "" : "s"));
            } else if (avgRating != null && avgRating >= 3.8) {
                reasons.add(String.format("strong %.1f★ citizen rating (%d review%s)", avgRating, stars.size(), stars.size() == 1 ? "" : "s"));
            } else if (avgRating != null) {
                reasons.add(String.format("%.1f★ average rating from %d review%s", avgRating, stars.size(), stars.size() == 1 ? "" : "s"));
            } else {
                reasons.add("no citizen ratings yet");
            }
            if (onTimeRate != null) {
                reasons.add(onTimeRate + "% on-time SLA");
            }
            if (catSolved > 0 && targetCategory != null) {
                reasons.add(String.format("resolved %d %s job%s previously", catSolved, targetCategory, catSolved == 1 ? "" : "s"));
            } else if (resolved > 0) {
                reasons.add(String.format("%d solved issue%s", resolved, resolved == 1 ? "" : "s"));
            }
            if (overdue > 0) {
                reasons.add(String.format("%d overdue active job%s", overdue, overdue == 1 ? "" : "s"));
            } else if (active == 0) {
                reasons.add("immediately available (0 active jobs)");
            } else if (active <= 2) {
                reasons.add(String.format("light workload (%d active job%s)", active, active == 1 ? "" : "s"));
            } else {
                reasons.add(String.format("busy (%d active jobs)", active));
            }

            String aiReason = "Recommended because of " + String.join(", ", reasons) + ".";
            if ("CRITICAL".equalsIgnoreCase(targetSeverity) || "HIGH".equalsIgnoreCase(targetSeverity)) {
                if (overdue == 0 && (avgRating == null || avgRating >= 4.0)) {
                    aiReason = "Strong match for urgent work: " + String.join(", ", reasons) + ".";
                }
            }

            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", ctr.getId());
            m.put("name", ctr.getName() != null && !ctr.getName().isBlank() ? ctr.getName() : ctr.getEmail());
            m.put("email", ctr.getEmail());
            m.put("averageRating", avgRating);
            m.put("ratedCount", stars.size());
            m.put("totalAssigned", jobs.size());
            m.put("resolvedCount", resolved);
            m.put("activeCount", active);
            m.put("awaitingSignoffCount", awaiting);
            m.put("overdueCount", overdue);
            m.put("onTimeRate", onTimeRate);
            m.put("categoryExperience", catSolved);
            m.put("totalBudget", round2(totalBudget));
            m.put("resolvedBudget", round2(resolvedBudget));
            m.put("tier", tier);
            m.put("score", score);
            m.put("aiReason", aiReason);
            rows.add(m);
        }

        rows.sort((a, b) -> {
            int sc = Double.compare((Double) b.get("score"), (Double) a.get("score"));
            if (sc != 0) return sc;
            Double ra = (Double) a.get("averageRating");
            Double rb = (Double) b.get("averageRating");
            int rc = Double.compare(rb == null ? -1 : rb, ra == null ? -1 : ra);
            if (rc != 0) return rc;
            return Integer.compare((Integer) b.get("resolvedCount"), (Integer) a.get("resolvedCount"));
        });

        for (int i = 0; i < rows.size(); i++) {
            Map<String, Object> r = rows.get(i);
            boolean top = i < 3 && ((Integer) r.get("overdueCount") == 0);
            r.put("rank", i + 1);
            r.put("recommended", top);
            if (!top && (Integer) r.get("overdueCount") > 0) {
                r.put("aiReason", "Lower priority: " + r.get("aiReason").toString().replace("Recommended because of ", ""));
            } else if (!top && r.get("averageRating") == null && (Integer) r.get("resolvedCount") == 0) {
                r.put("aiReason", "New contractor: assign a lower-risk issue first to build citizen rating history.");
            }
        }
        return rows;
    }

    // =====================================================
    // CONTRACTOR PERFORMANCE & HISTORY
    // =====================================================

    @GetMapping("/contractor/performance")
    public Map<String, Object> contractorPerformance(
            @RequestParam(required = false) Long contractorId,
            Principal principal) {

        User caller = requireUser(principal);
        User target = caller;

        if (contractorId != null && !Objects.equals(contractorId, caller.getId())) {
            if (caller.getRole() != Role.OFFICER) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only officers can inspect other contractors");
            }
            target = userRepository.findById(contractorId)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Contractor not found"));
        } else if (caller.getRole() == Role.OFFICER && contractorId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide contractorId");
        } else if (caller.getRole() != Role.CONTRACTOR && caller.getRole() != Role.OFFICER) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Contractor or officer access required");
        }

        List<Complaint> masters = complaintRepository.findByContractorAndMergedIntoIdIsNull(target);
        Map<Long, List<Integer>> masterRatings = new HashMap<>();

        // Include ratings left on merged child reports as well as master complaints.
        for (Complaint c : complaintRepository.findByContractor(target)) {
            if (c.getRating() != null && c.getRating() >= 1 && c.getRating() <= 5) {
                Long key = c.getMergedIntoId() == null ? c.getId() : c.getMergedIntoId();
                masterRatings.computeIfAbsent(key, k -> new ArrayList<>()).add(c.getRating());
            }
        }

        int resolvedCount = 0;
        int activeCount = 0;
        int awaitingCount = 0;
        int overdueCount = 0;
        int onTimeResolved = 0;
        int timedResolved = 0;
        double totalBudget = 0;
        double resolvedBudget = 0;
        double activeBudget = 0;
        double totalHours = 0;
        int hourSamples = 0;

        Map<Integer, Integer> distribution = new LinkedHashMap<>();
        for (int s = 5; s >= 1; s--) distribution.put(s, 0);

        List<Integer> allStars = new ArrayList<>();
        List<Map<String, Object>> history = new ArrayList<>();

        YearMonth currentYm = YearMonth.now();
        Map<YearMonth, List<Integer>> monthlyStars = new LinkedHashMap<>();
        Map<YearMonth, Integer> monthlyResolved = new LinkedHashMap<>();
        Map<YearMonth, Double> monthlyBudget = new LinkedHashMap<>();
        for (int i = 5; i >= 0; i--) {
            YearMonth ym = currentYm.minusMonths(i);
            monthlyStars.put(ym, new ArrayList<>());
            monthlyResolved.put(ym, 0);
            monthlyBudget.put(ym, 0.0);
        }

        LocalDateTime now = LocalDateTime.now();

        for (Complaint c : masters) {
            double budget = c.getBudget() == null ? 0.0 : c.getBudget();
            totalBudget += budget;

            List<Integer> jobStars = masterRatings.getOrDefault(c.getId(), List.of());
            Double jobAvg = jobStars.isEmpty()
                    ? null
                    : round1(jobStars.stream().mapToInt(Integer::intValue).average().orElse(0));

            if ("RESOLVED".equals(c.getStatus())) {
                resolvedCount++;
                resolvedBudget += budget;
                if (c.getDueAt() != null && c.getResolvedAt() != null) {
                    timedResolved++;
                    if (!c.getResolvedAt().isAfter(c.getDueAt())) onTimeResolved++;
                }
                if (c.getCreatedAt() != null && c.getResolvedAt() != null) {
                    long mins = java.time.Duration.between(c.getCreatedAt(), c.getResolvedAt()).toMinutes();
                    if (mins >= 0) {
                        totalHours += mins / 60.0;
                        hourSamples++;
                    }
                }
                YearMonth ym = c.getResolvedAt() != null
                        ? YearMonth.from(c.getResolvedAt())
                        : (c.getCreatedAt() != null ? YearMonth.from(c.getCreatedAt()) : null);
                if (ym != null && monthlyResolved.containsKey(ym)) {
                    monthlyResolved.put(ym, monthlyResolved.get(ym) + 1);
                    monthlyBudget.put(ym, monthlyBudget.get(ym) + budget);
                    monthlyStars.get(ym).addAll(jobStars);
                }

                for (int star : jobStars) {
                    allStars.add(star);
                    distribution.put(star, distribution.get(star) + 1);
                }

                Map<String, Object> item = new LinkedHashMap<>();
                item.put("id", c.getId());
                item.put("code", String.format("CP-%04d", c.getId()));
                item.put("category", c.getCategory() == null ? "Issue" : c.getCategory());
                item.put("address", c.getAddress());
                item.put("description", c.getDescription());
                item.put("status", c.getStatus());
                item.put("severityLevel", c.getSeverityLevel() == null ? c.getPriority() : c.getSeverityLevel());
                item.put("budget", round2(budget));
                item.put("rating", c.getRating() != null ? Double.valueOf(c.getRating()) : jobAvg);
                item.put("ratingCount", jobStars.size());
                item.put("reportCount", c.getReportCount());
                item.put("reopenRequested", Boolean.TRUE.equals(c.getReopenRequested()));
                item.put("createdAt", c.getCreatedAt());
                item.put("resolvedAt", c.getResolvedAt());
                item.put("dueAt", c.getDueAt());
                history.add(item);
            } else if ("COMPLETED".equals(c.getStatus())) {
                awaitingCount++;
                activeBudget += budget;
            } else {
                activeCount++;
                activeBudget += budget;
                if (c.isEscalated() || (c.getDueAt() != null && now.isAfter(c.getDueAt()))) {
                    overdueCount++;
                }
            }
        }

        history.sort((a, b) -> {
            LocalDateTime da = (LocalDateTime) a.get("resolvedAt");
            LocalDateTime db = (LocalDateTime) b.get("resolvedAt");
            if (da != null && db != null) return db.compareTo(da);
            if (db != null) return 1;
            if (da != null) return -1;
            return Long.compare((Long) b.get("id"), (Long) a.get("id"));
        });

        Double avgRating = allStars.isEmpty()
                ? null
                : round2(allStars.stream().mapToInt(Integer::intValue).average().orElse(0));

        String tier = "New";
        if (avgRating != null) {
            if (avgRating >= 4.5 && allStars.size() >= 1) tier = "Top Rated";
            else if (avgRating >= 3.8) tier = "Reliable";
            else if (avgRating >= 2.8) tier = "Average";
            else tier = "Needs Attention";
        }

        List<Map<String, Object>> trend = new ArrayList<>();
        for (YearMonth ym : monthlyStars.keySet()) {
            List<Integer> st = monthlyStars.get(ym);
            Map<String, Object> pt = new LinkedHashMap<>();
            pt.put("label", shortMonth(ym));
            pt.put("month", ym.toString());
            pt.put("resolved", monthlyResolved.get(ym));
            pt.put("budget", round2(monthlyBudget.get(ym)));
            pt.put("avgRating", st.isEmpty() ? null : round2(st.stream().mapToInt(Integer::intValue).average().orElse(0)));
            pt.put("ratingCount", st.size());
            trend.add(pt);
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("contractorId", target.getId());
        res.put("contractorName", target.getName() != null ? target.getName() : target.getEmail());
        res.put("totalAssigned", masters.size());
        res.put("resolvedCount", resolvedCount);
        res.put("activeCount", activeCount);
        res.put("awaitingSignoffCount", awaitingCount);
        res.put("overdueCount", overdueCount);
        res.put("onTimeRate", timedResolved == 0 ? null : Math.round(100.0 * onTimeResolved / timedResolved));
        res.put("avgResolutionHours", hourSamples == 0 ? null : round1(totalHours / hourSamples));
        res.put("averageRating", avgRating);
        res.put("ratedCount", allStars.size());
        res.put("ratingDistribution", distribution);
        res.put("tier", tier);
        res.put("totalBudget", round2(totalBudget));
        res.put("resolvedBudget", round2(resolvedBudget));
        res.put("activeBudget", round2(activeBudget));
        res.put("trend", trend);
        res.put("history", history);
        return res;
    }

    // =====================================================
    // OFFICER FINANCIAL ANALYSIS
    // =====================================================

    public record AllocationRequest(
            Double amount,
            String periodType,
            LocalDate periodStart,
            String periodLabel,
            String department,
            String referenceCode,
            String notes
    ) {}

    @PostMapping("/finance/allocations")
    public BudgetAllocation createAllocation(@RequestBody AllocationRequest req, Principal principal) {
        User officer = requireOfficer(principal);
        if (req == null || req.amount() == null || !Double.isFinite(req.amount()) || req.amount() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a positive allotment amount");
        }
        String type = normalizePeriodType(req.periodType());
        LocalDate start = req.periodStart() == null ? LocalDate.now() : req.periodStart();
        start = normalizePeriodStart(type, start);

        BudgetAllocation a = new BudgetAllocation();
        a.setAmount(round2(req.amount()));
        a.setPeriodType(type);
        a.setPeriodStart(start);
        a.setPeriodLabel(req.periodLabel() != null && !req.periodLabel().isBlank()
                ? req.periodLabel().trim()
                : defaultLabel(type, start));
        a.setDepartment(blankToDefault(req.department(), "Municipal Roads & Civic Works"));
        a.setReferenceCode(blankToNull(req.referenceCode()));
        a.setNotes(blankToNull(req.notes()));
        a.setCreatedAt(LocalDateTime.now());
        a.setRecordedBy(officer);
        return allocationRepository.save(a);
    }

    @DeleteMapping("/finance/allocations/{id}")
    public Map<String, Object> deleteAllocation(@PathVariable Long id, Principal principal) {
        requireOfficer(principal);
        if (!allocationRepository.existsById(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Allocation not found");
        }
        allocationRepository.deleteById(id);
        return Map.of("deleted", id);
    }

    @GetMapping("/finance/summary")
    public Map<String, Object> financeSummary(
            @RequestParam(defaultValue = "month") String range,
            Principal principal) {
        requireOfficer(principal);

        List<BudgetAllocation> allocations = allocationRepository.findAllByOrderByPeriodStartDescIdDesc();
        List<Complaint> masters = complaintRepository.findByMergedIntoIdIsNull();

        String mode = switch (range.toLowerCase(Locale.ROOT)) {
            case "half_year", "6m", "half" -> "half_year";
            case "year", "yearly", "1y" -> "year";
            default -> "month";
        };

        // Precompute monthly effective allotment map for accurate proration across month / 6m / year views
        Map<YearMonth, Double> allottedByMonth = new HashMap<>();
        double totalAllotted = 0.0;
        for (BudgetAllocation a : allocations) {
            double amt = a.getAmount() == null ? 0.0 : a.getAmount();
            totalAllotted += amt;
            YearMonth startYm = YearMonth.from(a.getPeriodStart());
            int spanMonths = switch (a.getPeriodType()) {
                case "YEARLY" -> 12;
                case "HALF_YEARLY" -> 6;
                default -> 1;
            };
            double share = amt / spanMonths;
            for (int m = 0; m < spanMonths; m++) {
                YearMonth ym = startYm.plusMonths(m);
                allottedByMonth.merge(ym, share, Double::sum);
            }
        }

        YearMonth nowYm = YearMonth.now();
        double allottedThisMonth = allottedByMonth.getOrDefault(nowYm, 0.0);
        double allottedLast6Months = 0.0;
        for (int i = 0; i < 6; i++) {
            allottedLast6Months += allottedByMonth.getOrDefault(nowYm.minusMonths(i), 0.0);
        }
        double allottedThisYear = 0.0;
        for (int m = 1; m <= 12; m++) {
            allottedThisYear += allottedByMonth.getOrDefault(YearMonth.of(nowYm.getYear(), m), 0.0);
        }

        double totalAllocatedToJobs = 0.0;
        double totalSpentResolved = 0.0;

        Map<YearMonth, Double> assignedByMonth = new HashMap<>();
        Map<YearMonth, Double> spentByMonth = new HashMap<>();
        Map<YearMonth, Integer> issuesByMonth = new HashMap<>();

        Map<String, double[]> catStats = new LinkedHashMap<>(); // [assigned, spent, count]
        Map<Long, Map<String, Object>> contractorStats = new LinkedHashMap<>();

        for (Complaint c : masters) {
            double b = c.getBudget() == null ? 0.0 : c.getBudget();
            boolean resolved = "RESOLVED".equals(c.getStatus());
            totalAllocatedToJobs += b;
            if (resolved) totalSpentResolved += b;

            YearMonth createdYm = c.getCreatedAt() != null ? YearMonth.from(c.getCreatedAt()) : nowYm;
            issuesByMonth.merge(createdYm, 1, Integer::sum);
            assignedByMonth.merge(createdYm, b, Double::sum);
            if (resolved) {
                YearMonth resYm = c.getResolvedAt() != null ? YearMonth.from(c.getResolvedAt()) : createdYm;
                spentByMonth.merge(resYm, b, Double::sum);
            }

            String cat = c.getCategory() == null || c.getCategory().isBlank() ? "Other" : c.getCategory();
            double[] cs = catStats.computeIfAbsent(cat, k -> new double[3]);
            cs[0] += b;
            if (resolved) cs[1] += b;
            cs[2] += 1;

            if (c.getContractor() != null) {
                User ctr = c.getContractor();
                Map<String, Object> row = contractorStats.computeIfAbsent(ctr.getId(), id -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("contractorId", id);
                    m.put("name", ctr.getName() != null ? ctr.getName() : ctr.getEmail());
                    m.put("jobs", 0);
                    m.put("resolved", 0);
                    m.put("totalBudget", 0.0);
                    m.put("spentBudget", 0.0);
                    m.put("starsSum", 0.0);
                    m.put("ratedCount", 0);
                    return m;
                });
                row.put("jobs", (Integer) row.get("jobs") + 1);
                row.put("totalBudget", (Double) row.get("totalBudget") + b);
                if (resolved) {
                    row.put("resolved", (Integer) row.get("resolved") + 1);
                    row.put("spentBudget", (Double) row.get("spentBudget") + b);
                }
                if (c.getRating() != null && c.getRating() >= 1 && c.getRating() <= 5) {
                    row.put("starsSum", (Double) row.get("starsSum") + c.getRating());
                    row.put("ratedCount", (Integer) row.get("ratedCount") + 1);
                }
            }
        }

        List<Map<String, Object>> series = buildSeries(mode, nowYm, allottedByMonth, assignedByMonth, spentByMonth, issuesByMonth);

        List<Map<String, Object>> byCategory = catStats.entrySet().stream()
                .map(e -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("category", e.getKey());
                    m.put("assignedBudget", round2(e.getValue()[0]));
                    m.put("spentBudget", round2(e.getValue()[1]));
                    m.put("issueCount", (int) e.getValue()[2]);
                    return m;
                })
                .sorted((a, b) -> Double.compare((Double) b.get("assignedBudget"), (Double) a.get("assignedBudget")))
                .toList();

        List<Map<String, Object>> byContractor = contractorStats.values().stream()
                .map(row -> {
                    int rated = (Integer) row.get("ratedCount");
                    Double avg = rated == 0 ? null : round2((Double) row.get("starsSum") / rated);
                    Map<String, Object> clean = new LinkedHashMap<>();
                    clean.put("contractorId", row.get("contractorId"));
                    clean.put("name", row.get("name"));
                    clean.put("jobs", row.get("jobs"));
                    clean.put("resolved", row.get("resolved"));
                    clean.put("totalBudget", round2((Double) row.get("totalBudget")));
                    clean.put("spentBudget", round2((Double) row.get("spentBudget")));
                    clean.put("avgRating", avg);
                    clean.put("ratedCount", rated);
                    return clean;
                })
                .sorted((a, b) -> Double.compare((Double) b.get("totalBudget"), (Double) a.get("totalBudget")))
                .toList();

        Map<String, Object> totals = new LinkedHashMap<>();
        totals.put("totalAllotted", round2(totalAllotted));
        totals.put("totalAllocatedToJobs", round2(totalAllocatedToJobs));
        totals.put("totalSpentResolved", round2(totalSpentResolved));
        totals.put("remainingBalance", round2(totalAllotted - totalAllocatedToJobs));
        totals.put("utilizationPct", totalAllotted <= 0 ? 0.0 : round1((totalAllocatedToJobs / totalAllotted) * 100.0));
        totals.put("spentPct", totalAllotted <= 0 ? 0.0 : round1((totalSpentResolved / totalAllotted) * 100.0));
        totals.put("allottedThisMonth", round2(allottedThisMonth));
        totals.put("allottedLast6Months", round2(allottedLast6Months));
        totals.put("allottedThisYear", round2(allottedThisYear));
        totals.put("budgetedIssueCount", masters.stream().filter(c -> c.getBudget() != null && c.getBudget() > 0).count());
        totals.put("totalIssueCount", masters.size());

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("range", mode);
        res.put("totals", totals);
        res.put("series", series);
        res.put("byCategory", byCategory);
        res.put("byContractor", byContractor);
        res.put("allocations", allocations);
        return res;
    }

    private List<Map<String, Object>> buildSeries(
            String mode,
            YearMonth nowYm,
            Map<YearMonth, Double> allottedByMonth,
            Map<YearMonth, Double> assignedByMonth,
            Map<YearMonth, Double> spentByMonth,
            Map<YearMonth, Integer> issuesByMonth) {

        List<Map<String, Object>> list = new ArrayList<>();
        if ("year".equals(mode)) {
            int y = nowYm.getYear();
            for (int yr = y - 3; yr <= y; yr++) {
                double al = 0, as = 0, sp = 0;
                int ic = 0;
                for (int m = 1; m <= 12; m++) {
                    YearMonth ym = YearMonth.of(yr, m);
                    al += allottedByMonth.getOrDefault(ym, 0.0);
                    as += assignedByMonth.getOrDefault(ym, 0.0);
                    sp += spentByMonth.getOrDefault(ym, 0.0);
                    ic += issuesByMonth.getOrDefault(ym, 0);
                }
                list.add(bucket(String.valueOf(yr), al, as, sp, ic));
            }
        } else if ("half_year".equals(mode)) {
            int curHalfStartMonth = nowYm.getMonthValue() <= 6 ? 1 : 7;
            YearMonth curHalfStart = YearMonth.of(nowYm.getYear(), curHalfStartMonth);
            for (int i = 3; i >= 0; i--) {
                YearMonth start = curHalfStart.minusMonths(i * 6L);
                double al = 0, as = 0, sp = 0;
                int ic = 0;
                for (int m = 0; m < 6; m++) {
                    YearMonth ym = start.plusMonths(m);
                    al += allottedByMonth.getOrDefault(ym, 0.0);
                    as += assignedByMonth.getOrDefault(ym, 0.0);
                    sp += spentByMonth.getOrDefault(ym, 0.0);
                    ic += issuesByMonth.getOrDefault(ym, 0);
                }
                String label = (start.getMonthValue() == 1 ? "H1 " : "H2 ") + start.getYear();
                list.add(bucket(label, al, as, sp, ic));
            }
        } else {
            for (int i = 11; i >= 0; i--) {
                YearMonth ym = nowYm.minusMonths(i);
                list.add(bucket(
                        shortMonth(ym),
                        allottedByMonth.getOrDefault(ym, 0.0),
                        assignedByMonth.getOrDefault(ym, 0.0),
                        spentByMonth.getOrDefault(ym, 0.0),
                        issuesByMonth.getOrDefault(ym, 0)
                ));
            }
        }
        return list;
    }

    private Map<String, Object> bucket(String label, double allotted, double assigned, double spent, int issues) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("label", label);
        m.put("allotted", round2(allotted));
        m.put("assignedBudget", round2(assigned));
        m.put("spentResolved", round2(spent));
        m.put("issueCount", issues);
        return m;
    }

    private static String normalizePeriodType(String raw) {
        if (raw == null) return "MONTHLY";
        return switch (raw.trim().toUpperCase(Locale.ROOT)) {
            case "HALF_YEARLY", "6M", "HALF" -> "HALF_YEARLY";
            case "YEARLY", "ANNUAL", "1Y" -> "YEARLY";
            default -> "MONTHLY";
        };
    }

    private static LocalDate normalizePeriodStart(String type, LocalDate date) {
        return switch (type) {
            case "YEARLY" -> LocalDate.of(date.getYear(), 1, 1);
            case "HALF_YEARLY" -> LocalDate.of(date.getYear(), date.getMonthValue() <= 6 ? 1 : 7, 1);
            default -> date.withDayOfMonth(1);
        };
    }

    private static String defaultLabel(String type, LocalDate start) {
        return switch (type) {
            case "YEARLY" -> String.valueOf(start.getYear());
            case "HALF_YEARLY" -> (start.getMonthValue() == 1 ? "H1 " : "H2 ") + start.getYear();
            default -> shortMonth(YearMonth.from(start));
        };
    }

    private static String shortMonth(YearMonth ym) {
        return ym.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH) + " '" + String.valueOf(ym.getYear()).substring(2);
    }

    private static String blankToDefault(String s, String def) {
        return s == null || s.isBlank() ? def : s.trim();
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static double round1(double v) {
        return Math.round(v * 10.0) / 10.0;
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }

    private User requireUser(Principal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in required");
        }
        return userRepository.findByEmail(principal.getName())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));
    }

    private User requireOfficer(Principal principal) {
        User u = requireUser(principal);
        if (u.getRole() != Role.OFFICER) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Officer access required");
        }
        return u;
    }
}
