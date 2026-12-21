// Four coplanar corners in image pixels, ordered around a known rectangle.
// Solve the 8 projective coefficients with pivoting in local image coordinates.
function roadPlane(corners, width, height) {
    if (corners.length !== 4 || ![width,height].every(x => Number.isFinite(x) && x > 0 && x <= 10000)) return null;
    const turns = corners.map(([x,y],i) => {
        const [a,b] = corners[(i+1)%4], [c,d] = corners[(i+2)%4];
        return (a-x)*(d-b) - (b-y)*(c-a);
    });
    if (!turns.every(t => t > 64) && !turns.every(t => t < -64)) return null;
    const [ox,oy] = corners[0];
    const target = [[0,0],[width,0],[width,height],[0,height]];
    const matrix = corners.flatMap(([px,py],i) => {
        const x = px-ox, y = py-oy, [u,v] = target[i];
        return [[x,y,1,0,0,0,-x*u,-y*u,u], [0,0,0,x,y,1,-x*v,-y*v,v]];
    });
    for (let i=0;i<8;i++) {
        let pivot = i;
        for (let j=i+1;j<8;j++) if (Math.abs(matrix[j][i]) > Math.abs(matrix[pivot][i])) pivot = j;
        [matrix[i],matrix[pivot]] = [matrix[pivot],matrix[i]];
        const scale = matrix[i][i];
        if (Math.abs(scale) < 1e-9) return null;
        matrix[i] = matrix[i].map(v => v/scale);
        for (let j=0;j<8;j++) if (j !== i) {
            const k = matrix[j][i];
            matrix[j] = matrix[j].map((v,m) => v-k*matrix[i][m]);
        }
    }
    const [a,b,c,d,e,f,g,h] = matrix.map(row => row[8]);
    return ([px,py]) => {
        const x = px-ox, y = py-oy, denominator = g*x + h*y + 1;
        if (denominator < 0.1 || denominator > 10) return null;
        return [(a*x+b*y+c)/denominator, (d*x+e*y+f)/denominator];
    };
}

export function dimensions(polygon, corners, referenceWidth, referenceHeight) {
    const transform = roadPlane(corners, referenceWidth, referenceHeight);
    if (!transform || !polygon || polygon.length < 3) return null;
    const points = polygon.map(transform);
    if (points.some(p => !p || !p.every(Number.isFinite))) return null;
    let area = 0, best = Infinity, width, length;
    // Approximate oriented bounding rectangle along contour edge directions.
    points.forEach(([x,y],i) => {
        const [a,b] = points[(i+1)%points.length];
        area += x*b - y*a;
        const angle = Math.atan2(b-y,a-x);
        const cos = Math.cos(angle), sin = Math.sin(angle);
        const along = points.map(([u,v]) => u*cos+v*sin);
        const across = points.map(([u,v]) => v*cos-u*sin);
        const w = Math.max(...along)-Math.min(...along), l = Math.max(...across)-Math.min(...across);
        if (w*l < best) {
            best = w*l;
            width = Math.min(w,l);
            length = Math.max(w,l);
        }
    });
    if (!(length <= 10000 && width >= 0.1 && Math.abs(area) > 0)) return null;
    return { width: +width.toFixed(1), length: +length.toFixed(1), area: +(Math.abs(area)/2).toFixed(1) };
}

export function imageMeasurements(polygon, width, height) {
    if (!polygon || polygon.length < 3 || !(width > 0 && height > 0)) return null;
    let left = width, right = 0, top = height, bottom = 0, twiceArea = 0;
    polygon.forEach(([x,y],i) => {
        const [a,b] = polygon[(i+1)%polygon.length];
        twiceArea += x*b - y*a;
        left = Math.min(left,x);
        right = Math.max(right,x);
        top = Math.min(top,y);
        bottom = Math.max(bottom,y);
    });
    const areaPx = Math.round(Math.abs(twiceArea)/2);
    if (!areaPx) return null;
    return {polygon, areaPx, fraction: areaPx/(width*height),
        span: Math.round(right-left)+" × "+Math.round(bottom-top)+" px",
        clipped: left <= 2 || top <= 2 || right >= width-2 || bottom >= height-2};
}

export function repairFinding(original, proof) {
    if (proof?.detections?.length) return "Possible remaining damage. Review the marked repair photo before sign-off.";
    if (!proof?.detections) return "Repair analysis pending.";
    if (!original?.detections?.length) return "No reliable before-and-after detection. Inspect the photos manually.";
    return "No pothole detected in this repair photo. Check the location, coverage and surface before sign-off.";
}
