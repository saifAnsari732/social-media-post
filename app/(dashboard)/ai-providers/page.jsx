"use client";

import Link from "next/link";
import { KeyRound, Sparkles, ShieldCheck, ArrowLeft } from "lucide-react";
import AIProviders from "@/components/settings/AIProviders";

export default function AIProvidersPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
              <KeyRound className="h-3.5 w-3.5" />
              Bring Your Own AI (BYOK)
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              AI API Keys &amp; Provider Setup
            </h1>
            <p className="max-w-2xl text-sm text-slate-600">
              Connect your own OpenAI, Gemini, Anthropic Claude, Groq, OpenRouter, or Mistral API key.
              Keys are encrypted server-side per workspace and never exposed to the browser.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/ai-assistant"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              <Sparkles className="h-4 w-4" />
              Open AI Assistant
            </Link>
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Settings
            </Link>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Workspace-isolated &amp; encrypted at rest
          </span>
          <span className="text-slate-300">•</span>
          <span>No Postflyr credits deducted when using your own key</span>
          <span className="text-slate-300">•</span>
          <span>Works across Captions, Hashtags, Creative Studio, Research &amp; AI Assistant</span>
        </div>
      </div>

      <AIProviders />
    </div>
  );
}
