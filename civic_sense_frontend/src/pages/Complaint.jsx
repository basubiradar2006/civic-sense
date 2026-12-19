import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import "../styles/theme.css";
import "../styles/Complaint.css";
import { cameraError, isVirtualCamera, placeholderFrame, preferredCamera, releaseStream,
    requestCamera, startPreview, videoInputs } from "../lib/camera";
import { draft } from "../lib/drafts";
import labels from "../lib/reportLabels.json";
import { uploadEvidence } from "../lib/upload";
import { CATEGORIES, assessmentStatus, severityOf } from "../lib/format";
import PhoneDemo from "../components/PhoneDemo";
import HazardEvidenceFields from "../components/HazardEvidenceFields";
import { AppHeader, Icon } from "../components/ui";
import { AuthError, clearSession, getStoredUser, getToken } from "../lib/api";

import { API_URL } from "../lib/api";
import { ToastStack } from "../components/ui";
import { useToasts } from "../lib/useToasts";

function Complaint() {
    const navigate = useNavigate();
    const { toasts, push, dismiss } = useToasts();
    const [upload, setUpload] = useState(() => ({ owner: getStoredUser()?.id, progress: 0 }));
    const user = getStoredUser();
    const { progress, owner = user?.id } = upload;
    const setProgress = value => setUpload(previous => ({ ...previous, progress: value }));
    const [receipt, setReceipt] = useState(null);
    const notify = message => push(message, "danger");



    const videoRef         = useRef(null);
    const sessionRef = useRef(null);
    const [cameraStatus, setCameraStatus] = useState("");
    const [cameraIssue, setCameraIssue] = useState("");
    const [devices, setDevices] = useState([]);
    const [deviceId, setDeviceId] = useState("");
    const [activeCamera, setActiveCamera] = useState("");
    const [step, setStep] = useState(0);
    const phoneHelp = "Windows is showing the phone camera placeholder. Choose your laptop webcam above, or allow camera access in Link to Windows on your phone and resume the feed on your PC.";

    useEffect(() => {
        const media = navigator.mediaDevices;
        if (!media || step !== 1) return;
        let active = true;
        const refresh = async () => {
            const inputs = await videoInputs(media);
            if (active) setDevices(inputs);
        };
        refresh();
        media.addEventListener?.("devicechange", refresh);
        return () => {
            active = false;
            media.removeEventListener?.("devicechange", refresh);
        };
    }, [step]);

    const draftId = useRef(null);
    const [language, setLanguage] = useState("English");
    const copy = labels[language];
    const [category, setCategory]           = useState("");
    const [hazardEvidence, setHazardEvidence] = useState({});
    const [description, setDescription]     = useState("");

    const [showCamera, setShowCamera]       = useState(false);
    const [cameraMode, setCameraMode]       = useState(null);

    const [photo, setPhoto]                 = useState(null);
    const [recordedVideo, setRecordedVideo] = useState(null);
    const isRecording = cameraStatus === "recording";

    const [location, setLocation]           = useState(null);
    const [locationLoading, setLocationLoading] = useState(false);

    const [submitting, setSubmitting]       = useState(false);

    useEffect(() => () => sessionRef.current?.abort(), []);

    const cancelCamera = () => {
        sessionRef.current?.abort();
        sessionRef.current = null;
        setActiveCamera("");
        setCameraStatus("");
        setShowCamera(false);
        setCameraMode(null);
    };

    const failCamera = message => {
        cancelCamera();
        setCameraIssue(message);
    };

    const beginRecording = (stream, signal) => {
        const mimeType = ["video/webm;codecs=vp8", "video/webm", "video/mp4"]
            .find(type => MediaRecorder.isTypeSupported?.(type));
        const recorder = new MediaRecorder(stream, mimeType ? {mimeType} : {});
        sessionRef.current.recorder = recorder;
        const chunks = [];
        signal.addEventListener("abort", () => {
            recorder.onstop = recorder.ondataavailable = recorder.onerror = null;
            if (recorder.state !== "inactive") recorder.stop();
        });
        recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
        recorder.onerror = () => failCamera("Video recording failed. Try a photo instead.");
        recorder.onstop = () => {
            if (signal.aborted) return;
            const type = recorder.mimeType || chunks[0]?.type || "video/webm";
            const ext = type.includes("mp4") ? "mp4" : "webm";
            const file = new File(chunks, "evidence-"+Date.now()+"."+ext, {type});
            if (!file.size) return failCamera("No video was recorded. Please retry.");
            setRecordedVideo({file, url:URL.createObjectURL(file), capturedAt:new Date().toISOString()});
            cancelCamera();
            getLocation();
        };
        recorder.start(1000);
        setCameraStatus("recording");
    };

    const startCamera = async (mode, selectedDevice = deviceId) => {
        sessionRef.current?.abort();
        setCameraIssue("");
        if (!window.isSecureContext) return failCamera("Open this page over HTTPS or localhost to use the camera.");
        const devicesApi = navigator.mediaDevices;
        if (!devicesApi?.getUserMedia) return failCamera("Camera access is unavailable. Open the page in a regular browser.");
        if (mode === "VIDEO" && !window.MediaRecorder) return failCamera("This browser only supports photo capture.");
        const session = new AbortController();
        sessionRef.current = session;
        const {signal} = session;
        setActiveCamera("");
        setCameraStatus("opening");
        setCameraMode(mode);
        setShowCamera(true);
        try {
            const firstChoice = selectedDevice || preferredCamera(devices);
            let stream = await requestCamera(devicesApi, mode === "VIDEO", firstChoice, signal);
            if (!stream || signal.aborted) return releaseStream(stream);
            const inputs = await videoInputs(devicesApi);
            if (signal.aborted) return releaseStream(stream);
            setDevices(inputs);
            const firstTrack = stream.getVideoTracks()[0];
            const fallback = preferredCamera(inputs);
            if (!selectedDevice && fallback && isVirtualCamera(firstTrack?.label || inputs.find(d=>d.deviceId===firstTrack?.getSettings?.().deviceId)?.label) &&
                fallback !== firstTrack?.getSettings?.().deviceId) {
                releaseStream(stream);
                stream = await requestCamera(devicesApi, mode === "VIDEO", fallback, signal);
            }
            if (!stream || signal.aborted) return releaseStream(stream);
            const video = videoRef.current;
            signal.addEventListener("abort", () => {
                if (video?.srcObject === stream) video.srcObject = null;
                releaseStream(stream);
            });
            const track = stream.getVideoTracks()[0];
            if (!track || track.readyState === "ended") return failCamera("Camera disconnected. Please retry.");
            track.addEventListener("ended", () => failCamera("Camera disconnected. Please retry."), {signal});
            setActiveCamera(track.label || "Camera");
            await startPreview(video,stream,signal);
            if (signal.aborted) return;
            if (placeholderFrame(video)) {
                setCameraIssue(phoneHelp);
                setCameraStatus("waiting");
                while (!signal.aborted && placeholderFrame(video)) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                if (signal.aborted) return;
                setCameraIssue("");
            }
            if (mode === "PHOTO") setCameraStatus("ready");
            else {
                if (!stream.getAudioTracks().length) push("Microphone unavailable. Recording without sound.","info");
                beginRecording(stream,signal);
            }
        } catch (error) {
            if (!signal.aborted) {
                setDeviceId("");
                failCamera(cameraError(error));
            }
        }
    };

    const openCamera = () => startCamera("PHOTO");
    const startVideoRecording = () => startCamera("VIDEO");
    const stopVideoRecording = () => {
        const recorder = sessionRef.current?.recorder;
        if (recorder?.state === "recording") {
            setCameraStatus("saving");
            recorder.stop();
        }
    };

    const capturePhoto = () => {
        const video = videoRef.current;
        const signal = sessionRef.current?.signal;
        if (!signal || signal.aborted || cameraStatus !== "ready" || video.readyState < 2 ||
            !video.videoWidth || !video.videoHeight) return notify("Waiting for the camera. Try again in a moment.");
        setCameraStatus("saving");
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const capturedAt = new Date().toISOString();
        canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height);
        if (placeholderFrame(canvas)) {
            setCameraStatus("ready");
            setCameraIssue(phoneHelp);
            return;
        }
        setCameraIssue("");
        canvas.toBlob(blob => {
            if (signal.aborted) return;
            if (!blob) return failCamera("Could not capture the photo. Please retry.");
            const file = new File([blob],"evidence-"+Date.now()+".jpg",{type:"image/jpeg"});
            setPhoto({file, url:URL.createObjectURL(file), capturedAt});
            cancelCamera();
            getLocation();
        },"image/jpeg",0.9);
    };

    const retakePhoto = () => { setPhoto(null); openCamera(); };
    const retakeVideo = () => { setRecordedVideo(null); startVideoRecording(); };

    // =====================================================
    // LOCATION
    // =====================================================

    const getLocation = () => {
        if (!navigator.geolocation) { notify("Geolocation is not supported by this browser."); return; }
        setLocationLoading(true);
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                const { latitude, longitude, accuracy } = pos.coords;
                setLocation({ latitude, longitude, accuracy, address: "Finding address…" });
                try {
                    const res = await fetch(
                        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1`,
                        { headers: { Accept: "application/json" } }
                    );
                    if (!res.ok) throw new Error("geocode failed");
                    const data = await res.json();
                    setLocation({ latitude, longitude, accuracy, address: data.display_name || "Address not available" });
                } catch {
                    setLocation({ latitude, longitude, accuracy, address: "Address not available" });
                }
                setLocationLoading(false);
            },
            () => { setLocationLoading(false); notify("Unable to get your location. Please allow location permission."); },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
    };

    // =====================================================
    // SUBMIT
    // =====================================================

    const manageDraft = async action => {
        try {
            const key = action === "save" ? crypto.randomUUID() : null;
            const saved = await draft(owner, action, {
                draftId: key,
                category, description, hazardEvidence, location: locationLoading ? null : location,
                photo, recordedVideo,
            });
            draftId.current = key;
            if (action === "get") {
                draftId.current = saved?.draftId;
                if (!saved) return notify("No draft saved on this device.");
                const restore = media => media && {...media, url: URL.createObjectURL(media.file)};
                setCategory(saved.category);
                setDescription(saved.description);
                setHazardEvidence(saved.hazardEvidence);
                setLocation(saved.location);
                setPhoto(restore(saved.photo));
                setRecordedVideo(restore(saved.recordedVideo));
                setStep(0);
            }
            push(action === "delete" ? "Draft removed." : action === "save" ? "Draft saved on this device." : "Draft restored.", "success");
        } catch { notify("Could not access the draft. Check your sign-in and available space."); }
    };

    useEffect(() => () => {
        if (photo) URL.revokeObjectURL(photo.url);
        if (recordedVideo) URL.revokeObjectURL(recordedVideo.url);
    }, [photo, recordedVideo]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!category)                             { notify("Please select a category."); return; }
        if (!description.trim())                   { notify("Please enter a description."); return; }
        if (!step) { setStep(1); return; }
        if (!photo && !recordedVideo)              { notify("Please capture a photo or record a video."); return; }
        if (photo && recordedVideo)                { notify("Please select either photo or video evidence."); return; }
        if (!location)                             { notify("Please capture your location."); return; }
        if (!location.address || location.address === "Finding address…") {
            notify("Please wait until the address is detected."); return;
        }

        const token = getToken();
        if (!token || getStoredUser()?.id !== owner) { setProgress(-1); return; }

        setSubmitting(true);

        try {
            const mediaFile = photo?.file || recordedVideo?.file;
            const mediaType = photo ? "PHOTO" : "VIDEO";
            if (!mediaFile) { notify("Evidence file not found."); return; }

            setProgress(0);
            const mediaUrl = await uploadEvidence(mediaFile, setProgress);

            const complaint = {
                category,
                hazardEvidence,
                description,
                latitude:   location.latitude,
                longitude:  location.longitude,
                accuracy:   location.accuracy,
                address:    location.address,
                capturedAt: photo ? photo.capturedAt : recordedVideo.capturedAt,
                mediaType,
                mediaUrl,
                status: "PENDING",
            };

            const res = await fetch(`${API_URL}/api/complaints`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                body: JSON.stringify(complaint),
            });

            if (res.status === 401) throw new AuthError("Your session expired.");
            if (!res.ok) {
                const problem = await res.json().catch(() => null);
                throw new Error(problem?.message || "Failed to submit complaint (HTTP " + res.status + ").");
            }

            const saved = await res.json();
            const code  = `CP-${String(saved.id).padStart(4, "0")}`;
            const priority = severityOf(saved);
            const status   = assessmentStatus(saved.severityAssessment);
            const msg      = priority === "UNASSESSED" ? status : `${priority} priority · ${status}`;

            if (draftId.current) draft(owner, "submitted", draftId.current).catch(() => notify("Remove the stored draft manually."));
            setReceipt({ code, msg, result: saved.submissionResult, id: saved.id });
        } catch (error) {
            if (error instanceof AuthError) setProgress(-1);
            else notify(error.message || "Could not submit. Your report is still here. Please retry.");
        } finally {
            setSubmitting(false);
        }
    };

    const handleLogout = () => { clearSession(); navigate("/"); };

    // =====================================================
    // RENDER
    // =====================================================

    const hasMedia = photo || recordedVideo;

    return (
        <div className="cp-complaint-page cp-app">

            <ToastStack toasts={toasts} onDismiss={dismiss} />
            {/* HEADER */}
            <AppHeader role="CITIZEN" user={user} live="offline" onLogout={handleLogout}>
                <button
                    className="cp-btn cp-btn-ghost cp-btn-sm"
                    onClick={() => navigate("/citizen")}
                >
                    <Icon name="chevron" size={14} style={{ transform: "rotate(180deg)" }} />
                    Dashboard
                </button>
            </AppHeader>

            {/* MAIN */}
            <main className="cp-complaint-main">

                {/* HERO */}
                <div className="cp-complaint-hero">
                    <div className="cp-eyebrow">New Report</div>
                    <h1>{copy[0]}</h1>
                    <select aria-label="Language" className="cp-select" value={language} onChange={e => setLanguage(e.target.value)}>
                        {Object.keys(labels).map(name => <option key={name}>{name}</option>)}
                    </select>
                </div>

                {receipt ? <section className="cp-complaint-card" role="status">
                    <h2>{receipt.result === "MERGED" ? "Added to an existing issue" :
                        receipt.result === "ALREADY_REPORTED" ? "Already reported" : "Report submitted"}</h2>
                    <strong>{receipt.code}</strong><p>{receipt.msg}</p>
                    <button className="cp-btn cp-btn-primary" onClick={() => navigate("/report/" + receipt.id)}>Track report</button>
                </section> : <form onSubmit={handleSubmit}>
                    <div className="cp-complaint-card">

                        <p className="cp-eyebrow">{step + 1} / 2 &nbsp; {copy[step+1]}</p>
                        <div hidden={step !== 0}>
                        <div className="cp-field">
                            <label htmlFor="cp-category">{copy[3]}</label>
                            <select
                                id="cp-category"
                                className="cp-complaint-select"
                                value={category}
                                onChange={(e) => { setCategory(e.target.value); setHazardEvidence({}); }}
                                required
                            >
                                <option value="">Select a category…</option>
                                {CATEGORIES.map((opt) => <option key={opt}>{opt}</option>)}
                            </select>
                        </div>

                        {/* ── HAZARD EVIDENCE (dynamic per category) ── */}
                        {category && (
                            <HazardEvidenceFields
                                category={category}
                                value={hazardEvidence}
                                onChange={setHazardEvidence}
                            />
                        )}

                        <hr className="cp-section-divider" />

                        {/* ── DESCRIPTION ── */}
                        <div className="cp-field">
                            <label htmlFor="cp-desc">{copy[4]}</label>
                            <textarea
                                id="cp-desc"
                                className="cp-complaint-textarea"
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Describe the problem in detail…"
                                rows={5}
                                maxLength={500}
                                required
                            />
                            <div className="cp-char-count">{description.length} / 500</div>
                        </div>

                        <hr className="cp-section-divider" />

                        </div>
                        <div hidden={step !== 1}>
                        <button className="cp-btn cp-btn-ghost" type="button" disabled={submitting || showCamera} onClick={() => setStep(0)}>{copy[5]} / {category}</button>
                        <div className="cp-field">
                            <label>{copy[6]}</label>
                            <div className={`cp-loc-box ${location ? "cp-loc-ok" : ""}`}>
                                <div className="cp-loc-info">
                                    <span className="cp-loc-icon">
                                        <Icon name="pin" size={20} />
                                    </span>
                                    <div>
                                        {!location ? (
                                            <>
                                                <h3>Location not captured</h3>
                                                <p>GPS coordinates will be attached to your report.</p>
                                            </>
                                        ) : (
                                            <>
                                                <h3>✓ Location captured</h3>
                                                <p>{location.address}</p>
                                                <p className="cp-loc-coords">
                                                    {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
                                                    {location.manual ? " (manual)" : " +/- " + location.accuracy.toFixed(0) + " m"}
                                                </p>
                                            </>
                                        )}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="cp-btn cp-btn-primary cp-btn-sm"
                                    onClick={getLocation}
                                    disabled={locationLoading || photo?.demo}
                                    style={{ whiteSpace: "nowrap" }}
                                >
                                    {locationLoading ? (
                                        <><span className="lg-spinner" style={{ width: 13, height: 13 }} /> Finding…</>
                                    ) : (
                                        <><Icon name="pin" size={14} /> {location ? "Refresh" : "Get location"}</>
                                    )}
                                </button>
                            </div>
                        </div>

                        <hr className="cp-section-divider" />

                        {/* ── EVIDENCE ── */}
                        <div className="cp-field">
                            <label>{copy[7]}</label>
                            <span className="cp-hint">
                                Capture a photo or record a short video directly with your device camera.
                            </span>

                            {!hasMedia && devices.length > 0 && (
                                <label className="cp-camera-choice">
                                    Choose camera
                                    <select value={deviceId} disabled={isRecording || cameraStatus === "saving"}
                                        onChange={e => {
                                            const id = e.target.value;
                                            setDeviceId(id);
                                            setCameraIssue("");
                                            if (showCamera) startCamera(cameraMode,id);
                                        }}>
                                        <option value="">Automatic{preferredCamera(devices) ? " - physical webcam" : ""}</option>
                                        {devices.map((d,i) => <option key={d.deviceId} value={d.deviceId}>
                                            {d.label || "Camera "+(i+1)}
                                        </option>)}
                                    </select>
                                    {showCamera && activeCamera && <small>Using {activeCamera}</small>}
                                </label>
                            )}

                            {/* PICK PHOTO / VIDEO */}
                            {!hasMedia && !showCamera && (
                                <div className="cp-evidence-cards">
                                    <button type="button" className="cp-ev-card cp-ev-photo" onClick={openCamera}>
                                        <span className="cp-ev-icon"><Icon name="camera" size={22} /></span>
                                        <span className="cp-ev-title">Capture Photo</span>
                                        <span className="cp-ev-sub">Open camera</span>
                                    </button>
                                    <button type="button" className="cp-ev-card cp-ev-video" onClick={startVideoRecording}>
                                        <span className="cp-ev-icon"><Icon name="play" size={22} /></span>
                                        <span className="cp-ev-title">Record Video</span>
                                        <span className="cp-ev-sub">Start recording</span>
                                    </button>
                                    <PhoneDemo disabled={locationLoading} onReceive={(file, pin) => {
                                        setCameraIssue("");
                                        setLocation(pin);
                                        setPhoto({file, demo:true, url:URL.createObjectURL(file), capturedAt:new Date().toISOString()});
                                    }} />
                                </div>
                            )}

                            {cameraIssue && <p role="alert" className="cp-camera-error">{cameraIssue}</p>}
                            {/* Keep the video mounted so even a fast permission grant has an attachment target. */}
                                <div className="cp-camera-wrap" hidden={!showCamera}>
                                    <video
                                        ref={videoRef}
                                        autoPlay
                                        playsInline
                                        muted
                                        className="cp-camera-feed"
                                    />
                                    {cameraStatus === "opening" && <p role="status">Starting camera...</p>}
                                    {cameraStatus === "saving" && <p role="status">Saving capture...</p>}
                                    {cameraMode === "VIDEO" && isRecording && (
                                        <div className="cp-recording-badge">
                                            <span className="cp-recording-dot" />
                                            Recording…
                                        </div>
                                    )}
                                    <div className="cp-camera-controls">
                                        {cameraMode === "PHOTO" && (
                                            <button type="button" className="cp-capture-btn" onClick={capturePhoto} disabled={cameraStatus !== "ready"}>
                                                <Icon name="camera" size={16} /> Capture
                                            </button>
                                        )}
                                        {cameraMode === "VIDEO" && isRecording && (
                                            <button type="button" className="cp-capture-btn" onClick={stopVideoRecording}>
                                                <Icon name="x" size={16} /> Stop recording
                                            </button>
                                        )}
                                        <button type="button" className="cp-cancel-camera" onClick={cancelCamera}>
                                            Cancel
                                        </button>
                                    </div>
                                </div>

                            {/* PHOTO PREVIEW */}
                            {photo && (
                                <div className="cp-preview-wrap">
                                    <img src={photo.url} alt="Captured evidence" className="cp-preview-media" />
                                    <div className="cp-preview-info">
                                        <p className="cp-preview-ok">
                                            <Icon name="check" size={13} /> {photo.demo ? "Demo photo received" : "Photo captured"}
                                        </p>
                                        <p>🕐 {new Date(photo.capturedAt).toLocaleString()}</p>
                                        {location && <p><Icon name="pin" size={12} /> {location.address}</p>}
                                    </div>
                                    <div className="cp-preview-footer">
                                        <button
                                            type="button"
                                            className="cp-btn cp-btn-ghost cp-btn-sm"
                                            onClick={photo.demo ? () => { setPhoto(null); setLocation(null); } : retakePhoto}
                                        >
                                            <Icon name="refresh" size={13} /> {photo.demo ? "Remove phone photo" : "Retake photo"}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* VIDEO PREVIEW */}
                            {recordedVideo && (
                                <div className="cp-preview-wrap">
                                    <video
                                        src={recordedVideo.url}
                                        controls
                                        playsInline
                                        className="cp-preview-media"
                                    />
                                    <div className="cp-preview-info">
                                        <p className="cp-preview-ok">
                                            <Icon name="check" size={13} /> Video recorded
                                        </p>
                                        <p>🕐 {new Date(recordedVideo.capturedAt).toLocaleString()}</p>
                                        {location && <p><Icon name="pin" size={12} /> {location.address}</p>}
                                    </div>
                                    <div className="cp-preview-footer">
                                        <button
                                            type="button"
                                            className="cp-btn cp-btn-ghost cp-btn-sm"
                                            onClick={retakeVideo}
                                        >
                                            <Icon name="refresh" size={13} /> Retake video
                                        </button>
                                    </div>
                                </div>
                            )}

                        </div>

                        </div>
                        <div className="cp-draft-actions">
                            <button type="button" disabled={submitting || showCamera} onClick={() => manageDraft("save")}>{copy[8]}</button>
                            {!step && <>
                                <button type="button" disabled={!!(category || description || hasMedia || location)} onClick={() => manageDraft("get")}>{copy[9]}</button>
                                <button type="button" onClick={() => manageDraft("delete")}>{copy[10]}</button>
                            </>}
                        </div>
                        <p className="cp-hint">{copy[11]}</p>
                        {progress === -1 && (
                            <div className="cp-camera-error" role="alert">
                                Your session expired or the account changed. Keep this tab open to preserve the photo and pin.
                                {" "}<a href="/" target="_blank" rel="noopener noreferrer">Sign in again in a new tab</a>
                                {" "}with the same account, then return here and press Submit.
                            </div>
                        )}
                        <button
                            type="submit"
                            className="cp-submit-btn"
                            disabled={submitting || showCamera || locationLoading}
                        >
                            {submitting ? (
                                <><span className="lg-spinner" /> {progress < 100 ? "Uploading " + progress + "%" : "Saving report..."}</>
                            ) : (
                                <><Icon name="bolt" size={16} /> {step ? copy[12] : copy[13]}</>
                            )}
                        </button>

                    </div>
                </form>}

            </main>
        </div>
    );
}

export default Complaint;
