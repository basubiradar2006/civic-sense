package com.example.civic_sense.repository;

import com.example.civic_sense.entity.WorkPhoto;
import com.example.civic_sense.entity.Complaint;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface WorkPhotoRepository
        extends JpaRepository<WorkPhoto, Long> {

    boolean existsByComplaintAndContractorAndUploadedAtGreaterThanEqual(
            Complaint complaint, com.example.civic_sense.entity.User contractor, java.time.LocalDateTime since);

    interface Proof {
        Long getReportId();
        String getPhotoUrl();
    }

    @org.springframework.data.jpa.repository.Query("""
        select p.complaint.id as reportId, p.photoUrl as photoUrl from WorkPhoto p
        where p.complaint.id in :ids order by p.uploadedAt, p.id
        """)
    List<Proof> locationProof(List<Long> ids);

    List<WorkPhoto> findByComplaint(Complaint complaint);

    List<WorkPhoto> findByComplaintId(Long complaintId);
}