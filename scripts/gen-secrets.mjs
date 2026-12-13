// Prints fresh secrets to paste into .env.local. Nothing is written to disk.
import { randomBytes } from "node:crypto";

console.log(`AUTH_SECRET=${randomBytes(32).toString("base64url")}`);
console.log(`ENCRYPTION_KEY=${randomBytes(32).toString("base64")}`);
console.log(`GOOGLE_GRANT_SALT=${randomBytes(32).toString("base64url")}`);
