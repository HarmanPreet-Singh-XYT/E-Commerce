import 'dotenv/config';
import { readdir, readFile } from 'fs/promises';
import path from 'path';
import { CONTENT_TYPES, UPLOAD_NAME } from '../lib/uploads';
import { getStorage, localStorage, uploadDir } from '../lib/storage';

/**
 * Copies pictures from the local UPLOAD_DIR into the S3 bucket, so a store that has been saving to disk can switch to S3
 * without losing anything. Safe to run again: files already in the bucket are skipped. Nothing is deleted locally.
 *   S3_BUCKET=my-bucket npm run uploads:to-s3 [-- --dry-run]
 */
const dry = process.argv.includes('--dry-run');
(async () => {
  const target = getStorage();
  if (target.kind !== 's3') throw new Error('Set S3_BUCKET (and the AWS credentials) first: this copies into S3.');
  if (!dry) await target.check();
  const names = (await readdir(uploadDir()).catch(() => [] as string[])).filter(n => UPLOAD_NAME.test(n));
  console.log(`${names.length} file(s) in ${localStorage().describe()} -> ${target.describe()}${dry ? ' (dry run)' : ''}`);
  let copied = 0, skipped = 0;
  for (const name of names) {
    if (await target.exists(name)) { skipped++; continue; }
    if (!dry) await target.put(name, await readFile(path.join(uploadDir(), name)), CONTENT_TYPES[name.split('.').pop() as string]);
    copied++;
  }
  console.log(`${dry ? 'Would copy' : 'Copied'} ${copied}, already there ${skipped}.`);
})().catch(e => { console.error(e.message); process.exitCode = 1; });
