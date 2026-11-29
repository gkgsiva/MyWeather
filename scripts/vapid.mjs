// Makes the key pair rain alerts need (the web version's Web Push):
//   node scripts/vapid.mjs
// Prints the two Heroku config vars. Keep the private key secret; never commit it.
import { generateKeyPairSync } from "node:crypto";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = privateKey.export({ format: "jwk" });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url");
console.log("Run this once, with your Heroku app's name:\n");
console.log(`heroku config:set -a <app> VAPID_PUBLIC_KEY=${pub} VAPID_PRIVATE_KEY=${jwk.d}`);
console.log("\nOptional (the address push services may contact):  VAPID_SUBJECT=mailto:you@example.com");
