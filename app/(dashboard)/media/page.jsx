"use client";

import { useEffect, useState } from "react";
import { Folder, Upload, Image as ImageIcon, Video, FileText, Trash2, Download, Eye, Plus, LayoutGrid, List, Play, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import MediaPreviewModal from "@/components/modals/MediaPreviewModal";
import { MediaGridSkeleton } from "@/components/ui/Skeletons";

export default function MediaPage() {
  const [activeTab, setActiveTab] = useState("All");
  const [viewMode, setViewMode] = useState("Grid");
  const [mediaItems, setMediaItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [nextOffset, setNextOffset] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [previewMedia, setPreviewMedia] = useState(null);

  useEffect(() => {
    fetchMedia(false);
  }, []);

  async function fetchMedia(forceFresh = true) {
    try {
      setLoading(true);
      setLoadError("");
      const [res, library] = await Promise.all([fetch("/api/post", { cache: "no-store" }), fetch("/api/media", { cache: "no-store" })]);
      if (!res.ok || !library.ok) throw new Error("Could not load media library.");
      const data = await res.json();
      const libraryData = await library.json();
      setNextOffset(libraryData.nextOffset ?? null);
      const assets = libraryData.items || [];
      const hidden = new Set(libraryData.hiddenUrls || []);
      const posts = data.posts || [];

      // Extract unique media assets from posts
      const itemsMap = new Map(assets.map(a => [a.url, { ...a, id: a._id, type: a.type === "video" ? "Video" : "Image",
        date: new Date(a.createdAt).toLocaleDateString(), managed: true }]));
      posts.forEach(post => {
        if (post.mediaUrl && !hidden.has(post.mediaUrl)) {
          const isVid = post.mediaType === "video" || post.mediaUrl.startsWith("data:video") || post.mediaUrl.match(/\.(mp4|mov|webm|avi|m4v)$/i);
          const itemKey = post.mediaUrl;
          if (!itemsMap.has(itemKey)) {
            itemsMap.set(itemKey, {
              id: post._id || post.id || Math.random().toString(),
              name: post.title || (isVid ? "Video Asset" : "Image Asset"),
              type: isVid ? "Video" : "Image",
              date: new Date(post.createdAt || Date.now()).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }),
              url: post.mediaUrl,
              postTitle: post.title,
              postDescription: post.description
            });
          }
        }
      });

      setMediaItems(Array.from(itemsMap.values()));
    } catch (e) {
      setLoadError(e.message || "Could not load media library.");
    } finally {
      setLoading(false);
    }
  }

  async function loadMore() {
    if (nextOffset === null || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/media?offset=${nextOffset}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load more media.");
      const data = await res.json();
      const incoming = (data.items || []).map(a => ({ ...a, id: a._id,
        type: a.type === "video" ? "Video" : "Image", date: new Date(a.createdAt).toLocaleDateString(), managed: true }));
      setMediaItems(old => {
        const byUrl = new Map(old.map(item => [item.url, item]));
        incoming.forEach(item => byUrl.set(item.url, item));
        return Array.from(byUrl.values());
      });
      setNextOffset(data.nextOffset ?? null);
    } catch (error) {
      toast.error(error.message || "Could not load more media.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleUploadMedia(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    if (file.size > 100 * 1024 * 1024 || !/\.(jpe?g|png|webp|gif|mp4|mov|webm)$/i.test(file.name)) {
      toast.error("Choose a supported image or video up to 100 MB.");
      return;
    }
    setUploading(true);
    try {
      const api = async body => {
        const r = await fetch("/api/media", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Media request failed.");
        return data;
      };
      const auth = await api({ action: "prepare" });
      const form = new FormData();
      for (const key of ["publicKey", "signature", "expire", "token", "folder"]) form.append(key, String(auth[key]));
      form.append("file", file);
      form.append("fileName", file.name.replace(/[^a-zA-Z0-9_.-]/g, "_"));
      form.append("useUniqueFileName", "true");
      const upload = await fetch("https://upload.imagekit.io/api/v1/files/upload", { method: "POST", body: form });
      const result = await upload.json();
      if (!upload.ok || !result.fileId) throw new Error("ImageKit upload failed.");
      await api({ action: "register", uploadId: auth.uploadId, fileId: result.fileId });
      await fetchMedia();
      toast.success("Media saved to workspace library.");
    } catch (err) {
      console.error(err);
      toast.error("Upload error: " + (err.message || "Failed to upload media"));
    } finally {
      setUploading(false);
    }
  }

  async function removeAsset(item) {
    if (!item.managed || !window.confirm("Remove this asset from the library? Existing posts will keep their media.")) return;
    try {
      const r = await fetch("/api/media", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileId: item.fileId }) });
      if (!r.ok) throw new Error("Could not remove asset.");
      await fetchMedia();
      toast.success("Removed from library.");
    } catch (e) { toast.error(e.message); }
  }

  function handleUseInPost(item) {
    sessionStorage.setItem("postflyr_media_handoff", JSON.stringify({
      title: item.postTitle || item.name || "Media Post",
      description: item.postDescription || "",
      mediaUrl: item.url,
      mediaType: item.type === "Video" ? "video" : "image"
    }));
    toast.success("Loaded media into Publisher!");
    window.location.href = "/publisher";
  }

  const filteredItems = mediaItems.filter(item => {
    if (activeTab === "All") return true;
    return item.type === activeTab;
  });

  return (
    <div className="space-y-8 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200/80">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Media Library</h1>
          <p className="text-xs text-slate-500 mt-1 font-medium">
            Manage your high-resolution images, video teasers, and ImageKit CDN assets.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 bg-white border border-[#E9EAF3] p-1 rounded-xl shadow-2xs text-xs font-bold text-[#667085]">
            <button
              type="button" aria-label="Grid view" aria-pressed={viewMode === "Grid"}
              onClick={() => setViewMode("Grid")}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${viewMode === "Grid" ? "bg-[#1D4ED8] text-white" : "hover:bg-[#F7F8FC]"}`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button" aria-label="List view" aria-pressed={viewMode === "List"}
              onClick={() => setViewMode("List")}
              className={`p-1.5 rounded-lg transition-all cursor-pointer ${viewMode === "List" ? "bg-[#1D4ED8] text-white" : "hover:bg-[#F7F8FC]"}`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>

          <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D4ED8] text-white font-semibold text-xs shadow-sm hover:bg-[#4338CA] transition-all cursor-pointer focus-within:ring-2 focus-within:ring-blue-400 whitespace-nowrap">
            {uploading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            <span>{uploading ? "Uploading to ImageKit..." : "Upload Media to ImageKit"}</span>
            <input type="file" accept="image/*,video/*" className="sr-only" onChange={handleUploadMedia} disabled={uploading} />
          </label>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
        {["All", "Image", "Video"].map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === tab
                ? "bg-blue-50 text-blue-700 border border-blue-200 shadow-xs"
                : "text-slate-500 hover:text-slate-900"
            }`}
          >
            {tab === "All" ? "All Media" : `${tab}s`}
          </button>
        ))}
      </div>

      {/* Media Grid */}
      {loadError ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        {loadError} <button type="button" className="ml-2 underline" onClick={() => fetchMedia()}>Retry</button>
      </div> : loading ? (
        <MediaGridSkeleton count={8} />
      ) : filteredItems.length === 0 ? (
        <div className="py-12 text-center text-slate-400 space-y-2 border-2 border-dashed border-slate-200 rounded-2xl bg-white">
          <p className="text-xs font-semibold">No media found for this category.</p>
        </div>
      ) : viewMode === "Grid" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {filteredItems.map((item) => (
            <div key={item.id} className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm hover:shadow-md transition-all group flex flex-col">
              <button type="button" aria-label={`Preview ${item.name}`}
                onClick={() => setPreviewMedia({ url: item.url, type: item.type.toLowerCase(), title: item.name })}
                className="h-44 bg-slate-900 relative overflow-hidden flex items-center justify-center cursor-pointer"
              >
                {item.type === "Video" ? (
                  <>
                    <video src={item.url} className="w-full h-full object-cover opacity-80" />
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center group-hover:bg-black/10 transition-colors">
                      <div className="w-10 h-10 rounded-full bg-blue-700 text-white flex items-center justify-center shadow-md">
                        <Play className="w-5 h-5 fill-white ml-0.5" />
                      </div>
                    </div>
                  </>
                ) : (
                  <img src={item.url} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                )}
                <span className="absolute top-2 right-2 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-950/80 text-white backdrop-blur-xs">
                  {item.type}
                </span>
              </button>

              <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 truncate mb-1" title={item.name}>{item.name}</h4>
                  <div className="text-[11px] text-slate-400 font-medium">Uploaded {item.date}</div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs font-bold">
                  <button 
                    onClick={() => handleUseInPost(item)}
                    className="text-blue-700 hover:text-blue-700 font-bold hover:underline"
                  >
                    Use in Post
                  </button>
                  <button type="button" aria-label={`Remove ${item.name} from library`} disabled={!item.managed}
                    title={item.managed ? "Remove from library" : "Media is attached to an existing post"}
                    onClick={() => removeAsset(item)}
                    className="text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm divide-y divide-slate-100">
          {filteredItems.map((item) => (
            <div key={item.id} className="p-4 flex items-center justify-between hover:bg-slate-50/50 transition-colors">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center font-bold text-xs text-slate-600 shrink-0">
                  {item.type === "Image" ? <ImageIcon className="w-5 h-5 text-blue-700" /> : <Video className="w-5 h-5 text-pink-600" />}
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs font-bold text-slate-900 truncate">{item.name}</h4>
                  <span className="text-[11px] text-slate-400">{item.type} • Uploaded {item.date}</span>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs font-bold shrink-0">
                <button onClick={() => handleUseInPost(item)} className="text-blue-700 hover:underline">Use in Post</button>
                <button type="button" aria-label={`Remove ${item.name} from library`} disabled={!item.managed}
                  title={item.managed ? "Remove from library" : "Media is attached to an existing post"}
                  onClick={() => removeAsset(item)}
                  className="text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {nextOffset !== null && !loadError && <div className="flex justify-center">
        <button type="button" className="pf-button pf-secondary" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? "Loading…" : "Load more media"}
        </button>
      </div>}

      {/* Media Preview Modal */}
      <MediaPreviewModal
        isOpen={Boolean(previewMedia)}
        onClose={() => setPreviewMedia(null)}
        mediaUrl={previewMedia?.url}
        mediaType={previewMedia?.type}
        title={previewMedia?.title}
      />
    </div>
  );
}
