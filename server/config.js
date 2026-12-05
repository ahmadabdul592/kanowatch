import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  rootDir,
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'kanowatch-development-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  databaseDir: path.resolve(rootDir, process.env.PGLITE_DIR || './data/pglite'),
  uploadDir: path.resolve(rootDir, process.env.UPLOAD_DIR || './uploads'),
  clientDist: path.join(rootDir, 'client', 'dist'),
  maxImageBytes: 5 * 1024 * 1024,
  maxVideoBytes: 20 * 1024 * 1024,
  maxFiles: 5,
};

config.isProduction = config.nodeEnv === 'production';
