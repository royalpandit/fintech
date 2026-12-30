// Uploads a Postgres dump to Cloudflare R2 and drops copies older than 30 days.
// Credentials are read from apps/admin/.env. Nothing secret is printed.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  S3Client,
  PutObjectCommand,
  ListObjectsV2Command,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

const envFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env");

function readEnv(file) {
  const out = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq);
    let value = trimmed.slice(eq + 1);
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

const env = readEnv(envFile);
const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/backup-db.mjs <dump-file>");
  process.exit(1);
}

const account = env.CLOUDFLARE_R2_ACCOUNT_ID;
const bucket = env.CLOUDFLARE_R2_BUCKET_NAME;
if (!account || !bucket || !env.CLOUDFLARE_R2_ACCESS_KEY_ID || !env.CLOUDFLARE_R2_SECRET_ACCESS_KEY) {
  console.error("R2 credentials are missing from .env");
  process.exit(1);
}

const client = new S3Client({
  region: "auto",
  endpoint: `https://${account}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: env.CLOUDFLARE_R2_ACCESS_KEY_ID,
    secretAccessKey: env.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
  },
});

const body = readFileSync(file);
const key = `backups/db/${path.basename(file)}`;
await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body }));
console.log(`uploaded ${key} (${body.length} bytes)`);

const listed = await client.send(
  new ListObjectsV2Command({ Bucket: bucket, Prefix: "backups/db/" }),
);
const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
for (const obj of listed.Contents ?? []) {
  if (!obj.Key || !obj.LastModified || obj.LastModified.getTime() >= cutoff) continue;
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: obj.Key }));
  console.log(`expired ${obj.Key}`);
}
