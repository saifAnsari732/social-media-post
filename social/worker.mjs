import { scheduleSocial, runSocialJob } from "../lib/social/jobs.mjs";
import { scheduleGmbSync, runGmbSyncJob } from "../lib/gmbSync.mjs";
import clientPromise from "../lib/mongodb.js";
import { runMetaLeadJob } from "../lib/metaLeadQueue.mjs";
import { runSyncQueues } from "../lib/runSyncQueues.mjs";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
while (true) {
  try {
    const result = await runSyncQueues({
      leads: { run: async () => runMetaLeadJob((await clientPromise).db("postfly")) },
      social: { schedule: scheduleSocial, run: runSocialJob },
      gmb: { schedule: scheduleGmbSync, run: runGmbSyncJob }
    }, Date.now() + 15000);
    if (result.failed.length) {
      console.error("Sync failures", result.failed.join(", "));
      await sleep(5000);
    } else if (!result.social && !result.gmb && !result.leads) await sleep(1500);
  } catch { console.error("Social worker unavailable"); await sleep(5000); }
}
