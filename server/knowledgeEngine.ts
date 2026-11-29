import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import ExcelJS from 'exceljs';
import { Type } from '@google/genai';
import { GEMINI_MODEL, getGeminiClient } from './geminiClient';
import {
  createInitialKnowledgeStore,
  KnowledgeStoreData,
} from './knowledgeSeed';
import type {
  ExtractedExcelFormula,
  KnowledgeChunk,
  KnowledgeCitation,
  KnowledgeDocCategory,
  KnowledgeDocument,
  KnowledgeQueryResponse,
  KnowledgeStorePublicView,
  OntologyEntity,
  OntologyEntityKind,
  OntologyRelation,
  OntologyRelationType,
  PastProjectRecord,
} from '../src/types/knowledge';
import type { FinancialProject } from '../src/types/model';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'knowledge-store.json');
const EMBEDDING_MODEL = 'gemini-embedding-2';

let cachedStore: KnowledgeStoreData | null = null;
let embeddingBackfillInProgress = false;

export function loadKnowledgeStore(): KnowledgeStoreData {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as KnowledgeStoreData;
      if (parsed && Array.isArray(parsed.documents) && Array.isArray(parsed.entities)) {
        cachedStore = parsed;
        return cachedStore;
      }
    }
  } catch (err) {
    console.warn('Knowledge store read failed, re-seeding:', err);
  }
  cachedStore = createInitialKnowledgeStore();
  saveKnowledgeStore(cachedStore);
  return cachedStore;
}

export function saveKnowledgeStore(store: KnowledgeStoreData): void {
  cachedStore = store;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Knowledge store write failed:', err);
  }
}

export function getPublicKnowledgeView(): KnowledgeStorePublicView {
  const store = loadKnowledgeStore();
  const chunksByDoc = new Map<string, KnowledgeChunk[]>();
  for (const ch of store.chunks) {
    const arr = chunksByDoc.get(ch.docId) ?? [];
    arr.push(ch);
    chunksByDoc.set(ch.docId, arr);
  }

  const documents: KnowledgeDocument[] = store.documents.map((doc) => {
    const docChunks = chunksByDoc.get(doc.id) ?? [];
    return {
      ...doc,
      chunkCount: docChunks.length,
      previewChunks: docChunks.slice(0, 8).map((c) => ({
        id: c.id,
        sectionTitle: c.sectionTitle,
        text: c.text,
      })),
    };
  });

  const embeddedChunksCount = store.chunks.filter(
    (c) => Array.isArray(c.embedding) && c.embedding.length > 0
  ).length;

  return {
    documents,
    entities: store.entities,
    relations: store.relations,
    pastProjects: store.pastProjects,
    stats: {
      documentsCount: store.documents.length,
      chunksCount: store.chunks.length,
      embeddedChunksCount,
      entitiesCount: store.entities.length,
      relationsCount: store.relations.length,
      pastProjectsCount: store.pastProjects.length,
    },
  };
}

/**
 * Tokenize Russian + Latin text into stems (4+ char prefix normalization for Russian morphology).
 */
function tokenize(text: string): string[] {
  const clean = text
    .toLowerCase()
    .replace(/[^a-zа-яё0-9_]+/gi, ' ')
    .trim();
  if (!clean) return [];
  const stop = new Set([
    'для', 'или', 'при', 'без', 'над', 'под', 'про', 'как', 'что', 'это', 'все', 'его', 'еще',
    'так', 'где', 'они', 'она', 'оно', 'том', 'тем', 'той', 'при', 'через', 'после', 'если',
    'модели', 'модель', 'проект', 'проекта', 'млн', 'тыс', 'руб', 'год', 'кв',
  ]);
  return clean
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stop.has(w))
    .map((w) => (w.length > 5 ? w.slice(0, Math.min(w.length - 1, 7)) : w));
}

function lexicalSimilarity(queryTokens: string[], docText: string): number {
  if (queryTokens.length === 0) return 0;
  const docTokens = new Set(tokenize(docText));
  if (docTokens.size === 0) return 0;
  let hits = 0;
  const uniqueQ = Array.from(new Set(queryTokens));
  for (const qt of uniqueQ) {
    if (docTokens.has(qt)) {
      hits += 1;
    } else {
      // Partial prefix match for compound Russian industry words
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

function cosineSimilarity(a: number[], b: number[]): number {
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
 * Generates real vector embeddings via Gemini gemini-embedding-2 on the server.
 * Gracefully returns null if API key is missing or transiently unavailable.
 */
async function embedTextsSafe(texts: string[]): Promise<Array<number[] | null>> {
  if (texts.length === 0) return [];
  try {
    const ai = getGeminiClient();
    const results: Array<number[] | null> = [];
    // Process sequentially in small chunks to avoid payload limits
    const batchSize = 8;
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const res = await ai.models.embedContent({
        model: EMBEDDING_MODEL,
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
    console.warn('Embedding call skipped (falling back to lexical scoring):', err instanceof Error ? err.message : err);
    return texts.map(() => null);
  }
}

/**
 * Lazily ensures existing chunks in the store have gemini-embedding-2 vectors computed & persisted.
 */
export async function ensureChunkEmbeddings(): Promise<void> {
  if (embeddingBackfillInProgress) return;
  const store = loadKnowledgeStore();
  const missing = store.chunks.filter((c) => !Array.isArray(c.embedding) || c.embedding.length === 0);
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
 * Real deterministic Excel (.xlsx) parser using exceljs.
 * Extracts all sheets, formatted rows, and live Excel formulas (=...).
 */
export async function parseExcelWorkbookBase64(
  base64Data: string,
  fileName: string
): Promise<{
  sheets: string[];
  extractedText: string;
  extractedFormulas: ExtractedExcelFormula[];
}> {
  const wb = new ExcelJS.Workbook();
  const buf = Buffer.from(base64Data, 'base64');
  // exceljs accepts Uint8Array/ArrayBuffer/Buffer
  await wb.xlsx.load(buf as unknown as ArrayBuffer);

  const sheets: string[] = [];
  const extractedFormulas: ExtractedExcelFormula[] = [];
  const textBlocks: string[] = [`EXCEL WORKBOOK: ${fileName}`];

  wb.eachSheet((ws) => {
    sheets.push(ws.name);
    textBlocks.push(`\n=== Лист: ${ws.name} ===`);
    let rowCount = 0;

    ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
      if (rowCount >= 85) return;
      const cellsOut: string[] = [];
      let rowLabel = '';

      row.eachCell({ includeEmpty: false }, (cell, colNum) => {
        if (colNum > 14) return;
        const val = cell.value;
        let display = '';

        if (val && typeof val === 'object' && 'formula' in val) {
          const formulaObj = val as { formula?: string; result?: unknown };
          const resStr =
            formulaObj.result !== undefined && formulaObj.result !== null
              ? String(
                  typeof formulaObj.result === 'number'
                    ? Number(formulaObj.result.toFixed(2))
                    : formulaObj.result
                )
              : '';
          display = `${resStr} [=${formulaObj.formula}]`.trim();
          if (formulaObj.formula && extractedFormulas.length < 40) {
            extractedFormulas.push({
              sheet: ws.name,
              cell: cell.address,
              label: rowLabel || `Строка ${rowNum}`,
              formula: `=${formulaObj.formula}`,
            });
          }
        } else if (val && typeof val === 'object' && 'richText' in val) {
          const rt = (val as { richText: Array<{ text: string }> }).richText;
          display = rt.map((r) => r.text).join('');
        } else if (val instanceof Date) {
          display = val.toISOString().slice(0, 10);
        } else if (typeof val === 'number') {
          display = Number.isInteger(val) ? String(val) : String(Number(val.toFixed(3)));
        } else if (val !== null && val !== undefined) {
          display = String(val).trim();
        }

        if (display) {
          if (colNum <= 2 && !rowLabel && !/^[\d.,\-+()%\s]+$/.test(display)) {
            rowLabel = display.slice(0, 64);
          }
          cellsOut.push(display);
        }
      });

      if (cellsOut.length > 0) {
        textBlocks.push(cellsOut.join(' | '));
        rowCount++;
      }
    });
  });

  return {
    sheets,
    extractedText: textBlocks.join('\n').slice(0, 28000),
    extractedFormulas,
  };
}

/**
 * Splits a text document into semantic chunks (~600-900 chars) preserving headings.
 */
function chunkDocumentText(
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

/**
 * Hybrid Knowledge Retrieval (Vector RAG + Ontology 1-hop Subgraph + Past Excel Projects Memory).
 * Used both by the interactive search console AND injected into every LLM agent prompt.
 */
export async function retrieveHybridKnowledge(
  query: string,
  project?: FinancialProject,
  topK = 5
): Promise<{
  searchResult: KnowledgeQueryResponse;
  promptContext: string;
  citations: KnowledgeCitation[];
}> {
  const store = loadKnowledgeStore();

  // Backfill embeddings for seed/new chunks in background or before scoring
  await ensureChunkEmbeddings();

  const projectContextParts: string[] = [];
  if (project) {
    projectContextParts.push(project.name, project.industry);
    project.parameters.slice(0, 12).forEach((p) => projectContextParts.push(p.name, p.id));
    project.capex.slice(0, 8).forEach((c) => projectContextParts.push(c.name, c.category));
    project.opex.slice(0, 8).forEach((o) => projectContextParts.push(o.name, o.formula));
  }

  const combinedQuery = `${query} ${projectContextParts.join(' ')}`.trim();
  const queryTokens = tokenize(combinedQuery);
  const directQueryTokens = tokenize(query);

  // 1. Vector + Lexical Hybrid RAG Search
  const [queryVec] = await embedTextsSafe([combinedQuery.slice(0, 1500)]);

  const scoredChunks = store.chunks.map((chunk) => {
    const lexDirect = lexicalSimilarity(directQueryTokens, `${chunk.sectionTitle} ${chunk.text}`);
    const lexFull = lexicalSimilarity(queryTokens, `${chunk.docName} ${chunk.sectionTitle} ${chunk.text}`);
    const lexScore = directQueryTokens.length > 0 ? lexDirect * 0.65 + lexFull * 0.35 : lexFull;

    let finalScore = lexScore;
    let matchMode: 'hybrid' | 'lexical' = 'lexical';

    if (queryVec && Array.isArray(chunk.embedding) && chunk.embedding.length === queryVec.length) {
      const cos = Math.max(0, cosineSimilarity(queryVec, chunk.embedding));
      finalScore = cos * 0.68 + lexScore * 0.32;
      matchMode = 'hybrid';
    }

    // Small priority boost for corporate methodology & letters
    if (chunk.category === 'methodology' || chunk.category === 'letter') {
      finalScore += 0.04;
    }

    return { chunk, score: finalScore, matchMode };
  });

  scoredChunks.sort((a, b) => b.score - a.score);
  const topChunks = scoredChunks.slice(0, topK).filter((x) => x.score > 0.08);

  // 2. Ontology Subgraph Retrieval (1-hop traversal + always-relevant corporate rules)
  const entityMap = new Map(store.entities.map((e) => [e.id, e]));
  const scoredEntities = store.entities.map((ent) => {
    const text = `${ent.name} ${ent.industry} ${ent.description} ${ent.dslFormulaTemplate ?? ''}`;
    let score = lexicalSimilarity(queryTokens, text);
    if (project && ent.industry.toLowerCase().includes(project.industry.toLowerCase().slice(0, 6))) {
      score += 0.25;
    }
    if (ent.kind === 'tax_rule') {
      score += 0.18; // Corporate tax & indexing rules are always high-value
    }
    return { ent, score };
  });
  scoredEntities.sort((a, b) => b.score - a.score);

  const seedEntityIds = new Set(
    scoredEntities
      .slice(0, 6)
      .filter((x) => x.score > 0.12)
      .map((x) => x.ent.id)
  );

  // 1-hop expansion along ontology edges
  const matchedRelationsRaw: OntologyRelation[] = [];
  const expandedEntityIds = new Set<string>(seedEntityIds);

  for (const rel of store.relations) {
    if (seedEntityIds.has(rel.sourceId) || seedEntityIds.has(rel.targetId)) {
      matchedRelationsRaw.push(rel);
      expandedEntityIds.add(rel.sourceId);
      expandedEntityIds.add(rel.targetId);
    }
  }

  const matchedEntities = Array.from(expandedEntityIds)
    .map((id) => entityMap.get(id))
    .filter((e): e is OntologyEntity => Boolean(e))
    .slice(0, 10);

  const matchedRelations = matchedRelationsRaw.slice(0, 10).map((r) => ({
    ...r,
    sourceName: entityMap.get(r.sourceId)?.name ?? r.sourceId,
    targetName: entityMap.get(r.targetId)?.name ?? r.targetId,
  }));

  // 3. Past Excel Projects Memory Retrieval
  const scoredProjects = store.pastProjects.map((pp) => {
    const text = `${pp.name} ${pp.industry} ${pp.keyBenchmarks.map((b) => b.metric).join(' ')} ${pp.lessonsLearned.join(' ')}`;
    let score = lexicalSimilarity(queryTokens, text);
    if (project && pp.industry.toLowerCase().includes(project.industry.toLowerCase().slice(0, 6))) {
      score += 0.35;
    }
    return { pp, score };
  });
  scoredProjects.sort((a, b) => b.score - a.score);
  const matchedPastProjects = scoredProjects
    .slice(0, 2)
    .filter((x) => x.score > 0.1)
    .map((x) => x.pp);

  // 4. Build concise, structured prompt context for LLM Agents
  const contextLines: string[] = [];

  if (matchedRelations.length > 0 || matchedEntities.length > 0) {
    contextLines.push('=== КОРПОРАТИВНАЯ ОНТОЛОГИЯ ВЗАИМОСВЯЗЕЙ И ПРАВИЛ ===');
    matchedRelations.forEach((r) => {
      contextLines.push(
        `- [${r.sourceName}] --(${r.label})--> [${r.targetName}]${r.formulaHint ? ` | Шаблон DSL: ${r.formulaHint}` : ''}`
      );
    });
    matchedEntities
      .filter((e) => e.dslFormulaTemplate || e.typicalRange || e.kind === 'tax_rule')
      .slice(0, 6)
      .forEach((e) => {
        contextLines.push(
          `• ${e.name}${e.typicalRange ? ` (${e.typicalRange})` : ''}: ${e.description}${e.dslFormulaTemplate ? ` | DSL: ${e.dslFormulaTemplate}` : ''}`
        );
      });
  }

  if (topChunks.length > 0) {
    contextLines.push('\n=== РЕЛЕВАНТНЫЕ ФРАГМЕНТЫ МЕТОДИЧЕК, ПИСЕМ И ДОКУМЕНТОВ (RAG) ===');
    topChunks.forEach((m, idx) => {
      contextLines.push(
        `[RAG #${idx + 1} | ${m.chunk.docName} — ${m.chunk.sectionTitle}]: ${m.chunk.text}`
      );
    });
  }

  if (matchedPastProjects.length > 0) {
    contextLines.push('\n=== ПАМЯТЬ ПРОШЛЫХ EXCEL-ПРОЕКТОВ (БЕНЧМАРКИ И УРОКИ) ===');
    matchedPastProjects.forEach((pp) => {
      const bm = pp.keyBenchmarks.map((b) => `${b.metric}: ${b.value} ${b.unit}`).join('; ');
      const formulas = pp.extractedFormulas
        .slice(0, 3)
        .map((f) => `${f.label}: ${f.formula}`)
        .join(' | ');
      contextLines.push(
        `- ${pp.name} (${pp.year}, ${pp.sourceFileName}): CAPEX ${pp.capexMln} млн ₽, Выручка ${pp.annualRevenueMln} млн ₽/г, EBITDA ${pp.ebitdaMarginPct}%, IRR ${pp.irrPct ?? '—'}%. Нормативы: ${bm}. Уроки: ${pp.lessonsLearned.join(' ')}${formulas ? `. Формулы Excel: ${formulas}` : ''}`
      );
    });
  }

  // Build citations for UI transparency
  const citations: KnowledgeCitation[] = [];
  topChunks.slice(0, 3).forEach((m) => {
    citations.push({
      kind: 'rag',
      title: m.chunk.sectionTitle,
      detail: m.chunk.text.slice(0, 140) + (m.chunk.text.length > 140 ? '…' : ''),
      source: m.chunk.docName,
      score: Math.round(Math.min(0.99, m.score) * 100),
    });
  });
  matchedRelations.slice(0, 2).forEach((r) => {
    citations.push({
      kind: 'ontology',
      title: `${r.sourceName} → ${r.targetName}`,
      detail: r.formulaHint ? `${r.label} (${r.formulaHint})` : r.label,
      source: r.sourceDocName ?? 'Онтология ФЭМ Лаб',
    });
  });
  matchedPastProjects.slice(0, 1).forEach((pp) => {
    citations.push({
      kind: 'past_project',
      title: pp.name,
      detail: `CAPEX ${pp.capexMln} млн ₽ · EBITDA ${pp.ebitdaMarginPct}% · IRR ${pp.irrPct ?? '—'}%`,
      source: pp.sourceFileName,
    });
  });

  return {
    searchResult: {
      query,
      ragMatches: topChunks.map((m) => ({
        chunkId: m.chunk.id,
        docName: m.chunk.docName,
        category: m.chunk.category,
        sectionTitle: m.chunk.sectionTitle,
        text: m.chunk.text,
        score: Math.round(Math.min(0.99, m.score) * 100),
        matchMode: m.matchMode,
      })),
      matchedEntities,
      matchedRelations,
      matchedPastProjects,
    },
    promptContext: contextLines.join('\n'),
    citations,
  };
}

/**
 * Ingests a new Knowledge Document (Excel past project, PDF methodology, TXT/email letter)
 * into the hybrid store:
 *  1) Parses .xlsx deterministically with exceljs (sheets + live formulas) or multimodal Gemini for PDF
 *  2) Extracts Ontology Entities, Ontology Relations, and Past Project KPIs/Benchmarks via Gemini JSON schema
 *  3) Chunks text and computes real vector embeddings with gemini-embedding-2
 *  4) Persists to disk
 */
export async function ingestKnowledgeDocument(params: {
  fileName: string;
  category: KnowledgeDocCategory;
  industry?: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
}): Promise<{
  document: KnowledgeDocument;
  addedEntities: OntologyEntity[];
  addedRelations: OntologyRelation[];
  addedPastProject: PastProjectRecord | null;
  chunksIndexed: number;
  embeddedCount: number;
}> {
  const store = loadKnowledgeStore();
  const ext = (params.fileName.split('.').pop() ?? 'txt').toLowerCase();
  const fileType: KnowledgeDocument['fileType'] =
    ext === 'xlsx' || ext === 'xls'
      ? 'xlsx'
      : ext === 'pdf'
        ? 'pdf'
        : ext === 'docx'
          ? 'docx'
          : ext === 'csv'
            ? 'csv'
            : 'txt';

  let extractedText = params.textContent ?? '';
  let sheets: string[] | undefined;
  let excelFormulas: ExtractedExcelFormula[] = [];

  if (fileType === 'xlsx' && params.base64Data) {
    const xl = await parseExcelWorkbookBase64(params.base64Data, params.fileName);
    sheets = xl.sheets;
    extractedText = xl.extractedText;
    excelFormulas = xl.extractedFormulas;
  }

  const ai = getGeminiClient();
  const existingEntitiesBrief = store.entities
    .slice(0, 25)
    .map((e) => `${e.id}: ${e.name} (${e.kind})`)
    .join('\n');

  const systemInstruction = `Ты — Инженер знаний и методолог ФЭМ Лаб (металлургия, горнодобыча, строительство, промышленное оборудование).
Твоя задача — извлечь структурированные знания из загруженного документа (методички, служебного письма или Excel-модели прошлого проекта) для корпоративной базы знаний:
1. summary: емкое резюме документа (2–3 предложения) на русском.
2. industry: отрасль (например «Металлургия», «Горнодобывающая отрасль», «Строительство», «Общекорпоративная методология»).
3. sections: разбей ключевой смысл документа на 2–6 самостоятельных смысловых блоков (sectionTitle + text) для векторного RAG-поиска, сохраняя все точные цифры, ставки, формулы и ограничения.
4. entities: извлеки до 6 новых или уточняемых узлов онтологии (equipment | process | driver | cost_item | tax_rule | benchmark). Если концепт совпадает с существующим ID — используй существующий ID.
5. relations: извлеки до 8 связей между узлами онтологии (sourceId -> targetId, relationType: drives | requires_opex | requires_capex | governed_by | benchmark_for | derived_from, label, formulaHint).
6. pastProject: если документ описывает реализованный или прошлый проект (особенно Excel-модель ФЭМ) — заполни hasPastProject=true и извлеки KPI (capexMln, annualRevenueMln, annualOpexMln, ebitdaMarginPct, irrPct, npvMln, paybackYears), keyBenchmarks и lessonsLearned. Если это методичка/письмо — hasPastProject=false.

Существующие узлы онтологии:
${existingEntitiesBrief}`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (
    params.base64Data &&
    params.mimeType &&
    fileType !== 'xlsx' &&
    !params.mimeType.startsWith('text/')
  ) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.base64Data,
      },
    });
  }

  parts.push({
    text: `Файл: ${params.fileName}
Категория: ${params.category}
Отрасль (если указана): ${params.industry || 'определи по тексту'}
${extractedText ? `\nСодержимое документа:\n${extractedText.slice(0, 24000)}` : 'Проанализируй приложенный бинарный документ.'}`,
  });

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: { parts },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          industry: { type: Type.STRING },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sectionTitle: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ['sectionTitle', 'text'],
            },
          },
          entities: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                name: { type: Type.STRING },
                kind: { type: Type.STRING },
                unit: { type: Type.STRING },
                typicalRange: { type: Type.STRING },
                dslFormulaTemplate: { type: Type.STRING },
                description: { type: Type.STRING },
              },
              required: ['id', 'name', 'kind', 'description'],
            },
          },
          relations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceId: { type: Type.STRING },
                targetId: { type: Type.STRING },
                relationType: { type: Type.STRING },
                label: { type: Type.STRING },
                formulaHint: { type: Type.STRING },
              },
              required: ['sourceId', 'targetId', 'relationType', 'label'],
            },
          },
          hasPastProject: { type: Type.BOOLEAN },
          pastProject: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              year: { type: Type.INTEGER },
              capexMln: { type: Type.NUMBER },
              annualRevenueMln: { type: Type.NUMBER },
              annualOpexMln: { type: Type.NUMBER },
              ebitdaMarginPct: { type: Type.NUMBER },
              irrPct: { type: Type.NUMBER },
              npvMln: { type: Type.NUMBER },
              paybackYears: { type: Type.NUMBER },
              keyBenchmarks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    metric: { type: Type.STRING },
                    value: { type: Type.STRING },
                    unit: { type: Type.STRING },
                  },
                  required: ['metric', 'value', 'unit'],
                },
              },
              lessonsLearned: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              extraFormulas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sheet: { type: Type.STRING },
                    cell: { type: Type.STRING },
                    label: { type: Type.STRING },
                    formula: { type: Type.STRING },
                  },
                  required: ['label', 'formula'],
                },
              },
            },
          },
        },
        required: ['summary', 'industry', 'sections', 'entities', 'relations', 'hasPastProject'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  const docId = `kb_doc_${Date.now()}`;
  const docIndustry = String(parsed.industry || params.industry || 'Промышленность');

  // Build RAG chunks (prefer structured sections + raw text fallback)
  let newChunks: KnowledgeChunk[] = [];
  if (Array.isArray(parsed.sections) && parsed.sections.length > 0) {
    newChunks = parsed.sections.slice(0, 14).map(
      (s: { sectionTitle?: string; text?: string }, idx: number) => ({
        id: `${docId}_ch_${idx + 1}`,
        docId,
        docName: params.fileName,
        category: params.category,
        sectionTitle: String(s.sectionTitle || `Фрагмент ${idx + 1}`),
        text: String(s.text || '').slice(0, 1400),
      })
    );
  }
  if (newChunks.length === 0 && extractedText) {
    newChunks = chunkDocumentText(docId, params.fileName, params.category, extractedText);
  }

  // Embed new chunks with gemini-embedding-2
  const vectors = await embedTextsSafe(
    newChunks.map((c) => `${c.docName} | ${c.sectionTitle}\n${c.text}`)
  );
  let embeddedCount = 0;
  newChunks.forEach((ch, idx) => {
    const v = vectors[idx];
    if (v) {
      ch.embedding = v;
      embeddedCount++;
    }
  });

  // Merge Ontology Entities
  const validKinds = new Set<OntologyEntityKind>([
    'equipment',
    'process',
    'driver',
    'cost_item',
    'tax_rule',
    'benchmark',
    'project_case',
  ]);
  const addedEntities: OntologyEntity[] = [];
  const existingEntityIds = new Set(store.entities.map((e) => e.id));

  for (const rawE of parsed.entities ?? []) {
    const cleanId = String(rawE.id || '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    if (!cleanId || !rawE.name) continue;

    if (existingEntityIds.has(cleanId)) {
      // Enrich existing entity if missing template/range
      const ex = store.entities.find((x) => x.id === cleanId);
      if (ex) {
        if (!ex.dslFormulaTemplate && rawE.dslFormulaTemplate) {
          ex.dslFormulaTemplate = String(rawE.dslFormulaTemplate);
        }
        if (!ex.typicalRange && rawE.typicalRange) {
          ex.typicalRange = String(rawE.typicalRange);
        }
      }
      continue;
    }

    const kind = validKinds.has(rawE.kind) ? (rawE.kind as OntologyEntityKind) : 'driver';
    const ent: OntologyEntity = {
      id: cleanId,
      name: String(rawE.name),
      kind,
      industry: docIndustry,
      unit: rawE.unit ? String(rawE.unit) : undefined,
      typicalRange: rawE.typicalRange ? String(rawE.typicalRange) : undefined,
      dslFormulaTemplate: rawE.dslFormulaTemplate ? String(rawE.dslFormulaTemplate) : undefined,
      description: String(rawE.description || rawE.name),
      sourceDocId: docId,
      sourceDocName: params.fileName,
    };
    store.entities.push(ent);
    existingEntityIds.add(cleanId);
    addedEntities.push(ent);
  }

  // Merge Ontology Relations
  const validRelTypes = new Set<OntologyRelationType>([
    'drives',
    'requires_opex',
    'requires_capex',
    'governed_by',
    'benchmark_for',
    'derived_from',
  ]);
  const addedRelations: OntologyRelation[] = [];

  for (const rawR of parsed.relations ?? []) {
    const src = String(rawR.sourceId || '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    const tgt = String(rawR.targetId || '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    if (!src || !tgt || src === tgt) continue;
    if (!existingEntityIds.has(src) || !existingEntityIds.has(tgt)) continue;
    const duplicate = store.relations.some(
      (r) => r.sourceId === src && r.targetId === tgt && r.label === rawR.label
    );
    if (duplicate) continue;

    const relType = validRelTypes.has(rawR.relationType)
      ? (rawR.relationType as OntologyRelationType)
      : 'drives';
    const rel: OntologyRelation = {
      id: `rel_${Date.now()}_${addedRelations.length}`,
      sourceId: src,
      targetId: tgt,
      relationType: relType,
      label: String(rawR.label || 'связан с'),
      formulaHint: rawR.formulaHint ? String(rawR.formulaHint) : undefined,
      sourceDocId: docId,
      sourceDocName: params.fileName,
    };
    store.relations.push(rel);
    addedRelations.push(rel);
  }

  // Merge Past Project Record (if Excel or historical case)
  let addedPastProject: PastProjectRecord | null = null;
  if (parsed.hasPastProject && parsed.pastProject && parsed.pastProject.name) {
    const pp = parsed.pastProject;
    const combinedFormulas: ExtractedExcelFormula[] =
      excelFormulas.length > 0
        ? excelFormulas.slice(0, 12)
        : Array.isArray(pp.extraFormulas)
          ? pp.extraFormulas.slice(0, 10).map((f: Record<string, unknown>) => ({
              sheet: String(f.sheet || 'OPEX'),
              cell: String(f.cell || '—'),
              label: String(f.label || 'Статья'),
              formula: String(f.formula || ''),
            }))
          : [];

    addedPastProject = {
      id: `past_${Date.now()}`,
      name: String(pp.name),
      year: Number(pp.year) || new Date().getFullYear(),
      industry: docIndustry,
      sourceDocId: docId,
      sourceFileName: params.fileName,
      sheets: sheets ?? ['Параметры', 'CAPEX', 'OPEX', 'CashFlow'],
      capexMln: Number(pp.capexMln) || 0,
      annualRevenueMln: Number(pp.annualRevenueMln) || 0,
      annualOpexMln: Number(pp.annualOpexMln) || 0,
      ebitdaMarginPct: Number(pp.ebitdaMarginPct) || 0,
      irrPct: typeof pp.irrPct === 'number' && Number.isFinite(pp.irrPct) ? pp.irrPct : null,
      npvMln: typeof pp.npvMln === 'number' && Number.isFinite(pp.npvMln) ? pp.npvMln : null,
      paybackYears:
        typeof pp.paybackYears === 'number' && Number.isFinite(pp.paybackYears)
          ? pp.paybackYears
          : null,
      keyBenchmarks: Array.isArray(pp.keyBenchmarks)
        ? pp.keyBenchmarks.slice(0, 8).map((b: Record<string, unknown>) => ({
            metric: String(b.metric || ''),
            value: String(b.value || ''),
            unit: String(b.unit || ''),
          }))
        : [],
      extractedFormulas: combinedFormulas,
      lessonsLearned: Array.isArray(pp.lessonsLearned)
        ? pp.lessonsLearned.map((l: unknown) => String(l)).filter(Boolean)
        : [],
      createdAt: new Date().toISOString().slice(0, 10),
    };
    store.pastProjects.unshift(addedPastProject);
  }

  const nowStr = new Date().toLocaleDateString('ru-RU');
  const newDoc: KnowledgeDocument = {
    id: docId,
    name: params.fileName,
    category: params.category,
    fileType,
    industry: docIndustry,
    uploadedAt: nowStr,
    summary: String(parsed.summary || 'Документ проиндексирован в базе знаний.'),
    chunkCount: newChunks.length,
    extractedEntitiesCount: addedEntities.length,
    extractedRelationsCount: addedRelations.length,
    sheets,
  };

  store.documents.unshift(newDoc);
  store.chunks.push(...newChunks);
  saveKnowledgeStore(store);

  return {
    document: newDoc,
    addedEntities,
    addedRelations,
    addedPastProject,
    chunksIndexed: newChunks.length,
    embeddedCount,
  };
}

export function addManualOntologyEntity(
  input: Omit<OntologyEntity, 'id'> & { id?: string }
): OntologyEntity {
  const store = loadKnowledgeStore();
  const cleanId = (
    input.id ||
    `ent_${input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 18)}_${Date.now().toString().slice(-4)}`
  )
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .toLowerCase();

  const entity: OntologyEntity = {
    ...input,
    id: cleanId,
    sourceDocName: input.sourceDocName || 'Ручная запись методолога',
  };
  store.entities.push(entity);
  saveKnowledgeStore(store);
  return entity;
}

export function addManualOntologyRelation(
  input: Omit<OntologyRelation, 'id'>
): OntologyRelation {
  const store = loadKnowledgeStore();
  const rel: OntologyRelation = {
    ...input,
    id: `rel_man_${Date.now()}`,
    sourceDocName: input.sourceDocName || 'Ручная связь методолога',
  };
  store.relations.push(rel);
  saveKnowledgeStore(store);
  return rel;
}

export function deleteKnowledgeDocument(docId: string): boolean {
  const store = loadKnowledgeStore();
  const before = store.documents.length;
  store.documents = store.documents.filter((d) => d.id !== docId);
  store.chunks = store.chunks.filter((c) => c.docId !== docId);
  store.pastProjects = store.pastProjects.filter((p) => p.sourceDocId !== docId);
  if (store.documents.length !== before) {
    saveKnowledgeStore(store);
    return true;
  }
  return false;
}

export function deleteOntologyRelation(relId: string): boolean {
  const store = loadKnowledgeStore();
  const before = store.relations.length;
  store.relations = store.relations.filter((r) => r.id !== relId);
  if (store.relations.length !== before) {
    saveKnowledgeStore(store);
    return true;
  }
  return false;
}

export interface ExcelSheetPreview {
  name: string;
  rowCount: number;
  formulaCount: number;
  previewRows: string[][];
}

export interface ExcelReviewDraft {
  fileName: string;
  summary: string;
  industry: string;
  sheets: ExcelSheetPreview[];
  workbookText: string;
  extractedFormulas: ExtractedExcelFormula[];
  pastProject: {
    name: string;
    year: number;
    capexMln: number;
    annualRevenueMln: number;
    annualOpexMln: number;
    ebitdaMarginPct: number;
    irrPct: number | null;
    npvMln: number | null;
    paybackYears: number | null;
    keyBenchmarks: Array<{ metric: string; value: string; unit: string }>;
    lessonsLearned: string[];
  };
  entities: Array<OntologyEntity & { selected: boolean }>;
  relations: Array<
    Omit<OntologyRelation, 'id'> & {
      id: string;
      sourceName: string;
      targetName: string;
      selected: boolean;
    }
  >;
  sections: Array<{ sectionTitle: string; text: string; selected: boolean }>;
}

async function parseExcelDetailed(
  base64Data: string,
  fileName: string
): Promise<{
  sheets: ExcelSheetPreview[];
  extractedText: string;
  extractedFormulas: ExtractedExcelFormula[];
}> {
  const wb = new ExcelJS.Workbook();
  const buf = Buffer.from(base64Data, 'base64');
  await wb.xlsx.load(buf as unknown as ArrayBuffer);

  const sheets: ExcelSheetPreview[] = [];
  const extractedFormulas: ExtractedExcelFormula[] = [];
  const textBlocks: string[] = [`EXCEL WORKBOOK: ${fileName}`];

  wb.eachSheet((ws) => {
    const previewRows: string[][] = [];
    let rowCount = 0;
    let formulaCount = 0;
    textBlocks.push(`\n=== Лист: ${ws.name} ===`);

    ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
      rowCount++;
      const cellsOut: string[] = [];
      let rowLabel = '';

      row.eachCell({ includeEmpty: false }, (cell, colNum) => {
        if (colNum > 10) return;
        const val = cell.value;
        let display = '';

        if (val && typeof val === 'object' && 'formula' in val) {
          formulaCount++;
          const fObj = val as { formula?: string; result?: unknown };
          const resStr =
            fObj.result !== undefined && fObj.result !== null
              ? String(
                  typeof fObj.result === 'number'
                    ? Number(fObj.result.toFixed(2))
                    : fObj.result
                )
              : '';
          display = `${resStr} [=${fObj.formula}]`.trim();
          if (fObj.formula && extractedFormulas.length < 40) {
            extractedFormulas.push({
              sheet: ws.name,
              cell: cell.address,
              label: rowLabel || `Строка ${rowNum}`,
              formula: `=${fObj.formula}`,
            });
          }
        } else if (val && typeof val === 'object' && 'richText' in val) {
          const rt = (val as { richText: Array<{ text: string }> }).richText;
          display = rt.map((r) => r.text).join('');
        } else if (val instanceof Date) {
          display = val.toISOString().slice(0, 10);
        } else if (typeof val === 'number') {
          display = Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
        } else if (val !== null && val !== undefined) {
          display = String(val).trim();
        }

        if (display) {
          if (colNum <= 2 && !rowLabel && !/^[\d.,\-+()%\s]+$/.test(display)) {
            rowLabel = display.slice(0, 64);
          }
          cellsOut.push(display);
        }
      });

      if (cellsOut.length > 0) {
        if (previewRows.length < 18) {
          previewRows.push(cellsOut.slice(0, 8));
        }
        if (rowCount <= 85) {
          textBlocks.push(cellsOut.join(' | '));
        }
      }
    });

    sheets.push({
      name: ws.name,
      rowCount,
      formulaCount,
      previewRows,
    });
  });

  return {
    sheets,
    extractedText: textBlocks.join('\n').slice(0, 26000),
    extractedFormulas,
  };
}

/**
 * Step 1 of Collaborative Excel Dissection:
 * Parses .xlsx / .csv / text, extracts live formulas & sheet previews, and asks Gemini
 * to prepare an editable draft + 2-3 clarifying questions for the financier.
 */
export async function analyzeExcelProjectDraft(params: {
  fileName: string;
  base64Data?: string;
  textContent?: string;
}): Promise<{
  draft: ExcelReviewDraft;
  agentReply: string;
  agentQuestions: string[];
}> {
  const store = loadKnowledgeStore();
  const ext = (params.fileName.split('.').pop() ?? 'xlsx').toLowerCase();

  let sheets: ExcelSheetPreview[] = [];
  let workbookText = params.textContent ?? '';
  let extractedFormulas: ExtractedExcelFormula[] = [];

  if ((ext === 'xlsx' || ext === 'xls') && params.base64Data) {
    const parsedXl = await parseExcelDetailed(params.base64Data, params.fileName);
    sheets = parsedXl.sheets;
    workbookText = parsedXl.extractedText;
    extractedFormulas = parsedXl.extractedFormulas;
  } else if (workbookText) {
    // Parse text/CSV pseudo-sheets for preview
    const sheetBlocks = workbookText.split(/===\s*Лист:\s*([^=]+)===/g);
    if (sheetBlocks.length > 1) {
      for (let i = 1; i < sheetBlocks.length; i += 2) {
        const sName = sheetBlocks[i].trim();
        const body = (sheetBlocks[i + 1] ?? '').trim();
        const lines = body
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        sheets.push({
          name: sName,
          rowCount: lines.length,
          formulaCount: lines.filter((l) => l.includes('=')).length,
          previewRows: lines.slice(0, 14).map((l) => l.split(/\s*\|\s*|\t|;/).slice(0, 7)),
        });
      }
    } else {
      const lines = workbookText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      sheets.push({
        name: 'Данные таблицы',
        rowCount: lines.length,
        formulaCount: lines.filter((l) => l.includes('=')).length,
        previewRows: lines.slice(0, 16).map((l) => l.split(/[,;\t|]/).slice(0, 7)),
      });
    }
  }

  const ai = getGeminiClient();
  const existingEntitiesBrief = store.entities
    .slice(0, 25)
    .map((e) => `${e.id}: ${e.name} (${e.kind})`)
    .join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: `Разбери Excel-таблицу прошлого проекта «${params.fileName}» вместе с финансистом.\n\nСОДЕРЖИМОЕ ТАБЛИЦЫ:\n${workbookText.slice(0, 24000)}`,
    config: {
      systemInstruction: `Ты — Агент-методолог ФЭМ Лаб. Ты разбираешь загруженную Excel-таблицу ПРОШЛОГО проекта ВМЕСТЕ с финансистом, чтобы затем сохранить проверенные знания (бенчмарки, формулы, связи онтологии и уроки) для будущих проектов.
Верни:
- agentReply: краткий дружелюбный деловой разбор структуры листов Excel, какие ключевые KPI и драйверы ты увидел (3–4 предложения на русском).
- agentQuestions: 2–3 конкретных уточняющих вопроса финансисту (например: цены с НДС или без НДС, какие статьи OPEX являются обязательными стандартами для новых проектов, были ли отклонения план-факт/задержки).
- summary, industry, pastProject (name, year, capexMln, annualRevenueMln, annualOpexMln, ebitdaMarginPct, irrPct, npvMln, paybackYears, keyBenchmarks[], lessonsLearned[], extraFormulas[]).
- entities: до 6 ключевых узлов онтологии (equipment | process | driver | cost_item | tax_rule | benchmark). Используй существующие ID если совпадают.
- relations: до 8 связей онтологии между узлами (drives | requires_opex | requires_capex | governed_by | benchmark_for | derived_from) с готовыми шаблонами formulaHint в DSL ФЭМ Лаб.
- sections: 2–5 смысловых фрагментов (sectionTitle + text) для векторного RAG.

Существующие узлы онтологии:
${existingEntitiesBrief}`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          agentReply: { type: Type.STRING },
          agentQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          summary: { type: Type.STRING },
          industry: { type: Type.STRING },
          pastProject: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              year: { type: Type.INTEGER },
              capexMln: { type: Type.NUMBER },
              annualRevenueMln: { type: Type.NUMBER },
              annualOpexMln: { type: Type.NUMBER },
              ebitdaMarginPct: { type: Type.NUMBER },
              irrPct: { type: Type.NUMBER },
              npvMln: { type: Type.NUMBER },
              paybackYears: { type: Type.NUMBER },
              keyBenchmarks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    metric: { type: Type.STRING },
                    value: { type: Type.STRING },
                    unit: { type: Type.STRING },
                  },
                  required: ['metric', 'value', 'unit'],
                },
              },
              lessonsLearned: { type: Type.ARRAY, items: { type: Type.STRING } },
              extraFormulas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sheet: { type: Type.STRING },
                    cell: { type: Type.STRING },
                    label: { type: Type.STRING },
                    formula: { type: Type.STRING },
                  },
                  required: ['label', 'formula'],
                },
              },
            },
            required: ['name'],
          },
          entities: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                name: { type: Type.STRING },
                kind: { type: Type.STRING },
                unit: { type: Type.STRING },
                typicalRange: { type: Type.STRING },
                dslFormulaTemplate: { type: Type.STRING },
                description: { type: Type.STRING },
              },
              required: ['id', 'name', 'kind', 'description'],
            },
          },
          relations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceId: { type: Type.STRING },
                targetId: { type: Type.STRING },
                relationType: { type: Type.STRING },
                label: { type: Type.STRING },
                formulaHint: { type: Type.STRING },
              },
              required: ['sourceId', 'targetId', 'relationType', 'label'],
            },
          },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sectionTitle: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ['sectionTitle', 'text'],
            },
          },
        },
        required: [
          'agentReply',
          'agentQuestions',
          'summary',
          'industry',
          'pastProject',
          'entities',
          'relations',
          'sections',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  const industry = String(parsed.industry || 'Промышленность');
  const validKinds = new Set<OntologyEntityKind>([
    'equipment',
    'process',
    'driver',
    'cost_item',
    'tax_rule',
    'benchmark',
    'project_case',
  ]);
  const validRelTypes = new Set<OntologyRelationType>([
    'drives',
    'requires_opex',
    'requires_capex',
    'governed_by',
    'benchmark_for',
    'derived_from',
  ]);

  const draftEntities: ExcelReviewDraft['entities'] = (parsed.entities ?? []).map(
    (e: Record<string, unknown>, idx: number) => ({
      id:
        String(e.id || `ent_xl_${idx}`)
          .replace(/[^a-zA-Z0-9_]/g, '_')
          .toLowerCase() || `ent_xl_${idx}`,
      name: String(e.name || `Узел ${idx + 1}`),
      kind: validKinds.has(String(e.kind) as OntologyEntityKind)
        ? (String(e.kind) as OntologyEntityKind)
        : 'driver',
      industry,
      unit: e.unit ? String(e.unit) : undefined,
      typicalRange: e.typicalRange ? String(e.typicalRange) : undefined,
      dslFormulaTemplate: e.dslFormulaTemplate ? String(e.dslFormulaTemplate) : undefined,
      description: String(e.description || e.name || ''),
      sourceDocName: params.fileName,
      selected: true,
    })
  );

  const nameLookup = new Map<string, string>();
  store.entities.forEach((e) => nameLookup.set(e.id, e.name));
  draftEntities.forEach((e) => nameLookup.set(e.id, e.name));

  const draftRelations: ExcelReviewDraft['relations'] = (parsed.relations ?? []).map(
    (r: Record<string, unknown>, idx: number) => {
      const sourceId = String(r.sourceId || '')
        .replace(/[^a-zA-Z0-9_]/g, '_')
        .toLowerCase();
      const targetId = String(r.targetId || '')
        .replace(/[^a-zA-Z0-9_]/g, '_')
        .toLowerCase();
      return {
        id: `draft_rel_${idx}_${Date.now()}`,
        sourceId,
        targetId,
        sourceName: nameLookup.get(sourceId) ?? sourceId,
        targetName: nameLookup.get(targetId) ?? targetId,
        relationType: validRelTypes.has(String(r.relationType) as OntologyRelationType)
          ? (String(r.relationType) as OntologyRelationType)
          : 'drives',
        label: String(r.label || 'связан с'),
        formulaHint: r.formulaHint ? String(r.formulaHint) : undefined,
        sourceDocName: params.fileName,
        selected: true,
      };
    }
  );

  const pp = parsed.pastProject ?? {};
  const formulas: ExtractedExcelFormula[] =
    extractedFormulas.length > 0
      ? extractedFormulas.slice(0, 15)
      : Array.isArray(pp.extraFormulas)
        ? pp.extraFormulas.slice(0, 12).map((f: Record<string, unknown>) => ({
            sheet: String(f.sheet || 'OPEX'),
            cell: String(f.cell || '—'),
            label: String(f.label || 'Статья'),
            formula: String(f.formula || ''),
          }))
        : [];

  const draft: ExcelReviewDraft = {
    fileName: params.fileName,
    summary: String(parsed.summary || 'Excel-модель прошлого проекта разобрана.'),
    industry,
    sheets,
    workbookText: workbookText.slice(0, 20000),
    extractedFormulas: formulas,
    pastProject: {
      name: String(pp.name || params.fileName.replace(/\.[^.]+$/, '')),
      year: Number(pp.year) || new Date().getFullYear(),
      capexMln: Number(pp.capexMln) || 0,
      annualRevenueMln: Number(pp.annualRevenueMln) || 0,
      annualOpexMln: Number(pp.annualOpexMln) || 0,
      ebitdaMarginPct: Number(pp.ebitdaMarginPct) || 0,
      irrPct: typeof pp.irrPct === 'number' && Number.isFinite(pp.irrPct) ? pp.irrPct : null,
      npvMln: typeof pp.npvMln === 'number' && Number.isFinite(pp.npvMln) ? pp.npvMln : null,
      paybackYears:
        typeof pp.paybackYears === 'number' && Number.isFinite(pp.paybackYears)
          ? pp.paybackYears
          : null,
      keyBenchmarks: Array.isArray(pp.keyBenchmarks)
        ? pp.keyBenchmarks.map((b: Record<string, unknown>) => ({
            metric: String(b.metric || ''),
            value: String(b.value || ''),
            unit: String(b.unit || ''),
          }))
        : [],
      lessonsLearned: Array.isArray(pp.lessonsLearned)
        ? pp.lessonsLearned.map((l: unknown) => String(l)).filter(Boolean)
        : [],
    },
    entities: draftEntities,
    relations: draftRelations,
    sections: (parsed.sections ?? []).map((s: Record<string, unknown>) => ({
      sectionTitle: String(s.sectionTitle || 'Фрагмент Excel'),
      text: String(s.text || ''),
      selected: true,
    })),
  };

  return {
    draft,
    agentReply: String(parsed.agentReply || 'Структура Excel-книги разобрана. Проверьте извлеченные показатели и ответьте на уточнения.'),
    agentQuestions: Array.isArray(parsed.agentQuestions)
      ? parsed.agentQuestions.map((q: unknown) => String(q)).filter(Boolean)
      : [],
  };
}

/**
 * Step 2 of Collaborative Excel Dissection:
 * User discusses corrections/clarifications with the Agent; Agent updates the draft JSON cleanly.
 */
export async function refineExcelProjectDraft(params: {
  draft: ExcelReviewDraft;
  userMessage: string;
  history?: Array<{ sender: 'user' | 'agent'; text: string }>;
}): Promise<{
  updatedDraft: ExcelReviewDraft;
  agentReply: string;
}> {
  const ai = getGeminiClient();
  const store = loadKnowledgeStore();

  const compactDraft = {
    fileName: params.draft.fileName,
    summary: params.draft.summary,
    industry: params.draft.industry,
    pastProject: params.draft.pastProject,
    entities: params.draft.entities,
    relations: params.draft.relations.map((r) => ({
      sourceId: r.sourceId,
      targetId: r.targetId,
      relationType: r.relationType,
      label: r.label,
      formulaHint: r.formulaHint,
      selected: r.selected,
    })),
    sections: params.draft.sections,
  };

  const recentHist = (params.history ?? [])
    .slice(-6)
    .map((h) => `${h.sender === 'user' ? 'Финансист' : 'Агент'}: ${h.text}`)
    .join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: `ТЕКУЩИЙ ЧЕРНОВИК РАЗБОРА EXCEL (JSON):
${JSON.stringify(compactDraft)}

ИСХОДНЫЕ ДАННЫЕ EXCEL (фрагмент):
${params.draft.workbookText.slice(0, 12000)}

ИСТОРИЯ ОБСУЖДЕНИЯ:
${recentHist || 'Нет'}

УТОЧНЕНИЕ ФИНАНСИСТА:
${params.userMessage}`,
    config: {
      systemInstruction: `Ты — Агент-методолог ФЭМ Лаб. Финансист внес уточнение или правку в совместный разбор Excel-модели прошлого проекта.
Твоя задача:
1. Аккуратно применить все пожелания финансиста к черновику (пересчитать CAPEX/выручку без НДС если указано, добавить/исправить уроки, нормативы, узлы онтологии, связи и DSL-формулы, фрагменты RAG).
2. Сохранить без потерь все нетронутые поля черновика.
3. Вернуть обновленный черновик и краткий отчет agentReply на русском языке о том, что именно обновлено.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          agentReply: { type: Type.STRING },
          summary: { type: Type.STRING },
          industry: { type: Type.STRING },
          pastProject: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              year: { type: Type.INTEGER },
              capexMln: { type: Type.NUMBER },
              annualRevenueMln: { type: Type.NUMBER },
              annualOpexMln: { type: Type.NUMBER },
              ebitdaMarginPct: { type: Type.NUMBER },
              irrPct: { type: Type.NUMBER },
              npvMln: { type: Type.NUMBER },
              paybackYears: { type: Type.NUMBER },
              keyBenchmarks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    metric: { type: Type.STRING },
                    value: { type: Type.STRING },
                    unit: { type: Type.STRING },
                  },
                  required: ['metric', 'value', 'unit'],
                },
              },
              lessonsLearned: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['name'],
          },
          entities: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                name: { type: Type.STRING },
                kind: { type: Type.STRING },
                unit: { type: Type.STRING },
                typicalRange: { type: Type.STRING },
                dslFormulaTemplate: { type: Type.STRING },
                description: { type: Type.STRING },
                selected: { type: Type.BOOLEAN },
              },
              required: ['id', 'name', 'kind', 'description'],
            },
          },
          relations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceId: { type: Type.STRING },
                targetId: { type: Type.STRING },
                relationType: { type: Type.STRING },
                label: { type: Type.STRING },
                formulaHint: { type: Type.STRING },
                selected: { type: Type.BOOLEAN },
              },
              required: ['sourceId', 'targetId', 'relationType', 'label'],
            },
          },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sectionTitle: { type: Type.STRING },
                text: { type: Type.STRING },
                selected: { type: Type.BOOLEAN },
              },
              required: ['sectionTitle', 'text'],
            },
          },
        },
        required: ['agentReply', 'summary', 'industry', 'pastProject', 'entities', 'relations', 'sections'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  const industry = String(parsed.industry || params.draft.industry);
  const validKinds = new Set<OntologyEntityKind>([
    'equipment',
    'process',
    'driver',
    'cost_item',
    'tax_rule',
    'benchmark',
    'project_case',
  ]);
  const validRelTypes = new Set<OntologyRelationType>([
    'drives',
    'requires_opex',
    'requires_capex',
    'governed_by',
    'benchmark_for',
    'derived_from',
  ]);

  const entities: ExcelReviewDraft['entities'] = (parsed.entities ?? []).map(
    (e: Record<string, unknown>, idx: number) => ({
      id:
        String(e.id || `ent_xl_${idx}`)
          .replace(/[^a-zA-Z0-9_]/g, '_')
          .toLowerCase() || `ent_xl_${idx}`,
      name: String(e.name || `Узел ${idx + 1}`),
      kind: validKinds.has(String(e.kind) as OntologyEntityKind)
        ? (String(e.kind) as OntologyEntityKind)
        : 'driver',
      industry,
      unit: e.unit ? String(e.unit) : undefined,
      typicalRange: e.typicalRange ? String(e.typicalRange) : undefined,
      dslFormulaTemplate: e.dslFormulaTemplate ? String(e.dslFormulaTemplate) : undefined,
      description: String(e.description || e.name || ''),
      sourceDocName: params.draft.fileName,
      selected: e.selected !== false,
    })
  );

  const nameLookup = new Map<string, string>();
  store.entities.forEach((e) => nameLookup.set(e.id, e.name));
  entities.forEach((e) => nameLookup.set(e.id, e.name));

  const relations: ExcelReviewDraft['relations'] = (parsed.relations ?? []).map(
    (r: Record<string, unknown>, idx: number) => {
      const sourceId = String(r.sourceId || '')
        .replace(/[^a-zA-Z0-9_]/g, '_')
        .toLowerCase();
      const targetId = String(r.targetId || '')
        .replace(/[^a-zA-Z0-9_]/g, '_')
        .toLowerCase();
      return {
        id: `draft_rel_ref_${idx}_${Date.now()}`,
        sourceId,
        targetId,
        sourceName: nameLookup.get(sourceId) ?? sourceId,
        targetName: nameLookup.get(targetId) ?? targetId,
        relationType: validRelTypes.has(String(r.relationType) as OntologyRelationType)
          ? (String(r.relationType) as OntologyRelationType)
          : 'drives',
        label: String(r.label || 'связан с'),
        formulaHint: r.formulaHint ? String(r.formulaHint) : undefined,
        sourceDocName: params.draft.fileName,
        selected: r.selected !== false,
      };
    }
  );

  const pp = parsed.pastProject ?? params.draft.pastProject;

  return {
    agentReply: String(parsed.agentReply || 'Черновик разбора обновлен с учетом ваших уточнений.'),
    updatedDraft: {
      ...params.draft,
      summary: String(parsed.summary || params.draft.summary),
      industry,
      pastProject: {
        name: String(pp.name || params.draft.pastProject.name),
        year: Number(pp.year) || params.draft.pastProject.year,
        capexMln: Number(pp.capexMln) || 0,
        annualRevenueMln: Number(pp.annualRevenueMln) || 0,
        annualOpexMln: Number(pp.annualOpexMln) || 0,
        ebitdaMarginPct: Number(pp.ebitdaMarginPct) || 0,
        irrPct: typeof pp.irrPct === 'number' && Number.isFinite(pp.irrPct) ? pp.irrPct : null,
        npvMln: typeof pp.npvMln === 'number' && Number.isFinite(pp.npvMln) ? pp.npvMln : null,
        paybackYears:
          typeof pp.paybackYears === 'number' && Number.isFinite(pp.paybackYears)
            ? pp.paybackYears
            : null,
        keyBenchmarks: Array.isArray(pp.keyBenchmarks)
          ? pp.keyBenchmarks.map((b: Record<string, unknown>) => ({
              metric: String(b.metric || ''),
              value: String(b.value || ''),
              unit: String(b.unit || ''),
            }))
          : params.draft.pastProject.keyBenchmarks,
        lessonsLearned: Array.isArray(pp.lessonsLearned)
          ? pp.lessonsLearned.map((l: unknown) => String(l)).filter(Boolean)
          : params.draft.pastProject.lessonsLearned,
      },
      entities,
      relations,
      sections: (parsed.sections ?? []).map((s: Record<string, unknown>) => ({
        sectionTitle: String(s.sectionTitle || 'Фрагмент Excel'),
        text: String(s.text || ''),
        selected: s.selected !== false,
      })),
    },
  };
}

/**
 * Step 3 of Collaborative Excel Dissection:
 * Commits the user-reviewed Past Excel Project, selected Ontology entities/relations,
 * and embedded RAG chunks to the persistent corporate Knowledge Store.
 */
export async function commitExcelProjectDraft(draft: ExcelReviewDraft): Promise<{
  document: KnowledgeDocument;
  pastProject: PastProjectRecord;
  addedEntitiesCount: number;
  addedRelationsCount: number;
  chunksIndexed: number;
  embeddedCount: number;
}> {
  const store = loadKnowledgeStore();
  const docId = `kb_xl_${Date.now()}`;
  const nowStr = new Date().toLocaleDateString('ru-RU');

  // 1. Selected RAG chunks + real gemini-embedding-2 vectors
  const selectedSections = draft.sections.filter((s) => s.selected && s.text.trim().length > 0);
  const newChunks: KnowledgeChunk[] = selectedSections.map((s, idx) => ({
    id: `${docId}_ch_${idx + 1}`,
    docId,
    docName: draft.fileName,
    category: 'past_excel_project',
    sectionTitle: s.sectionTitle,
    text: s.text.slice(0, 1400),
  }));

  // Also add a consolidated KPI + Lessons chunk so RAG always finds this project cleanly
  newChunks.push({
    id: `${docId}_ch_summary`,
    docId,
    docName: draft.fileName,
    category: 'past_excel_project',
    sectionTitle: `Итоги и уроки: ${draft.pastProject.name}`,
    text: `Прошлый проект «${draft.pastProject.name}» (${draft.pastProject.year}, ${draft.industry}): CAPEX ${draft.pastProject.capexMln} млн ₽, Выручка ${draft.pastProject.annualRevenueMln} млн ₽/год, OPEX ${draft.pastProject.annualOpexMln} млн ₽/год, EBITDA ${draft.pastProject.ebitdaMarginPct}%, IRR ${draft.pastProject.irrPct ?? '—'}%. Нормативы: ${draft.pastProject.keyBenchmarks.map((b) => `${b.metric}: ${b.value} ${b.unit}`).join('; ')}. Уроки: ${draft.pastProject.lessonsLearned.join(' ')}`,
  });

  const vectors = await embedTextsSafe(
    newChunks.map((c) => `${c.docName} | ${c.sectionTitle}\n${c.text}`)
  );
  let embeddedCount = 0;
  newChunks.forEach((ch, idx) => {
    const v = vectors[idx];
    if (v) {
      ch.embedding = v;
      embeddedCount++;
    }
  });

  // 2. Merge selected Ontology Entities
  const existingIds = new Set(store.entities.map((e) => e.id));
  let addedEntitiesCount = 0;
  for (const ent of draft.entities.filter((e) => e.selected)) {
    if (existingIds.has(ent.id)) {
      const ex = store.entities.find((x) => x.id === ent.id);
      if (ex) {
        if (ent.dslFormulaTemplate) ex.dslFormulaTemplate = ent.dslFormulaTemplate;
        if (ent.typicalRange) ex.typicalRange = ent.typicalRange;
      }
      continue;
    }
    const { selected: _s, ...cleanEnt } = ent;
    store.entities.push({
      ...cleanEnt,
      sourceDocId: docId,
      sourceDocName: draft.fileName,
    });
    existingIds.add(ent.id);
    addedEntitiesCount++;
  }

  // 3. Merge selected Ontology Relations
  let addedRelationsCount = 0;
  for (const rel of draft.relations.filter((r) => r.selected)) {
    if (!existingIds.has(rel.sourceId) || !existingIds.has(rel.targetId)) continue;
    const dup = store.relations.some(
      (x) =>
        x.sourceId === rel.sourceId &&
        x.targetId === rel.targetId &&
        x.label === rel.label
    );
    if (dup) continue;
    store.relations.push({
      id: `rel_xl_${Date.now()}_${addedRelationsCount}`,
      sourceId: rel.sourceId,
      targetId: rel.targetId,
      relationType: rel.relationType,
      label: rel.label,
      formulaHint: rel.formulaHint,
      sourceDocId: docId,
      sourceDocName: draft.fileName,
    });
    addedRelationsCount++;
  }

  // 4. Add Past Project Record
  const pastProject: PastProjectRecord = {
    id: `past_xl_${Date.now()}`,
    name: draft.pastProject.name,
    year: draft.pastProject.year,
    industry: draft.industry,
    sourceDocId: docId,
    sourceFileName: draft.fileName,
    sheets: draft.sheets.map((s) => s.name),
    capexMln: draft.pastProject.capexMln,
    annualRevenueMln: draft.pastProject.annualRevenueMln,
    annualOpexMln: draft.pastProject.annualOpexMln,
    ebitdaMarginPct: draft.pastProject.ebitdaMarginPct,
    irrPct: draft.pastProject.irrPct,
    npvMln: draft.pastProject.npvMln,
    paybackYears: draft.pastProject.paybackYears,
    keyBenchmarks: draft.pastProject.keyBenchmarks,
    extractedFormulas: draft.extractedFormulas.slice(0, 15),
    lessonsLearned: draft.pastProject.lessonsLearned,
    createdAt: new Date().toISOString().slice(0, 10),
  };

  const document: KnowledgeDocument = {
    id: docId,
    name: draft.fileName,
    category: 'past_excel_project',
    fileType: draft.fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx',
    industry: draft.industry,
    uploadedAt: nowStr,
    summary: draft.summary,
    chunkCount: newChunks.length,
    extractedEntitiesCount: addedEntitiesCount,
    extractedRelationsCount: addedRelationsCount,
    sheets: draft.sheets.map((s) => s.name),
  };

  store.documents.unshift(document);
  store.chunks.push(...newChunks);
  store.pastProjects.unshift(pastProject);
  saveKnowledgeStore(store);

  return {
    document,
    pastProject,
    addedEntitiesCount,
    addedRelationsCount,
    chunksIndexed: newChunks.length,
    embeddedCount,
  };
}

