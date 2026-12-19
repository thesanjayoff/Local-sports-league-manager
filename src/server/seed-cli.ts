import { getDb } from "./db.ts";
import { seedDemoData } from "./seed.ts";

const db = getDb();
const res = seedDemoData(db, process.argv.includes("--force"));
console.log(JSON.stringify(res, null, 2));
