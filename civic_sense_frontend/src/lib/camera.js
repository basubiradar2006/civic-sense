export function cameraError(error) {
    switch (error?.name) {
        case "NotAllowedError":
        case "SecurityError": return "Camera permission is blocked. Allow the camera for this site in your browser and device settings, then retry.";
        case "NotFoundError":
        case "OverconstrainedError": return "No matching camera was found. Connect a camera or select another one.";
        case "NotReadableError":
        case "AbortError": return "The camera is busy or disconnected. Close other camera apps, then retry.";
        case "TimeoutError": return "The camera opened but no video arrived. Check the webcam shutter or try another camera.";
        default: return "Could not start the preview. Reconnect the camera or try another browser.";
    }
}

export function releaseStream(stream) {
    stream?.getTracks().forEach(track => track.stop());
}

export async function requestCamera(devices, videoMode, deviceId, signal) {
    const video = {
        ...(deviceId ? {deviceId:{exact:deviceId}} : {facingMode:{ideal:"environment"}}),
        width:{ideal:1280}, height:{ideal:720},
    };
    let stream;
    try {
        stream = await devices.getUserMedia({video, audio:videoMode});
    } catch (error) {
        if (signal.aborted || !videoMode || !["NotAllowedError","NotFoundError","NotReadableError"].includes(error.name))
            throw error;
        stream = await devices.getUserMedia({video, audio:false});
    }
    if (signal.aborted) {
        releaseStream(stream);
        return null;
    }
    return stream;
}

// Wait for the attached stream to produce a usable frame before enabling capture.
export function startPreview(video, stream, signal) {
    return new Promise((resolve, reject) => {
        const finish = error => {
            clearTimeout(timeout);
            for (const name of ["playing","loadeddata","canplay","resize"]) video.removeEventListener(name, ready);
            video.removeEventListener("error", failed);
            signal.removeEventListener("abort", cancel);
            if (error) reject(error);
            else resolve();
        };
        const cancel = () => finish(new DOMException("Cancelled","AbortError"));
        const failed = () => finish(new Error("Preview failed"));
        const ready = () => {
            if (video.srcObject === stream && !video.paused && video.readyState >= 2 && video.videoWidth && video.videoHeight)
                finish();
        };
        const timeout = setTimeout(() => finish(new DOMException("No frames","TimeoutError")), 12000);
        if (signal.aborted) return cancel();
        signal.addEventListener("abort",cancel);
        for (const name of ["playing","loadeddata","canplay","resize"]) video.addEventListener(name,ready);
        video.addEventListener("error",failed);
        try {
            video.muted = true;
            video.playsInline = true;
            video.srcObject = stream;
            Promise.resolve(video.play()).then(ready,finish);
        } catch (error) { finish(error); }
    });
}

export const isVirtualCamera = label => /virtual|connected camera|phone link|link to windows|droidcam|iriun|obs camera/i.test(label || "");

export async function videoInputs(devices) {
    try {
        return (await devices.enumerateDevices()).filter(d => d.kind === "videoinput" && d.deviceId);
    } catch {
        return [];
    }
}

// Before permission, the browser may hide both labels and IDs. Recheck after grant.
export function preferredCamera(inputs) {
    if (!inputs.some(d => isVirtualCamera(d.label))) return "";
    const physical = inputs.filter(d => d.label && !isVirtualCamera(d.label));
    const preferred = physical.find(d => /integrated|built.in|uvc webcam|facetime|internal camera/i.test(d.label));
    return preferred?.deviceId || physical[0]?.deviceId || "";
}

// Windows Connected Camera can send a full-rate video of a white phone icon
// on a black background even while the phone itself is disconnected.
export function isPhonePlaceholder(data, width, height) {
    let dark = 0, total = 0, bright = 0, outside = 0;
    for (let y=1; y<height-1; y++) {
        for (let x=1; x<width-1; x++) {
            const offset = (y*width+x)*4;
            const max = Math.max(data[offset], data[offset+1], data[offset+2]);
            if (Math.abs(x/width-0.5) < 0.16 && Math.abs(y/height-0.5) < 0.2) {
                if (Math.min(data[offset],data[offset+1],data[offset+2]) > 150) bright++;
            } else {
                total++;
                if (max < 14) dark++;
                if (max > 90) outside++;
            }
        }
    }
    return dark > total*0.995 && outside <= 1 && bright >= width*height*0.001;
}

export function placeholderFrame(source) {
    const sample = document.createElement("canvas");
    sample.width = 128;
    sample.height = 72;
    const context = sample.getContext("2d");
    context.drawImage(source,0,0,128,72);
    return isPhonePlaceholder(context.getImageData(0,0,128,72).data,128,72);
}
