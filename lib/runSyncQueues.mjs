export async function runSyncQueues(queues, deadline) {
  const counts = {};
  const failed = new Set();
  const active = new Set(Object.keys(queues));
  for (const [name, queue] of Object.entries(queues)) {
    counts[name] = 0;
    try { await queue.schedule?.(); }
    catch { failed.add(name + ".schedule"); }
  }
  while (active.size && Date.now() < deadline) {
    for (const name of active) {
      if (Date.now() >= deadline) break;
      try {
        if (await queues[name].run()) counts[name]++;
        else active.delete(name);
      } catch {
        failed.add(name);
        active.delete(name);
      }
    }
  }
  return { ...counts, failed: [...failed], deadlineReached: active.size > 0 };
}
