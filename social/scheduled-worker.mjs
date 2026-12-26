const origin = new URL(process.env.SCHEDULE_DISPATCH_ORIGIN || "http://localhost:3000");
const secret = process.env.SCHEDULE_DISPATCH_SECRET || "";
const local = ["localhost","127.0.0.1","[::1]"].includes(origin.hostname);
if (Buffer.byteLength(secret) < 32 || (!local && origin.protocol !== "https:") || origin.username || origin.password) {
  throw new Error("Configure a dispatch secret of at least 32 bytes and an HTTPS app origin.");
}

let stopped = false;
process.on("SIGINT",() => { stopped = true; });
process.on("SIGTERM",() => { stopped = true; });

async function poll(path,jobKind) {
  const url = new URL(path,origin);
  while (!stopped) {
    let delay = 15000;
    try {
      const response = await fetch(url,{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(120000),
        headers:{ authorization:`Bearer ${secret}`,"x-postflyr-job":jobKind }
      });
      if (!response.ok) {
        console.error(`Job worker ${jobKind} returned HTTP ${response.status}.`);
      } else {
        const data = await response.json();
        if (data.claimed) {
          console.log(`Job worker ${jobKind} reported ${data.status}.`);
          delay = 1500;
        }
      }
    } catch {
      console.error(`Job worker ${jobKind} request interrupted. Polling will resume after the interval.`);
    }
    if (!stopped) await new Promise(resolve=>setTimeout(resolve,delay));
  }
}

if (process.argv.includes("--check")) {
  const response = await fetch(new URL("/api/health/dispatch", origin), {
    headers: { authorization: `Bearer ${secret}` }, redirect: "error", signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`Dispatch health check returned HTTP ${response.status}.`);
  const data = await response.json();
  if (data.storage !== "available" || data.dispatchAuthentication !== "verified") {
    throw new Error("Dispatch health response was incomplete.");
  }
  console.log(JSON.stringify({ dispatchAuthentication: data.dispatchAuthentication, storage: data.storage, due: data.due }));
} else {
  await Promise.all([
    poll("/api/post","schedule"),
    ...(process.env.CONTENT_SAFETY_BACKGROUND === "true" ? [poll("/api/copyright-scan","content-safety")] : [])
  ]);
}
