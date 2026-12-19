"use client";

import React from "react";
import BrandLogo from "@/components/ui/BrandLogo";

export default function LogoLoader({
  fullScreen = true,
  message = "Loading Postflyr workspace...",
  subtext = ""
}) {
  const card = (
    <div className="w-full max-w-xs rounded-2xl border border-[#E9EAF3] bg-white px-7 py-7 shadow-card flex flex-col items-center justify-center text-center select-none">
      <div className="mb-5">
        <BrandLogo size="lg" />
      </div>

      {/* Sleek Animated Progress Bar */}
      <div className="w-44 h-1.5 bg-blue-100 rounded-full overflow-hidden relative">
        <div className="absolute top-0 bottom-0 left-0 w-20 bg-gradient-to-r from-blue-800 via-blue-700 to-blue-500 rounded-full animate-progress-shimmer" />
      </div>

      {message && (
        <p className="mt-4 text-[13px] font-semibold text-[#17172E] tracking-tight">
          {message}
        </p>
      )}
      {subtext && (
        <p className="mt-1 text-xs text-[#667085] font-normal">
          {subtext}
        </p>
      )}
    </div>
  );

  if (fullScreen) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#F7F8FC]/95 backdrop-blur-xs p-4">
        {card}
      </div>
    );
  }

  return card;
}
