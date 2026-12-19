import { API_URL, getToken } from "./api";

export function uploadEvidence(file, onProgress = () => {}) {
    return new Promise((resolve, reject) => {
        if (file.size > 25 * 1024 * 1024) return reject(new Error("Choose a file under 25 MB."));
        const request = new XMLHttpRequest();
        request.open("POST", API_URL + "/api/evidence");
        request.setRequestHeader("Authorization", "Bearer " + getToken());
        request.responseType = "json";
        request.timeout = 120000;
        request.upload.onprogress = e => {
            if (e.lengthComputable) onProgress(Math.round(e.loaded * 100 / e.total));
        };
        request.onerror = request.ontimeout = () => reject(new Error("Upload interrupted. Please retry."));
        request.onload = () => {
            if (request.status === 200 && request.response?.reference) resolve(request.response.reference);
            else reject(new Error(request.response?.message || "Upload failed. Check your session and file format."));
        };
        const data = new FormData();
        data.append("file", file);
        request.send(data);
    });
}
