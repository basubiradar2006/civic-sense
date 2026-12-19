package com.example.civic_sense.config;

import com.example.civic_sense.entity.Role;
import com.example.civic_sense.entity.User;
import com.example.civic_sense.repository.UserRepository;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import org.springframework.context.annotation.Profile;
import org.springframework.beans.factory.annotation.Value;

@Component
@Profile("demo")
public class DataSeeder implements ApplicationRunner {

    @Value("${DEMO_OFFICER_PASSWORD}") private String officerPassword;
    @Value("${DEMO_CONTRACTOR_PASSWORD}") private String contractorPassword;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    public DataSeeder(UserRepository userRepository, PasswordEncoder passwordEncoder) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public void run(ApplicationArguments args) {
        seedUser("City Officer",      "officer@civicpulse.in",    officerPassword,    Role.OFFICER);
        seedUser("City Contractor",   "contractor@civicpulse.in", contractorPassword, Role.CONTRACTOR);
    }

    private void seedUser(String name, String email, String rawPassword, Role role) {
        if (rawPassword.isBlank()) throw new IllegalArgumentException("Demo passwords are required");
        if (userRepository.existsByEmail(email)) {
            return; // already seeded — skip
        }
        User user = new User();
        user.setName(name);
        user.setEmail(email);
        user.setPassword(passwordEncoder.encode(rawPassword));
        user.setRole(role);
        userRepository.save(user);
        System.out.printf("[DataSeeder] Created %s account: %s%n", role, email);
    }
}
