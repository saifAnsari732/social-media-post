import test from "node:test";
import assert from "node:assert/strict";
import nodemailer from "nodemailer";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { MongoClient } from "mongodb";
import { deliverOtp } from "../lib/otpDispatch.mjs";
import { emailTransport, sendSignupOtpEmail, sendEmailVerificationEmail } from "../lib/email.js";

const sample = { toEmail: "fixture@demo.example", otpCode: "370505" };
function setup(t) {
  const env = { ...process.env };
  Object.assign(process.env, {
    EMAIL_FROM: "Postflyr <noreply@demo.example>", RESEND_API_KEY: "fixture",
    SMTP_HOST: "smtp.demo.example", SMTP_USER: "qa", SMTP_PASS: "a b"
  });
  t.after(() => { process.env = env; });
  return t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async () => ({ messageId: "test", accepted: [sample.toEmail] })
  }));
}

test("Resend uses custom sender before SMTP and keeps codes out of subject lines", async t => {
  const smtp = setup(t);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, ...options });
    return Response.json({ id: "test" });
  });
  assert.equal(emailTransport(), "resend");
  assert.equal((await sendSignupOtpEmail(sample)).provider, "resend");
  assert.equal((await sendEmailVerificationEmail({ ...sample, expiresInHours: 0.25, verificationToken: "fixture" })).dispatched, true);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    const payload = JSON.parse(call.body);
    assert.equal(call.url, "https://api.resend.com/emails");
    assert.equal(call.redirect, "error");
    assert.ok(call.signal);
    assert.equal(payload.from, process.env.EMAIL_FROM);
    assert.ok(!payload.subject.includes(sample.otpCode));
    assert.ok(payload.text.includes(sample.otpCode) && payload.html.includes("15 minutes"));
  }
  assert.equal(smtp.mock.callCount(), 0);
});

test("unconfirmed delivery and reserved domains never report dispatch or duplicate emails", async t => {
  const smtp = setup(t);
  let response;
  const api = t.mock.method(globalThis, "fetch", async () => response());
  assert.equal((await sendSignupOtpEmail({ ...sample, toEmail: "qa@example.test" })).dispatched, false);
  assert.equal(api.mock.callCount(), 0);
  for (response of [() => Response.json({}), () => new Response("", {status:503}), () => {throw Error("private");}]) {
    const receipt = await sendSignupOtpEmail(sample);
    assert.equal(receipt.dispatched, false);
    assert.ok(!JSON.stringify(receipt).includes("private"));
  }
  assert.equal(smtp.mock.callCount(), 0);
});

test("explicit sender rejection falls back to SMTP without stripping spaces from custom passwords", async t => {
  const smtp = setup(t);
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 403 }));
  assert.equal((await sendSignupOtpEmail(sample)).provider, "smtp");
  assert.equal(smtp.mock.calls[0].arguments[0].auth.pass, "a b");
  process.env.EMAIL_FROM = "onboarding@resend.dev";
  assert.equal(emailTransport(), "smtp");
});

test("MongoDB serializes simultaneous sends and preserves the last accepted code on failure", async () => {
  const server = await MongoMemoryServer.create({ instance: { ip: "127.0.0.1" } });
  const client = new MongoClient(server.getUri());
  try {
    const collection = client.db("signup").collection("otp");
    const old = { email: sample.toEmail, otpHash: "last-code" };
    const next = { ...old, otpHash: "new-code" };
    const accepted = async () => ({ dispatched: true });
    await deliverOtp(collection, old, accepted);
    let release, started;
    const gate = new Promise(resolve => { release = resolve; });
    const ready = new Promise(resolve => { started = resolve; });
    const first = deliverOtp(collection, next, async () => { started(); await gate; return { dispatched: false }; });
    await ready;
    const result = await deliverOtp(collection, next, accepted);
    release();
    assert.equal(result.busy, true);
    assert.equal((await first).dispatched, false);
    assert.equal(await collection.countDocuments(old), 1);
    await assert.rejects(deliverOtp(collection, next, async () => { throw Error("timeout"); }));
    assert.equal(await collection.countDocuments(old), 1);
    await deliverOtp(collection, next, accepted);
    assert.equal(await collection.countDocuments(next), 1);
    assert.equal(await collection.countDocuments({dispatchId:{$exists:true}}), 0);
  } finally { await client.close(); await server.stop(); }
});
