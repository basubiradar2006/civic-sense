// IndexedDB preserves File objects without converting evidence to base64.
export async function draft(userId, action, value) {
    if (!userId) throw new Error("Sign in to use saved drafts.");
    const db = await new Promise((resolve,reject) => {
        const request = indexedDB.open("civicpulse-drafts", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("reports");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    try {
        return await new Promise((resolve,reject) => {
            const transaction = db.transaction("reports", action === "get" ? "readonly" : "readwrite");
            const store = transaction.objectStore("reports");
            const request = action === "save" ? store.put(value,userId) :
                action === "delete" ? store.delete(userId) : store.get(userId);
            if (action === "submitted") {
                request.onsuccess = () => {
                    if (request.result?.draftId === value) store.delete(userId);
                };
            }
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error);
        });
    } finally { db.close(); }
}
