const count = value => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

// Rank observed UTC windows using interactions per post. Require observations on
// three separate dates so a single busy day cannot produce a recommendation.
export function postingRecommendations(rows, { now = Date.now() } = {}) {
  const buckets = new Map();
  for (const row of rows) {
    if (!["facebook", "instagram"].includes(row.platform) || !row.published_at) continue;
    const time = Date.parse(row.published_at);
    if (!Number.isFinite(time) || time > now) continue;
    const d = new Date(time), data = row.data || {};
    const likes = count(row.platform === "instagram" ? data.like_count : data.likes?.summary?.total_count);
    const comments = count(row.platform === "instagram" ? data.comments_count : data.comments?.summary?.total_count);
    if (likes === null || comments === null) continue;
    const day = (d.getUTCDay() + 6) % 7, hour = Math.floor(d.getUTCHours() / 4) * 4;
    const key = day + ":" + hour;
    if (!buckets.has(key)) buckets.set(key, { day, hour, posts: 0, interactions: 0, dates: new Set() });
    const bucket = buckets.get(key);
    bucket.posts++; bucket.interactions += likes + comments; bucket.dates.add(d.toISOString().slice(0, 10));
  }
  return [...buckets.values()].filter(b => b.dates.size >= 3).map(b => {
    const next = new Date(now);
    next.setUTCHours(b.hour, 0, 0, 0);
    const currentDay = (next.getUTCDay() + 6) % 7;
    next.setUTCDate(next.getUTCDate() + (b.day - currentDay + 7) % 7);
    if (+next <= now) next.setUTCDate(next.getUTCDate() + 7);
    return { weekday: b.day, hourUtc: b.hour, posts: b.posts, distinctDays: b.dates.size,
      averageInteractions: Math.round(b.interactions / b.posts * 10) / 10, nextStart: next.toISOString() };
  }).sort((a, b) => b.averageInteractions - a.averageInteractions || b.distinctDays - a.distinctDays ||
    a.weekday - b.weekday || a.hourUtc - b.hourUtc).slice(0, 3);
}
