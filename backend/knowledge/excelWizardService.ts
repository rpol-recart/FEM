import { Type } from '@google/genai';
import type {
  ExcelReviewDraft,
  ExcelSheetPreview,
  ExtractedExcelFormula,
  KnowledgeChunk,
  KnowledgeDocument,
  OntologyEntityKind,
  OntologyRelationType,
  PastProjectRecord,
} from '../../shared/contracts/knowledge';
import { GEMINI_MODEL, getGeminiClient } from '../ai/geminiClient';
import { embedTextsSafe } from './embeddings';
import { parseExcelDetailed } from './excelParser';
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

function mapDraftEntities(
  rawEntities: Array<Record<string, unknown>>,
  industry: string,
  fileName: string,
  preserveSelection: boolean
): ExcelReviewDraft['entities'] {
  return rawEntities.map((e, idx) => ({
    id:
      String(e.id || `ent_xl_${idx}`)
        .replace(/[^a-zA-Z0-9_]/g, '_')
        .toLowerCase() || `ent_xl_${idx}`,
    name: String(e.name || `Узел ${idx + 1}`),
    kind: VALID_KINDS.has(String(e.kind) as OntologyEntityKind)
      ? (String(e.kind) as OntologyEntityKind)
      : 'driver',
    industry,
    unit: e.unit ? String(e.unit) : undefined,
    typicalRange: e.typicalRange ? String(e.typicalRange) : undefined,
    dslFormulaTemplate: e.dslFormulaTemplate ? String(e.dslFormulaTemplate) : undefined,
    description: String(e.description || e.name || ''),
    sourceDocName: fileName,
    selected: preserveSelection ? e.selected !== false : true,
  }));
}

function mapDraftRelations(
  rawRelations: Array<Record<string, unknown>>,
  nameLookup: Map<string, string>,
  fileName: string,
  idPrefix: string,
  preserveSelection: boolean
): ExcelReviewDraft['relations'] {
  return rawRelations.map((r, idx) => {
    const sourceId = String(r.sourceId || '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    const targetId = String(r.targetId || '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    return {
      id: `${idPrefix}_${idx}_${Date.now()}`,
      sourceId,
      targetId,
      sourceName: nameLookup.get(sourceId) ?? sourceId,
      targetName: nameLookup.get(targetId) ?? targetId,
      relationType: VALID_REL_TYPES.has(String(r.relationType) as OntologyRelationType)
        ? (String(r.relationType) as OntologyRelationType)
        : 'drives',
      label: String(r.label || 'связан с'),
      formulaHint: r.formulaHint ? String(r.formulaHint) : undefined,
      sourceDocName: fileName,
      selected: preserveSelection ? r.selected !== false : true,
    };
  });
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
  const draftEntities = mapDraftEntities(parsed.entities ?? [], industry, params.fileName, false);

  const nameLookup = new Map<string, string>();
  store.entities.forEach((e) => nameLookup.set(e.id, e.name));
  draftEntities.forEach((e) => nameLookup.set(e.id, e.name));

  const draftRelations = mapDraftRelations(
    parsed.relations ?? [],
    nameLookup,
    params.fileName,
    'draft_rel',
    false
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
    agentReply: String(
      parsed.agentReply ||
        'Структура Excel-книги разобрана. Проверьте извлеченные показатели и ответьте на уточнения.'
    ),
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
        required: [
          'agentReply',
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
  const industry = String(parsed.industry || params.draft.industry);
  const entities = mapDraftEntities(parsed.entities ?? [], industry, params.draft.fileName, true);

  const nameLookup = new Map<string, string>();
  store.entities.forEach((e) => nameLookup.set(e.id, e.name));
  entities.forEach((e) => nameLookup.set(e.id, e.name));

  const relations = mapDraftRelations(
    parsed.relations ?? [],
    nameLookup,
    params.draft.fileName,
    'draft_rel_ref',
    true
  );

  const pp = parsed.pastProject ?? params.draft.pastProject;

  return {
    agentReply: String(
      parsed.agentReply || 'Черновик разбора обновлен с учетом ваших уточнений.'
    ),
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

  const selectedSections = draft.sections.filter((s) => s.selected && s.text.trim().length > 0);
  const newChunks: KnowledgeChunk[] = selectedSections.map((s, idx) => ({
    id: `${docId}_ch_${idx + 1}`,
    docId,
    docName: draft.fileName,
    category: 'past_excel_project',
    sectionTitle: s.sectionTitle,
    text: s.text.slice(0, 1400),
  }));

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

  const projectYear =
    Number.isFinite(draft.pastProject.year) && draft.pastProject.year >= 2000
      ? draft.pastProject.year
      : new Date().getFullYear();

  const document: KnowledgeDocument = {
    id: docId,
    name: draft.fileName,
    category: 'past_excel_project',
    fileType: draft.fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx',
    industry: draft.industry,
    uploadedAt: nowStr,
    status: 'active',
    version: `Факт ${projectYear}`,
    effectiveFrom: `${projectYear}-01-01`,
    effectiveTo: null,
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
