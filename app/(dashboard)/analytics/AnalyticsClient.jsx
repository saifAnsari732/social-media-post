"use client";

import { useState, useEffect } from "react";
import { 
  BarChart3, 
  Download, 
  Share2, 
  TrendingUp, 
  Users, 
  Eye, 
  Heart, 
  CheckCircle2, 
  Calendar,
  ArrowUpRight,
  RefreshCw,
  Globe,
  SlidersHorizontal,
  Flame,
  Zap,
  Target
} from "lucide-react";
import toast from "react-hot-toast";
import { PlatformIcon } from "@/components/ui/SocialIcons";

export default function AnalyticsClient({ initialData = null }) {
  const [data, setData] = useState(
    initialData || {
      stats: {
        totalFollowers: "0",
        totalEngagement: "0",
        totalReach: "0",
        totalImpressions: "0",
        totalPostsCount: 0,
        publishedCount: 0,
        scheduledCount: 0,
        draftCount: 0,
        activeRulesCount: 0,
        totalRepliesSent: 0,
        aiTokensUsed: "0",
        connectedChannelsCount: 0
      },
      platformBreakdown: [],
      weeklyActivity: []
    }
  );
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState("");
  const [timeRange, setTimeRange] = useState("30d");
  const [activeMetricTab, setActiveMetricTab] = useState("reach");

  useEffect(() => {
    const controller = new AbortController();
    fetchData(controller.signal);
    return () => controller.abort();
  }, [timeRange]);

  const fetchData = async (signal) => {
    try {
      setError("");
      if (!initialData) setLoading(true);
      const res = await fetch("/api/analytics?days=" + parseInt(timeRange, 10), {
        credentials: "include", cache: "no-store", signal
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(result.error || `Failed to load analytics (HTTP ${res.status})`);
      }
      setData(result);
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message || "Failed to load analytics");
        toast.error(err.message || "Failed to load analytics");
      }
    } finally {
      setLoading(false);
    }
  };

  const exportCsv = () => {
    const cell = value => '"' + String(value ?? "").replace(/^[=+@-]/,"'$&").replace(/"/g,'""') + '"';
    const rows=[["Platform","Followers","Engagement","Reach","Growth"],
      ...(data.platformBreakdown || []).map(r=>[r.platform,r.followers,r.eng,r.reach,r.growth])];
    const encodedUri=URL.createObjectURL(new Blob([rows.map(r=>r.map(cell).join(",")).join("\n")],{type:"text/csv"}));
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Postfly_Analytics_${timeRange}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(encodedUri);
    toast.success("Detailed CSV Analytics Report downloaded!");
  };

  const weeklyData = data.weeklyActivity || [];

  return (
    <div className="space-y-7 max-w-7xl mx-auto font-sans">
      
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-slate-950 tracking-tight flex items-center gap-2.5">
            <BarChart3 className="w-7 h-7 text-blue-700" />
            <span>Social Performance & Intelligence</span>
          </h1>
          <p className="text-xs lg:text-sm text-slate-600 mt-1 font-normal">
            Real-time engagement telemetry, audience heatmaps, and multi-network performance benchmarks.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Timeframe Select */}
          <div className="flex items-center bg-slate-100/90 border border-slate-200 p-1 rounded-xl text-xs font-bold text-slate-700 shadow-2xs">
            {[
              { id: "7d", label: "7 Days" },
              { id: "30d", label: "30 Days" },
              { id: "90d", label: "Quarter" }
            ].map(range => (
              <button
                key={range.id}
                onClick={() => setTimeRange(range.id)}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  timeRange === range.id 
                    ? "bg-white text-blue-700 shadow-2xs font-extrabold" 
                    : "text-slate-600 hover:text-slate-950"
                }`}
              >
                {range.label}
              </button>
            ))}
          </div>

          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs shadow-2xs transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => {
              navigator.clipboard?.writeText(window.location.href);
              toast.success("Shareable live report link copied!");
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs shadow-xs shadow-blue-700/20 hover:shadow-blue-700/30 transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span>Share Report</span>
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => fetchData()}
            className="px-3 py-1 rounded-lg bg-white border border-rose-200 font-bold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Top 4 Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Card 1: Total Audience */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Gross Audience</span>
              <div className="w-8 h-8 rounded-xl bg-pink-50 text-pink-600 border border-pink-100 flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl xl:text-2xl font-bold text-slate-950 tracking-tight truncate">
              {loading ? "..." : (data.stats?.totalFollowers || "0")}
            </div>
          </div>
          <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-slate-100">
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold border border-emerald-200/80 inline-flex items-center gap-0.5">
              Current
            </span>
            <span className="text-[11px] text-slate-400 font-medium">across {data.stats?.connectedChannelsCount || 0} channels</span>
          </div>
        </div>

        {/* Card 2: Total Engagement */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Total Interactions</span>
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center">
                <Heart className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl xl:text-2xl font-bold text-slate-950 tracking-tight truncate">
              {loading ? "..." : (data.stats?.totalEngagement || "0")}
            </div>
          </div>
          <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-slate-100">
            <span className="text-[11px] text-slate-600 font-medium">
              {data.periodChange?.engagement == null ? "Comparison unavailable" : (data.periodChange.engagement > 0 ? "+" : "") + data.periodChange.engagement + "% vs previous period"}
            </span>
          </div>
        </div>

        {/* Card 3: Total Reach */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Unique Viewers (Reach)</span>
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center">
                <Eye className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl xl:text-2xl font-bold text-slate-950 tracking-tight truncate">
              {loading ? "..." : (data.stats?.totalReach || "0")}
            </div>
          </div>
          <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-slate-100">
            <span className="text-[11px] text-slate-600 font-medium">
              {data.periodChange?.reach == null ? "Comparison unavailable" : (data.periodChange.reach > 0 ? "+" : "") + data.periodChange.reach + "% vs previous period"}
            </span>
          </div>
        </div>

        {/* Card 4: Impressions */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Feed Impressions</span>
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center">
                <Target className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl xl:text-2xl font-bold text-slate-950 tracking-tight truncate">
              {loading ? "..." : (data.stats?.totalImpressions || "0")}
            </div>
          </div>
          <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-slate-100">
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold border border-emerald-200/80 inline-flex items-center gap-0.5">
              <TrendingUp className="w-3 h-3" /> {data.stats?.publishedCount || 0} Published
            </span>
            <span className="text-[11px] text-slate-400 font-medium">({data.stats?.draftCount || 0} drafts saved)</span>
          </div>
        </div>

      </div>

      {/* Interactive Trend Chart Canvas & Live Automation Health */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left Column: Visual Growth Bar Chart (7 cols) */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm lg:text-base font-bold text-slate-950">
                Audience Activity & Volume Velocity
              </h3>
              <p className="text-xs text-slate-500 font-normal">
                Published post metrics over the selected period, grouped into seven intervals.
              </p>
            </div>

            {/* Metric Switcher */}
            <div className="flex items-center gap-1 bg-slate-50 p-1 rounded-xl border border-slate-200 text-xs">
              {[
                { id: "reach", label: "Reach" },
                { id: "eng", label: "Engagement" },
                { id: "clicks", label: "Link Clicks" }
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setActiveMetricTab(tab.id)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                    activeMetricTab === tab.id
                      ? "bg-blue-700 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-950"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Bar Chart Visualization */}
          <div className="pt-4">
            <div className="flex items-end justify-between gap-3 h-48 px-2">
              {(data.weeklyActivity?.length > 0 ? data.weeklyActivity : weeklyData).map((d, i) => {
                const currentDataset = data.weeklyActivity?.length > 0 ? data.weeklyActivity : weeklyData;
                const dynamicMax = Math.max(...currentDataset.map(item => item[activeMetricTab] || 1), 1);
                const val = d[activeMetricTab] || 0;
                    const heightPercent = val ? Math.max(Math.round((val / dynamicMax) * 100), 2) : 0;
                return (
                  <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                    <span className="text-[10px] font-bold text-blue-700 opacity-0 group-hover:opacity-100 transition-opacity">
                      {d[activeMetricTab] ?? "Unavailable"}
                    </span>
                    <div 
                      style={{ height: `${heightPercent}%` }} 
                      className="w-full max-w-[42px] rounded-xl bg-gradient-to-t from-blue-800 to-blue-700 group-hover:from-blue-800 group-hover:to-violet-400 transition-all shadow-2xs"
                    ></div>
                    <span className="text-[11px] font-bold text-slate-500 mt-1">{d.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Automation Engine KPIs (5 cols) */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm lg:text-base font-bold text-slate-950 flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-500" />
              <span>Automation & AI Engine Pulse</span>
            </h3>
            <p className="text-xs text-slate-500 font-normal">
              Autonomous bots and Gemini Copilot resource usage.
            </p>
          </div>

          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                  DM & Comment Auto-Replies
                </span>
                <span className="text-xl font-black text-slate-950 block mt-0.5">
                  {loading ? "..." : (data.stats?.totalRepliesSent ?? 0)} Dispatched
                </span>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold border border-emerald-200">
                Delivery rate unavailable
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                  Gemini AI Tokens Consumed
                </span>
                <span className="text-xl font-black text-blue-700 block mt-0.5">
                  {loading ? "..." : (data.stats?.aiTokensUsed ?? "0")} Tokens
                </span>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold border border-blue-200">
                Gemini 2.5 Flash
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                  Active Keyword Triggers
                </span>
                <span className="text-xl font-black text-emerald-600 block mt-0.5">
                  {loading ? "..." : (data.stats?.activeRulesCount ?? 0)} Rules Active
                </span>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold border border-emerald-200 whitespace-nowrap shrink-0">
                Listening 24/7
              </span>
            </div>
          </div>
        </div>

      </div>

      {/* Platform Performance Table & Optimal Posting Heatmap */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        
        {/* Table: Platform Breakdown (7 cols) */}
        <div className="xl:col-span-7 min-w-0 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm lg:text-base font-bold text-slate-950">
                Channel Performance Breakdown
              </h3>
              <p className="text-xs text-slate-500 font-normal">
                Follower growth, reach, and conversion rate per linked platform.
              </p>
            </div>
            <span className="text-xs font-semibold text-slate-500 whitespace-nowrap shrink-0">
              {data.platformBreakdown?.length > 0 ? `${data.platformBreakdown.length} Connected` : "0 Connected"}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50/80 text-slate-500 font-bold uppercase tracking-wider text-[10.5px] border-b border-slate-100">
                  <th className="p-3">Network</th>
                  <th className="p-3">Followers</th>
                  <th className="p-3">Engagement</th>
                  <th className="p-3">Reach</th>
                  <th className="p-3 text-right">Growth</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {data.platformBreakdown?.length > 0 ? data.platformBreakdown.map((row, i) => {
                  const platformKey = (row.platform || row.name || "").toLowerCase();
                  return (
                    <tr key={i} className="hover:bg-slate-50/70 transition-colors">
                      <td className="p-3 flex items-center gap-2.5 font-bold text-slate-900">
                        <div className="w-7 h-7 rounded-lg overflow-hidden shadow-2xs shrink-0">
                          <PlatformIcon platform={platformKey} className="w-full h-full" />
                        </div>
                        <span className="capitalize">{row.name || row.label || row.platform}</span>
                      </td>
                      <td className="p-3 font-bold text-slate-900">{row.followers}</td>
                      <td className="p-3 text-slate-600">{row.eng}</td>
                      <td className="p-3 text-slate-600">{row.reach}</td>
                      <td className="p-3 text-right font-black text-emerald-600">{row.growth}</td>
                    </tr>
                  );
                }) : (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-xs text-slate-500">
                      Connect a social channel to view live per-network performance metrics.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Optimal Heatmap Matrix (5 cols) */}
        <div className="xl:col-span-5 min-w-0 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm lg:text-base font-bold text-slate-950 flex items-center gap-2">
                <Flame className="w-4 h-4 text-orange-500" />
                <span>Publishing Activity Heatmap</span>
              </h3>
              <p className="text-xs text-slate-500 font-normal">
                Published posts by UTC weekday and four-hour interval.
              </p>
            </div>
            <span className="text-[10px] font-bold text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full border border-orange-200">
              {timeRange.toUpperCase()}
            </span>
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex items-center text-[10px] font-bold text-slate-400 pl-8 justify-between pb-1">
              <span>00</span><span>04</span><span>08</span><span>12</span><span>16</span><span>20</span>
            </div>

            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, dIdx) => (
              <div key={day} className="flex items-center gap-2 text-xs">
                <span className="w-7 font-bold text-slate-500 text-[11px]">{day}</span>
                <div className="flex-1 grid grid-cols-6 gap-1.5">
                  {(data.postingHeatmap?.[dIdx] || Array(6).fill(0)).map((val, i) => {
                    const peak = Math.max(1, ...(data.postingHeatmap || []).flat());
                    const intensity = val / peak;
                    const isSuperPeak = val > 0 && intensity >= 0.9;
                    return (
                      <div
                        key={i}
                        className={`h-5 rounded-md transition-all cursor-pointer hover:scale-105 shadow-2xs flex items-center justify-center text-[9px] font-bold ${
                          isSuperPeak 
                            ? "bg-orange-500 text-white ring-2 ring-orange-200" 
                            : intensity >= 0.6
                            ? "bg-amber-400 text-white" 
                            : intensity >= 0.4
                            ? "bg-amber-200 text-slate-700" 
                            : "bg-slate-100 text-slate-400"
                        }`}
                        title={`${day} ${i * 4}:00 UTC: ${val} posts`}
                      >
                        {val || "–"}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-500 pt-2 border-t border-slate-100">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded bg-slate-100 border border-slate-200"></span> Low
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded bg-amber-200"></span> Moderate
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded bg-amber-400"></span> High
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded bg-orange-500"></span> Super Peak
            </span>
          </div>
        </div>

      </div>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-base font-bold text-slate-900">Suggested posting windows</h2>
        <p className="text-xs text-slate-600">Based on observed Facebook and Instagram likes and comments per post. Each window needs activity on at least three separate dates. Times are UTC.</p>
        {data.recommendationSampleCapped && <p className="text-xs text-amber-800">Only the 5,000 most recent synced posts are included.</p>}
        {data.postingRecommendations?.length ? <div className="grid gap-3 sm:grid-cols-3">
          {data.postingRecommendations.map(window => <div key={window.nextStart} className="rounded-xl border border-slate-200 p-3 space-y-2">
            <p className="text-sm font-semibold text-slate-900">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][window.weekday]} {String(window.hourUtc).padStart(2,"0")}:00–{String(window.hourUtc+4).padStart(2,"0")}:00 UTC</p>
            <p className="text-xs text-slate-600">{window.averageInteractions} average interactions · {window.posts} posts across {window.distinctDays} dates</p>
            <a className="pf-button pf-secondary inline-flex" href={"/publisher?at="+encodeURIComponent(window.nextStart)}>Plan a post</a>
          </div>)}
        </div> : <p className="text-sm text-slate-600">Not enough synced engagement data for a recommendation in this period.</p>}
      </section>

    </div>
  );
}
