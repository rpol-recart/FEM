import { Type } from '@google/genai';
import type {
  ExtractedExcelFormula,
  KnowledgeChunk,
  KnowledgeDocCategory,
  KnowledgeDocument,
  OntologyEntity,
  OntologyEntityKind,
  OntologyRelation,
  OntologyRelationType,
  PastProjectRecord,
} from '../../shared/contracts/knowledge';
import { GEMINI_MODEL, getGeminiClient } from '../ai/geminiClient';
import { chunkDocumentText, embedTextsSafe } from './embeddings';
import { parseExcelWorkbookBase64 } from './excelParser';
import { loadKnowledgeStore, saveKnowledgeStore } from './store';

const VALID_KINDS = new Set<OntologyEntityKind>([
  'equipment',
  'process',
  'driver',
  'cost_item',
  'tax_rule',
  'benchmark',
  'project_case',
]);

const VALID_REL_TYPES = new Set<OntologyRelationType>([
  'drives',
  'requires_opex',
  'requires_capex',
  'governed_by',
  'benchmark_for',
  'derived_from',
]);

/**
 * Ingests a new Knowledge Document (Excel past project, PDF methodology, TXT/email letter)
 * into the hybrid store:
 *  1) Parses .xlsx deterministically with exceljs (sheets + live formulas) or multimodal Gemini for PDF
 *  2) Extracts Ontology Entities, Ontology Relations, and Past Project KPIs/Benchmarks via Gemini JSON schema
 *  3) Chunks text and computes vector embeddings
 *  4) Persists atomically to disk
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

  const addedEntities: OntologyEntity[] = [];
  const existingEntityIds = new Set(store.entities.map((e) => e.id));

  for (const rawE of parsed.entities ?? []) {
    const cleanId = String(rawE.id || '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    if (!cleanId || !rawE.name) continue;

    if (existingEntityIds.has(cleanId)) {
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

    const kind = VALID_KINDS.has(rawE.kind) ? (rawE.kind as OntologyEntityKind) : 'driver';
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

    const relType = VALID_REL_TYPES.has(rawR.relationType)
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
