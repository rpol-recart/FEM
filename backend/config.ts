import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const knowledgeDataDir = path.resolve(__dirname, 'data');

export const BACKEND_CONFIG = {
  serviceName: 'fem-lab-backend',
  port: Number(process.env.PORT ?? 3000),
  jsonBodyLimit: '15mb',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen',
  embeddingModel: process.env.GEMINI_EMBEDDING_MODEL?.trim() || 'gemini-embedding-2',
  userAgent: 'aistudio-build',
  knowledgeDataDir,
  knowledgeStorePath: path.join(knowledgeDataDir, 'knowledge-store.json'),
  maxFormulaLength: 1000,
  maxFormulaRecursionDepth: 64,
} as const;
