import { useEffect, useState } from "react";
import { API_URL, api } from "../lib/api";

export default function Evidence({ src, video = false, ...props }) {
    const [link, setLink] = useState(null);
    const [retry, setRetry] = useState(0);
    const privateFile = src?.startsWith("evidence:");
    useEffect(() => {
        if (!privateFile) return;
        let active = true;
        api("/api/evidence/" + src.slice(9) + "/link")
            .then(({ path }) => { if (active) setLink({ src, url: API_URL + path }); })
            .catch(() => { if (active) setLink({ src, error: true }); });
        return () => { active = false; };
    }, [privateFile, src, retry]);
    function recover(event) {
        if (privateFile && !retry) setRetry(1);
        else props.onError?.(event);
    }
    if (privateFile && link?.src !== src) return <span role="status">Loading evidence...</span>;
    if (privateFile && link.error) return <span role="status">Evidence unavailable</span>;
    const url = privateFile ? link.url : src;
    return video ? <video {...props} onError={recover} src={url} /> : <img {...props} onError={recover} src={url} alt={props.alt || "Evidence"} />;
}
