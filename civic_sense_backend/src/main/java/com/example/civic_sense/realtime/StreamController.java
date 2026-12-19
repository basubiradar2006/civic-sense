package com.example.civic_sense.realtime;

import com.example.civic_sense.entity.User;
import com.example.civic_sense.repository.UserRepository;
import com.example.civic_sense.security.JwtService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.ResponseEntity;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import jakarta.servlet.http.HttpServletResponse;

/**
 * GET /api/stream?token=JWT
 *
 * Browsers' EventSource cannot send an Authorization header,
 * so the JWT is passed as a query parameter for this endpoint only.
 */
@RestController
@RequestMapping("/api/stream")
public class StreamController {

    private final RealtimeService realtimeService;
    private final JwtService jwtService;
    private final UserRepository userRepository;

    public StreamController(
            RealtimeService realtimeService,
            JwtService jwtService,
            UserRepository userRepository) {

        this.realtimeService = realtimeService;
        this.jwtService = jwtService;
        this.userRepository = userRepository;
    }

    // EventSource hides HTTP status codes. This route uses the normal bearer filter.
    @GetMapping("/session")
    public ResponseEntity<Void> session() {
        return ResponseEntity.noContent().build();
    }

    @GetMapping(produces = "text/event-stream")
    public ResponseEntity<SseEmitter> stream(
            @RequestParam(value = "token", required = false) String token,
            HttpServletResponse response) {

        // A JSON error body cannot be negotiated with Accept: text/event-stream.
        if (token == null || token.isBlank() || !jwtService.isTokenValid(token)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        User user = userRepository.findByEmail(jwtService.extractEmail(token)).orElse(null);
        if (user == null) return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();

        // Stop reverse proxies from buffering the stream
        response.setHeader("X-Accel-Buffering", "no");
        response.setHeader("Cache-Control", "no-cache");

        return ResponseEntity.ok(realtimeService.subscribe(user));
    }
}
