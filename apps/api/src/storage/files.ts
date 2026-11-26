import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Db } from '../db/pool.ts';

export interface SavedFile {
  storageKey: string;   // file name inside UPLOAD_DIR (random, never the user's file name)
  sizeBytes: number;
  sha256: string;
  isPdf: boolean;       // true if the file starts with the PDF magic bytes "%PDF-"
}

const PDF_MAGIC = Buffer.from('%PDF-');

// Streams an upload to disk in ONE pass while hashing it and checking its first bytes.
// The whole file is never held in memory, so a 25 MB upload costs ~64 KB of RAM.
export async function saveUpload(source: Readable, uploadDir: string): Promise<SavedFile> {
  await mkdir(uploadDir, { recursive: true });
  const storageKey = `${randomUUID()}.pdf`;
  const tmpPath = join(uploadDir, `${storageKey}.part`);

  const hash = createHash('sha256');
  let sizeBytes = 0;
  let head = Buffer.alloc(0);

  // A pass-through stream that "taps" each chunk on its way to the disk.
  const tap = new Transform({
    transform(chunk: Buffer, _enc, done) {
      hash.update(chunk);
      sizeBytes += chunk.length;
      if (head.length < PDF_MAGIC.length) head = Buffer.concat([head, chunk]).subarray(0, PDF_MAGIC.length);
      done(null, chunk);
    },
  });

  try {
    await pipeline(source, tap, createWriteStream(tmpPath));
  } catch (err) {
    await rm(tmpPath, { force: true });
    throw err;
  }

  // Written as ".part" first and renamed only when complete,
  // so a half-written file is never mistaken for a finished upload.
  await rename(tmpPath, join(uploadDir, storageKey));
  return { storageKey, sizeBytes, sha256: hash.digest('hex'), isPdf: head.equals(PDF_MAGIC) };
}

export const filePath = (uploadDir: string, storageKey: string) => join(uploadDir, storageKey);

export async function deleteFile(uploadDir: string, storageKey: string): Promise<void> {
  await rm(join(uploadDir, storageKey), { force: true });
}

// Copies a stored upload into its document row, so it survives a wiped disk (see migration 005).
export async function backupToDb(db: Db, uploadDir: string, documentId: string, storageKey: string): Promise<void> {
  const bytes = await readFile(filePath(uploadDir, storageKey));
  await db.query('UPDATE documents SET file_bytes = $1 WHERE id = $2', [bytes, documentId]);
}

// Returns the upload's path on disk, first restoring it from the database if the disk lost it
// (a container restart on a host without persistent storage).
export async function ensureLocalFile(db: Db, uploadDir: string, storageKey: string): Promise<string> {
  const path = filePath(uploadDir, storageKey);
  try {
    await access(path);
    return path;
  } catch {
    // not on disk: fall through to the database copy
  }
  const { rows } = await db.query<{ file_bytes: Buffer | null }>(
    'SELECT file_bytes FROM documents WHERE storage_key = $1', [storageKey]);
  const bytes = rows[0]?.file_bytes;
  if (bytes) {
    await mkdir(uploadDir, { recursive: true });
    const tmpPath = `${path}.restore-${randomUUID()}`;
    await writeFile(tmpPath, bytes);
    await rename(tmpPath, path); // atomic: concurrent readers never see a half-written file
  }
  return path; // if there was no copy either, the caller fails exactly as before
}
