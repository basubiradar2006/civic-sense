package com.example.civic_sense.repository;

import com.example.civic_sense.entity.Evidence;
import java.time.Instant;
import java.util.UUID;
import org.springframework.data.jpa.repository.*;
import org.springframework.transaction.annotation.Transactional;

public interface EvidenceRepository extends JpaRepository<Evidence, UUID> {
    boolean existsByIdAndClaimedTrue(UUID id);

    @Transactional
    @Modifying
    @Query("delete from Evidence e where e.claimed = false and e.uploaded < :cutoff")
    int removeExpired(Instant cutoff);
}
