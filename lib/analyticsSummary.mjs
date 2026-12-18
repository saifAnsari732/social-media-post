const number = v => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const sumKnown = values => {
  const known=values.map(number).filter(v=>v!==null);
  return known.length ? known.reduce((a,b)=>a+b,0) : null;
};
const fmt = n => n===null ? "Unavailable" : n>=1000000 ? (n/1000000).toFixed(1)+"M" : n>=1000 ? (n/1000).toFixed(1)+"K" : String(n);
export function analyticsSummary(accounts,posts,rules) {
  const published=posts.filter(p=>!p.status || p.status==="Published");
  const metric=(p,key)=>number(p.metrics?.[key] ?? p.analytics?.[key]);
  const reach=sumKnown(published.map(p=>metric(p,"reach")));
  const engagement=sumKnown(published.map(p=>metric(p,"engagement")));
  const impressions=sumKnown(published.map(p=>metric(p,"impressions")));
  const followers=sumKnown(accounts.map(a=>a.followersCount ?? a.followers));
  const platformBreakdown=accounts.map(a=>{
    const related=published.filter(p=>(p.accountIds || []).map(String).includes(String(a._id)));
    const f=number(a.followersCount ?? a.followers);
    return {id:String(a._id),platform:a.platform,name:a.name || a.platform,followers:fmt(f),followersRaw:f,
      eng:fmt(sumKnown(related.map(p=>metric(p,"engagement")))),reach:fmt(sumKnown(related.map(p=>metric(p,"reach")))),
      postsCount:related.length,growth:"Unavailable"};
  });
  const weeklyActivity=Array.from({length:7},(_,i)=>{
    const day=new Date(); day.setUTCDate(day.getUTCDate()-6+i);
    const key=day.toISOString().slice(0,10);
    const rows=published.filter(p=>String(p.publishedAt || p.createdAt || "").slice(0,10)===key);
    return {label:day.toLocaleDateString("en",{weekday:"short",timeZone:"UTC"}),posts:rows.length,
      reach:sumKnown(rows.map(p=>metric(p,"reach"))),eng:sumKnown(rows.map(p=>metric(p,"engagement"))),
      clicks:sumKnown(rows.map(p=>metric(p,"clicks")))};
  });
  return {success:true,stats:{totalFollowers:fmt(followers),totalFollowersRaw:followers,totalReach:fmt(reach),totalReachRaw:reach,
    totalEngagement:fmt(engagement),totalEngagementRaw:engagement,totalImpressions:fmt(impressions),
    totalPostsCount:posts.length,publishedCount:published.length,scheduledCount:posts.filter(p=>p.status==="Scheduled").length,
    draftCount:posts.filter(p=>p.status==="Draft").length,activeRulesCount:rules.filter(r=>r.status==="active").length,
    totalRepliesSent:rules.reduce((n,r)=>n+(number(r.stats?.totalRepliesSent) || 0),0),
    aiTokensUsed:"Unavailable",connectedChannelsCount:accounts.length},platformBreakdown,weeklyActivity};
}
