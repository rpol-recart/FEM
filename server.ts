import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { GEMINI_MODEL, extractGeminiErrorMessage, getGeminiClient } from './server/geminiClient';
import { buildLiveExcelBuffer } from './server/excelExport';
import { computeFinancialModel } from './src/engine/calcEngine';
import type { FinancialProject } from './src/types/model';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '15mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

/**
 * 1. Multi-Agent Chat Orchestrator (Model Builder, Scenario Copilot, Financial Analyst)
 * Produces structured Russian replies AND deterministic Diff proposals (never silently mutates numbers).
 */
app.post('/api/agent/chat', async (req, res) => {
  try {
    const { message, project, activeScenarioId, history } = req.body as {
      message: string;
      project: FinancialProject;
      activeScenarioId: string;
      history?: Array<{ sender: string; text: string }>;
    };

    if (!message || !project) {
      res.status(400).json({ error: 'Требуется сообщение и контекст финансовой модели.' });
      return;
    }

    const computed = computeFinancialModel(project, activeScenarioId);
    const ai = getGeminiClient();

    const modelSnapshot = {
      projectName: project.name,
      industry: project.industry,
      activeScenario:
        project.scenarios.find((s) => s.id === activeScenarioId)?.name ?? 'Базовый',
      parameters: project.parameters.map((p) => ({
        id: p.id,
        name: p.name,
        unit: p.unit,
        value: p.value,
      })),
      capex: project.capex.map((c) => ({
        id: c.id,
        name: c.name,
        category: c.category,
        schedule: c.schedule,
        vatRate: c.vatRate,
      })),
      opex: project.opex.map((o) => ({
        id: o.id,
        name: o.name,
        category: o.category,
        formula: o.formula,
        vatRate: o.vatRate,
      })),
      kpis: {
        npv_mln: Number(computed.kpis.npv.toFixed(1)),
        irr_pct: computed.kpis.irr !== null ? Number(computed.kpis.irr.toFixed(1)) : null,
        payback_quarters: computed.kpis.paybackQuarters
          ? Number(computed.kpis.paybackQuarters.toFixed(1))
          : null,
        min_cash_mln: Number(computed.kpis.minCashBalance.toFixed(1)),
        min_cash_quarter: computed.kpis.minCashQuarter,
        total_capex_mln: Number(computed.kpis.totalCapex.toFixed(1)),
        total_revenue_mln: Number(computed.kpis.totalRevenue.toFixed(1)),
        avg_ebitda_margin_pct: Number(computed.kpis.avgEbitdaMargin.toFixed(1)),
      },
    };

    const systemInstruction = `Ты — система специализированных LLM-агентов финансово-экономического моделирования (нейро-символьная архитектура):
- builder (Агент-методолог): создает и меняет формулы драйверов OPEX, добавляет статьи CAPEX/OPEX, меняет параметры слоя 1.
- scenario (Агент-аналитик сценариев): моделирует стресс-тесты (задержка стройки, рост CAPEX, изменение цен, создание новых сценариев).
- analyst (Финансовый аналитик): отвечает на вопросы по модели, готовит краткую пояснительную записку для инвесткомитета.

ВАЖНО:
1. Ты НЕ считаешь итоговые таблицы вручную — ты предлагаешь структурированные правки (proposedChanges), которые детерминированное ядро пересчитает мгновенно и покажет финансисту в режиме Diff для подтверждения.
2. Доступные переменные в DSL-формулах OPEX:
   - Встроенные: volume (тыс. ед. в квартал), revenue (выручка без НДС, млн ₽), rampUp (загрузка, %), inflationFactor (индекс инфляции), q (индекс квартала 0..7).
   - Параметры проекта (ID): ${project.parameters.map((p) => p.id).join(', ')}.
   - Функции: max(a, b), min(a, b), if(cond, a, b), round(x, n), abs(x), pow(a, b).
   Пример формулы: max(revenue * 0.035, 1.1) * inflationFactor
3. Типы proposedChanges:
   - update_parameter: изменить параметр (targetId из parameters, newScalarValue или newQuarterlyValues [8 чисел]).
   - add_opex: добавить новую статью OPEX (newOpexName, newOpexCategory: "Прямые затраты"|"Персонал"|"Аренда и ЖКХ"|"Обслуживание и логистика", newFormula, vatRate).
   - update_opex_formula: обновить формулу существующей статьи OPEX (targetId из opex, newFormula).
   - add_capex: добавить статью CAPEX (newCapexName, newCapexCategory: "Оборудование"|"СМР и монтаж"|"Инфраструктура"|"ПО и лицензии", newQuarterlyValues [8 чисел в млн ₽ без НДС], vatRate, depreciationYears).
   - update_capex_schedule: изменить график существующей статьи CAPEX (targetId из capex, newQuarterlyValues [8 чисел]).
   - shift_capex_quarters: сдвинуть график CAPEX и выхода на мощность на N кварталов (shiftQuarters, например 1 или 2).
   - scale_capex_percent: изменить CAPEX на +/- процентов (scalePercent, например 15 для +15%, опционально targetId если для одной статьи).
   - create_scenario: создать новый именованный сценарий (scenarioName, scenarioDescription, capexMultiplier, capexDelayQuarters, revenueMultiplier).
4. Отвечай строго на русском языке, лаконично, профессиональным финансовым языком, без воды.`;

    const recentHistory = (history ?? [])
      .slice(-6)
      .map((h) => `${h.sender === 'user' ? 'Финансист' : 'Агент'}: ${h.text}`)
      .join('\n');

    const prompt = `ТЕКУЩАЯ МОДЕЛЬ (JSON):
${JSON.stringify(modelSnapshot)}

ИСТОРИЯ ДИАЛОГА:
${recentHistory || 'Нет'}

ЗАПРОС ФИНАНСИСТА:
${message}`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            agentRole: {
              type: Type.STRING,
              description: 'One of: builder, scenario, analyst',
            },
            reply: {
              type: Type.STRING,
              description: 'Четкий ответ финансисту на русском языке (2–6 предложений или структурированная справка).',
            },
            proposedChanges: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  type: {
                    type: Type.STRING,
                    description:
                      'One of: update_parameter, update_capex_schedule, add_capex, add_opex, update_opex_formula, shift_capex_quarters, scale_capex_percent, create_scenario',
                  },
                  title: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                  targetId: { type: Type.STRING },
                  newScalarValue: { type: Type.NUMBER },
                  newQuarterlyValues: {
                    type: Type.ARRAY,
                    items: { type: Type.NUMBER },
                  },
                  newFormula: { type: Type.STRING },
                  shiftQuarters: { type: Type.INTEGER },
                  scalePercent: { type: Type.NUMBER },
                  newCapexName: { type: Type.STRING },
                  newCapexCategory: { type: Type.STRING },
                  newOpexName: { type: Type.STRING },
                  newOpexCategory: { type: Type.STRING },
                  vatRate: { type: Type.NUMBER },
                  depreciationYears: { type: Type.NUMBER },
                  scenarioName: { type: Type.STRING },
                  scenarioDescription: { type: Type.STRING },
                  capexMultiplier: { type: Type.NUMBER },
                  capexDelayQuarters: { type: Type.INTEGER },
                  revenueMultiplier: { type: Type.NUMBER },
                },
                required: ['type', 'title', 'rationale'],
              },
            },
          },
          required: ['agentRole', 'reply', 'proposedChanges'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const rawProposals = Array.isArray(parsed.proposedChanges) ? parsed.proposedChanges : [];

    // Normalize proposals into frontend ProposedChange shape
    const normalizedProposals = rawProposals.map((p: Record<string, unknown>, idx: number) => {
      const id = `diff_${Date.now()}_${idx}`;
      const type = String(p.type ?? 'update_parameter');
      const base = {
        id,
        type,
        title: String(p.title ?? 'Изменение модели'),
        rationale: String(p.rationale ?? ''),
        targetId: p.targetId ? String(p.targetId) : undefined,
        status: 'pending' as const,
      };

      if (type === 'update_parameter') {
        const val = Array.isArray(p.newQuarterlyValues) && p.newQuarterlyValues.length > 0
          ? (p.newQuarterlyValues as number[]).slice(0, 8)
          : typeof p.newScalarValue === 'number'
            ? p.newScalarValue
            : undefined;
        return { ...base, newValue: val };
      }
      if (type === 'update_capex_schedule') {
        const arr = Array.isArray(p.newQuarterlyValues)
          ? (p.newQuarterlyValues as number[]).slice(0, 8)
          : [0, 0, 0, 0, 0, 0, 0, 0];
        while (arr.length < 8) arr.push(0);
        return { ...base, newValue: arr };
      }
      if (type === 'add_capex') {
        const arr = Array.isArray(p.newQuarterlyValues)
          ? (p.newQuarterlyValues as number[]).slice(0, 8)
          : [0, 0, 0, 0, 0, 0, 0, 0];
        while (arr.length < 8) arr.push(0);
        const validCats = ['Оборудование', 'СМР и монтаж', 'Инфраструктура', 'ПО и лицензии'];
        const cat = validCats.includes(String(p.newCapexCategory))
          ? String(p.newCapexCategory)
          : 'Оборудование';
        return {
          ...base,
          newCapexItem: {
            id: `capex_ai_${Date.now()}_${idx}`,
            name: String(p.newCapexName ?? p.title ?? 'Новая статья CAPEX'),
            category: cat,
            schedule: arr,
            vatRate: typeof p.vatRate === 'number' ? p.vatRate : 20,
            paymentDelayQuarters: 0,
            depreciationYears: typeof p.depreciationYears === 'number' ? p.depreciationYears : 5,
            note: String(p.rationale ?? ''),
          },
        };
      }
      if (type === 'add_opex') {
        const validCats = [
          'Прямые затраты',
          'Персонал',
          'Аренда и ЖКХ',
          'Обслуживание и логистика',
        ];
        const cat = validCats.includes(String(p.newOpexCategory))
          ? String(p.newOpexCategory)
          : 'Обслуживание и логистика';
        return {
          ...base,
          newOpexItem: {
            id: `opex_ai_${Date.now()}_${idx}`,
            name: String(p.newOpexName ?? p.title ?? 'Новая статья OPEX'),
            category: cat,
            formula: String(p.newFormula ?? '1.0 * inflationFactor'),
            vatRate: typeof p.vatRate === 'number' ? p.vatRate : 20,
            note: String(p.rationale ?? ''),
          },
        };
      }
      if (type === 'update_opex_formula') {
        return { ...base, newFormula: String(p.newFormula ?? '') };
      }
      if (type === 'shift_capex_quarters') {
        return { ...base, shiftQuarters: Number(p.shiftQuarters ?? 1) };
      }
      if (type === 'scale_capex_percent') {
        return { ...base, scalePercent: Number(p.scalePercent ?? 10) };
      }
      if (type === 'create_scenario') {
        return {
          ...base,
          newScenario: {
            name: String(p.scenarioName ?? 'Новый сценарий'),
            description: String(p.scenarioDescription ?? p.rationale ?? ''),
            parameterOverrides: {},
            capexMultiplier: typeof p.capexMultiplier === 'number' ? p.capexMultiplier : 1,
            capexDelayQuarters:
              typeof p.capexDelayQuarters === 'number' ? p.capexDelayQuarters : 0,
            revenueMultiplier: typeof p.revenueMultiplier === 'number' ? p.revenueMultiplier : 1,
          },
        };
      }
      return base;
    });

    res.json({
      agentRole: ['builder', 'scenario', 'analyst'].includes(parsed.agentRole)
        ? parsed.agentRole
        : 'analyst',
      reply: parsed.reply ?? 'Анализ выполнен.',
      proposedChanges: normalizedProposals,
    });
  } catch (err) {
    const { status, message } = extractGeminiErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

/**
 * 2. Data Ingestion Agent (Агент-парсер):
 * Parses uploaded PDF/Image/CSV/TXT quotes & estimates, normalizes VAT (incl -> excl),
 * converts to quarterly schedule, and proposes CAPEX/OPEX/Parameter diffs with source quotes.
 */
app.post('/api/agent/ingest', async (req, res) => {
  try {
    const { fileName, mimeType, base64Data, textContent, project } = req.body as {
      fileName: string;
      mimeType?: string;
      base64Data?: string;
      textContent?: string;
      project: FinancialProject;
    };

    if (!fileName || (!base64Data && !textContent)) {
      res.status(400).json({ error: 'Передайте файл или текст сметы/КП для разбора.' });
      return;
    }

    const ai = getGeminiClient();

    const systemInstruction = `Ты — Агент-парсер финансовых документов (Data Ingestion Agent).
Твоя задача: извлечь из сметы, коммерческого предложения (КП) или ТЭО структурированные статьи CAPEX, OPEX или обновления параметров проекта.
Правила нормализации:
1. Все суммы CAPEX переводи в млн ₽ БЕЗ НДС (если в документе цена с НДС 20%, раздели на 1.2 и укажи это в rationale).
2. Распределяй CAPEX по 8 кварталам [Q1 2026, Q2 2026, Q3 2026, Q4 2026, Q1 2027, Q2 2027, Q3 2027, Q4 2027]. Если период не указан, ставь в Q1 или Q2 2026.
3. Для каждой извлеченной позиции обязательно укажи точную цитату из документа (sourceQuote) и номер страницы (page, по умолчанию 1).
4. Также верни краткий перечень строк документа (extractedLines), чтобы пользователь мог открыть исходник с подсветкой в Инспекторе.
Доступные ID параметров проекта для обновления: ${project.parameters.map((p) => `${p.id} (${p.name}, ${p.unit})`).join(', ')}.`;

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
      }Извлеки статьи CAPEX, OPEX и параметры с цитатами первоисточника.`,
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
              description: 'Ключевые строки исходного документа для просмотра и подсветки цитат (до 12 строк).',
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
                    description: 'Массив из 8 квартальных значений (например, для ramp_up в %).',
                  },
                  rationale: { type: Type.STRING },
                  sourceQuote: { type: Type.STRING },
                  page: { type: Type.INTEGER },
                },
                required: ['targetId', 'rationale', 'sourceQuote'],
              },
            },
          },
          required: ['summary', 'extractedLines', 'capexItems', 'opexItems', 'parameterUpdates'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const docId = `doc_up_${Date.now()}`;
    const rawLines: string[] = Array.isArray(parsed.extractedLines) && parsed.extractedLines.length > 0
      ? parsed.extractedLines
      : (textContent ?? 'Извлеченный документ').split('\n').filter(Boolean).slice(0, 18);

    const ext = fileName.split('.').pop()?.toLowerCase();
    const kind = ext === 'pdf' ? 'pdf' : ext === 'xlsx' || ext === 'csv' ? 'xlsx' : ext === 'docx' ? 'docx' : 'txt';

    const documentObj = {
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

    const proposedChanges: Array<Record<string, unknown>> = [];
    const validCapexCats = ['Оборудование', 'СМР и монтаж', 'Инфраструктура', 'ПО и лицензии'];
    const validOpexCats = [
      'Прямые затраты',
      'Персонал',
      'Аренда и ЖКХ',
      'Обслуживание и логистика',
    ];

    (parsed.parameterUpdates ?? []).forEach((item: Record<string, unknown>, idx: number) => {
      const targetId = String(item.targetId ?? '');
      const exists = project.parameters.find((p) => p.id === targetId);
      if (!exists) return;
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
      const val = isQArr
        ? (item.quarterlyValues as number[]).slice(0, 8)
        : Number(item.newValue ?? 0);
      if (isQArr) {
        while ((val as number[]).length < 8) {
          (val as number[]).push((val as number[])[(val as number[]).length - 1] ?? 0);
        }
      }
      const displaySummary = isQArr
        ? `${(val as number[])[0]}% → ${(val as number[])[(val as number[]).length - 1]}%`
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

    (parsed.capexItems ?? []).forEach((item: Record<string, unknown>, idx: number) => {
      const sched = Array.isArray(item.schedule) ? (item.schedule as number[]).slice(0, 8) : [0, 0, 0, 0, 0, 0, 0, 0];
      while (sched.length < 8) sched.push(0);
      const quote = String(item.sourceQuote ?? '');
      const sourceRef = {
        docId,
        docName: fileName,
        page: Number(item.page ?? 1),
        lineNumber: findLineNum(quote),
        quote,
      };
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
          category: validCapexCats.includes(String(item.category))
            ? String(item.category)
            : 'Оборудование',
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
          category: validOpexCats.includes(String(item.category))
            ? String(item.category)
            : 'Обслуживание и логистика',
          formula: String(item.formula ?? '1.0 * inflationFactor'),
          vatRate: typeof item.vatRate === 'number' ? item.vatRate : 20,
          sourceRef,
          note: String(item.rationale ?? ''),
        },
      });
    });

    res.json({
      document: documentObj,
      summary: parsed.summary ?? 'Документ успешно разобран.',
      proposedChanges,
    });
  } catch (err) {
    const { status, message } = extractGeminiErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

/**
 * 3. QA & Sanity Check Agent (Агент-аудитор):
 * Semantic CFO-level review of CAPEX/OPEX completeness, margin sanity, and missing operational drivers.
 */
app.post('/api/agent/audit', async (req, res) => {
  try {
    const { project, activeScenarioId } = req.body as {
      project: FinancialProject;
      activeScenarioId: string;
    };

    if (!project) {
      res.status(400).json({ error: 'Отсутствует модель для аудита.' });
      return;
    }

    const computed = computeFinancialModel(project, activeScenarioId);
    const ai = getGeminiClient();

    const summary = {
      name: project.name,
      industry: project.industry,
      parameters: project.parameters.map((p) => ({
        id: p.id,
        name: p.name,
        value: p.value,
        unit: p.unit,
      })),
      capex: project.capex.map((c) => ({
        id: c.id,
        name: c.name,
        category: c.category,
        total: Number(c.schedule.reduce((a, b) => a + b, 0).toFixed(1)),
      })),
      opex: project.opex.map((o) => ({
        id: o.id,
        name: o.name,
        category: o.category,
        formula: o.formula,
        total: Number((computed.opexByItem[o.id] ?? []).reduce((a, b) => a + b, 0).toFixed(1)),
      })),
      kpis: computed.kpis,
    };

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Проведи финансовый аудит модели и верни 3–5 конкретных замечаний:\n${JSON.stringify(summary)}`,
      config: {
        systemInstruction: `Ты — Агент-аудитор (опытный финансовый директор).
Ищи логические пробелы в модели: забытые статьи OPEX, несоответствие CAPEX и операционной деятельности, риски маржинальности, заниженные резервы или кассовые разрывы.
Для каждого замечания предложи готовый запрос (suggestedPrompt) для Агента-методолога, чтобы исправить проблему в один клик. Пиши кратко и предметно на русском языке.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            findings: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  severity: { type: Type.STRING, description: 'error | warning | info' },
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  targetSection: {
                    type: Type.STRING,
                    description: 'parameters | capex | opex | cashflow',
                  },
                  targetId: { type: Type.STRING },
                  suggestedPrompt: { type: Type.STRING },
                },
                required: ['severity', 'title', 'detail'],
              },
            },
          },
          required: ['findings'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const findings = (parsed.findings ?? []).map((f: Record<string, unknown>, idx: number) => ({
      id: `ai_audit_${Date.now()}_${idx}`,
      severity: ['error', 'warning', 'info'].includes(String(f.severity))
        ? String(f.severity)
        : 'warning',
      source: 'ai',
      title: String(f.title ?? 'Замечание аудита'),
      detail: String(f.detail ?? ''),
      targetSection: ['parameters', 'capex', 'opex', 'cashflow'].includes(String(f.targetSection))
        ? String(f.targetSection)
        : undefined,
      targetId: f.targetId ? String(f.targetId) : undefined,
      suggestedPrompt: f.suggestedPrompt ? String(f.suggestedPrompt) : undefined,
    }));

    res.json({ findings });
  } catch (err) {
    const { status, message } = extractGeminiErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

/**
 * 4. Live Excel (.xlsx) Export with working formulas
 */
app.post('/api/export/xlsx', async (req, res) => {
  try {
    const { project, activeScenarioId } = req.body as {
      project: FinancialProject;
      activeScenarioId: string;
    };
    if (!project) {
      res.status(400).json({ error: 'Не передана модель для экспорта.' });
      return;
    }

    const computed = computeFinancialModel(project, activeScenarioId);
    const scenarioName =
      project.scenarios.find((s) => s.id === activeScenarioId)?.name ?? 'Базовый';

    const buffer = await buildLiveExcelBuffer(project, computed, scenarioName);
    const safeName = encodeURIComponent(`${project.id}_${activeScenarioId}.xlsx`);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Ошибка формирования Excel-файла',
    });
  }
});

async function start() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Calculum Financial Modeling Server listening on http://0.0.0.0:${port}`);
  });
}

start();
