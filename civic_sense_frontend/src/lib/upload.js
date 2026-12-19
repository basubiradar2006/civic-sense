import { API_URL, AuthError, getToken } from "./api";

export function uploadEvidence(file, onProgress = () => {}) {
    return new Promise((resolve, reject) => {
        const token = getToken();
        if (!token) return reject(new AuthError("Sign in again to upload evidence."));
        if (!file?.size) return reject(new Error("The photo or video is empty. Please choose it again."));
        if (file.size > 25 * 1024 * 1024) return reject(new Error("Choose a file under 25 MB."));
        const request = new XMLHttpRequest();
        request.open("POST", API_URL + "/api/evidence");
        request.setRequestHeader("Authorization", "Bearer " + token);
        request.responseType = "json";
        request.timeout = 120000;
        request.upload.onprogress = e => {
            if (e.lengthComputable) onProgress(Math.round(e.loaded * 100 / e.total));
        };
        request.onerror = request.ontimeout = () => reject(new Error("Upload interrupted. Please retry."));
        request.onload = () => {
            if (request.status === 401) return reject(new AuthError("Your session expired. Sign in again to upload evidence."));
            if (request.status === 403) return reject(new Error("This account does not have permission to upload evidence."));
            if (request.status === 413) return reject(new Error("The server rejected the file size. Choose a smaller photo or video."));
            if (request.status >= 200 && request.status < 300 && request.response?.reference)
                return resolve(request.response.reference);
            reject(new Error(request.response?.message || "Evidence upload failed (HTTP " + request.status + "). Please retry."));
        };
        const data = new FormData();
        data.append("file", file);
        request.send(data);
    });
}
