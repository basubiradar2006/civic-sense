package com.example.civic_sense;

import com.example.civic_sense.entity.Role;
import com.example.civic_sense.entity.Complaint;
import com.example.civic_sense.entity.User;
import com.example.civic_sense.repository.ComplaintRepository;
import com.example.civic_sense.repository.UserRepository;
import com.example.civic_sense.security.JwtService;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestExecutionListeners;
import org.springframework.test.context.support.DependencyInjectionTestExecutionListener;
import org.springframework.test.context.web.ServletTestExecutionListener;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.context.WebApplicationContext;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.test.web.servlet.setup.MockMvcBuilders.webAppContextSetup;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:civicpulse_test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.show-sql=false",
        "civic.severity.road-index=src/test/resources/dispatch.tsv",
        "civic.severity.vehicle-count.csv=",
        "civic.severity.initial-delay-ms=3600000",
})
@TestExecutionListeners({ServletTestExecutionListener.class, DependencyInjectionTestExecutionListener.class})
class CivicSenseApplicationTests {
    @Autowired WebApplicationContext context;
    @Autowired UserRepository users;
    @Autowired ComplaintRepository complaints;
    @Autowired JwtService jwt;
    @Autowired com.example.civic_sense.repository.WorkPhotoRepository photos;

    private MockMvc mvc;
    private User citizen;
    private User officer;
    private User contractor;

    @BeforeEach
    void prepare() {
        mvc = webAppContextSetup(context).apply(springSecurity()).build();
        citizen = createUser(Role.CITIZEN);
        officer = createUser(Role.OFFICER);
        contractor = createUser(Role.CONTRACTOR);
    }

    @Test
    void citizenSubmissionOfficerCorrectionAndExistingAssignmentWorkflow() throws Exception {
        int id = submit("""
                {"category":"Pothole","description":"Shallow pothole","latitude":15.85,"longitude":74.51,
                 "accuracy":5,"hazardEvidence":{"widthCm":10,"depthCm":1.5,"position":"SHOULDER"},
                 "severityAssessment":{"priority":"CRITICAL"},"priority":"CRITICAL","status":"ASSIGNED"}
                """);
        String path = "/api/complaints/" + id;
        var created = complaints.findById((long) id).orElseThrow();
        assertEquals("LOW", created.getPriority());
        assertEquals("PENDING", created.getStatus());
        assertEquals("NO_ROAD_MATCH", created.getSeverityAssessment().roadMatchStatus());

        mvc.perform(get(path).header("Authorization", bearer(citizen)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.severityAssessment.priority").value("LOW"))
                .andExpect(jsonPath("$.severityAssessment.explanation").isNotEmpty());
        mvc.perform(get("/api/complaints/nearby")
                        .param("latitude", "15.85").param("longitude", "74.51")
                        .header("Authorization", bearer(citizen)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].priority").value("LOW"))
                .andExpect(jsonPath("$[0].severityScore").value(11.5));

        String correction = """
                {"evidence":{"widthCm":25,"depthCm":5,"position":"TRAVEL_LANE"},
                 "roadId":"UNMATCHED","priority":"HIGH","reason":"Verified lane obstruction"}
                """;
        mvc.perform(put(path + "/severity/review").contentType("application/json").content(correction))
                .andExpect(status().isUnauthorized());
        mvc.perform(put(path + "/severity/review").header("Authorization", bearer(citizen))
                        .contentType("application/json").content(correction))
                .andExpect(status().isForbidden());
        mvc.perform(get(path + "/severity/roads").header("Authorization", bearer(contractor)))
                .andExpect(status().isForbidden());
        mvc.perform(get(path + "/severity/roads").header("Authorization", bearer(officer)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.candidates").isArray());
        mvc.perform(put(path + "/severity/review").header("Authorization", bearer(officer))
                        .contentType("application/json").content(correction))
                .andExpect(status().isOk()).andExpect(jsonPath("$.priority").value("HIGH"))
                .andExpect(jsonPath("$.severityAssessment.verificationStatus").value("OFFICER_REVIEWED"))
                .andExpect(jsonPath("$.severityAssessment.roadMatchStatus").value("OFFICER_UNMATCHED"))
                .andExpect(jsonPath("$.severityReviews").doesNotExist());
        assertEquals("Verified lane obstruction", complaints.findById((long) id).orElseThrow()
                .getSeverityReviews().get(0).reason());

        mvc.perform(post("/api/complaints/severity/recompute").header("Authorization", bearer(officer)))
                .andExpect(status().isOk());
        assertEquals("HIGH", complaints.findById((long) id).orElseThrow().getPriority());
        mvc.perform(put(path + "/verify").header("Authorization", bearer(citizen)))
                .andExpect(status().isForbidden());
        mvc.perform(put(path + "/verify").header("Authorization", bearer(officer)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("VERIFIED"));
        mvc.perform(put(path + "/assign/" + contractor.getId()).header("Authorization", bearer(officer)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ASSIGNED"))
                .andExpect(jsonPath("$.contractor.id").value(contractor.getId().intValue()));
        mvc.perform(put(path + "/start").header("Authorization", bearer(contractor)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("IN_PROGRESS"));
    }

    @Test
    void onlyOfficersMayAnalyzeAndRequestInspection() throws Exception {
        int id = submit("{\"category\":\"Pothole\",\"description\":\"Inspection needed\"}");
        String path = "/api/complaints/" + id;
        mvc.perform(post(path + "/potholes")).andExpect(status().isUnauthorized());
        mvc.perform(post(path + "/potholes").header("Authorization", bearer(citizen)))
                .andExpect(status().isForbidden());
        mvc.perform(post(path + "/potholes").header("Authorization", bearer(officer)))
                .andExpect(status().isUnprocessableEntity());
        mvc.perform(post(path + "/inspection").header("Authorization", bearer(contractor)))
                .andExpect(status().isForbidden());
        mvc.perform(post(path + "/inspection").header("Authorization", bearer(officer)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.history[1].action").value("INSPECTION_REQUESTED"));
    }

    @Test
    void citizenPhotoBelongsToUploaderAndCreatesOneReport() throws Exception {
        var bytes = new java.io.ByteArrayOutputStream();
        var image = new java.awt.image.BufferedImage(320, 320, 1);
        for (int x = 0; x < 320; x += 10)
            for (int y = 0; y < 320; y++)
                for (int i = 0; i < 5; i++) image.setRGB(x + i, y, 0xffffff);
        javax.imageio.ImageIO.write(image, "png", bytes);
        var file = new org.springframework.mock.web.MockMultipartFile("file", "issue.png", "image/png", bytes.toByteArray());
        String upload = mvc.perform(multipart("/api/evidence").file(file).header("Authorization", bearer(citizen)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String ref = JsonPath.read(upload, "$.reference");
        String body = """
                {"category":"Garbage","description":"Report with a photo","mediaType":"PHOTO",
                 "mediaUrl":"%s","id":777777,"rating":5,"reopenRequested":true}
                """.formatted(ref);
        mvc.perform(post("/api/complaints").header("Authorization", bearer(createUser(Role.CITIZEN)))
                .contentType("application/json").content(body)).andExpect(status().isBadRequest());
        int id = submit(body);
        mvc.perform(get("/api/complaints/" + id).header("Authorization", bearer(citizen)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rating").doesNotExist())
                .andExpect(jsonPath("$.user.email").doesNotExist())
                .andExpect(jsonPath("$.mediaUrl").value(ref));
        mvc.perform(post("/api/complaints").header("Authorization", bearer(citizen))
                .contentType("application/json").content(body)).andExpect(status().isBadRequest());
    }

    @Test
    void mapGalleryStartsWithSelectedReportAndIncludesLinkedAndColocatedPhotos() throws Exception {
        int id = submit("{\"category\":\"Other\",\"description\":\"Map gallery\",\"latitude\":10,\"longitude\":71}");
        var master = complaints.findById((long) id).orElseThrow();
        master.setMediaUrl("master.jpg");
        complaints.save(master);
        Long selected = null;
        for (String url : java.util.List.of("selected.jpg", "same-location.jpg", "master.jpg", "unrelated.jpg")) {
            var report = new Complaint();
            report.setUser(citizen);
            report.setCategory("Other");
            report.setLatitude(10.0);
            report.setLongitude(url.equals("unrelated.jpg") ? 76.0 : 71.0);
            report.setMediaUrl(url);
            if (url.equals("selected.jpg")) report.setMergedIntoId((long) id);
            complaints.save(report);
            if (url.equals("selected.jpg")) selected = report.getId();
        }
        String endpoint = "/api/complaints/" + selected + "/map-media";
        mvc.perform(get(endpoint)).andExpect(status().isUnauthorized());
        mvc.perform(get(endpoint).header("Authorization", bearer(citizen)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].mediaUrl").value("selected.jpg"))
                .andExpect(jsonPath("$[1].mediaUrl").value("master.jpg"))
                .andExpect(jsonPath("$[2].mediaUrl").value("same-location.jpg"))
                .andExpect(jsonPath("$[0].user").doesNotExist());
    }

    @Test
    void proofIsPrivateAndReworkNeedsAnotherPhoto() throws Exception {
        int id = submit("{\"category\":\"Other\",\"description\":\"Repair\",\"latitude\":12,\"longitude\":74}");
        String path = "/api/complaints/" + id;
        mvc.perform(get(path)).andExpect(status().isUnauthorized());
        mvc.perform(put(path + "/verify").header("Authorization", bearer(officer))).andExpect(status().isOk());
        mvc.perform(put(path + "/assign/" + contractor.getId()).header("Authorization", bearer(officer))).andExpect(status().isOk());
        mvc.perform(put(path + "/start").header("Authorization", bearer(contractor))).andExpect(status().isOk());
        mvc.perform(put(path + "/complete").header("Authorization", bearer(contractor))).andExpect(status().isBadRequest());

        var bytes = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(4, 4, 1), "png", bytes);
        var file = new org.springframework.mock.web.MockMultipartFile("file", "proof.png", "image/png", bytes.toByteArray());
        String upload = mvc.perform(multipart("/api/evidence").file(file).header("Authorization", bearer(contractor)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String ref = JsonPath.read(upload, "$.reference");
        String link = "/api/evidence/" + ref.substring(9) + "/link";
        mvc.perform(get(link).header("Authorization", bearer(citizen))).andExpect(status().isNotFound());
        String body = "{\"photoUrls\":[\"" + ref + "\"]}";
        mvc.perform(post(path + "/work-photos").header("Authorization", bearer(contractor))
                .contentType("application/json").content(body)).andExpect(status().isOk());
        mvc.perform(get(path + "/map-media").header("Authorization", bearer(citizen)))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].workPhoto").value(true))
                .andExpect(jsonPath("$[0].mediaUrl").value(ref));
        mvc.perform(post("/api/complaints/" + submit("{\"category\":\"Other\",\"description\":\"Separate job\"}")
                        + "/potholes?proofId=" + (photos.findByComplaintId((long) id).get(0).getId()))
                        .header("Authorization", bearer(officer))).andExpect(status().isNotFound());
        mvc.perform(get(link)).andExpect(status().isUnauthorized());
        String signed = mvc.perform(get(link).header("Authorization", bearer(officer)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String url = JsonPath.read(signed, "$.path");
        mvc.perform(get(url)).andExpect(status().isOk()).andExpect(content().bytes(bytes.toByteArray()));
        mvc.perform(get(url + "invalid")).andExpect(status().isForbidden());
        mvc.perform(put(path + "/complete").header("Authorization", bearer(contractor))
                .contentType("application/json").content("{\"latitude\":11,\"longitude\":74,\"accuracy\":8}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put(path + "/complete").header("Authorization", bearer(contractor))
                .contentType("application/json").content("{\"latitude\":12,\"longitude\":74,\"accuracy\":8}"))
                .andExpect(status().isOk());
        mvc.perform(put(path + "/reopen").header("Authorization", bearer(officer))).andExpect(status().isOk());
        mvc.perform(post(path + "/work-photos").header("Authorization", bearer(contractor))
                .contentType("application/json").content(body)).andExpect(status().isBadRequest());
        mvc.perform(put(path + "/complete").header("Authorization", bearer(contractor))).andExpect(status().isBadRequest());
    }

    @Test
    void reporterCanRequestOfficerReviewAfterResolution() throws Exception {
        int id = submit("{\"category\":\"Other\",\"description\":\"Feedback test\"}");
        Complaint report = complaints.findById((long) id).orElseThrow();
        report.setStatus("COMPLETED");
        report.setContractor(contractor);
        complaints.save(report);
        String path = "/api/complaints/" + id;
        mvc.perform(put(path + "/resolve").header("Authorization", bearer(officer)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.resolvedAt").exists());
        String feedback = "{\"stars\":2,\"requestReopen\":true}";
        mvc.perform(put(path + "/feedback").header("Authorization", bearer(createUser(Role.CITIZEN)))
                .contentType("application/json").content(feedback)).andExpect(status().isForbidden());
        mvc.perform(put(path + "/feedback").header("Authorization", bearer(citizen))
                .contentType("application/json").content(feedback)).andExpect(status().isOk())
                .andExpect(jsonPath("$.rating").value(2)).andExpect(jsonPath("$.reopenRequested").value(true));
        mvc.perform(put(path + "/reopen").header("Authorization", bearer(officer))).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("IN_PROGRESS"))
                .andExpect(jsonPath("$.history[3].action").value("REOPENED"));
    }

    @Test
    void submissionWithoutHazardMeasurementsGetsAnAutomaticCategoryEstimate() throws Exception {
        int id = submit("""
                {"category":"Pothole","description":"Pothole reported with no size measurements"}
                """);
        mvc.perform(get("/api/complaints/" + id).header("Authorization", bearer(citizen)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.severityAssessment.score").value(35.0))
                .andExpect(jsonPath("$.severityAssessment.priority").value("MEDIUM"))
                .andExpect(jsonPath("$.severityAssessment.evidenceCompleteness").value(0))
                .andExpect(jsonPath("$.severityAssessment.verificationStatus").value("NEEDS_REVIEW"));
    }

    @Test
    void emergencyCannotBeDowngradedWhileEmergencyEvidenceRemains() throws Exception {
        int id = submit("""
                {"category":"Fallen Electric Pole","description":"Wires in the street",
                 "hazardEvidence":{"condition":"FALLEN","exposedWires":true}}
                """);
        mvc.perform(put("/api/complaints/" + id + "/severity/review").header("Authorization", bearer(officer))
                        .contentType("application/json").content("""
                                {"evidence":{"condition":"FALLEN","exposedWires":true},
                                 "priority":"LOW","reason":"Cleanup scheduled"}
                                """))
                .andExpect(status().isOk()).andExpect(jsonPath("$.priority").value("CRITICAL"))
                .andExpect(jsonPath("$.severityScore").value(100.0))
                .andExpect(jsonPath("$.severityAssessment.emergencyRule").isNotEmpty());
    }

    @Test
    void publicRegistrationCannotGrantOfficerPrivileges() throws Exception {
        mvc.perform(post("/api/auth/register").contentType("application/json").content("""
                {"email":"unauthorized-officer@example.test","name":"Unauthorised","password":"test","role":"OFFICER"}
                """)).andExpect(status().isForbidden());
    }

    @Test
    void mapRequiresLoginAndIncludesMergedAndUnlocatedReportsWithoutPersonalData() throws Exception {
        int id = submit("""
                {"category":"Garbage","description":"private","latitude":15.87,"longitude":74.48}
                """);
        Complaint child = new Complaint();
        child.setUser(citizen);
        child.setCategory("Garbage");
        child.setLatitude(15.87);
        child.setLongitude(74.48);
        child.setPriority("critical");
        child.setMergedIntoId((long) id);
        complaints.save(child);
        int missing = submit("""
                {"category":"Other","description":"No GPS"}
                """);
        mvc.perform(get("/api/complaints/map")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/complaints/map").header("Authorization", bearer(citizen)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == " + id + ")].latitude").value(org.hamcrest.Matchers.contains(15.87)))
                .andExpect(jsonPath("$[?(@.id == " + child.getId() + ")].mergedIntoId").value(org.hamcrest.Matchers.contains(id)))
                .andExpect(jsonPath("$[?(@.id == " + child.getId() + ")].priority").value(org.hamcrest.Matchers.contains("CRITICAL")))
                .andExpect(jsonPath("$[?(@.id == " + missing + ")]").isNotEmpty())
                .andExpect(jsonPath("$..user").doesNotExist())
                .andExpect(jsonPath("$..description").doesNotExist());
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named="CIVIC_VISION_SAMPLE", matches=".+")
    void liveVisionReviewAndRepair() throws Exception {
        byte[] jpg = java.nio.file.Files.readAllBytes(java.nio.file.Path.of(System.getenv("CIVIC_VISION_SAMPLE")));
        String ref = uploadImage(jpg, citizen);
        int id = submit("""
                {"category":"Pothole","description":"Model test","mediaType":"PHOTO","mediaUrl":"%s"}
                """.formatted(ref));
        String path = "/api/complaints/" + id;
        mvc.perform(post(path + "/potholes").header("Authorization", bearer(officer)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.detections[0].polygon[0]").isArray())
                .andExpect(jsonPath("$.model").exists());
        if (System.getenv("CIVIC_TEST_SAM") != null) {
            mvc.perform(post(path + "/potholes").param("points", "0.50,0.50;0.52,0.51")
                    .header("Authorization", bearer(officer)))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.model").value("MobileSAM"))
                    .andExpect(jsonPath("$.detections").isArray());
        }
        mvc.perform(put(path + "/severity/review").header("Authorization", bearer(officer))
                .contentType("application/json").content("""
                    {"evidence":{"widthCm":60,"depthCm":12,"position":"TRAVEL_LANE"},"reason":"Test inspection"}
                    """)).andExpect(status().isOk()).andExpect(jsonPath("$.hazardEvidence.widthCm").value(60.0));
        mvc.perform(put(path + "/verify").header("Authorization", bearer(officer))).andExpect(status().isOk());
        mvc.perform(put(path + "/assign/" + contractor.getId()).header("Authorization", bearer(officer))).andExpect(status().isOk());
        mvc.perform(put(path + "/start").header("Authorization", bearer(contractor))).andExpect(status().isOk());
        String proof = uploadImage(jpg, contractor);
        mvc.perform(post(path + "/work-photos").header("Authorization", bearer(contractor))
                .contentType("application/json").content("{\"photoUrls\":[\"" + proof + "\"]}"))
                .andExpect(status().isOk());
        Long proofId = photos.findByComplaintId((long) id).get(0).getId();
        mvc.perform(post(path + "/potholes?proofId=" + proofId).header("Authorization", bearer(officer)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.detections[0].areaPx").isNumber());
        assertEquals("IN_PROGRESS", complaints.findById((long) id).orElseThrow().getStatus());
    }

    @Test
    void correctedOutlineRequiresOfficerAndSurvivesReload() throws Exception {
        var bytes = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(320,320,1), "png", bytes);
        String ref = uploadImage(bytes.toByteArray(), citizen);
        int id = submit("""
                {"category":"Pothole","description":"Outline test","mediaType":"PHOTO","mediaUrl":"%s"}
                """.formatted(ref));
        String path = "/api/complaints/" + id + "/potholes/outline";
        String body = """
                {"width":320,"height":320,"polygon":[[15,20],[100,100],[100,20]],"source":"MobileSAM"}
                """;
        mvc.perform(put(path).contentType("application/json").content(body).header("Authorization",bearer(citizen)))
                .andExpect(status().isForbidden());
        mvc.perform(put(path).contentType("application/json").content(body.replace("15,20","500,20"))
                .header("Authorization",bearer(officer))).andExpect(status().isBadRequest());
        mvc.perform(put(path).contentType("application/json").content(body).header("Authorization",bearer(officer)))
                .andExpect(status().isOk());
        mvc.perform(get(path).header("Authorization",bearer(officer)))
                .andExpect(jsonPath("$.source").value("MobileSAM")).andExpect(jsonPath("$.polygon[0][0]").value(15.0));
    }

    private String uploadImage(byte[] image, User user) throws Exception {
        var file = new org.springframework.mock.web.MockMultipartFile("file", "test.jpg", "image/jpeg", image);
        String upload = mvc.perform(multipart("/api/evidence").file(file).header("Authorization", bearer(user)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return JsonPath.read(upload, "$.reference");
    }

    private int submit(String body) throws Exception {
        String response = mvc.perform(post("/api/complaints").header("Authorization", bearer(citizen))
                        .contentType("application/json").content(body))
                .andExpect(status().isOk()).andExpect(jsonPath("$.submissionResult").value("NEW"))
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(response, "$.id");
    }

    @Test
    void usernameAndRoadRouting() throws Exception {
        var encoder = context.getBean(org.springframework.security.crypto.password.PasswordEncoder.class);
        for (int i = 1; i <= 2; i++) {
            User worker = createUser(Role.CONTRACTOR);
            worker.setEmail("contractor" + i + "@road.invalid");
            worker.setPassword(encoder.encode("testPassword"));
            users.save(worker);
        }
        mvc.perform(post("/api/auth/login").contentType("application/json")
                .content("""
                        {"email":"contractor1","password":"testPassword"}
                        """)).andExpect(status().isOk()).andExpect(jsonPath("$.role").value("CONTRACTOR"));
        checkRouting(15.911, 74.50, 5, null, null);
        checkRouting(15.913, 74.5001, 5, null, null);
        checkRouting(15.915, 74.50, 149, null, null);
        checkRouting(15.81326, 74.56739, 5, "1316101776:2286840736:2286840737", "contractor1");
        checkRouting(15.92139, 74.52640, 5, "1375321259:2286600008:7889150491", "contractor1");
        // Same GPS as the assigned NH48 job. Neither a drifting fix nor a confirmed
        // parallel service lane should merge into that job or trigger a notification.
        checkRouting(15.92139, 74.52640, 5, null, null);
        checkRouting(15.92139, 74.52640, 5, "103:e:f", null);
        checkRouting(15.92139, 74.52640, 5, "UNMATCHED", null);
        checkRouting(15.80927, 74.48795, 5, "840491848:7842901677:7861002574", "contractor2");
    }

    private void checkRouting(double lat, double lon, int accuracy, String selected, String expected) throws Exception {
        int id = submit("""
                {"category":"Road Damage","description":"Routing test","latitude":%s,"longitude":%s,"accuracy":%s}
                """.formatted(lat, lon, accuracy));
        String path = "/api/complaints/" + id;
        if (selected != null) {
            mvc.perform(put(path + "/severity/review").header("Authorization", bearer(officer))
                    .contentType("application/json").content("""
                        {"roadId":"%s","reason":"Checked affected road against scene"}
                        """.formatted(selected))).andExpect(status().isOk());
        }
        mvc.perform(put(path + "/verify").header("Authorization", bearer(officer)))
                .andExpect(status().isOk());
        Complaint job = complaints.findById((long) id).orElseThrow();
        assertEquals(expected == null ? "VERIFIED" : "ASSIGNED", job.getStatus());
        assertEquals(expected == null ? null : expected + "@road.invalid",
                job.getContractor() == null ? null : job.getContractor().getEmail());
        if (lat == 15.92139 && selected == null)
            assertEquals("contractor1", job.getSeverityAssessment().demoContract().username());
    }

    @Test
    void streamRejectsInvalidSessionsWithoutJsonAndAcceptsValidSessions() throws Exception {
        mvc.perform(get("/api/stream").accept("text/event-stream").param("token", "invalid"))
                .andExpect(status().isUnauthorized()).andExpect(content().string(""));
        mvc.perform(get("/api/stream").accept("text/event-stream"))
                .andExpect(status().isUnauthorized()).andExpect(content().string(""));
        mvc.perform(get("/api/stream/session").header("Authorization", "Bearer invalid"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/stream/session").header("Authorization", bearer(citizen)))
                .andExpect(status().isNoContent());
        var stream = mvc.perform(get("/api/stream").accept("text/event-stream")
                        .param("token", bearer(citizen).substring(7)))
                .andExpect(status().isOk()).andExpect(request().asyncStarted()).andReturn();
        stream.getRequest().getAsyncContext().complete();
    }

    private User createUser(Role role) {
        User user = new User();
        user.setName(role.name());
        user.setEmail(role.name().toLowerCase() + "-" + java.util.UUID.randomUUID() + "@example.test");
        user.setPassword("test");
        user.setRole(role);
        return users.save(user);
    }

    private String bearer(User user) {
        return "Bearer " + jwt.generateToken(user.getEmail(), user.getRole().name());
    }
}
