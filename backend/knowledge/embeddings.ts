import type { KnowledgeChunk, KnowledgeDocCategory } from '../../shared/contracts/knowledge';
import { getGeminiClient } from '../ai/geminiClient';
import { BACKEND_CONFIG } from '../config';
import { loadKnowledgeStore, saveKnowledgeStore } from './store';

let embeddingBackfillInProgress = false;

const RU_STOP_WORDS = new Set([
  'для', 'или', 'при', 'без', 'над', 'под', 'про', 'как', 'что', 'это', 'все', 'его', 'еще',
  'так', 'где', 'они', 'она', 'оно', 'том', 'тем', 'той', 'через', 'после', 'если',
  'модели', 'модель', 'проект', 'проекта', 'млн', 'тыс', 'руб', 'год', 'кв',
]);

/**
 * Tokenizes Russian + Latin text into stems (4+ char prefix normalization for Russian morphology).
 */
export function tokenizeText(text: string): string[] {
  const clean = text
    .toLowerCase()
    .replace(/[^a-zа-яё0-9_]+/gi, ' ')
    .trim();
  if (!clean) return [];
  return clean
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !RU_STOP_WORDS.has(w))
    .map((w) => (w.length > 5 ? w.slice(0, Math.min(w.length - 1, 7)) : w));
}

export function lexicalSimilarity(queryTokens: string[], docText: string): number {
  if (queryTokens.length === 0) return 0;
  const docTokens = new Set(tokenizeText(docText));
  if (docTokens.size === 0) return 0;
  let hits = 0;
  const uniqueQ = Array.from(new Set(queryTokens));
  for (const qt of uniqueQ) {
    if (docTokens.has(qt)) {
      hits += 1;
    } else {
      for (const dt of docTokens) {
        if (qt.length >= 4 && (dt.startsWith(qt) || qt.startsWith(dt))) {
          hits += 0.7;
          break;
        }
      }
    }
  }
  return Math.min(1, hits / Math.max(2, Math.sqrt(uniqueQ.length * 3)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-9 ? dot / denom : 0;
}

/**
 * Generates vector embeddings via Gemini embedding model on the server.
 * Gracefully falls back to null vectors when API key is missing or transiently unavailable.
 */
export async function embedTextsSafe(texts: string[]): Promise<Array<number[] | null>> {
  if (texts.length === 0) return [];
  try {
    const ai = getGeminiClient();
    const results: Array<number[] | null> = [];
    const batchSize = 8;
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const res = await ai.models.embedContent({
        model: BACKEND_CONFIG.embeddingModel,
        contents: slice,
      });
      const embs = res.embeddings ?? [];
      for (let j = 0; j < slice.length; j++) {
        const vals = embs[j]?.values;
        results.push(Array.isArray(vals) && vals.length > 0 ? vals : null);
      }
    }
    return results;
  } catch (err) {
    console.warn(
      'Embedding call skipped (falling back to lexical scoring):',
      err instanceof Error ? err.message : err
    );
    return texts.map(() => null);
  }
}

/**
 * Lazily ensures existing chunks in the store have vector embeddings computed & persisted.
 */
export async function ensureChunkEmbeddings(): Promise<void> {
  if (embeddingBackfillInProgress) return;
  const store = loadKnowledgeStore();
  const missing = store.chunks.filter(
    (c) => !Array.isArray(c.embedding) || c.embedding.length === 0
  );
  if (missing.length === 0) return;

  embeddingBackfillInProgress = true;
  try {
    const texts = missing.map((c) => `${c.docName} | ${c.sectionTitle}\n${c.text}`);
    const vectors = await embedTextsSafe(texts);
    let updated = 0;
    missing.forEach((chunk, idx) => {
      const vec = vectors[idx];
      if (vec) {
        chunk.embedding = vec;
        updated++;
      }
    });
    if (updated > 0) {
      saveKnowledgeStore(store);
    }
  } finally {
    embeddingBackfillInProgress = false;
  }
}

/**
 * Splits a text document into semantic chunks (~600-900 chars) preserving headings.
 */
export function chunkDocumentText(
  docId: string,
  docName: string,
  category: KnowledgeDocCategory,
  rawText: string
): KnowledgeChunk[] {
  const paragraphs = rawText
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 15);

  const chunks: KnowledgeChunk[] = [];
  let currentTitle = 'Основное содержание';
  let buffer = '';

  const flush = () => {
    const clean = buffer.trim();
    if (clean.length < 20) return;
    chunks.push({
      id: `${docId}_ch_${chunks.length + 1}`,
      docId,
      docName,
      category,
      sectionTitle: currentTitle,
      text: clean.slice(0, 1200),
    });
    buffer = '';
  };

  for (const para of paragraphs) {
    const firstLine = para.split('\n')[0].trim();
    const isHeading =
      firstLine.startsWith('===') ||
      /^(Раздел|Глава|\d+\.\s+[А-ЯA-Z])/.test(firstLine) ||
      (firstLine.length < 75 && para.includes('\n'));

    if (isHeading && buffer.length > 180) {
      flush();
    }
    if (isHeading) {
      currentTitle = firstLine.replace(/^=+\s*|\s*=+$/g, '').slice(0, 80);
    }

    if (buffer.length + para.length > 850 && buffer.length > 120) {
      flush();
    }
    buffer = buffer ? `${buffer}\n${para}` : para;
  }
  flush();

  if (chunks.length === 0 && rawText.trim().length > 0) {
    chunks.push({
      id: `${docId}_ch_1`,
      docId,
      docName,
      category,
      sectionTitle: 'Извлеченный текст',
      text: rawText.trim().slice(0, 1200),
    });
  }

  return chunks.slice(0, 28);
}
