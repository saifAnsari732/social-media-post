import { MongoClient } from "mongodb";

const fallbackStore = globalThis.__postflyDevelopmentStore || {
  accounts: [
    {
      _id: "mock_meta_1",
      userId: "saif@example.com",
      platform: "instagram",
      name: "Saif Studio",
      accessToken: "demo-token",
      connectedAt: new Date().toISOString(),
      providerAccountId: "mock_meta_1"
    },
    {
      _id: "mock_fb_1",
      userId: "saif@example.com",
      platform: "facebook",
      name: "Saif Business Page",
      accessToken: "demo-token",
      connectedAt: new Date().toISOString(),
      providerAccountId: "mock_fb_1"
    }
  ],
  rules: [],
  conversations: [],
  posts: [],
  webhook_logs: [],
  settings: [{ _id: "default", geminiApiKey: "", theme: "dark" }]
};
if (process.env.NODE_ENV !== "production") globalThis.__postflyDevelopmentStore = fallbackStore;

const isMongoAvailable = Boolean(process.env.DATABASE_URL);

const matchesFilter = (item, filter = {}) => {
  if (!filter || typeof filter !== "object") return true;

  return Object.entries(filter).every(([key, value]) => {
    if (key === "$or" && Array.isArray(value)) {
      return value.some((subFilter) => matchesFilter(item, subFilter));
    }
    if (key === "$and" && Array.isArray(value)) {
      return value.every((subFilter) => matchesFilter(item, subFilter));
    }

    const itemValue = item?.[key];

    if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)) {
      if (value.$ne !== undefined && itemValue === value.$ne) return false;
      if (value.$in && Array.isArray(value.$in) && !value.$in.includes(itemValue)) return false;
      if (value.$nin && Array.isArray(value.$nin) && value.$nin.includes(itemValue)) return false;
      if (value.$exists !== undefined) {
        const exists = itemValue !== undefined;
        if (value.$exists ? !exists : exists) return false;
      }
      if (value.$gt !== undefined && !(itemValue > value.$gt)) return false;
      if (value.$gte !== undefined && !(itemValue >= value.$gte)) return false;
      if (value.$lt !== undefined && !(itemValue < value.$lt)) return false;
      if (value.$lte !== undefined && !(itemValue <= value.$lte)) return false;
      if (value.$regex !== undefined) {
        const re = value.$regex instanceof RegExp ? value.$regex : new RegExp(value.$regex, value.$options || "");
        if (!re.test(String(itemValue ?? ""))) return false;
      }
      const ops = ["$ne", "$in", "$nin", "$exists", "$gt", "$gte", "$lt", "$lte", "$regex", "$options"];
      if (Object.keys(value).some((k) => ops.includes(k))) return true;
    }

    if (itemValue && typeof itemValue === "object" && typeof itemValue.toString === "function" && value && typeof value.toString === "function") {
      return itemValue.toString() === value.toString();
    }

    return itemValue === value;
  });
};

const applyUpdateOps = (current, update, isInsert = false) => {
  const next = { ...current, ...(isInsert ? (update?.$setOnInsert || {}) : {}), ...(update?.$set || {}) };

  if (update?.$unset) {
    Object.keys(update.$unset).forEach((key) => {
      delete next[key];
    });
  }

  if (update?.$inc) {
    Object.entries(update.$inc).forEach(([key, amount]) => {
      next[key] = (Number(next[key]) || 0) + Number(amount);
    });
  }

  if (update?.$push) {
    Object.entries(update.$push).forEach(([key, value]) => {
      const source = Array.isArray(next[key]) ? next[key] : [];
      if (value && typeof value === "object" && Array.isArray(value.$each)) {
        next[key] = [...source, ...value.$each];
      } else {
        next[key] = Array.isArray(value) ? [...source, ...value] : [...source, value];
      }
    });
  }

  return next;
};

const toArrayFromCollection = (name, filter = {}, options = {}) => {
  const items = [...(fallbackStore[name] || [])].filter((item) => matchesFilter(item, filter));
  if (options.sort) {
    const [[sortKey, direction]] = Object.entries(options.sort);
    items.sort((a, b) => {
      const av = a?.[sortKey];
      const bv = b?.[sortKey];
      const result = (av || "") > (bv || "") ? 1 : -1;
      return direction === -1 ? -result : result;
    });
  }
  return items;
};

const fallbackDb = {
  collection(name) {
    return {
      find(filter = {}) {
        const createCursor = (options = {}, limitVal = null) => ({
          async *[Symbol.asyncIterator]() { yield* await this.toArray(); },
          sort(sortValue = {}) {
            return createCursor({ ...options, sort: sortValue }, limitVal);
          },
          limit(limitValue) {
            return createCursor(options, limitValue);
          },
          async toArray() {
            let res = toArrayFromCollection(name, filter, options);
            if (limitVal !== null && limitVal >= 0) {
              res = res.slice(0, limitVal);
            }
            return res;
          }
        });
        return createCursor();
      },
      async findOne(filter = {}) {
        return (fallbackStore[name] || []).find((item) => matchesFilter(item, filter)) || null;
      },
      async insertOne(doc) {
        const nextDoc = { ...doc, _id: doc._id || `mock_${name}_${Date.now()}_${Math.random().toString(16).slice(2)}` };
        fallbackStore[name] = [...(fallbackStore[name] || []), nextDoc];
        return { insertedId: nextDoc._id };
      },
      async updateOne(filter, update, options = {}) {
        const list = fallbackStore[name] || [];
        const idx = list.findIndex((item) => matchesFilter(item, filter));
        if (idx !== -1) {
          const next = applyUpdateOps(list[idx], update);
          fallbackStore[name] = list.map((item, i) => (i === idx ? next : item));
          return { matchedCount: 1, modifiedCount: 1, upsertedId: null };
        }

        if (options.upsert) {
          const base = {};
          Object.entries(filter || {}).forEach(([k, v]) => {
            if (!k.startsWith("$") && (typeof v !== "object" || v === null)) {
              base[k] = v;
            }
          });
          const upserted = applyUpdateOps(
            { _id: `mock_${name}_${Date.now()}_${Math.random().toString(16).slice(2)}`, ...base },
            update,
            true
          );
          fallbackStore[name] = [...list, upserted];
          return { matchedCount: 0, modifiedCount: 1, upsertedId: upserted._id };
        }

        return { matchedCount: 0, modifiedCount: 0, upsertedId: null };
      },
      async updateMany(filter, update) {
        let modifiedCount = 0;
        fallbackStore[name] = (fallbackStore[name] || []).map((item) => {
          if (matchesFilter(item, filter)) {
            modifiedCount++;
            return applyUpdateOps(item, update);
          }
          return item;
        });
        return { matchedCount: modifiedCount, modifiedCount };
      },
      async deleteOne(filter = {}) {
        const list = fallbackStore[name] || [];
        const idx = list.findIndex((item) => matchesFilter(item, filter));
        if (idx === -1) return { deletedCount: 0 };
        fallbackStore[name] = list.filter((_, i) => i !== idx);
        return { deletedCount: 1 };
      },
      async deleteMany(filter = {}) {
        const list = fallbackStore[name] || [];
        const remaining = list.filter((item) => !matchesFilter(item, filter));
        fallbackStore[name] = remaining;
        return { deletedCount: list.length - remaining.length };
      },
      async countDocuments(filter = {}) {
        return toArrayFromCollection(name, filter).length;
      }
    };
  },
  db() {
    return this;
  }
};

function ensureCoreIndexes(client) {
  if (globalThis.__postflyIndexesReady) return;
  globalThis.__postflyIndexesReady = true;
  const db = client.db("postfly");
  Promise.allSettled([
    db.collection("sessions").createIndex({ sessionId: 1 }),
    db.collection("sessions").createIndex({ userId: 1 }),
    db.collection("users").createIndex({ userId: 1 }),
    db.collection("users").createIndex({ email: 1 }),
    db.collection("refresh_tokens").createIndex({ tokenId: 1 }),
    db.collection("refresh_tokens").createIndex({ sessionId: 1 }),
    db.collection("organization_memberships").createIndex({ userId: 1, organizationId: 1 }),
    db.collection("organizations").createIndex({ organizationId: 1 }),
    db.collection("workspaces").createIndex({ organizationId: 1 }),
    db.collection("blocked_ips").createIndex({ ip: 1 }),
    db.collection("posts").createIndex({ userId: 1 }),
    db.collection("accounts").createIndex({ userId: 1, organizationId: 1 }),
    db.collection("rules").createIndex({ userId: 1 }),
    db.collection("razorpay_orders").createIndex({ orderId: 1 }),
    db.collection("razorpay_webhook_events").createIndex({ eventId: 1 }, { unique: true }),
    db.collection("billing_history").createIndex({ paymentId: 1 }),
    db.collection("billing_history").createIndex({ userId: 1, createdAt: -1 })
  ]).catch(() => {});
}

let clientPromise;

export function sharedMongoConnection(cache, connect) {
  if (!cache.__postflyMongoClientPromise) {
    const attempt = Promise.resolve().then(connect).catch(error => {
      if (cache.__postflyMongoClientPromise === attempt) delete cache.__postflyMongoClientPromise;
      throw error;
    });
    cache.__postflyMongoClientPromise = attempt;
  }
  return cache.__postflyMongoClientPromise;
}

if (isMongoAvailable) {
  const connect = async () => {
    const uri = process.env.DATABASE_URL;
    const client = new MongoClient(uri, {
      maxPoolSize: 20,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5000
    });
    try {
      const connected = await client.connect();
      ensureCoreIndexes(connected);
      return connected;
    } catch (error) {
      await client.close().catch(() => {});
      console.error("MongoDB connection failed", error?.name === "MongoServerSelectionError" ? "server selection" : "client initialization");
      throw error;
    }
  };
  // Resolve on each await so warm server instances can recover after an outage.
  clientPromise = {
    then: (resolve, reject) => sharedMongoConnection(globalThis, connect).then(resolve, reject),
    catch: reject => sharedMongoConnection(globalThis, connect).catch(reject),
    finally: callback => sharedMongoConnection(globalThis, connect).finally(callback)
  };
} else if (process.env.NODE_ENV === "production") {
  clientPromise = Promise.resolve({db() { throw new Error("DATABASE_URL is required in production."); }});
} else {
  clientPromise = Promise.resolve(fallbackDb);
}

export default clientPromise;
