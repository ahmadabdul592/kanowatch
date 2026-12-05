import crypto from 'node:crypto';
import fs from 'node:fs';
import multer from 'multer';
import { config } from '../config.js';

const ALLOWED = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

fs.mkdirSync(config.uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, config.uploadDir),
  filename: (_req, file, callback) => {
    const extension = ALLOWED[file.mimetype] || '';
    callback(null, `${crypto.randomUUID()}${extension}`);
  },
});

export const uploadEvidence = multer({
  storage,
  limits: {
    fileSize: config.maxVideoBytes,
    files: config.maxFiles,
    fields: 20,
  },
  fileFilter: (_req, file, callback) => {
    if (!ALLOWED[file.mimetype]) {
      return callback(
        new multer.MulterError('LIMIT_UNEXPECTED_FILE', `${file.originalname}: unsupported file type`),
      );
    }
    callback(null, true);
  },
});

/** Remove uploaded files after a failed validation so nothing dangles. */
export function removeUploadedFiles(files = []) {
  for (const file of files) {
    fs.promises.unlink(file.path).catch(() => {});
  }
}

/** Reject images above the image limit; returns an error message or null. */
export function checkFileSizes(files = []) {
  for (const file of files) {
    if (file.mimetype.startsWith('image/') && file.size > config.maxImageBytes) {
      return `${file.originalname} exceeds the 5 MB image limit.`;
    }
    if (file.mimetype.startsWith('video/') && file.size > config.maxVideoBytes) {
      return `${file.originalname} exceeds the 20 MB video limit.`;
    }
  }
  return null;
}
