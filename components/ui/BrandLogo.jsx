"use client";

import React from "react";

export default function BrandLogo({
  showTagline = false,
  collapsed = false,
  dark = false,
  size = "md"
}) {
  const iconBox =
    size === "lg"
      ? "w-10 h-10 rounded-xl"
      : size === "sm"
      ? "w-8 h-8 rounded-lg"
      : "w-9 h-9 rounded-xl";

  const svgSize = size === "lg" ? "w-5 h-5" : size === "sm" ? "w-4 h-4" : "w-[18px] h-[18px]";
  const textSize =
    size === "lg"
      ? "text-[22px]"
      : size === "sm"
      ? "text-[18px]"
      : "text-[20px]";

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${iconBox} shrink-0 flex items-center justify-center shadow-sm`}
        style={{
          background: "linear-gradient(135deg, #1E40AF 0%, #1D4ED8 60%, #2563EB 100%)"
        }}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className={`${svgSize} text-white`}
          aria-hidden="true"
        >
          <path
            d="M21.2 3.4L2.8 10.6c-.8.3-.7 1.4.1 1.7l7.1 2.4 2.4 7.1c.3.8 1.4.9 1.7.1L21.6 4.2c.2-.6-.1-1-.4-.8z"
            fill="currentColor"
          />
          <path
            d="M10 14.7L20.5 4.2"
            stroke="#1E40AF"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {!collapsed && (
        <div className="flex flex-col leading-none">
          <span
            className={`${textSize} font-extrabold tracking-tight leading-none ${
              dark ? "text-white" : "text-[#0F172A]"
            }`}
          >
            Post<span className={dark ? "text-cyan-400" : "text-blue-700"}>flyr</span>
          </span>
          {showTagline && (
            <span className="text-[10px] font-medium text-[#98A2B3] tracking-wide mt-1 whitespace-nowrap">
              Create · Schedule · Grow
            </span>
          )}
        </div>
      )}
    </div>
  );
}
