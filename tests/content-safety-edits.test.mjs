import test from "node:test";
import assert from "node:assert/strict";
import { extractCaptionEdit,previewCaptionEdit } from "../lib/contentSafetyEdits.mjs";
import { scanFingerprint } from "../lib/contentSafety.mjs";

test("a proposed edit changes only its matching excerpt in the caption",()=>{
  const caption = "Introducing our plan. Guaranteed results. Learn more.";
  const edit = { original:"Guaranteed results.",replacement:"Explore the available features." };
  assert.equal(previewCaptionEdit(caption,edit),"Introducing our plan. Explore the available features. Learn more.");
  assert.deepEqual(extractCaptionEdit("claims",{ risk:50,captionEdit:edit },caption),edit);
});

test("stale, repeated, overlapping, and malformed excerpts cannot be applied",()=>{
  assert.equal(previewCaptionEdit("new caption",{ original:"old caption",replacement:"revised" }),null);
  assert.equal(previewCaptionEdit("sale and sale",{ original:"sale",replacement:"event" }),null);
  assert.equal(previewCaptionEdit("aaa",{ original:"aa",replacement:"b" }),null);
  assert.equal(previewCaptionEdit("caption",{ original:"caption",replacement:"\0" }),null);
  assert.equal(previewCaptionEdit("caption",{ original:"caption",replacement:"x".repeat(601) }),null);
});

test("only risky caption findings offer edits and removal is supported",()=>{
  const captionEdit = { original:"Guaranteed results.",replacement:"" };
  assert.deepEqual(extractCaptionEdit("claims",{ risk:55,captionEdit },"Guaranteed results."),captionEdit);
  assert.equal(previewCaptionEdit("Guaranteed results.",captionEdit),"");
  assert.equal(extractCaptionEdit("quality",{ risk:55,captionEdit },"Guaranteed results."),null);
  assert.equal(extractCaptionEdit("claims",{ risk:12,captionEdit },"Guaranteed results."),null);
});

test("applying an edit requires a new approval fingerprint",()=>{
  const context = { title:"Launch",description:"Read about our plan. Guaranteed results.",tags:"launch",mediaFingerprint:"media-hash",brand:null,accountIds:["account"] };
  const description = previewCaptionEdit(context.description,{ original:"Guaranteed results.",replacement:"" });
  assert.notEqual(scanFingerprint(context),scanFingerprint({ ...context,description }));
});
