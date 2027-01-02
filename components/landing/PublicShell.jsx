"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import BrandLogo from "@/components/ui/BrandLogo";
import { ArrowRight, ArrowUpRight, Mail, Menu, X } from "lucide-react";

const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/features", label: "Features" },
  { href: "/channels", label: "Channels" },
  { href: "/automation", label: "Automation" },
  { href: "/reviews", label: "Reviews" },
  { href: "/pricing", label: "Pricing" },
  { href: "/faq", label: "FAQ" }
];

export function PublicNavbar({ variant = "light" }) {
  const pathname = usePathname();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const isOverlayDark = variant === "overlay-dark";

  useEffect(() => {
    const userStr = localStorage.getItem("socialflow_user") || localStorage.getItem("yt_user");
    if (userStr) setIsLoggedIn(true);
  }, []);

  useEffect(() => {
    if (!isOverlayDark) return;
    const checkScroll = () => {
      const y = Math.max(window.scrollY || 0, document.documentElement.scrollTop || 0, document.body.scrollTop || 0);
      setScrolled(y > 24);
    };
    checkScroll();
    window.addEventListener("scroll", checkScroll, { passive: true, capture: true });
    document.addEventListener("scroll", checkScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener("scroll", checkScroll, { capture: true });
      document.removeEventListener("scroll", checkScroll, { capture: true });
    };
  }, [isOverlayDark]);

  const headerClass = isOverlayDark
    ? `fixed top-0 inset-x-0 z-40 px-4 sm:px-6 transition-all duration-200 ${
        scrolled
          ? "h-16 backdrop-blur-xl border-b border-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.45)]"
          : "h-20 border-b border-transparent"
      }`
    : "sticky top-0 z-40 bg-white/95 backdrop-blur-xl border-b border-slate-200/80 px-4 sm:px-6 h-16";

  const headerStyle = isOverlayDark
    ? { backgroundColor: scrolled ? "rgba(5, 8, 13, 0.92)" : "transparent" }
    : undefined;

  return (
    <>
      <header
        data-surface={isOverlayDark ? "dark" : "light"}
        style={headerStyle}
        className={`${headerClass} flex items-center`}
      >
        <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center no-underline group shrink-0">
            <BrandLogo size="md" dark={isOverlayDark} />
          </Link>

          <nav
            className={`hidden md:flex items-center gap-1 rounded-full px-1.5 py-1 text-[13px] font-medium transition-all ${
              isOverlayDark
                ? scrolled
                  ? "bg-white/[0.04] border border-white/[0.08]"
                  : "bg-white/[0.05] border border-white/[0.09] backdrop-blur-md"
                : "text-slate-600"
            }`}
          >
            {NAV_LINKS.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3.5 py-1.5 rounded-full transition-all duration-200 no-underline whitespace-nowrap ${
                    isOverlayDark
                      ? isActive
                        ? "bg-white/[0.12] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
                        : "text-slate-300 hover:text-white hover:bg-white/[0.06]"
                      : isActive
                      ? "bg-blue-50 text-blue-700 font-semibold"
                      : "text-slate-600 hover:text-slate-950 hover:bg-slate-100/80"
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
                className={`group px-5 py-2 rounded-full font-semibold text-xs transition-all no-underline whitespace-nowrap inline-flex items-center gap-1.5 ${
                  isOverlayDark
                    ? "bg-gradient-to-r from-cyan-400 to-sky-500 text-slate-950 shadow-[0_0_24px_rgba(34,211,238,0.32)] hover:shadow-[0_0_32px_rgba(34,211,238,0.5)]"
                    : "bg-blue-700 hover:bg-blue-800 text-white shadow-xs"
                }`}
              >
                Dashboard
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className={`hidden sm:inline-flex text-xs font-semibold rounded-full transition-all no-underline px-4 py-2 whitespace-nowrap ${
                    isOverlayDark
                      ? "text-slate-200 hover:text-white hover:bg-white/[0.08] border border-white/[0.12]"
                      : "text-slate-700 hover:text-slate-950 border border-slate-200 hover:border-slate-300"
                  }`}
                >
                  Login
                </Link>
                <Link
                  href="/login"
                  className={`group px-5 py-2 rounded-full font-semibold text-xs transition-all no-underline whitespace-nowrap inline-flex items-center gap-1.5 ${
                    isOverlayDark
                      ? "bg-white text-slate-950 hover:bg-cyan-50 shadow-[0_0_24px_rgba(56,189,248,0.28)]"
                      : "bg-blue-700 hover:bg-blue-800 text-white shadow-xs"
                  }`}
                >
                  Get Started Free
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle navigation menu"
              className={`md:hidden p-2 rounded-lg border cursor-pointer transition-colors ${
                isOverlayDark
                  ? "border-white/15 bg-white/5 text-white hover:bg-white/10"
                  : "border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {mobileMenuOpen && (
        <div
          data-surface={isOverlayDark ? "dark" : "light"}
          className={`md:hidden px-6 py-4 space-y-2 text-sm font-medium z-30 ${
            isOverlayDark
              ? "fixed top-16 inset-x-0 bg-[#070b12]/95 backdrop-blur-xl border-b border-white/10 text-slate-200 shadow-2xl"
              : "sticky top-16 bg-white border-b border-slate-200 text-slate-700 shadow-sm"
          }`}
        >
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className={`block py-2 no-underline rounded-lg px-2 ${
                isOverlayDark
                  ? "hover:bg-white/5 hover:text-cyan-300"
                  : "hover:bg-slate-50 hover:text-blue-700"
              }`}
            >
              {item.label}
            </Link>
          ))}
          {!isLoggedIn && (
            <Link
              href="/login"
              onClick={() => setMobileMenuOpen(false)}
              className={`block mt-2 py-2.5 px-4 text-center rounded-full text-xs font-semibold no-underline ${
                isOverlayDark
                  ? "bg-white text-slate-950"
                  : "bg-blue-700 text-white"
              }`}
            >
              Login / Sign Up
            </Link>
          )}
        </div>
      )}
    </>
  );
}

const FOOTER_GROUPS = [
  { title: "Explore", links: [
    { href: "/features", label: "All features" }, { href: "/channels", label: "Supported channels" },
    { href: "/automation", label: "Automation tools" }, { href: "/pricing", label: "Plans & pricing" }
  ] },
  { title: "Resources", links: [
    { href: "/reviews", label: "Customer stories" }, { href: "/faq", label: "Help & FAQ" },
    { href: "/login?mode=signup", label: "Create an account" }, { href: "/login", label: "Sign in" }
  ] },
  { title: "Company", links: [
    { href: "/features", label: "About Postflyr" }, { href: "/faq", label: "Help & Contact" },
    { href: "mailto:support@postfly.com", label: "Email support", external: true }
  ] },
  { title: "Legal", links: [
    { href: "/privacy", label: "Privacy policy" }, { href: "/terms", label: "Terms of service" },
    { href: "/privacy#data-retention", label: "Data deletion" },
    { href: "/privacy#cookies", label: "Cookies & data" },
    { href: "/terms#billing-plans", label: "Billing & refunds" }
  ] }
];

export function PublicFooter() {
  return <footer data-surface="dark" className="relative overflow-hidden border-t border-white/10 bg-[#070a0f] text-slate-300">
    <div aria-hidden="true" className="pointer-events-none absolute -right-32 -top-40 h-96 w-96 rounded-full bg-blue-600/15 blur-3xl" />
    <div className="relative mx-auto max-w-7xl px-5 pb-8 pt-14 sm:px-8 sm:pt-16">
      <div className="grid gap-12 border-b border-white/10 pb-12 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)] lg:gap-16">
        <div className="max-w-sm space-y-5">
          <Link href="/" className="inline-flex rounded-lg no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300" aria-label="Postflyr home"><BrandLogo showTagline size="lg" dark /></Link>
          <p className="text-sm leading-7 text-slate-300">Plan, publish and manage your social presence from one workspace. Keep your channels, content and conversations together.</p>
          <Link href="/login?mode=signup" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-950 no-underline transition-colors hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300">Get started <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
        <nav aria-label="Footer navigation" className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4">
          {FOOTER_GROUPS.map(group=><div key={group.title}>
            <h2 className="mb-4 text-sm font-bold tracking-wide text-white">{group.title}</h2>
            <ul className="space-y-3">{group.links.map(link=><li key={link.href}>
              {link.external ? <a href={link.href} className="text-sm leading-6 text-slate-300 no-underline transition-colors hover:text-white focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">{link.label}</a> :
                <Link href={link.href} className="text-sm leading-6 text-slate-300 no-underline transition-colors hover:text-white focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">{link.label}</Link>}
            </li>)}</ul>
          </div>)}
        </nav>
      </div>
      <div className="flex flex-col gap-5 border-b border-white/10 py-6 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div><p className="font-semibold text-white">Need help choosing a plan?</p><p className="mt-1 text-slate-400">Talk to us about your channels and workflow.</p></div>
        <div className="flex flex-wrap gap-x-6 gap-y-2"><a href="mailto:support@postfly.com" className="inline-flex items-center gap-2 text-slate-200 no-underline hover:text-white"><Mail size={16} aria-hidden="true" /> support@postfly.com</a><a href="tel:+919511450914" className="text-slate-200 no-underline hover:text-white">+91 95114 50914</a></div>
      </div>
      <div className="flex flex-col gap-3 pt-6 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} Postflyr. All rights reserved.</p>
        <div className="flex flex-wrap gap-x-5 gap-y-2"><Link href="/privacy" className="text-slate-400 no-underline hover:text-white">Privacy</Link><Link href="/terms" className="text-slate-400 no-underline hover:text-white">Terms</Link><Link href="/faq" className="inline-flex items-center gap-1 text-slate-400 no-underline hover:text-white">Help <ArrowUpRight size={13} aria-hidden="true" /></Link></div>
      </div>
    </div>
  </footer>;
}
