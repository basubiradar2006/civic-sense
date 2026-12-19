package com.example.civic_sense;

import com.example.civic_sense.service.PhotoReview;
import org.junit.jupiter.api.Test;
import java.awt.image.BufferedImage;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class PhotoReviewTest {
    @Test void abstainsWithoutEnoughSimilarExamples() {
        var one = new PhotoReview.Example(1L, "Garbage", 7);
        assertNull(PhotoReview.suggest(7, List.of(one)).category());
        var examples = List.of(one, new PhotoReview.Example(2L,"Garbage",6),
                new PhotoReview.Example(3L,"Garbage",5));
        assertEquals("Garbage", PhotoReview.suggest(7, examples).category());
        assertEquals(1L, PhotoReview.suggest(7, examples).similarId());
        assertNull(PhotoReview.suggest(~7L, examples).similarId());
    }
    @Test void warnsOnBlankPhoto() {
        assertNotNull(PhotoReview.inspect(new BufferedImage(320,320,1)).warning());
    }
}
