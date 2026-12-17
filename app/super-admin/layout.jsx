export const metadata = {
  title: "Postflyr Super Admin Control Panel",
  description: "Dedicated Platform Operations, Multi-Tenant Governance & Security Center"
};

export default function SuperAdminLayout({ children }) {
  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-100 antialiased selection:bg-indigo-500/30">
      {children}
    </div>
  );
}
