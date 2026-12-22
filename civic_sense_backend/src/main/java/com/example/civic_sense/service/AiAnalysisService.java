package com.example.civic_sense.service;

import com.example.civic_sense.entity.Complaint;
import com.example.civic_sense.entity.Role;
import com.example.civic_sense.severity.HazardEvidence;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.*;

/**
 * Deterministic, evidence-aware AI Analysis & Budget Suggestion Engine.
 * Evaluates category, severity score/level, hazard dimensions, traffic/road class,
 * citizen co-reports, SLA urgency, and photo quality warnings to produce:
 *   - Recommended budget + min/max range + itemized cost breakdown (INR)
 *   - Officer analysis ("What is this", "What happened", "Budget check", "Suggestions")
 *   - Contractor field suggestions (steps, materials, safety, cost tips, proof checklist)
 */
@Service
public class AiAnalysisService {

    public record CostLine(String item, double amount, String note) {}

    public record BudgetSuggestion(
            double recommended,
            double min,
            double max,
            String confidence,
            String summary,
            List<CostLine> breakdown
    ) {}

    public BudgetSuggestion suggestBudget(Complaint c) {
        String cat = c.getCategory() == null ? "Other" : c.getCategory().trim();
        String key = cat.toLowerCase(Locale.ROOT);

        double base;
        double materialRatio;
        String baseLabel;
        if (key.contains("pothole") || key.contains("road")) {
            base = 35000;
            materialRatio = 0.58;
            baseLabel = "Asphalt / cold-mix patching & compaction";
        } else if (key.contains("drain") || key.contains("water") || key.contains("sew")) {
            base = 28000;
            materialRatio = 0.50;
            baseLabel = "Desilting, pipe/grate repair & waterproofing";
        } else if (key.contains("light") || key.contains("electric")) {
            base = 14000;
            materialRatio = 0.62;
            baseLabel = "LED luminaire, cabling & pole hardware";
        } else if (key.contains("garbage") || key.contains("waste")) {
            base = 16000;
            materialRatio = 0.35;
            baseLabel = "Clearance, hauling & sanitization";
        } else {
            base = 20000;
            materialRatio = 0.45;
            baseLabel = "Core restoration materials";
        }

        // 1. Severity multiplier
        String sev = severityOf(c);
        double sevMult = switch (sev) {
            case "CRITICAL" -> 1.85;
            case "HIGH" -> 1.35;
            case "MEDIUM" -> 1.00;
            case "LOW" -> 0.72;
            default -> 1.05;
        };
        double score = c.getSeverityScore() != null ? Math.max(0, Math.min(100, c.getSeverityScore())) : 40;
        double scoreAdj = 0.85 + (score / 100.0) * 0.55; // 0.85x to 1.40x

        // 2. Hazard dimension multiplier (from YOLO / manual inspection / citizen input)
        HazardEvidence ev = c.getHazardEvidence();
        double dimAdd = 0;
        List<String> factors = new ArrayList<>();
        factors.add(sev + " severity (score " + Math.round(score) + ")");
        if (ev != null) {
            if (ev.widthCm() != null && ev.widthCm() > 0) {
                double wFactor = Math.min(2.2, ev.widthCm() / 45.0);
                dimAdd += base * 0.35 * Math.max(0, wFactor - 0.5);
                factors.add(String.format("width %.0f cm", ev.widthCm()));
            }
            if (ev.depthCm() != null && ev.depthCm() > 0) {
                double dFactor = Math.min(2.5, ev.depthCm() / 8.0);
                dimAdd += base * 0.25 * Math.max(0, dFactor - 0.5);
                factors.add(String.format("depth %.0f cm", ev.depthCm()));
            }
            String pos = ev.position() != null ? ev.position().name() : "";
            if ("JUNCTION".equals(pos) || "TRAVEL_LANE".equals(pos)) {
                dimAdd += base * 0.18;
                factors.add("traffic control (" + pos.replace('_', ' ').toLowerCase(Locale.ROOT) + ")");
            }
        }

        // 3. Road class / traffic impact
        String road = c.getRoadType() == null ? "" : c.getRoadType().toLowerCase(Locale.ROOT);
        double trafficMult = 1.0;
        if (road.contains("trunk") || road.contains("primary") || road.contains("highway")) {
            trafficMult = 1.25;
            factors.add("high-traffic " + road + " road");
        } else if (road.contains("secondary")) {
            trafficMult = 1.12;
            factors.add("secondary road");
        }

        // 4. Merged citizen reports (scale of disruption)
        int reports = Math.max(1, c.getReportCount() == null ? 1 : c.getReportCount());
        double reportMult = reports > 1 ? Math.min(1.30, 1.0 + (reports - 1) * 0.06) : 1.0;
        if (reports > 1) {
            factors.add(reports + " co-reports");
        }

        // 5. Overdue / emergency mobilization
        boolean overdue = isOverdue(c);
        double urgencyAdd = overdue ? base * 0.12 : 0;
        if (overdue) {
            factors.add("SLA breached / rapid crew");
        }

        double raw = (base * sevMult * scoreAdj * trafficMult * reportMult) + dimAdd + urgencyAdd;
        double recommended = roundTo1000(Math.max(5000, raw));
        double min = roundTo1000(Math.max(4000, recommended * 0.85));
        double max = roundTo1000(recommended * 1.22);

        double materials = roundTo500(recommended * materialRatio);
        double labour = roundTo500(recommended * (0.28));
        double safetyAndTraffic = roundTo500(recommended - materials - labour - Math.round(recommended * 0.08 / 500.0) * 500.0);
        if (safetyAndTraffic < 1000) safetyAndTraffic = 1000;
        double contingency = Math.max(0, recommended - materials - labour - safetyAndTraffic);

        List<CostLine> breakdown = List.of(
                new CostLine("Materials & Equipment", materials, baseLabel),
                new CostLine("Crew & Labour", labour, "Skilled workers, supervision & transport"),
                new CostLine("Safety & Traffic Mgmt", safetyAndTraffic, "Barricades, cones, signage & curing"),
                new CostLine("Contingency Reserve", contingency, "Site surprises / extra depth buffer")
        );

        String confidence = (ev != null && (ev.widthCm() != null || ev.depthCm() != null))
                ? "HIGH"
                : (c.getSeverityScore() != null ? "MEDIUM" : "ESTIMATE");

        String summary = "Estimated from " + String.join(", ", factors) + ".";
        return new BudgetSuggestion(recommended, min, max, confidence, summary, breakdown);
    }

    public Map<String, Object> analyze(Complaint c, Role role) {
        BudgetSuggestion budget = suggestBudget(c);
        String cat = c.getCategory() == null ? "Civic Issue" : c.getCategory();
        String key = cat.toLowerCase(Locale.ROOT);
        String sev = severityOf(c);
        int reports = Math.max(1, c.getReportCount() == null ? 1 : c.getReportCount());
        boolean overdue = isOverdue(c);
        String place = c.getAddress() != null && !c.getAddress().isBlank() ? c.getAddress() : "reported GPS spot";
        HazardEvidence ev = c.getHazardEvidence();

        String whatIsThis = String.format(
                "%s classified as %s priority (severity score %s/100) affecting %s.",
                cat, sev,
                c.getSeverityScore() != null ? Math.round(c.getSeverityScore()) : "pending",
                c.getRoadType() != null && !c.getRoadType().isBlank() ? c.getRoadType() + " road" : "local area"
        );

        List<String> happenedParts = new ArrayList<>();
        if (c.getDescription() != null && !c.getDescription().isBlank()) {
            happenedParts.add("Citizen report: \"" + c.getDescription().trim() + "\".");
        }
        happenedParts.add("Location: " + place + (reports > 1 ? " (" + reports + " citizens reported the same issue)." : "."));
        if (c.getLocationContext() != null && !c.getLocationContext().isBlank()) {
            happenedParts.add("Context: " + c.getLocationContext() + ".");
        }
        if (ev != null && (ev.widthCm() != null || ev.depthCm() != null)) {
            happenedParts.add(String.format("Recorded size: %s × %s.",
                    ev.widthCm() != null ? ev.widthCm() + " cm wide" : "width unknown",
                    ev.depthCm() != null ? ev.depthCm() + " cm deep" : "depth unknown"));
        }
        if (overdue) {
            happenedParts.add("SLA deadline has passed — escalated attention needed.");
        }
        if (c.getPhotoWarning() != null && !c.getPhotoWarning().isBlank()) {
            happenedParts.add("Photo alert: " + c.getPhotoWarning());
        }
        if (c.getSuggestedCategory() != null && !c.getSuggestedCategory().isBlank()) {
            happenedParts.add("Similar verified reports suggest category \"" + c.getSuggestedCategory() + "\".");
        }

        // Budget verdict comparing current allotted budget vs recommended
        String budgetVerdict;
        if (c.getBudget() == null || c.getBudget() <= 0) {
            budgetVerdict = "No budget allotted yet. Recommended: ₹" + fmt(budget.recommended()) +
                    " (acceptable range ₹" + fmt(budget.min()) + " – ₹" + fmt(budget.max()) + ").";
        } else if (c.getBudget() < budget.min()) {
            budgetVerdict = String.format("Allotted ₹%s is below the recommended minimum (₹%s). Consider revising to ~₹%s to prevent substandard work.",
                    fmt(c.getBudget()), fmt(budget.min()), fmt(budget.recommended()));
        } else if (c.getBudget() > budget.max()) {
            budgetVerdict = String.format("Allotted ₹%s is above the typical range (max ₹%s). Verify scope or itemized quotation before release.",
                    fmt(c.getBudget()), fmt(budget.max()));
        } else {
            budgetVerdict = String.format("Allotted ₹%s is well within the fair estimate range (₹%s – ₹%s).",
                    fmt(c.getBudget()), fmt(budget.min()), fmt(budget.max()));
        }

        List<String> officerSuggestions = buildOfficerSuggestions(c, key, sev, overdue, ev, budget);
        List<String> contractorSteps = buildContractorSteps(key, sev, ev);
        List<String> safetyChecklist = buildSafetyChecklist(key, ev);

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("complaintId", c.getId());
        res.put("code", String.format("CP-%04d", c.getId()));
        res.put("category", cat);
        res.put("severityLevel", sev);
        res.put("severityScore", c.getSeverityScore());
        res.put("whatIsThis", whatIsThis);
        res.put("whatHappened", String.join(" ", happenedParts));
        res.put("budgetVerdict", budgetVerdict);
        res.put("budgetSuggestion", budget);
        res.put("currentBudget", c.getBudget());
        res.put("supportsYolo", key.contains("pothole") || key.contains("road"));
        res.put("suggestions", role == Role.CONTRACTOR ? contractorSteps : officerSuggestions);
        res.put("officerSuggestions", officerSuggestions);
        res.put("contractorSteps", contractorSteps);
        res.put("safetyChecklist", safetyChecklist);
        res.put("generatedAt", LocalDateTime.now().toString());
        return res;
    }

    private List<String> buildOfficerSuggestions(Complaint c, String key, String sev, boolean overdue, HazardEvidence ev, BudgetSuggestion budget) {
        List<String> list = new ArrayList<>();
        if (key.contains("pothole") || key.contains("road")) {
            list.add("Run YOLO analysis + reference calibration on the photo to verify pothole dimensions before finalizing the budget.");
            if (ev == null || ev.depthCm() == null) {
                list.add("Depth is missing — request a quick field depth measurement because deep cavities require sub-base compaction.");
            }
        }
        if ("PENDING".equals(c.getStatus())) {
            list.add("Verify the GPS road match first, then approve with the recommended budget of ₹" + fmt(budget.recommended()) + ".");
        } else if ("VERIFIED".equals(c.getStatus())) {
            list.add("Assign a contractor with a 4.0+ citizen rating and lock the budget (₹" + fmt(budget.min()) + "–₹" + fmt(budget.max()) + ").");
        } else if ("COMPLETED".equals(c.getStatus())) {
            list.add("Compare before/after proof photos closely for edge blending, debris clearance, and proper finish before approving resolution.");
        }
        if ("CRITICAL".equals(sev) || "HIGH".equals(sev) || overdue) {
            list.add("Fast-track crew dispatch and place temporary hazard barricades to prevent accidents while work is queued.");
        }
        if (c.getPhotoWarning() != null) {
            list.add("Image quality warning detected — confirm site condition manually or ask the contractor for clear daylight proof photos.");
        }
        list.add("After resolution, remind citizens to submit a 1–5 star rating to keep contractor performance scores accurate.");
        return list;
    }

    private List<String> buildContractorSteps(String key, String sev, HazardEvidence ev) {
        List<String> list = new ArrayList<>();
        if (key.contains("pothole") || key.contains("road")) {
            list.add("Mark a clean rectangular boundary around the damaged edge and remove loose gravel, mud, and standing water.");
            list.add("Apply tack coat evenly before laying hot/cold-mix asphalt in compacted layers (50 mm max per lift).");
            list.add("Compact flush with the surrounding road plane so water does not pool again; seal perimeter joints.");
            if (ev != null && ev.depthCm() != null && ev.depthCm() >= 10) {
                list.add("Deep cavity detected (≥10 cm): rebuild the granular sub-base before placing the wearing coat.");
            }
        } else if (key.contains("drain") || key.contains("water") || key.contains("sew")) {
            list.add("Inspect upstream/downstream flow, clear silt and solid waste blockage, and dispose debris off-site.");
            list.add("Repair cracked collars, manhole frames, or displaced slabs and verify smooth drainage flow.");
        } else if (key.contains("light") || key.contains("electric")) {
            list.add("Isolate power supply, inspect MCB/junction box and cable insulation for moisture or faults.");
            list.add("Replace faulty luminaire/driver with rated LED fixture and test illumination after dusk.");
        } else if (key.contains("garbage") || key.contains("waste")) {
            list.add("Segregate recyclable and wet waste where feasible, load completely onto tipper, and sweep the footprint.");
            list.add("Apply disinfectant/lime powder around the cleared spot and photograph the clean zone.");
        } else {
            list.add("Inspect the exact GPS spot, confirm scope matches officer instructions, and document pre-work condition.");
            list.add("Complete restoration using municipal standard materials and clear all leftover debris.");
        }
        if ("CRITICAL".equals(sev) || "HIGH".equals(sev)) {
            list.add("High-priority job: prioritize immediate site mobilization to avoid SLA breach.");
        }
        list.add("Upload clear wide-angle + close-up proof photos from the same angle and mark complete within 100 m GPS.");
        return list;
    }

    private List<String> buildSafetyChecklist(String key, HazardEvidence ev) {
        List<String> list = new ArrayList<>();
        list.add("High-visibility vests & PPE for crew");
        String posName = ev != null && ev.position() != null ? ev.position().name() : "";
        if (key.contains("pothole") || key.contains("road") || "TRAVEL_LANE".equals(posName) || "JUNCTION".equals(posName)) {
            list.add("Cones/barricades placed 10–15 m ahead of oncoming traffic");
            list.add("Reflective tape / night beacon if left open after sunset");
        }
        if (key.contains("light") || key.contains("electric")) {
            list.add("Lock-out / tag-out power isolation & insulated tools");
        }
        if (key.contains("drain") || key.contains("sew")) {
            list.add("Gas check & harness before any confined-space entry");
        }
        list.add("Clear debris & restore safe pedestrian path before leaving");
        return list;
    }

    private static String severityOf(Complaint c) {
        if (c.getSeverityLevel() != null && !c.getSeverityLevel().isBlank()) {
            return c.getSeverityLevel().toUpperCase(Locale.ROOT);
        }
        if (c.getPriority() != null && !c.getPriority().isBlank()) {
            return c.getPriority().toUpperCase(Locale.ROOT);
        }
        return "MEDIUM";
    }

    private static boolean isOverdue(Complaint c) {
        return !"RESOLVED".equals(c.getStatus())
                && !"COMPLETED".equals(c.getStatus())
                && (c.isEscalated() || (c.getDueAt() != null && LocalDateTime.now().isAfter(c.getDueAt())));
    }

    private static double roundTo1000(double v) {
        return Math.round(v / 1000.0) * 1000.0;
    }

    private static double roundTo500(double v) {
        return Math.round(v / 500.0) * 500.0;
    }

    private static String fmt(double v) {
        return String.format(Locale.US, "%,.0f", v);
    }
}
