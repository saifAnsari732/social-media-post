import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/security/session";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getAdAccounts } from "@/lib/db";
import { version } from "@/lib/social/meta.mjs";
import { isTrustedAppOrigin } from "@/lib/security/origin";
export const dynamic="force-dynamic";
export async function POST(req) {
  const auth=await requireAuth(req,{permission:PERMISSIONS.MANAGE_INTEGRATIONS});
  if (auth.error) return auth.error;
  const json=(body,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
  if (!isTrustedAppOrigin(req)) return json({error:"Invalid origin."},403);
  try {
    const form=await req.formData(), accountId=String(form.get("accountId") || ""), file=form.get("image");
    if (!/^act_\d+$/.test(accountId) || !file || typeof file.arrayBuffer!=="function" || file.size>1500000 || file.size<8)
      return json({error:"Select an account and a PNG or JPEG under 1.5 MB."},400);
    const bytes=Buffer.from(await file.arrayBuffer());
    const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpeg=bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    if (!png && !jpeg) return json({error:"Only PNG and JPEG images are supported."},400);
    const account=(await getAdAccounts(auth.userId,auth.organizationId)).find(a=>a.accountId===accountId && a.accessToken);
    if (!account) return json({error:"Ad account is not connected."},403);
    const upload=new FormData();
    upload.append("filename",new Blob([bytes],{type:png?"image/png":"image/jpeg"}),png?"image.png":"image.jpg");
    const response=await fetch("https://graph.facebook.com/"+version()+"/"+accountId+"/adimages",{
      method:"POST",headers:{Authorization:"Bearer "+account.accessToken},body:upload,redirect:"error",signal:AbortSignal.timeout(30000)
    });
    const data=await response.json();
    const hash=Object.values(data.images || {})[0]?.hash;
    if (!response.ok || !/^[a-f0-9]{32}$/i.test(hash || "")) return json({error:"Meta image upload failed."},502);
    return json({hash});
  } catch { return json({error:"Image upload failed."},502); }
}
