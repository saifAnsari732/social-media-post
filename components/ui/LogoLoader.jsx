"use client";

import React from "react";
import BrandLogo from "@/components/ui/BrandLogo";

export default function LogoLoader({
  fullScreen = true,
  message = "Loading workspace...",
  subtext = ""
}) {
  const content = (
    <div className="flex flex-col items-center justify-center text-center px-6 py-8 select-none">
      <div className="mb-5">
        <BrandLogo size="lg" />
      </div>

      {/* Minimalist Sleek Progress Bar */}
      <div className="w-44 h-1 bg-[#E9EAF3] rounded-full overflow-hidden relative">
        <div className="absolute top-0 bottom-0 w-20 bg-gradient-to-r from-[#5145E5] to-[#8B5CF6] rounded-full animate-progress-shimmer" />
      </div>

      {message && (
        <p className="mt-4 text-[13px] font-medium text-[#667085] tracking-tight">
          {message}
        </p>
      )}
      {subtext && (
        <p className="mt-1 text-xs text-[#98A2B3] font-normal">
          {subtext}
        </p>
      )}
    </div>
  );

  if (fullScreen) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#F7F8FC]/95 backdrop-blur-xs">
        {content}
      </div>
    );
  }

  return content;
}
