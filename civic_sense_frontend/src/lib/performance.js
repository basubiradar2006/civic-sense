export function performanceRows(reports, group) {
    const groups = new Map();
    for (const report of reports) {
        if (report.mergedIntoId != null) continue;
        const key = group(report);
        const row = groups.get(key) || { name: key, total: 0, resolved: 0, hours: [], ratings: [], overdue: 0 };
        row.total++;
        if (report.status === "RESOLVED") {
            row.resolved++;
            const elapsed = Date.parse(report.resolvedAt) - Date.parse(report.createdAt);
            if (elapsed >= 0) row.hours.push(elapsed / 3600000);
            if (report.rating > 0) row.ratings.push(report.rating);
        } else if (report.escalated || Date.parse(report.dueAt) < Date.now()) row.overdue++;
        groups.set(key, row);
    }
    const average = values => values.length ? (values.reduce((a,b) => a+b, 0) / values.length).toFixed(1) : "-";
    return [...groups.values()].map(row => ({
        name: row.name, total: row.total, resolved: row.resolved,
        percent: Math.round(100 * row.resolved / row.total), overdue: row.overdue,
        hours: average(row.hours), rating: average(row.ratings),
    })).sort((a,b) => b.percent - a.percent || b.resolved - a.resolved || a.name.localeCompare(b.name));
}

export function csv(rows) {
    return rows.map(row => row.map(value => {
        const s = String(value);
        return '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"','""') + '"';
    }).join(",")).join("\r\n");
}
