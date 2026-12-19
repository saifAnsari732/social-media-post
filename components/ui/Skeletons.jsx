"use client";

export function CardSkeleton() {
  return (
    <div className="bg-white rounded-2xl border border-[#E9EAF3] p-5 shadow-2xs space-y-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="h-3.5 pf-shimmer rounded-md w-28" />
        <div className="h-9 w-9 pf-shimmer rounded-xl shrink-0" />
      </div>
      <div className="h-7 pf-shimmer rounded-lg w-24" />
      <div className="h-3 pf-shimmer rounded-md w-2/3" />
    </div>
  );
}

export function TableSkeleton({ rows = 5 }) {
  return (
    <div className="bg-white rounded-2xl border border-[#E9EAF3] shadow-2xs overflow-hidden">
      <div className="px-5 py-4 border-b border-[#E9EAF3] bg-[#F7F8FC]/80 flex justify-between items-center gap-4">
        <div className="h-4 pf-shimmer rounded-md w-40" />
        <div className="h-8 pf-shimmer rounded-xl w-28" />
      </div>
      <div className="divide-y divide-[#F1F2F8]">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 w-2/5 min-w-0">
              <div className="h-10 w-10 pf-shimmer rounded-xl shrink-0" />
              <div className="space-y-2 flex-1 min-w-0">
                <div className="h-3.5 pf-shimmer rounded-md w-3/4" />
                <div className="h-2.5 pf-shimmer rounded-md w-1/2" />
              </div>
            </div>
            <div className="h-3 pf-shimmer rounded-md w-20 hidden sm:block" />
            <div className="h-3 pf-shimmer rounded-md w-16 hidden md:block" />
            <div className="h-6 pf-shimmer rounded-full w-20 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SocialCardSkeleton() {
  return (
    <div className="bg-white rounded-2xl border border-[#E9EAF3] p-5 shadow-2xs space-y-4 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 pf-shimmer rounded-xl shrink-0" />
          <div className="space-y-2">
            <div className="h-3.5 pf-shimmer rounded-md w-24" />
            <div className="h-2.5 pf-shimmer rounded-md w-16" />
          </div>
        </div>
        <div className="h-5 pf-shimmer rounded-full w-16" />
      </div>
      <div className="space-y-2">
        <div className="h-3 pf-shimmer rounded-md w-full" />
        <div className="h-3 pf-shimmer rounded-md w-4/5" />
      </div>
      <div className="h-9 pf-shimmer rounded-xl w-full" />
    </div>
  );
}

export function ListSkeleton({ rows = 4, compact = false }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className={`bg-white rounded-2xl border border-[#E9EAF3] shadow-2xs ${
            compact ? "p-3.5" : "p-5"
          } space-y-3`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div
                className={`${
                  compact ? "h-9 w-9 rounded-full" : "h-10 w-10 rounded-xl"
                } pf-shimmer shrink-0`}
              />
              <div className="space-y-2 flex-1 min-w-0">
                <div className="h-3.5 pf-shimmer rounded-md w-40 max-w-full" />
                <div className="h-2.5 pf-shimmer rounded-md w-2/3" />
              </div>
            </div>
            <div className="h-6 pf-shimmer rounded-full w-20 shrink-0" />
          </div>
          {!compact && <div className="h-3 pf-shimmer rounded-md w-5/6" />}
        </div>
      ))}
    </div>
  );
}

export function MediaGridSkeleton({ count = 8 }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="bg-white rounded-2xl border border-[#E9EAF3] overflow-hidden shadow-2xs"
        >
          <div className="h-44 pf-shimmer w-full" />
          <div className="p-4 space-y-2.5">
            <div className="h-3.5 pf-shimmer rounded-md w-3/4" />
            <div className="flex items-center justify-between pt-1">
              <div className="h-5 pf-shimmer rounded-md w-16" />
              <div className="h-7 pf-shimmer rounded-lg w-16" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CalendarSkeleton() {
  return (
    <div className="bg-white rounded-2xl border border-[#E9EAF3] overflow-hidden shadow-2xs">
      <div className="flex items-center justify-between p-4 border-b border-[#E9EAF3]">
        <div className="h-5 pf-shimmer rounded-md w-40" />
        <div className="flex gap-2">
          <div className="h-8 pf-shimmer rounded-lg w-16" />
          <div className="h-8 pf-shimmer rounded-lg w-8" />
          <div className="h-8 pf-shimmer rounded-lg w-8" />
        </div>
      </div>
      <div className="grid grid-cols-7 border-b border-[#E9EAF3] bg-[#F7F8FC]">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="p-2.5 flex justify-center">
            <div className="h-3 pf-shimmer rounded w-8" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 divide-x divide-y divide-[#F1F2F8]">
        {Array.from({ length: 35 }).map((_, i) => (
          <div key={i} className="h-24 p-2 space-y-2">
            <div className="h-3 pf-shimmer rounded w-5" />
            {i % 3 === 0 && <div className="h-4 pf-shimmer rounded-md w-full" />}
            {i % 5 === 0 && <div className="h-4 pf-shimmer rounded-md w-4/5" />}
          </div>
        ))}
      </div>
    </div>
  );
}

export function WorkspacePageSkeleton() {
  return (
    <div className="mx-auto max-w-[1400px] space-y-6 font-sans" aria-busy="true">
      {/* Hero Banner Skeleton */}
      <div className="rounded-2xl border border-[#E9EAF3] bg-white p-6 sm:p-8 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-3 flex-1 max-w-xl">
          <div className="h-5 pf-shimmer rounded-full w-44" />
          <div className="h-8 pf-shimmer rounded-xl w-64 max-w-full" />
          <div className="h-3.5 pf-shimmer rounded-md w-full" />
        </div>
        <div className="flex items-center gap-3">
          <div className="h-10 pf-shimmer rounded-xl w-32" />
          <div className="h-10 pf-shimmer rounded-xl w-36" />
        </div>
      </div>

      {/* KPI Grid Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <CardSkeleton key={i} />
        ))}
      </div>

      {/* Table / Workspace Content Skeleton */}
      <TableSkeleton rows={4} />
    </div>
  );
}
