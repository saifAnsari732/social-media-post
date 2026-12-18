import { scheduleSocial, runSocialJob } from "../lib/social/jobs.mjs";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
while (true) {
  try {
    await scheduleSocial();
    if (!await runSocialJob()) await sleep(1500);
  } catch { console.error("Social worker unavailable"); await sleep(5000); }
}
