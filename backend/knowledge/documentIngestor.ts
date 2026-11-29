import { Type } from '@google/genai';
import type {
  ExtractedExcelFormula,
  KnowledgeChunk,
  KnowledgeConflictNotice,
  KnowledgeDocCategory,
  KnowledgeDocument,
  OntologyEntity,
  OntologyEntityKind,
  OntologyRelation,
  OntologyRelationType,
  PastProjectRecord,
  TimelineReconcileSummary,
} from '../../shared/contracts/knowledge';
import { GEMINI_MODEL, getGeminiClient } from '../ai/geminiClient';
import { chunkDocumentText, embedTextsSafe } from './embeddings';
import { parseExcelWorkbookBase64 } from './excelParser';
import { loadKnowledgeStore, saveKnowledgeStore } from './store';
import {
  extractDateHintsFromText,
  normalizeDocumentFamily,
  normalizeExactIsoDate,
  normalizeParameterKey,
} from './temporal';
import { reconcileKnowledgeTimelines } from './timelineReconciler';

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
 * into the hybrid store with two-level automatic temporal lineage & parameter timelines:
 *  1) Parses .xlsx deterministically with exceljs or multimodal Gemini for PDF/images
 *  2) Automatically extracts `effectiveFrom` (open-ended `effectiveTo = null` unless explicitly fixed),
 *     `documentFamily`, predecessor match (`full_replace` vs `partial_override` vs `new_series`),
 *     and per-parameter `parameterKey` + `effectiveFrom`
 *  3) Preserves historical parameter versions (never overwrites old periods)
 *  4) Runs global `reconcileKnowledgeTimelines()` so documents & parameters are ordered chronologically
 *     regardless of upload order (closing older `effectiveTo = next.effectiveFrom - 1 day`)
 *  5) Chunks text, computes vector embeddings, and persists atomically to disk
 */
export async function ingestKnowledgeDocument(params: {
  fileName: string;
  category: KnowledgeDocCategory;
  industry?: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
  version?: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  supersedesDocId?: string;
}): Promise<{
  document: KnowledgeDocument;
  addedEntities: OntologyEntity[];
  addedRelations: OntologyRelation[];
  addedPastProject: PastProjectRecord | null;
  supersededDoc: { id: string; name: string; effectiveTo?: string | null } | null;
  supersedeMatchMode: 'manual' | 'auto_ai' | 'auto_heuristic' | 'none';
  supersedeReason?: string;
  autoDetectedEffectiveFrom: boolean;
  autoDetectedFamily?: string;
  conflictsDetected: KnowledgeConflictNotice[];
  updatedEntitiesCount: number;
  reconcileSummary: TimelineReconcileSummary;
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

  const dateHints = extractDateHintsFromText(params.fileName, extractedText);

  const existingDocsBrief = store.documents
    .filter((d) => (d.status ?? 'active') !== 'archived')
    .slice(0, 35)
    .map(
      (d) =>
        `${d.id} | ${d.name} | cat=${d.category} | family=${d.documentFamily || '-'} | ver=${d.version || '-'} | from=${d.effectiveFrom || '-'} | status=${d.status} | ${d.summary.slice(0, 140)}`
    )
    .join('\n');

  const existingParamKeys = Array.from(
    new Set(
      store.entities
        .map((e) => e.parameterKey)
        .filter((k): k is string => Boolean(k))
    )
  );

  const existingEntitiesBrief = store.entities
    .slice(0, 35)
    .map(
      (e) =>
        `${e.id}: ${e.name} (kind=${e.kind}${e.parameterKey ? `, paramKey=${e.parameterKey}` : ''}${e.typicalRange ? `, val=${e.typicalRange}` : ''}${e.effectiveFrom ? `, from=${e.effectiveFrom}` : ''})`
    )
    .join('\n');

  const ai = getGeminiClient();
  const systemInstruction = `Ты — Инженер знаний и методолог ФЭМ Лаб (металлургия, горнодобыча, строительство, промышленное оборудование).
Твоя задача — извлечь структурированные знания, даты вступления в силу и автоматические связи с предыдущими редакциями из загруженного документа:

1. summary: емкое резюме документа (2–3 предложения) на русском.
2. industry: отрасль (например «Металлургия», «Горнодобывающая отрасль», «Строительство», «Общекорпоративная методология»).
3. extractedVersion: номер редакции/версии или письма, если указан (например «v4.3», «№142-ФЭМ», «Тарифы 2027»), иначе пустая строка.
4. extractedEffectiveFrom: дата начала действия документа в формате YYYY-MM-DD (например «с 01.01.2027» → «2027-01-01», «от 20.06.2026, с 01.07.2026» → «2026-07-01», «на 2025 год» → «2025-01-01»).
5. extractedEffectiveTo: дата окончания в формате YYYY-MM-DD ТОЛЬКО если в самом тексте документа прямо указан жёсткий закрытый срок (например «временная льгота по 31.12.2026»). В 95% случаев документы действуют бессрочно до выхода новой редакции — тогда ОБЯЗАТЕЛЬНО верни пустую строку ""!
6. documentFamily: канонический snake_case идентификатор серии документа без года и номера версии (например "reglament_fem_investkomiteta", "pismo_glavnogo_energetika_tarify"). Если документ относится к существующей серии — ОБЯЗАТЕЛЬНО переиспользуй её точный family! Если это самостоятельный прошлый Excel-проект — верни пустую строку "".
7. relationToExisting:
   - "full_replace" — документ является полной новой (или более ранней) редакцией одного из существующих документов (заменяет его целиком).
   - "partial_override" — письмо/приказ меняет только отдельные ставки/параметры (например только WACC), НЕ отменяя целиком базовый регламент!
   - "new_series" — совершенно новый документ или прошлый Excel-проект.
8. detectedSupersedesDocId: если relationToExisting="full_replace" и в списке ниже есть более ранняя редакция этого же документа — укажи её точный ID. Если "partial_override" или "new_series" — верни пустую строку "".
9. supersedeReason: краткое пояснение на русском, что именно обновляет этот документ.
10. sections: разбей ключевой смысл документа на 2–6 смысловых блоков (sectionTitle + text) для векторного RAG-поиска, сохраняя все точные цифры, ставки, даты и формулы.
11. entities: извлеки до 6 узлов онтологии (equipment | process | driver | cost_item | tax_rule | benchmark).
    КРИТИЧЕСКИ ВАЖНО для каждого норматива/ставки/тарифа:
    - parameterKey: канонический snake_case ключ параметра. Если норматив совпадает по смыслу с существующим ключом из списка (${existingParamKeys.join(', ') || 'wacc_base, elec_tariff_vn, contingency_smr, profit_tax_rate, toir_rate, insurance_rate, payroll_tax_rate'}), ОБЯЗАТЕЛЬНО используй тот же самый parameterKey!
    - effectiveFrom: YYYY-MM-DD именно для ЭТОГО параметра (если в тексте для конкретного параметра указана своя дата, например «налог на прибыль 25% с 01.01.2025» в письме 2026 года → укажи "2025-01-01"; иначе оставь пустым — унаследуется от документа).
    - effectiveTo: пустая строка "", кроме случаев, когда в тексте указан явный конечный срок именно для этого параметра.
12. relations: до 8 связей между узлами онтологии.
13. pastProject: если это прошлый реализованный проект (особенно Excel-модель) — hasPastProject=true и заполни KPI, иначе hasPastProject=false.

Существующие документы в базе знаний:
${existingDocsBrief || '(пусто)'}

Существующие узлы онтологии и ключи параметров:
${existingEntitiesBrief || '(пусто)'}`;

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
${params.effectiveFrom ? `Дата начала действия (указана пользователем): ${params.effectiveFrom}` : ''}
${params.effectiveTo ? `Фиксированная дата окончания (указана пользователем): ${params.effectiveTo}` : ''}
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
          extractedVersion: { type: Type.STRING },
          extractedEffectiveFrom: { type: Type.STRING },
          extractedEffectiveTo: { type: Type.STRING },
          documentFamily: { type: Type.STRING },
          relationToExisting: { type: Type.STRING },
          detectedSupersedesDocId: { type: Type.STRING },
          supersedeReason: { type: Type.STRING },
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
                parameterKey: { type: Type.STRING },
                unit: { type: Type.STRING },
                typicalRange: { type: Type.STRING },
                dslFormulaTemplate: { type: Type.STRING },
                description: { type: Type.STRING },
                effectiveFrom: { type: Type.STRING },
                effectiveTo: { type: Type.STRING },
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

  const resolvedVersion =
    params.version?.trim() ||
    (typeof parsed.extractedVersion === 'string' && parsed.extractedVersion.trim()
      ? parsed.extractedVersion.trim()
      : undefined);

  // Automatic date resolution: user explicit -> AI extracted -> deterministic Russian date parser -> today
  const userEffectiveFrom = normalizeExactIsoDate(params.effectiveFrom);
  const aiEffectiveFrom = normalizeExactIsoDate(parsed.extractedEffectiveFrom);
  const autoDetectedEffectiveFrom = !userEffectiveFrom && Boolean(aiEffectiveFrom || dateHints.effectiveFrom);
  const resolvedEffectiveFrom =
    userEffectiveFrom ??
    aiEffectiveFrom ??
    dateHints.effectiveFrom ??
    new Date().toISOString().slice(0, 10);

  // Open-ended by default! Only lock effectiveTo if explicitly given by user or explicitly stated as a closed interval
  const userEffectiveTo =
    params.effectiveTo === null ? null : normalizeExactIsoDate(params.effectiveTo);
  const aiEffectiveTo = normalizeExactIsoDate(parsed.extractedEffectiveTo);
  const resolvedEffectiveTo =
    params.effectiveTo === null
      ? null
      : (userEffectiveTo ?? aiEffectiveTo ?? (dateHints.explicitEndDate ? dateHints.effectiveTo ?? null : null));
  const effectiveToLocked = Boolean(
    userEffectiveTo || aiEffectiveTo || (dateHints.explicitEndDate && dateHints.effectiveTo)
  );

  // Resolve canonical document family (only for methodologies, letters, benchmarks — not distinct past projects)
  const rawAiFamily =
    typeof parsed.documentFamily === 'string' ? parsed.documentFamily.trim() : '';
  const heuristicFamily =
    params.category === 'past_excel_project' ? '' : normalizeDocumentFamily(params.fileName);
  let resolvedFamily: string | undefined =
    params.category === 'past_excel_project'
      ? undefined
      : (normalizeDocumentFamily(rawAiFamily) || heuristicFamily || undefined);

  // Automatic predecessor detection:
  // 1) Explicit user choice (`manual`)
  // 2) AI-detected `full_replace` (`auto_ai`)
  // 3) Deterministic family match (`auto_heuristic`)
  let supersedeMatchMode: 'manual' | 'auto_ai' | 'auto_heuristic' | 'none' = 'none';
  let supersedeReason: string | undefined =
    typeof parsed.supersedeReason === 'string' && parsed.supersedeReason.trim()
      ? parsed.supersedeReason.trim()
      : undefined;
  let targetPredecessor: KnowledgeDocument | undefined;

  if (params.supersedesDocId) {
    targetPredecessor = store.documents.find((d) => d.id === params.supersedesDocId);
    if (targetPredecessor) {
      supersedeMatchMode = 'manual';
      supersedeReason = supersedeReason || `Указано вручную при загрузке взамен «${targetPredecessor.name}»`;
      if (targetPredecessor.documentFamily) {
        resolvedFamily = targetPredecessor.documentFamily;
      }
    }
  } else if (params.category !== 'past_excel_project') {
    const relationKind = String(parsed.relationToExisting || '').trim().toLowerCase();
    const aiSupId =
      typeof parsed.detectedSupersedesDocId === 'string'
        ? parsed.detectedSupersedesDocId.trim()
        : '';

    if (relationKind === 'full_replace' && aiSupId) {
      const candidate = store.documents.find(
        (d) =>
          d.id === aiSupId &&
          (d.status ?? 'active') !== 'archived' &&
          d.category !== 'past_excel_project'
      );
      if (candidate) {
        targetPredecessor = candidate;
        supersedeMatchMode = 'auto_ai';
        if (candidate.documentFamily) {
          resolvedFamily = candidate.documentFamily;
        }
      }
    }

    // Deterministic fallback: match same documentFamily when relation is not explicitly a partial_override
    if (!targetPredecessor && relationKind !== 'partial_override' && resolvedFamily) {
      const familyPeers = store.documents
        .filter(
          (d) =>
            (d.status ?? 'active') !== 'archived' &&
            d.category !== 'past_excel_project' &&
            (d.documentFamily === resolvedFamily ||
              normalizeDocumentFamily(d.name) === resolvedFamily)
        )
        .sort((a, b) => (a.effectiveFrom || '').localeCompare(b.effectiveFrom || ''));

      const earlierPeers = familyPeers.filter(
        (d) => !d.effectiveFrom || d.effectiveFrom < resolvedEffectiveFrom
      );
      if (earlierPeers.length > 0) {
        targetPredecessor = earlierPeers[earlierPeers.length - 1];
        supersedeMatchMode = 'auto_heuristic';
        supersedeReason =
          supersedeReason ||
          `Автоматически сопоставлено по серии документа с «${targetPredecessor.name}»`;
      }
    }
  }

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

  // Extract Ontology Entities with per-parameter effectiveFrom & parameterKey,
  // ALWAYS preserving previous period versions instead of overwriting history!
  const addedEntities: OntologyEntity[] = [];
  const conflictsDetected: KnowledgeConflictNotice[] = [];
  let updatedEntitiesCount = 0;
  const existingEntityIds = new Set(store.entities.map((e) => e.id));
  const idRemap = new Map<string, string>();

  for (const rawE of parsed.entities ?? []) {
    const cleanId = String(rawE.id || '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    if (!cleanId || !rawE.name) continue;

    const paramKey = normalizeParameterKey(rawE.parameterKey);
    const entEffectiveFrom =
      normalizeExactIsoDate(rawE.effectiveFrom) ?? resolvedEffectiveFrom;
    const rawEntTo = normalizeExactIsoDate(rawE.effectiveTo);
    const entEffectiveTo = rawEntTo ?? (effectiveToLocked ? resolvedEffectiveTo : null);
    const entEffectiveToLocked = Boolean(rawEntTo || effectiveToLocked);
    const newRange = rawE.typicalRange ? String(rawE.typicalRange).trim() : '';
    const newFormula = rawE.dslFormulaTemplate ? String(rawE.dslFormulaTemplate).trim() : '';

    // Find an existing matching entity either by exact ID or by canonical parameterKey
    const matchingByKey = paramKey
      ? store.entities
          .filter((x) => x.parameterKey === paramKey)
          .sort((a, b) => (b.effectiveFrom || '').localeCompare(a.effectiveFrom || ''))[0]
      : undefined;
    const matchingExisting =
      (existingEntityIds.has(cleanId)
        ? store.entities.find((x) => x.id === cleanId)
        : undefined) ?? matchingByKey;

    if (matchingExisting) {
      const rangeChanged = Boolean(
        newRange && matchingExisting.typicalRange && newRange !== matchingExisting.typicalRange
      );
      const formulaChanged = Boolean(
        newFormula &&
          matchingExisting.dslFormulaTemplate &&
          newFormula !== matchingExisting.dslFormulaTemplate
      );
      const dateDiffers =
        Boolean(entEffectiveFrom) && entEffectiveFrom !== matchingExisting.effectiveFrom;

      if (rangeChanged) {
        conflictsDetected.push({
          entityId: matchingExisting.id,
          entityName: matchingExisting.name,
          field: 'typicalRange',
          previousValue: matchingExisting.typicalRange ?? '',
          newValue: newRange,
          previousSourceDoc: matchingExisting.sourceDocName,
        });
      }
      if (formulaChanged) {
        conflictsDetected.push({
          entityId: matchingExisting.id,
          entityName: matchingExisting.name,
          field: 'dslFormulaTemplate',
          previousValue: matchingExisting.dslFormulaTemplate ?? '',
          newValue: newFormula,
          previousSourceDoc: matchingExisting.sourceDocName,
        });
      }

      // If this document introduces a new temporal period for an existing parameter/entity
      // (either full replace OR partial parameter override like a CFO WACC memo!),
      // preserve the old historical entity and create a new dated version linked by `parameterKey`!
      if ((rangeChanged || formulaChanged || dateDiffers) && (paramKey || targetPredecessor)) {
        const effectiveParamKey =
          paramKey ?? matchingExisting.parameterKey ?? normalizeParameterKey(cleanId);
        if (effectiveParamKey && !matchingExisting.parameterKey) {
          matchingExisting.parameterKey = effectiveParamKey;
        }

        // Skip creating duplicate if an entity with same paramKey, same effectiveFrom, and same value already exists
        const duplicateSameDate = store.entities.find(
          (x) =>
            x.parameterKey === effectiveParamKey &&
            x.effectiveFrom === entEffectiveFrom &&
            (x.typicalRange || '') === (newRange || matchingExisting.typicalRange || '')
        );
        if (duplicateSameDate) {
          idRemap.set(cleanId, duplicateSameDate.id);
          continue;
        }

        const dateTag = entEffectiveFrom.replace(/-/g, '').slice(0, 6);
        let versionedId = `${effectiveParamKey || cleanId}_${dateTag}`;
        if (existingEntityIds.has(versionedId)) {
          versionedId = `${versionedId}_${Date.now().toString().slice(-3)}`;
        }
        const kind = VALID_KINDS.has(rawE.kind)
          ? (rawE.kind as OntologyEntityKind)
          : matchingExisting.kind;
        const versionedEnt: OntologyEntity = {
          id: versionedId,
          name: String(rawE.name),
          kind,
          industry: docIndustry,
          unit: rawE.unit ? String(rawE.unit) : matchingExisting.unit,
          typicalRange: newRange || matchingExisting.typicalRange,
          dslFormulaTemplate: newFormula || matchingExisting.dslFormulaTemplate,
          description: String(rawE.description || matchingExisting.description),
          sourceDocId: docId,
          sourceDocName: params.fileName,
          parameterKey: effectiveParamKey,
          effectiveFrom: entEffectiveFrom,
          effectiveTo: entEffectiveTo,
          effectiveToLocked: entEffectiveToLocked || undefined,
        };
        store.entities.push(versionedEnt);
        existingEntityIds.add(versionedId);
        idRemap.set(cleanId, versionedId);
        addedEntities.push(versionedEnt);
        continue;
      }

      // Otherwise enrich missing metadata on the existing non-versioned entity
      let touched = false;
      if (newFormula && !matchingExisting.dslFormulaTemplate) {
        matchingExisting.dslFormulaTemplate = newFormula;
        touched = true;
      }
      if (newRange && !matchingExisting.typicalRange) {
        matchingExisting.typicalRange = newRange;
        touched = true;
      }
      if (paramKey && !matchingExisting.parameterKey) {
        matchingExisting.parameterKey = paramKey;
        touched = true;
      }
      if (touched) updatedEntitiesCount++;
      idRemap.set(cleanId, matchingExisting.id);
      continue;
    }

    const kind = VALID_KINDS.has(rawE.kind) ? (rawE.kind as OntologyEntityKind) : 'driver';
    const ent: OntologyEntity = {
      id: cleanId,
      name: String(rawE.name),
      kind,
      industry: docIndustry,
      unit: rawE.unit ? String(rawE.unit) : undefined,
      typicalRange: newRange || undefined,
      dslFormulaTemplate: newFormula || undefined,
      description: String(rawE.description || rawE.name),
      sourceDocId: docId,
      sourceDocName: params.fileName,
      parameterKey: paramKey,
      effectiveFrom: entEffectiveFrom,
      effectiveTo: entEffectiveTo,
      effectiveToLocked: entEffectiveToLocked || undefined,
    };
    store.entities.push(ent);
    existingEntityIds.add(cleanId);
    addedEntities.push(ent);
  }

  const addedRelations: OntologyRelation[] = [];

  for (const rawR of parsed.relations ?? []) {
    const rawSrc = String(rawR.sourceId || '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    const rawTgt = String(rawR.targetId || '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    const src = idRemap.get(rawSrc) ?? rawSrc;
    const tgt = idRemap.get(rawTgt) ?? rawTgt;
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
      effectiveFrom: resolvedEffectiveFrom,
      effectiveTo: resolvedEffectiveTo,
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
    status: 'active',
    version: resolvedVersion,
    documentFamily: resolvedFamily,
    effectiveFrom: resolvedEffectiveFrom,
    effectiveTo: resolvedEffectiveTo,
    effectiveToLocked: effectiveToLocked || undefined,
    supersedesDocId: targetPredecessor?.id,
    autoSupersededReason: supersedeReason,
    summary: String(parsed.summary || 'Документ проиндексирован в базе знаний.'),
    chunkCount: newChunks.length,
    extractedEntitiesCount: addedEntities.length,
    extractedRelationsCount: addedRelations.length,
    sheets,
  };

  store.documents.unshift(newDoc);
  store.chunks.push(...newChunks);

  // Run global chronological reconciliation across ALL document series AND ALL parameter timelines!
  // Handles forward uploads, out-of-order historical uploads, AND partial parameter overrides.
  const reconcileSummary = reconcileKnowledgeTimelines(store);

  saveKnowledgeStore(store);

  // Refresh supersededDoc info AFTER reconciliation so effectiveTo reflects the exact computed cutoff
  const actualPredecessor = newDoc.supersedesDocId
    ? store.documents.find((d) => d.id === newDoc.supersedesDocId)
    : undefined;
  const supersededDoc = actualPredecessor
    ? {
        id: actualPredecessor.id,
        name: actualPredecessor.name,
        effectiveTo: actualPredecessor.effectiveTo ?? null,
      }
    : null;

  return {
    document: newDoc,
    addedEntities,
    addedRelations,
    addedPastProject,
    supersededDoc,
    supersedeMatchMode: actualPredecessor
      ? supersedeMatchMode === 'none'
        ? 'auto_heuristic'
        : supersedeMatchMode
      : 'none',
    supersedeReason,
    autoDetectedEffectiveFrom,
    autoDetectedFamily: resolvedFamily,
    conflictsDetected,
    updatedEntitiesCount,
    reconcileSummary,
    chunksIndexed: newChunks.length,
    embeddedCount,
  };
}
