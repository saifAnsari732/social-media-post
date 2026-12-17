import { readFile } from "node:fs/promises";
import { sql } from "../lib/social/store.mjs";
const pool = sql();
try { await pool.query(await readFile(new URL("./migrations/001.sql",import.meta.url),"utf8")); }
finally { await pool.end(); }
