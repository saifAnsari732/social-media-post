// Include both providers before the first schedule is saved. A Google schedule
// belongs to a specific advertiser, never to the currently selected manager.
export function leadScheduleRows(jobs, customer) {
  return ["meta", "google"].map(provider => {
    const match = jobs.find(job => job.provider === provider &&
      (provider === "meta" || (customer && job.customer === customer)));
    return { provider, label: provider === "meta" ? "Meta" : "Google Ads",
      customer: provider === "google" ? customer : null,
      enabled: match?.enabled === true, lastRunAt: match?.lastRunAt, lastResult: match?.lastResult };
  });
}
