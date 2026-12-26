"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Eye, FileCode, Plus, Search, Sparkles, X } from "lucide-react";
import toast from "react-hot-toast";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import { getCsrfToken } from "@/lib/user";

const DEFAULT_TEMPLATES = [
  {
    id: "tpl-festival-1",
    name: "Festival Discount Special Offer",
    category: "Festival",
    platform: "Instagram",
    previewText:
      "Festive Special Offer! Get up to 50% OFF on all premium plans and products this season. Limited-time offer for our community!",
    image:
      "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=600&auto=format&fit=crop&q=80"
  },
  {
    id: "tpl-announcement-1",
    name: "New Feature SaaS Announcement",
    category: "Announcement",
    platform: "LinkedIn",
    previewText:
      "Big News! We are launching AI-assisted scheduling and automated DM workflows to help modern marketing teams scale faster.",
    image:
      "https://images.unsplash.com/photo-1551836022-d5d88e9218df?w=600&auto=format&fit=crop&q=80"
  },
  {
    id: "tpl-product-1",
    name: "Product Showcase Reel Caption",
    category: "Product",
    platform: "Facebook",
    previewText:
      "Meet the future of social publishing. Schedule Reels, monitor inbox replies, and grow across 7+ channels from one workspace.",
    image:
      "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=600&auto=format&fit=crop&q=80"
  },
  {
    id: "tpl-promo-1",
    name: "Flash Sale Countdown Post",
    category: "Promotion",
    platform: "Instagram",
    previewText:
      "24 Hours Left! Lock in your annual upgrade and save 10% across Starter, Growth, and Pro Unlimited workspaces.",
    image:
      "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=600&auto=format&fit=crop&q=80"
  },
  {
    id: "tpl-business-1",
    name: "B2B Case Study Highlights",
    category: "Business",
    platform: "LinkedIn",
    previewText:
      "How our team improved its scheduling workflow. Share the challenge, the changes made, and the results you can substantiate.",
    image:
      "https://images.unsplash.com/photo-1552664730-d307ca884978?w=600&auto=format&fit=crop&q=80"
  },
  {
    id: "tpl-marketing-1",
    name: "Educational Growth Carousel",
    category: "Marketing",
    platform: "Instagram",
    previewText:
      "5 repeatable strategies to turn high-intent post comments into qualified CRM leads automatically.",
    image:
      "https://images.unsplash.com/photo-1533750349088-cd871a92f312?w=600&auto=format&fit=crop&q=80"
  }
];

const CATEGORIES = ["All", "Promotion", "Business", "Marketing", "Announcement", "Festival", "Product", "Quotes"];

export default function TemplatesPage() {
  const [activeCategory, setActiveCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [customTemplates, setCustomTemplates] = useState([]);
  const [previewItem, setPreviewItem] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [nextOffset, setNextOffset] = useState(null);
  const [legacy, setLegacy] = useState([]);
  const previewRef = useDialogFocus(Boolean(previewItem), () => setPreviewItem(null));
  const createRef = useDialogFocus(createOpen, () => { if (!saving) setCreateOpen(false); });
  const [newTpl, setNewTpl] = useState({
    name: "",
    category: "Marketing",
    platform: "Instagram",
    previewText: ""
  });

  async function loadTemplates(offset = 0) {
    try {
      const res = await fetch("/api/templates?offset=" + offset, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.items)) throw new Error(data.error || "Could not load templates.");
      setCustomTemplates(current => offset ? [...current, ...data.items] : data.items);
      setNextOffset(data.nextOffset); setLoadError("");
    } catch (error) { setLoadError(error.message); }
  }
  useEffect(() => {
    loadTemplates();
    try {
      const saved = JSON.parse(localStorage.getItem("postflyr_custom_templates") || "[]");
      if (Array.isArray(saved)) setLegacy(saved.filter(t => t && typeof t.id === "string"));
    } catch {}
  }, []);

  const allTemplates = [...customTemplates, ...DEFAULT_TEMPLATES];
  const filtered = allTemplates.filter((t) => {
    const matchesCat = activeCategory === "All" || t.category === activeCategory;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      t.name.toLowerCase().includes(q) ||
      t.previewText.toLowerCase().includes(q) ||
      t.platform.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  const handleUseTemplate = (t) => {
    try {
      sessionStorage.setItem("postflyr_template_handoff", JSON.stringify({ title: t.name, description: t.previewText }));
      localStorage.removeItem("edit_post");
    } catch { toast.error("Browser storage is unavailable."); return; }
    toast.success(`Template "${t.name}" loaded into Composer!`);
    window.location.href = "/publisher";
  };

  async function saveTemplate(item) {
    const res = await fetch("/api/templates", { method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": getCsrfToken() }, body: JSON.stringify(item) });
    const data = await res.json();
    if (!res.ok || !data.item) throw new Error(data.error || "Could not save template.");
    return data.item;
  }

  const handleCreateTemplate = async (e) => {
    e.preventDefault();
    if (saving || !newTpl.name.trim() || !newTpl.previewText.trim()) return;
    setSaving(true);
    try {
      await saveTemplate(newTpl);
      await loadTemplates();
      setNewTpl({ name: "", category: "Marketing", platform: "Instagram", previewText: "" });
      setCreateOpen(false); toast.success("Workspace template saved.");
    } catch (error) { toast.error(error.message); }
    finally { setSaving(false); }
  };

  async function importLegacy() {
    if (saving || !window.confirm("Import the templates stored in this browser into the current workspace?")) return;
    setSaving(true);
    try {
      for (const t of legacy) await saveTemplate(t);
      localStorage.removeItem("postflyr_custom_templates");
      setLegacy([]); await loadTemplates(); toast.success("Templates imported.");
    } catch (error) { toast.error(error.message); }
    finally { setSaving(false); }
  }

  async function deleteTemplate(id) {
    if (!window.confirm("Delete this workspace template?")) return;
    try {
      const res = await fetch("/api/templates?id=" + encodeURIComponent(id), { method: "DELETE",
        headers: { "X-CSRF-Token": getCsrfToken() } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete template.");
      setCustomTemplates(current => current.filter(t => t.id !== id));
      toast.success("Template deleted.");
    } catch (error) { toast.error(error.message); }
  }

  return (
    <div className="space-y-5 max-w-6xl mx-auto font-sans pb-8">
      {/* Compact Clean SaaS Header */}
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-4 sm:py-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <FileCode className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Template Library
            </h1>
            <p className="text-[13px] text-slate-500 mt-0.5">
              Launch campaigns faster with curated and custom high-converting post templates.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2 text-[13px] font-semibold text-white shadow-2xs transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          Save New Template
        </button>
      </section>
      {loadError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
        {loadError} <button type="button" onClick={() => loadTemplates()} className="font-semibold underline">Retry</button>
      </div>}
      {legacy.length > 0 && <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
        Templates from this browser are available to import into the current workspace.
        <button type="button" disabled={saving} onClick={importLegacy} className="ml-2 font-semibold underline">Import templates</button>
      </div>}

      {/* Search & Category Pills */}
      <div className="rounded-2xl border border-[#E9EAF3] bg-white p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeCategory === cat
                  ? "bg-[#1D4ED8] text-white shadow-xs"
                  : "bg-[#F7F8FC] border border-[#E9EAF3] text-[#667085] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-64 shrink-0">
          <Search className="w-4 h-4 text-[#98A2B3] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search templates" placeholder="Search templates..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] text-xs text-[#17172E] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* Template Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DCE4F0] bg-white p-10 text-center space-y-2">
          <Sparkles className="w-8 h-8 text-[#1D4ED8] mx-auto" />
          <h3 className="text-sm font-semibold text-[#17172E]">No templates match your filter</h3>
          <p className="text-xs text-[#667085]">Try another category or save your own custom template above.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((t) => (
            <div
              key={t.id}
              className="bg-white rounded-2xl border border-[#E9EAF3] overflow-hidden shadow-2xs hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div className="h-44 bg-[#F7F8FC] relative overflow-hidden">
                {t.image ? <img src={t.image} alt="" className="w-full h-full object-cover" /> :
                  <div className="flex h-full items-center justify-center text-blue-700"><FileCode size={36}/></div>}
                <span className="absolute top-3 left-3 text-[10px] font-bold uppercase tracking-wider bg-[#1D4ED8] text-white px-2.5 py-1 rounded-full shadow-xs">
                  {t.category}
                </span>
                <span className="absolute top-3 right-3 text-[10px] font-semibold bg-white/90 text-[#17172E] px-2.5 py-1 rounded-full shadow-2xs">
                  {t.platform}
                </span>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#17172E] mb-1.5">{t.name}</h3>
                  <p className="text-xs text-[#667085] line-clamp-2 leading-relaxed">{t.previewText}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewItem(t)}
                    className="px-3 py-2.5 rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] hover:bg-[#EFF6FF] text-[#17172E] hover:text-[#1D4ED8] text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUseTemplate(t)}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-xs shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    Use Template <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  {!t.image && <button type="button" onClick={() => deleteTemplate(t.id)}
                    className="rounded-xl px-3 py-2 text-xs font-semibold text-rose-700">Delete</button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#17172E]/60 backdrop-blur-xs"
          onClick={() => setPreviewItem(null)}
        >
          <div
            ref={previewRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Template preview"
            className="w-full max-w-lg rounded-2xl border border-[#E9EAF3] bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase text-[#1D4ED8]">
                  {previewItem.category} · {previewItem.platform}
                </span>
                <h3 className="text-lg font-bold text-[#17172E]">{previewItem.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg border border-[#E9EAF3] text-[#667085] hover:text-[#17172E] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewItem.image && <img src={previewItem.image} alt="" className="w-full h-52 object-cover rounded-xl" />}
            <p className="rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] p-4 text-xs text-[#17172E] leading-relaxed">
              {previewItem.previewText}
            </p>
            <button
              type="button"
              onClick={() => handleUseTemplate(previewItem)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              Load Into Post Composer <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Create Template Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#17172E]/60 backdrop-blur-xs"
          onClick={() => setCreateOpen(false)}
        >
          <form
            ref={createRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Save custom template"
            onSubmit={handleCreateTemplate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[#E9EAF3] bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#17172E]">Save Custom Template</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg border border-[#E9EAF3] text-[#667085] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#667085] mb-1">Template Name</label>
              <input
                type="text"
                required
                value={newTpl.name}
                onChange={(e) => setNewTpl((p) => ({ ...p, name: e.target.value }))}
                placeholder="Product Launch Teaser"
                className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-2 text-xs text-[#17172E]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#667085] mb-1">Category</label>
                <select
                  value={newTpl.category}
                  onChange={(e) => setNewTpl((p) => ({ ...p, category: e.target.value }))}
                  className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-2 text-xs text-[#17172E]"
                >
                  {CATEGORIES.filter((c) => c !== "All").map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#667085] mb-1">Platform</label>
                <select
                  value={newTpl.platform}
                  onChange={(e) => setNewTpl((p) => ({ ...p, platform: e.target.value }))}
                  className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-2 text-xs text-[#17172E]"
                >
                  {["Instagram", "Facebook", "LinkedIn", "YouTube", "X", "Threads"].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#667085] mb-1">Caption Content</label>
              <textarea
                rows={4}
                required
                value={newTpl.previewText}
                onChange={(e) => setNewTpl((p) => ({ ...p, previewText: e.target.value }))}
                placeholder="Write reusable caption copy..."
                className="w-full rounded-xl border border-[#DCE4F0] bg-[#F7F8FC] px-3 py-2 text-xs text-[#17172E]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-xs cursor-pointer"
            >
              {saving ? "Saving…" : "Save Template"}
            </button>
          </form>
        </div>
      )}
      {nextOffset !== null && <button type="button" onClick={() => loadTemplates(nextOffset)}
        className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold">Load more templates</button>}
    </div>
  );
}
