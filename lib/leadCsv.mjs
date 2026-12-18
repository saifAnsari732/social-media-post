export function parseLeadCsv(text) {
  if (typeof text!=="string" || text.length>1000000) throw new Error("CSV exceeds 1 MB.");
  text=text.replace(/^\uFEFF/,"");
  const rows=[]; let row=[], field="", quoted=false, closed=false;
  function endField() { row.push(field); field=""; closed=false; }
  function endRow() { endField(); if (row.some(v=>v.trim())) rows.push(row); row=[]; }
  for (let i=0;i<text.length;i++) {
    const ch=text[i];
    if (quoted) {
      if (ch==='"' && text[i+1]==='"') { field+='"'; i++; }
      else if (ch==='"') { quoted=false; closed=true; }
      else field+=ch;
    } else if (ch==='"' && !field && !closed) quoted=true;
    else if (ch===',') endField();
    else if (ch==='\n' || ch==='\r') { if (ch==='\r' && text[i+1]==='\n') i++; endRow(); }
    else if (closed || ch==='"') throw new Error("Invalid CSV quoting.");
    else field+=ch;
    if (rows.length>501) throw new Error("Import at most 500 leads.");
  }
  if (quoted) throw new Error("Unclosed CSV field.");
  if (field || row.length || closed) endRow();
  const headers=(rows.shift() || []).map(v=>v.trim().toLowerCase());
  if (!headers.includes("name") || !headers.includes("email") || rows.length>500) throw new Error("CSV needs name and email columns and at most 500 leads.");
  return rows.map(r=>Object.fromEntries(["name","email","phone"].map(k=>[k,(r[headers.indexOf(k)] || "").trim()])));
}
