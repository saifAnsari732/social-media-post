"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";

export default function StreamingAssistant() {
  const [config, setConfig] = useState(null);
  const [prompt, setPrompt] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef(null);
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/ai-stream", { signal: c.signal }).then(r => r.ok ? r.json() : Promise.reject())
      .then(setConfig).catch(() => { if (!c.signal.aborted) setError("AI configuration unavailable."); });
    return () => { c.abort(); controller.current?.abort(); };
  }, []);
  async function run(e) {
    e.preventDefault();
    if (busy || !prompt.trim() || !config) return;
    const c = new AbortController(); controller.current = c;
    setBusy(true); setText(""); setError("");
    try {
      const r = await fetch("/api/ai-stream", { method: "POST", headers: { "Content-Type": "application/json", "X-Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ prompt }), signal: c.signal });
      if (!r.ok || !r.body) throw new Error("AI request failed. Check provider settings.");
      const reader = r.body.getReader(), decoder = new TextDecoder();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        setText(t => t + decoder.decode(value, { stream: true }));
      }
    } catch (e) { if (e.name !== "AbortError") setError(e.message || "Stream interrupted."); }
    finally { setBusy(false); controller.current = null; }
  }
  return <section className="pf-panel space-y-3">
    <h2 className="pf-section-title">Streaming assistant</h2>
    <p className="text-sm text-slate-600">{config ? `${config.mode} · ${config.provider} · ${config.model}` : "Loading provider…"} ·
      {" "}<Link href="/settings" className="pf-text-link">AI settings</Link></p>
    <form onSubmit={run} className="space-y-2">
      <label className="block text-sm font-medium">Ask the assistant
        <textarea className="mt-1 block w-full rounded-lg border border-slate-300 p-3" value={prompt}
          maxLength={12000} required onChange={e => setPrompt(e.target.value)}/>
      </label>
      <button type="submit" className="pf-button pf-primary" disabled={busy || !config}>Generate</button>
      {busy && <button type="button" className="pf-button pf-secondary ml-2" onClick={() => controller.current?.abort()}>Stop</button>}
    </form>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {text && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm">{text}</p>}
  </section>;
}
