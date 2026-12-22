package com.example.civic_sense.repository;

import com.example.civic_sense.entity.BudgetAllocation;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BudgetAllocationRepository extends JpaRepository<BudgetAllocation, Long> {
    List<BudgetAllocation> findAllByOrderByPeriodStartDescIdDesc();
}
