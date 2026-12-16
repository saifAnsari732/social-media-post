"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PlatformIcon } from "@/components/ui/SocialIcons";
import BrandLogo from "@/components/ui/BrandLogo";
import { Mail, Menu, X } from "lucide-react";

const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/features", label: "Features" },
  { href: "/channels", label: "Channels" },
  { href: "/automation", label: "Automation" },
  { href: "/reviews", label: "Reviews" },
  { href: "/pricing", label: "Pricing" },
  { href: "/faq", label: "FAQ" }
];

export function PublicNavbar() {
  const pathname = usePathname();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const userStr = localStorage.getItem("socialflow_user") || localStorage.getItem("yt_user");
    if (userStr) setIsLoggedIn(true);
  }, []);

  return (
    <>
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-xl border-b border-slate-200/80 px-4 sm:px-6 h-16 flex items-center">
        <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center no-underline group shrink-0">
            <BrandLogo size="md" />
          </Link>

          <nav className="hidden md:flex items-center gap-6 lg:gap-7 text-[13px] font-medium text-slate-600">
            {NAV_LINKS.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`transition-colors no-underline whitespace-nowrap pb-0.5 ${
                    isActive
                      ? "text-emerald-700 font-semibold border-b-2 border-emerald-600"
                      : "hover:text-slate-950"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {isLoggedIn ? (
              <Link
                href="/dashboard"
                className="px-5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-xs transition-all no-underline whitespace-nowrap"
              >
                Go to Dashboard →
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden sm:inline-flex text-xs font-semibold text-slate-700 hover:text-slate-950 border border-slate-200 hover:border-slate-300 rounded-full transition-colors no-underline px-5 py-2 whitespace-nowrap"
                >
                  Login
                </Link>
                <Link
                  href="/login"
                  className="px-5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-xs transition-all no-underline whitespace-nowrap"
                >
                  Get Started Free →
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle navigation menu"
              className="md:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {mobileMenuOpen && (
        <div className="md:hidden bg-white border-b border-slate-200 px-6 py-4 space-y-2.5 text-sm font-medium text-slate-700 sticky top-16 z-30 shadow-sm">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className="block py-1.5 hover:text-emerald-600 no-underline"
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

export function PublicFooter() {
  return (
    <footer className="bg-white text-[#667085] border-t border-[#E9EAF3]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-16 pb-12">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 lg:gap-12">
          {/* Brand Column */}
          <div className="md:col-span-4 space-y-4">
            <Link href="/" className="inline-flex items-center no-underline">
              <BrandLogo showTagline size="md" />
            </Link>
            <p className="text-[13px] text-[#667085] leading-relaxed max-w-xs">
              All-in-one social media management platform for scheduling, multi-channel publishing, unified inbox, and analytics.
            </p>
            <div className="flex items-center gap-2.5 pt-1">
              {["instagram", "facebook", "linkedin", "youtube", "twitter"].map((network) => (
                <Link
                  key={network}
                  href="/channels"
                  aria-label={network}
                  className="w-9 h-9 rounded-xl bg-[#F7F8FC] border border-[#E9EAF3] hover:border-[#5145E5]/40 hover:bg-[#F1F0FF] flex items-center justify-center transition-all"
                >
                  <PlatformIcon platform={network} className="w-4 h-4" />
                </Link>
              ))}
            </div>
          </div>

          {/* Link Columns */}
          <div className="md:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-8">
            <div className="space-y-3.5">
              <h5 className="text-[12px] font-semibold text-[#17172E] uppercase tracking-wider">
                Product
              </h5>
              <ul className="space-y-2.5 text-[13px]">
                <li><Link href="/features" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Features</Link></li>
                <li><Link href="/channels" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Channels</Link></li>
                <li><Link href="/automation" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Automation</Link></li>
                <li><Link href="/pricing" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Pricing</Link></li>
              </ul>
            </div>

            <div className="space-y-3.5">
              <h5 className="text-[12px] font-semibold text-[#17172E] uppercase tracking-wider">
                Resources
              </h5>
              <ul className="space-y-2.5 text-[13px]">
                <li><Link href="/reviews" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Customer Reviews</Link></li>
                <li><Link href="/faq" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Help &amp; FAQ</Link></li>
                <li><Link href="/dashboard" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Dashboard</Link></li>
                <li><Link href="/login" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Sign In</Link></li>
              </ul>
            </div>

            <div className="space-y-3.5">
              <h5 className="text-[12px] font-semibold text-[#17172E] uppercase tracking-wider">
                Legal
              </h5>
              <ul className="space-y-2.5 text-[13px]">
                <li><Link href="/privacy" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Privacy Policy</Link></li>
                <li><Link href="/terms" className="text-[#667085] hover:text-[#5145E5] transition-colors no-underline">Terms of Service</Link></li>
              </ul>
            </div>

            <div className="space-y-3.5">
              <h5 className="text-[12px] font-semibold text-[#17172E] uppercase tracking-wider">
                Contact
              </h5>
              <ul className="space-y-2.5 text-[13px] text-[#667085]">
                <li>
                  <a href="tel:+919511450914" className="hover:text-[#5145E5] transition-colors no-underline">
                    +91 95114 50914
                  </a>
                </li>
                <li className="break-all">postflyr.kisandigital.org</li>
                <li className="text-[#98A2B3] text-xs">Razorpay INR &amp; Global Billing</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Copyright Bar */}
      <div className="bg-[#F7F8FC] border-t border-[#E9EAF3]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-[13px] text-[#667085]">
          <p>© {new Date().getFullYear()} Postflyr. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <Link href="/privacy" className="hover:text-[#17172E] transition-colors no-underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-[#17172E] transition-colors no-underline">
              Terms of Service
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
