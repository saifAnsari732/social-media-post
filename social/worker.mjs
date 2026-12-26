import { scheduleSocial, runSocialJob } from "../lib/social/jobs.mjs";
import { scheduleGmbSync, runGmbSyncJob } from "../lib/gmbSync.mjs";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
while (true) {
  try {
    await scheduleSocial();
    await scheduleGmbSync().catch(()=>{});
    const ranSocial = await runSocialJob();
    const ranGmb = await runGmbSyncJob().catch(()=>false);
    if (!ranSocial && !ranGmb) await sleep(1500);
  } catch { console.error("Social worker unavailable"); await sleep(5000); }
}
