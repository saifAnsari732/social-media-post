import { randomUUID } from "node:crypto";
import { graph } from "./social/meta.mjs";
import { encryptSecret, decryptSecret } from "./security/crypto.js";
import { importAdLeadToCrm } from "./adLeadCrm.mjs";

async function* batches(path, token, fields, after, request) {
  const seen = new Set();
  for (let i=0; i<500; i++) {
    seen.add(after);
    const result = await request(path, token, { params: { fields, limit: 100, after } });
    if (!Array.isArray(result?.data)) throw Error("Invalid Meta response");
    const next = result.paging?.next ? result.paging.cursors?.after : null;
    if (result.paging?.next && (!next || seen.has(next))) throw Error("Invalid Meta cursor");
    yield { data: result.data, next };
    if (!next) return;
    after = next;
  }
  throw Error("Meta pagination exceeds the supported limit.");
}

export async function syncSelectedPages(db, organizationId, pages, request=graph) {
  if (!organizationId) throw Error("Workspace required");
  let imported = 0;
  const errors = [];
  for (const [pageId, page] of pages) {
    try { imported += await syncPage(db, organizationId, pageId, page, request); }
    catch (error) { errors.push(error); }
  }
  if (errors.length) throw errors[0];
  return imported;
}

async function syncPage(db, organizationId, pageId, page, request) {
  const checkpoints = db.collection("meta_lead_checkpoints");
  let imported = 0;
    const policy = await db.collection("meta_lead_preferences").findOne({organizationId,pageId});
    if (policy?.forms?.length === 0) return 0;
    const missing = new Set(policy?.forms);
    for await (const batch of batches(pageId+"/leadgen_forms", page.access_token,"id,name",undefined,request)) {
      for (const form of batch.data) {
        if (!/^\d+$/.test(form.id) || (policy && !missing.delete(form.id))) continue;
        const key = { _id: organizationId+":"+pageId+":"+form.id, organizationId };
        const lease = randomUUID();
        let state;
        try {
          state = await checkpoints.findOneAndUpdate({...key,$or:[{until:{$exists:false}},{until:{$lte:new Date()}}]},
            {$set:{lease,pageId,formId:form.id,status:"running",until:new Date(Date.now()+300000)}},
            {upsert:true,returnDocument:"after"});
        } catch(e) { if(e.code===11000) throw Error("Sync already running"); throw e; }
        const save = async update => {
          if (!(await checkpoints.updateOne({...key,lease},update)).matchedCount) throw Error("Sync lease lost");
        };
        try {
          const cursor = state.cursor && state.revision===(policy?.revision??null) ? decryptSecret(state.cursor) : undefined;
          for await (const {data,next} of batches(form.id+"/leads",page.access_token,
            "id,created_time,field_data,ad_id,adset_id,campaign_id,form_id",cursor,request)) {
            const current = await db.collection("meta_lead_preferences").findOne({organizationId,pageId});
            if (current?.revision!==policy?.revision) throw Error("Selection changed");
            for (const lead of data) {
              if (!/^\d+$/.test(lead.id) || !Array.isArray(lead.field_data) || (lead.form_id && lead.form_id!==form.id)) throw Error("Invalid submission");
              const rowId = organizationId+":"+lead.id;
              const row = await db.collection("meta_ads_leads").findOneAndUpdate({_id:rowId,organizationId},
                {$setOnInsert:{pageId,formId:form.id,formName:form.name||"",campaign:lead.campaign_id||null,
                  submittedAt:lead.created_time||null,payload:encryptSecret(JSON.stringify(lead)),importedAt:new Date()}},
                {upsert:true,returnDocument:"after"});
              if(row.pageId!==pageId || (row.formId && row.formId!==form.id)) throw Error("Attribution conflict");
              const result = await importAdLeadToCrm(db,{organizationId,source:"Meta",rowId,
                payload:JSON.parse(decryptSecret(row.payload)),row:{...row,mapping:policy?.mapping}});
              imported += result.upsertedCount;
            }
            await save({$set:{cursor:next?encryptSecret(next):null,revision:policy?.revision??null,
              updatedAt:new Date(),until:new Date(Date.now()+300000)}});
          }
          await save({$set:{status:"completed",completedAt:new Date()},$unset:{lease:"",until:""}});
        } catch(e) {
          await save({$set:{status:"failed",updatedAt:new Date(),...(e.metaCode===100?{cursor:null}:{})},$unset:{lease:"",until:""}});
          throw e;
        }
      }
    }
    if(missing.size) throw Error("Selected form unavailable");
  return imported;
}
