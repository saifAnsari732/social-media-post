"use client";
import { useEffect, useState } from "react";
import { useDialogFocus } from "@/components/ui/useDialogFocus";

export default function DeleteClientDialog({ user, onClose, onDeleted }) {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useDialogFocus(true, () => { if (!busy) onClose(); });
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/super-admin/users?userId=${encodeURIComponent(user.userId)}&deletionPreview=true`, { signal: controller.signal, cache: "no-store" })
      .then(async r => { const d = await r.json(); if (!r.ok) throw Error(d.error || "Could not check deletion impact."); setPreview(d); })
      .catch(e => { if (e.name !== "AbortError") setError(e.message); });
    return () => controller.abort();
  }, [user.userId]);
  async function submit(e) {
    e.preventDefault();
    if (busy || !preview || phrase !== `DELETE ${user.userId}`) return;
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/super-admin/users", { method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: user.userId, confirmationPhrase: phrase }) });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Deletion failed.");
      onDeleted();
    } catch (e) { setError(e.message); setBusy(false); }
  }
  return <div className="admin-dialog-backdrop"><form ref={ref} onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="delete-client-title" tabIndex={-1} className="admin-delete-dialog">
    <h2 id="delete-client-title">Delete client account</h2>
    <p className="admin-dialog-client">{user.name || user.email}<br />{user.email}</p>
    {error && <p role="alert" className="admin-delete-error">{error}</p>}
    {!preview && !error && <p role="status">Checking workspace ownership…</p>}
    {preview && <>
      <p>This permanently removes the client’s Postflyr account, sessions and exclusively owned workspace data{preview.firebaseLinked ? ", including their linked Firebase sign-in identity" : ""}.</p>
      <ul>{preview.organizations.map(o => <li key={o.organizationId}>{o.name}</li>)}</ul>
      <p>Published social posts, provider accounts, stored media files and payment subscriptions are managed separately. Billing records and deletion audit history are retained.</p>
      <label htmlFor="delete-client-phrase">Type <strong>DELETE {user.userId}</strong> to confirm</label>
      <input id="delete-client-phrase" value={phrase} onChange={e => setPhrase(e.target.value)} autoComplete="off" disabled={busy} />
    </>}
    <div className="admin-dialog-actions"><button type="button" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="submit" className="admin-danger-button" disabled={busy || !preview || phrase !== `DELETE ${user.userId}`}>{busy ? "Deleting…" : "Permanently delete client"}</button></div>
  </form></div>;
}
