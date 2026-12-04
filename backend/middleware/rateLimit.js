// Tiny in-memory fixed-window rate limiter (per IP) for public endpoints such
// as the attendance kiosk. Good enough for a single backend process.
export default function rateLimit({ windowMs = 60_000, max = 30, message = "Too many requests. Please wait a moment." } = {}) {
  const hits = new Map();

  return (req, res, next) => {
    const key = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
    const now = Date.now();
    const entry = hits.get(key);

    if (!entry || now - entry.start >= windowMs) {
      hits.set(key, { start: now, count: 1 });
    } else {
      entry.count += 1;
      if (entry.count > max) {
        res.set("Retry-After", String(Math.ceil((entry.start + windowMs - now) / 1000)));
        return res.status(429).json({ message });
      }
    }

    if (hits.size > 5000) {
      for (const [ip, value] of hits) {
        if (now - value.start >= windowMs) hits.delete(ip);
      }
    }

    return next();
  };
}
