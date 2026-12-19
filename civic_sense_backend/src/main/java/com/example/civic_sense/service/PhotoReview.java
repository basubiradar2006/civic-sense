package com.example.civic_sense.service;

import java.awt.image.BufferedImage;
import java.util.*;
import java.util.stream.Collectors;

/** Small visual retrieval baseline. Scores are advisory and never change the workflow. */
public final class PhotoReview {
    private PhotoReview() {}
    public record Features(long edges, String warning) {}
    public record Example(Long id, String category, long edges) {}
    public record Suggestion(Long similarId, String category) {}

    public static Features inspect(BufferedImage image) {
        var thumbnail = new BufferedImage(64,64,BufferedImage.TYPE_BYTE_GRAY);
        var g = thumbnail.createGraphics();
        try {
            g.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION,
                    java.awt.RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.drawImage(image,0,0,64,64,null);
        } finally { g.dispose(); }
        var raster = thumbnail.getRaster();
        long edges = 0;
        int contrast = 0;
        for (int y = 0; y < 64; y++) {
            for (int x = 1; x < 64; x++) {
                int difference = raster.getSample(x,y,0) - raster.getSample(x-1,y,0);
                contrast += Math.abs(difference);
                if (x % 8 == 4 && y % 8 == 4 && difference > 0)
                    edges |= 1L << ((y / 8) * 8 + x / 8);
            }
        }
        String warning = Math.min(image.getHeight(),image.getWidth()) < 240 ? "Small photo. Check visible detail."
                : contrast < 4 * 64 * 63 ? "Low contrast. Check focus and lighting." : null;
        return new Features(edges, warning);
    }

    public static Suggestion suggest(long query, List<Example> samples) {
        var matches = samples.stream().filter(p -> p.category() != null && Long.bitCount(query ^ p.edges()) <= 12)
                .sorted(Comparator.comparingInt(p -> Long.bitCount(query ^ p.edges()))).limit(5).toList();
        Long similar = !matches.isEmpty() && Long.bitCount(query ^ matches.get(0).edges()) <= 4
                ? matches.get(0).id() : null;
        var counts = matches.stream().collect(Collectors.groupingBy(Example::category, Collectors.counting()));
        String category = counts.entrySet().stream().filter(e -> e.getValue() >= 3 && e.getValue() * 2 > matches.size())
                .map(Map.Entry::getKey).findFirst().orElse(null);
        return new Suggestion(similar, category);
    }
}
