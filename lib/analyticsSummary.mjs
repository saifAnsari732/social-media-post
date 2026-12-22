const number = v => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const sumKnown = values => {
  const known=values.map(number).filter(v=>v!==null);
  return known.length ? known.reduce((a,b)=>a+b,0) : null;
};
const fmt = n => n===null ? "Unavailable" : n>=1000000 ? (n/1000000).toFixed(1)+"M" : n>=1000 ? (n/1000).toFixed(1)+"K" : String(n);
export function analyticsSummary(accounts,posts,rules,{ days=30, now=Date.now() }={}) {
  const range=[7,30,90].includes(Number(days)) ? Number(days) : 30;
  const start=now-range*86400000;
  const allPublished=posts.filter(p=>!p.status || p.status==="Published");
  const timestamp=p=>new Date(p.publishedAt || p.createdAt || 0).getTime();
  const published=allPublished.filter(p=>timestamp(p)>start && timestamp(p)<=now);
  const previous=allPublished.filter(p=>timestamp(p)>start-range*86400000 && timestamp(p)<=start);
  const metric=(p,key)=>number(p.metrics?.[key] ?? p.analytics?.[key]);
  const compare=key=>{
    const values=published.map(p=>metric(p,key)), prior=previous.map(p=>metric(p,key));
    if (!values.length || !prior.length || [...values,...prior].some(v=>v===null)) return null;
    const baseline=sumKnown(prior);
    return baseline > 0 ? Math.round((sumKnown(values)-baseline)/baseline*1000)/10 : null;
  };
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
    const from=start+range*86400000*i/7;
    const to=start+range*86400000*(i+1)/7;
    const rows=published.filter(p=>timestamp(p)>from && timestamp(p)<=to);
    return {label:new Date(from).toLocaleDateString("en",{month:"short",day:"numeric",timeZone:"UTC"}),posts:rows.length,
      reach:sumKnown(rows.map(p=>metric(p,"reach"))),eng:sumKnown(rows.map(p=>metric(p,"engagement"))),
      clicks:sumKnown(rows.map(p=>metric(p,"clicks")))};
  });
  const postingHeatmap=Array.from({length:7},()=>Array(6).fill(0));
  for (const post of published) {
    const date=new Date(timestamp(post));
    postingHeatmap[(date.getUTCDay()+6)%7][Math.floor(date.getUTCHours()/4)]++;
  }
  return {success:true,stats:{totalFollowers:fmt(followers),totalFollowersRaw:followers,totalReach:fmt(reach),totalReachRaw:reach,
    totalEngagement:fmt(engagement),totalEngagementRaw:engagement,totalImpressions:fmt(impressions),
    totalPostsCount:posts.length,publishedCount:published.length,scheduledCount:posts.filter(p=>p.status==="Scheduled").length,
    draftCount:posts.filter(p=>p.status==="Draft").length,activeRulesCount:rules.filter(r=>r.status==="active").length,
    totalRepliesSent:rules.reduce((n,r)=>n+(number(r.stats?.totalRepliesSent) || 0),0),
    aiTokensUsed:"Unavailable",connectedChannelsCount:accounts.length},platformBreakdown,weeklyActivity,postingHeatmap,rangeDays:range,
    periodChange:{reach:compare("reach"),engagement:compare("engagement"),impressions:compare("impressions")}};
}
