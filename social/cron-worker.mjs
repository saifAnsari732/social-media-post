// Run as a supervised process alongside the app to supplement daily hosting crons.
const origin = new URL(process.env.CRON_WORKER_ORIGIN || "http://localhost:3000");
const secret = process.env.CRON_SECRET || "";
const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
if (Buffer.byteLength(secret) < 32 || origin.username || origin.password ||
    (!local && origin.protocol !== "https:") || (local && !["http:", "https:"].includes(origin.protocol))) {
  throw new Error("Configure CRON_SECRET (at least 32 bytes) and a trusted HTTPS CRON_WORKER_ORIGIN.");
}

const jobs = [
  ["/api/cron/social", 300000],
  ["/api/cron/ad-leads", 300000],
  ["/api/cron/lead-automation", 300000],
  ["/api/cron/marketing", 3600000]
];
const controller = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => controller.abort());

async function runJob(path, interval) {
  while (!controller.signal.aborted) {
    const started = Date.now();
    try {
      const response = await fetch(new URL(path, origin.origin), {
        headers: { Authorization: "Bearer " + secret },
        redirect: "error",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(300000)])
      });
      if (!response.ok) console.error(path, "HTTP", response.status);
    } catch {
      if (!controller.signal.aborted) console.error(path, "request failed");
    }
    const remaining = Math.max(1000, interval - (Date.now() - started));
    await new Promise(resolve => {
      const timer = setTimeout(done, remaining);
      function done() {
        clearTimeout(timer);
        controller.signal.removeEventListener("abort", done);
        resolve();
      }
      controller.signal.addEventListener("abort", done, { once: true });
      if (controller.signal.aborted) done();
    });
  }
}

await Promise.all(jobs.map(([path, interval]) => runJob(path, interval)));
