import { Type } from '@google/genai';
import type {
  AgentIngestRequest,
  AgentIngestResponse,
} from '../../shared/contracts/api';
import type { ProposedChange, SourceDocument } from '../../shared/contracts/model';
import { retrieveHybridKnowledge } from '../knowledge/knowledgeEngine';
import { GEMINI_MODEL, getGeminiClient } from './geminiClient';

export async function runIngestAgent(req: AgentIngestRequest): Promise<AgentIngestResponse> {
  const { fileName, mimeType, base64Data, textContent, project } = req;
  const ai = getGeminiClient();

  const knowledge = await retrieveHybridKnowledge(
    `${fileName} ${(textContent ?? '').slice(0, 600)}`,
    project,
    4
  );

  const systemInstruction = `Ты — Агент-парсер финансовых документов и методолог для промышленных, металлургических, горнодобывающих и строительных проектов (Data Ingestion Agent).
ВАЖНО: Входящие документы — это реальные деловые ТЭО, сметы и КП на обычном русском языке БЕЗ готовых программных формул и латинских кодов. Твоя задача — самостоятельно извлечь из текста и таблиц ПОЛНУЮ динамическую структуру модели, соблюдая корпоративную методологию и онтологию взаимосвязей (переданы ниже):
1. newParameters: СОЗДАЙ любые уникальные для данного проекта технологические параметры (Слой 1), которых ещё нет в проекте (например: плавки в квартал, вес плавки, выход годного, добыча руды, содержание Fe, извлечение, коэффициент вскрыши, тарифы, штат, средняя ЗП, график освоения ramp_up и т.д.).
   - Поле id — короткий технический код латиницей в snake_case (для движка).
   - Поле name — ПОНЯТНОЕ РУССКОЕ НАЗВАНИЕ для финансиста (например «Добыча руды в квартал», «БВР и ГСМ карьерной техники»), без латинских кодов в скобках!
   - Для квартальных графиков (например график освоения мощности ramp_up по 8 кварталам) передавай quarterlyValues (массив из 8 чисел), иначе scalarValue.
2. parameterUpdates: обнови значения уже существующих параметров проекта (например discount_rate, inflation_rate).
3. revenueStreams: если документ описывает выручку/выпуск продукции, сам составь 1 или несколько формульных потоков выручки:
   - volumeFormula: формула физического выпуска за квартал в тыс. т / тыс. м³ / тыс. ед. (ссылайся на созданные newParameters и существующие параметры; для графика освоения используй ramp_up / 100).
   - formula: формула квартальной выручки в млн ₽ БЕЗ НДС (ссылайся на volume, любые параметры проекта и inflationFactor).
   - КРИТИЧЕСКИ ВАЖНО — ПРОВЕРКА РАЗМЕРНОСТИ:
     * (тыс. т или тыс. м³) × (тыс. ₽/т или тыс. ₽/м³) = сразу млн ₽ (делить на 1000 НЕ нужно!).
     * (тыс. т или тыс. м³) × (₽/т или ₽/м³) ÷ 1000 = млн ₽.
     * (плавки × тонны/плавка ÷ 1000) = тыс. т.
     * (чел. × тыс. ₽/мес × 3 мес × (1 + payroll_tax_rate / 100) ÷ 1000) = млн ₽/кв.
4. capexItems: все капитальные затраты (оборудование, печи, самосвалы, СМР, инфраструктура) переводи в млн ₽ БЕЗ НДС (если указано только с НДС 20%, раздели на 1.2). Распределяй по 8 кварталам [Q1 2026..Q4 2027]. Используй сроки амортизации из документа или корпоративного регламента.
5. opexItems: самостоятельно построй формульные драйверы OPEX в млн ₽ БЕЗ НДС на основе норм расхода из текста, используя id созданных параметров, volume, revenue, rampUp, inflationFactor, q и функции max/min/if. Соблюдай запрет двойной индексации (не умножай на inflationFactor статьи, выраженные как % от revenue, и не дублируй inflationFactor).
6. Для каждой извлеченной позиции укажи точную цитату sourceQuote и page (по умолчанию 1). В summary пиши на чистом русском деловом языке без латинских имен переменных. Также верни extractedLines (до 24 ключевых строк исходника) для подсветки в Инспекторе.

Уже существующие параметры проекта: ${project.parameters.map((p) => `${p.id} (${p.name}, ${p.unit})`).join(', ')}.

${knowledge.promptContext ? `КОРПОРАТИВНЫЙ СЛОЙ ЗНАНИЙ (ОНТОЛОГИЯ + RAG + ПРОШЛЫЕ ПРОЕКТЫ):\n${knowledge.promptContext}` : ''}`;

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (base64Data && mimeType) {
    parts.push({
      inlineData: {
        mimeType,
        data: base64Data,
      },
    });
  }

  parts.push({
    text: `Документ: ${fileName}\n${
      textContent ? `Содержимое документа:\n${textContent}\n` : ''
    }Извлеки уникальные параметры проекта (newParameters), обновления существующих параметров (parameterUpdates), потоки выручки (revenueStreams), CAPEX и OPEX с цитатами первоисточника.`,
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
          extractedLines: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Ключевые строки исходного документа для просмотра и подсветки цитат (до 24 строк).',
          },
          newParameters: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING, description: 'Латинский snake_case идентификатор, например fe_grade_pct или heats_per_quarter' },
                name: { type: Type.STRING },
                group: { type: Type.STRING, description: 'production | staff | macro' },
                unit: { type: Type.STRING },
                scalarValue: { type: Type.NUMBER },
                quarterlyValues: {
                  type: Type.ARRAY,
                  items: { type: Type.NUMBER },
                  description: 'Массив из 8 квартальных значений (например, для ramp_up в %).',
                },
                rationale: { type: Type.STRING },
                sourceQuote: { type: Type.STRING },
                page: { type: Type.INTEGER },
              },
              required: ['id', 'name', 'unit', 'rationale', 'sourceQuote'],
            },
          },
          parameterUpdates: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                targetId: { type: Type.STRING },
                newValue: { type: Type.NUMBER },
                quarterlyValues: {
                  type: Type.ARRAY,
                  items: { type: Type.NUMBER },
                },
                rationale: { type: Type.STRING },
                sourceQuote: { type: Type.STRING },
                page: { type: Type.INTEGER },
              },
              required: ['targetId', 'rationale', 'sourceQuote'],
            },
          },
          revenueStreams: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                unit: { type: Type.STRING },
                volumeFormula: { type: Type.STRING },
                formula: { type: Type.STRING },
                vatRate: { type: Type.NUMBER },
                rationale: { type: Type.STRING },
                sourceQuote: { type: Type.STRING },
                page: { type: Type.INTEGER },
              },
              required: ['name', 'formula', 'rationale', 'sourceQuote'],
            },
          },
          capexItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                category: { type: Type.STRING },
                schedule: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                vatRate: { type: Type.NUMBER },
                depreciationYears: { type: Type.NUMBER },
                rationale: { type: Type.STRING },
                sourceQuote: { type: Type.STRING },
                page: { type: Type.INTEGER },
              },
              required: ['name', 'schedule', 'rationale', 'sourceQuote'],
            },
          },
          opexItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                category: { type: Type.STRING },
                formula: { type: Type.STRING },
                vatRate: { type: Type.NUMBER },
                rationale: { type: Type.STRING },
                sourceQuote: { type: Type.STRING },
                page: { type: Type.INTEGER },
              },
              required: ['name', 'formula', 'rationale', 'sourceQuote'],
            },
          },
        },
        required: ['summary', 'extractedLines', 'newParameters', 'parameterUpdates', 'revenueStreams', 'capexItems', 'opexItems'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  const docId = `doc_up_${Date.now()}`;
  const rawLines: string[] =
    Array.isArray(parsed.extractedLines) && parsed.extractedLines.length > 0
      ? parsed.extractedLines
      : (textContent ?? 'Извлеченный документ').split('\n').filter(Boolean).slice(0, 24);

  const ext = fileName.split('.').pop()?.toLowerCase();
  const kind: SourceDocument['kind'] =
    ext === 'pdf' ? 'pdf' : ext === 'xlsx' || ext === 'csv' ? 'xlsx' : ext === 'docx' ? 'docx' : 'txt';

  const documentObj: SourceDocument = {
    id: docId,
    name: fileName,
    kind,
    uploadedAt: 'Только что',
    summary: parsed.summary ?? 'Загруженный документ разобран Агентом-парсером.',
    pages: [
      {
        pageNumber: 1,
        title: `Извлеченный текст — ${fileName}`,
        lines: rawLines.map((text, idx) => ({ lineNumber: idx + 1, text })),
      },
    ],
  };

  const findLineNum = (quote: string): number => {
    const qLower = quote.toLowerCase().slice(0, 24);
    const found = rawLines.findIndex((l) => l.toLowerCase().includes(qLower));
    return found >= 0 ? found + 1 : 1;
  };

  const proposedChanges: ProposedChange[] = [];
  const validCapexCats = ['Оборудование', 'СМР и монтаж', 'Инфраструктура', 'ПО и лицензии'] as const;
  const validOpexCats = [
    'Прямые затраты',
    'Персонал',
    'Аренда и ЖКХ',
    'Обслуживание и логистика',
  ] as const;
  const seenParamIds = new Set<string>();

  (parsed.newParameters ?? []).forEach((item: Record<string, unknown>, idx: number) => {
    const cleanId = String(item.id ?? `param_${idx}`)
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toLowerCase();
    if (!cleanId || seenParamIds.has(cleanId)) return;
    seenParamIds.add(cleanId);

    const quote = String(item.sourceQuote ?? '');
    const sourceRef = {
      docId,
      docName: fileName,
      page: Number(item.page ?? 1),
      lineNumber: findLineNum(quote),
      quote,
    };
    const isQArr =
      Array.isArray(item.quarterlyValues) && item.quarterlyValues.length > 0;
    const val: number | number[] = isQArr
      ? (item.quarterlyValues as number[]).slice(0, 8)
      : Number(item.scalarValue ?? 0);
    if (isQArr && Array.isArray(val)) {
      while (val.length < 8) {
        val.push(val[val.length - 1] ?? 0);
      }
    }
    const grp = (['production', 'staff', 'macro'].includes(String(item.group))
      ? String(item.group)
      : 'production') as 'production' | 'staff' | 'macro';
    const unit = String(item.unit ?? 'ед.');
    const name = String(item.name ?? cleanId);
    const existsInProj = project.parameters.some((p) => p.id === cleanId);

    const displaySummary = isQArr && Array.isArray(val)
      ? `${val[0]}% → ${val[val.length - 1]}%`
      : `${val} ${unit}`;

    if (existsInProj) {
      proposedChanges.push({
        id: `ingest_param_upd_${Date.now()}_${idx}`,
        type: 'update_parameter',
        title: `Параметр «${name}» → ${displaySummary}`,
        rationale: String(item.rationale ?? ''),
        targetId: cleanId,
        newValue: val,
        sourceRef,
        status: 'pending',
      });
    } else {
      proposedChanges.push({
        id: `ingest_param_new_${Date.now()}_${idx}`,
        type: 'add_parameter',
        title: `Новый параметр «${name}» (${cleanId}) = ${displaySummary}`,
        rationale: String(item.rationale ?? ''),
        targetId: cleanId,
        newValue: val,
        newParameter: {
          id: cleanId,
          name,
          group: grp,
          unit,
          value: val,
          isQuarterly: isQArr,
          sourceRef,
        },
        sourceRef,
        status: 'pending',
      });
    }
  });

  (parsed.parameterUpdates ?? []).forEach((item: Record<string, unknown>, idx: number) => {
    const targetId = String(item.targetId ?? '');
    if (seenParamIds.has(targetId)) return;
    const exists = project.parameters.find((p) => p.id === targetId);
    if (!exists) return;
    seenParamIds.add(targetId);

    const quote = String(item.sourceQuote ?? '');
    const sourceRef = {
      docId,
      docName: fileName,
      page: Number(item.page ?? 1),
      lineNumber: findLineNum(quote),
      quote,
    };
    const isQArr =
      Array.isArray(item.quarterlyValues) && item.quarterlyValues.length > 0;
    const val: number | number[] = isQArr
      ? (item.quarterlyValues as number[]).slice(0, 8)
      : Number(item.newValue ?? 0);
    if (isQArr && Array.isArray(val)) {
      while (val.length < 8) {
        val.push(val[val.length - 1] ?? 0);
      }
    }
    const displaySummary = isQArr && Array.isArray(val)
      ? `${val[0]}% → ${val[val.length - 1]}%`
      : `${val} ${exists.unit}`;

    proposedChanges.push({
      id: `ingest_param_${Date.now()}_${idx}`,
      type: 'update_parameter',
      title: `Параметр «${exists.name}» → ${displaySummary}`,
      rationale: String(item.rationale ?? ''),
      targetId,
      newValue: val,
      sourceRef,
      status: 'pending',
    });
  });

  (parsed.revenueStreams ?? []).forEach((item: Record<string, unknown>, idx: number) => {
    const quote = String(item.sourceQuote ?? '');
    const sourceRef = {
      docId,
      docName: fileName,
      page: Number(item.page ?? 1),
      lineNumber: findLineNum(quote),
      quote,
    };
    proposedChanges.push({
      id: `ingest_rev_${Date.now()}_${idx}`,
      type: 'add_revenue',
      title: `Поток выручки: ${String(item.name)}`,
      rationale: String(item.rationale ?? ''),
      sourceRef,
      status: 'pending',
      newRevenueItem: {
        id: `rev_doc_${Date.now()}_${idx}`,
        name: String(item.name),
        unit: String(item.unit ?? 'тыс. ед.'),
        volumeFormula: item.volumeFormula ? String(item.volumeFormula) : undefined,
        formula: String(item.formula ?? '0'),
        vatRate: typeof item.vatRate === 'number' ? item.vatRate : 20,
        sourceRef,
        note: String(item.rationale ?? ''),
      },
    });
  });

  (parsed.capexItems ?? []).forEach((item: Record<string, unknown>, idx: number) => {
    const sched = Array.isArray(item.schedule)
      ? (item.schedule as number[]).slice(0, 8)
      : [0, 0, 0, 0, 0, 0, 0, 0];
    while (sched.length < 8) sched.push(0);
    const quote = String(item.sourceQuote ?? '');
    const sourceRef = {
      docId,
      docName: fileName,
      page: Number(item.page ?? 1),
      lineNumber: findLineNum(quote),
      quote,
    };
    const cat = validCapexCats.includes(String(item.category) as (typeof validCapexCats)[number])
      ? (String(item.category) as (typeof validCapexCats)[number])
      : 'Оборудование';
    proposedChanges.push({
      id: `ingest_capex_${Date.now()}_${idx}`,
      type: 'add_capex',
      title: `Добавить CAPEX: ${String(item.name)}`,
      rationale: String(item.rationale ?? ''),
      sourceRef,
      status: 'pending',
      newCapexItem: {
        id: `capex_doc_${Date.now()}_${idx}`,
        name: String(item.name),
        category: cat,
        schedule: sched,
        vatRate: typeof item.vatRate === 'number' ? item.vatRate : 20,
        paymentDelayQuarters: 0,
        depreciationYears: typeof item.depreciationYears === 'number' ? item.depreciationYears : 5,
        sourceRef,
        note: String(item.rationale ?? ''),
      },
    });
  });

  (parsed.opexItems ?? []).forEach((item: Record<string, unknown>, idx: number) => {
    const quote = String(item.sourceQuote ?? '');
    const sourceRef = {
      docId,
      docName: fileName,
      page: Number(item.page ?? 1),
      lineNumber: findLineNum(quote),
      quote,
    };
    const cat = validOpexCats.includes(String(item.category) as (typeof validOpexCats)[number])
      ? (String(item.category) as (typeof validOpexCats)[number])
      : 'Обслуживание и логистика';
    proposedChanges.push({
      id: `ingest_opex_${Date.now()}_${idx}`,
      type: 'add_opex',
      title: `Добавить OPEX: ${String(item.name)}`,
      rationale: String(item.rationale ?? ''),
      sourceRef,
      status: 'pending',
      newOpexItem: {
        id: `opex_doc_${Date.now()}_${idx}`,
        name: String(item.name),
        category: cat,
        formula: String(item.formula ?? '1.0 * inflationFactor'),
        vatRate: typeof item.vatRate === 'number' ? item.vatRate : 20,
        sourceRef,
        note: String(item.rationale ?? ''),
      },
    });
  });

  return {
    document: documentObj,
    summary: parsed.summary ?? 'Документ успешно разобран.',
    proposedChanges,
  };
}
