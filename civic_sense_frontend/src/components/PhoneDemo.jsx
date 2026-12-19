import { useRef, useState, useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";

function request(action, key = "") {
    return fetch("/__phone/" + action, {
        method: "POST", headers: { "X-Phone-Demo": "1", "X-Session": key },
    });
}

export default function PhoneDemo({ disabled, onReceive }) {
    const modal = useRef(null);
    const current = useRef(null);
    const [link, setLink] = useState("");
    const [error, setError] = useState("");

    function stop() {
        const state = current.current;
        current.current = null;
        if (!state) return;
        clearTimeout(state.timer);
        if (state.key) request("close", state.key).catch(() => {});
    }
    useEffect(() => stop, []);

    async function open() {
        stop();
        const state = {};
        current.current = state;
        setLink("");
        setError("");
        modal.current.showModal();
        try {
            const result = await request("open");
            if (!result.ok) throw Error(result.status === 503 ? await result.text() : "Open the app on localhost to pair.");
            const { key, url } = await result.json();
            state.key = key;
            if (current.current !== state) return void request("close", key).catch(() => {});
            setLink(url);
            async function poll() {
                try {
                    const response = await request("receive", key);
                    if (current.current !== state) return;
                    if (response.status === 204) {
                        state.timer = setTimeout(poll, 900);
                        return;
                    }
                    if (!response.ok) throw Error();
                    const [latitude, longitude] = response.headers.get("X-Pin").split(",").map(Number);
                    const file = new File([await response.blob()], "phone-demo.jpg", { type: "image/jpeg" });
                    const image = await createImageBitmap(file);
                    image.close();
                    if (current.current !== state) return;
                    stop();
                    modal.current.close();
                    onReceive(file, { latitude, longitude, accuracy: null, manual: true,
                        address: "Demo - manual pin (" + latitude.toFixed(6) + ", " + longitude.toFixed(6) + ")" });
                } catch {
                    if (current.current !== state) return;
                    stop();
                    setLink("");
                    setError("Link expired or interrupted. Close and open a new QR code.");
                }
            }
            poll();
        } catch (err) {
            if (current.current === state) setError(err.message);
        }
    }

    if (!["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) return null;
    return <>
        <button type="button" className="cp-ev-card cp-phone-demo" disabled={disabled} onClick={open}>
            <span className="cp-ev-icon"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M2 2h7v7H2zM15 2h7v7h-7zM2 15h7v7H2zM14 14h4v4h4v4M14 20v3M22 13v2"/>
            </svg></span>
            <span className="cp-ev-title">Phone QR</span>
            <span className="cp-ev-sub">Demo photo &amp; pin</span>
        </button>
        <dialog className="cp-phone-dialog" ref={modal} onClose={stop} aria-label="Pair phone">
            <h2>Scan with your phone</h2>
            <p>Use the same trusted Wi-Fi or hotspot on both devices.</p>
            {link && <QRCodeSVG value={link} size={232} marginSize={4} level="M" />}
            <p role="status">{error || (link ? "Choose a photo and pin on your phone. This code expires in 5 minutes." : "Opening link...")}</p>
            <button type="button" className="cp-btn cp-btn-ghost" onClick={() => modal.current.close()}>Close</button>
        </dialog>
    </>;
}
