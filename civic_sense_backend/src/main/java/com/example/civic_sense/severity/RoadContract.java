package com.example.civic_sense.severity;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** Demo ownership for completed work. Only listed OSM ways belong to a contract. */
public record RoadContract(String username, String route) {
    static Map<String, RoadContract> loadDemo() {
        Map<String, RoadContract> byWay = new HashMap<>();
        try (var reader = new BufferedReader(new InputStreamReader(
                RoadContract.class.getResourceAsStream("/belagavi-demo-contracts.tsv"), StandardCharsets.UTF_8))) {
            for (String line; (line = reader.readLine()) != null;) {
                if (line.isBlank() || line.startsWith("#")) continue;
                String[] fields = line.split("\t");
                var contract = new RoadContract(fields[0], fields[1]);
                for (String way : fields[2].split(",")) {
                    if (byWay.putIfAbsent(way, contract) != null)
                        throw new IllegalStateException("Conflicting road contracts for " + way);
                }
            }
            return Map.copyOf(byWay);
        } catch (IOException e) {
            throw new IllegalStateException("Cannot read demo road contracts", e);
        }
    }

    public static boolean covers(String category) {
        return "Road Damage".equals(category) || "Pothole".equals(category) || "Road Collapse".equals(category);
    }
}
