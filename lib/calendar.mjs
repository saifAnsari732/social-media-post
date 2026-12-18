const pad=n=>String(n).padStart(2,"0");
export function localDay(date) {
  return [date.getFullYear(),pad(date.getMonth()+1),pad(date.getDate())].join("-");
}
export function localSlot(date) {
  return localDay(date)+"T"+pad(date.getHours())+":"+pad(date.getMinutes());
}
export function dateSpan(anchor,view) {
  const start=new Date(anchor);
  start.setHours(12,0,0,0);
  if(view==="Month") start.setDate(1);
  if(view!=="Day") start.setDate(start.getDate()-start.getDay());
  return Array.from({length:view==="Day"?1:view==="Week"?7:42},(_,index)=>{
    const day=new Date(start);
    day.setDate(day.getDate()+index);
    return day;
  });
}
export function scheduleSlots(start,count,minutes,now=Date.now()) {
  const date=new Date(start);
  if(!Number.isFinite(+date) || localSlot(date)!==start || +date<=now)
    throw new Error("Choose a valid future date and time.");
  if(!Number.isInteger(count)||count<1||count>25||!Number.isInteger(minutes)||minutes<1||minutes>10080)
    throw new Error("Select 1–25 posts and an interval from 1 to 10,080 minutes.");
  return Array.from({length:count},(_,i)=>new Date(+date+i*minutes*60000).toISOString());
}
