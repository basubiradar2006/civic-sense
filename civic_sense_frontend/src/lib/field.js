export function position() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error("Location is unavailable on this device."));
        navigator.geolocation.getCurrentPosition(({coords}) => {
            const {latitude, longitude, accuracy} = coords;
            resolve({latitude, longitude, accuracy});
        }, () => reject(new Error("Allow location access and retry outdoors.")),
        {enableHighAccuracy:true, timeout:15000, maximumAge:0});
    });
}

export function nearestFirst(jobs, origin) {
    const remaining = [...jobs];
    const ordered = [];
    let current = origin;
    while (remaining.length) {
        const radians = Math.PI / 180;
        const distance = p => Math.sin((p.latitude - current.latitude) * radians / 2) ** 2 +
            Math.cos(current.latitude * radians) * Math.cos(p.latitude * radians) *
            Math.sin((p.longitude - current.longitude) * radians / 2) ** 2;
        remaining.sort((a,b) => distance(a) - distance(b));
        current = remaining.shift();
        ordered.push(current);
    }
    return ordered;
}
