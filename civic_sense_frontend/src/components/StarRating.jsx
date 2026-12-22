import { useState } from "react";
import "../styles/Analytics.css";

export function formatINR(value) {
    const num = Number(value) || 0;
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: num % 1 === 0 ? 0 : 2,
    }).format(num);
}

export function formatCompactINR(value) {
    const num = Number(value) || 0;
    if (Math.abs(num) >= 1e7) return `₹${(num / 1e7).toFixed(2)}Cr`;
    if (Math.abs(num) >= 1e5) return `₹${(num / 1e5).toFixed(2)}L`;
    if (Math.abs(num) >= 1e3) return `₹${(num / 1e3).toFixed(1)}K`;
    return `₹${Math.round(num)}`;
}

export default function StarRating({
    value = 0,
    onChange,
    disabled = false,
    size = "md",
    showValue = false,
    label = "Rating",
}) {
    const [hover, setHover] = useState(0);
    const active = hover || Math.round(Number(value) || 0);
    const interactive = typeof onChange === "function" && !disabled;

    return (
        <span
            className={`cp-stars ${size === "sm" ? "cp-stars-sm" : ""}`}
            role={interactive ? "radiogroup" : "img"}
            aria-label={`${label}: ${Number(value) || 0} out of 5 stars`}
            onMouseLeave={() => interactive && setHover(0)}
        >
            {[1, 2, 3, 4, 5].map((star) =>
                interactive ? (
                    <button
                        key={star}
                        type="button"
                        role="radio"
                        aria-checked={Number(value) === star}
                        aria-label={`${star} star${star === 1 ? "" : "s"}`}
                        className={`cp-star-btn ${star <= active ? "is-filled" : ""}`}
                        onMouseEnter={() => setHover(star)}
                        onClick={() => onChange(star)}
                        disabled={disabled}
                        title={`Rate ${star} / 5`}
                    >
                        ★
                    </button>
                ) : (
                    <span
                        key={star}
                        className={`cp-star-ro ${star <= Math.round(Number(value) || 0) ? "is-filled" : ""}`}
                        aria-hidden="true"
                    >
                        ★
                    </span>
                )
            )}
            {showValue && (
                <span className="cp-star-label">
                    {value != null && Number(value) > 0 ? `${Number(value).toFixed(1)} / 5` : "Not rated"}
                </span>
            )}
        </span>
    );
}
