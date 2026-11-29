import { Type } from '@google/genai';
import type {
  AgentChatRequest,
  AgentChatResponse,
} from '../../shared/contracts/api';
import type { AgentRole, ProposedChange } from '../../shared/contracts/model';
import { computeFinancialModel } from '../engine/calcEngine';
import { retrieveHybridKnowledge } from '../knowledge/knowledgeEngine';
import { GEMINI_MODEL, getGeminiClient } from './geminiClient';
import { sanitizeParamName, sanitizeRussianProse } from './proseSanitizer';

export async function runChatAgent(req: AgentChatRequest): Promise<AgentChatResponse> {
  const { message, project, activeScenarioId, history } = req;
  const computed = computeFinancialModel(project, activeScenarioId);
  const ai = getGeminiClient();

  const knowledge = await retrieveHybridKnowledge(message, project, 5, {
    asOfDate: req.asOfDate,
  });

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
    revenueStreams: (project.revenueStreams ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      unit: r.unit,
      volumeFormula: r.volumeFormula,
      formula: r.formula,
      vatRate: r.vatRate,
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

  const systemInstruction = `Ты — система специализированных LLM-агентов финансово-экономического моделирования промышленных и инфраструктурных проектов (металлургия, горнодобыча, строительство, ввод нового оборудования):
- builder (Агент-методолог): создает произвольные технологические параметры проекта (Слой 1), формульные потоки выручки, формулы драйверов OPEX, добавляет статьи CAPEX/OPEX.
- scenario (Агент-аналитик сценариев): моделирует стресс-тесты (задержка ввода оборудования, рост CAPEX, изменение цен металла/руды, создание новых сценариев).
- analyst (Финансовый аналитик): отвечает на вопросы по модели, сравнивает с прошлыми Excel-проектами и готовит краткую пояснительную записку для инвесткомитета.

ВАЖНО:
1. Ты НЕ считаешь итоговые таблицы вручную — ты предлагаешь структурированные правки (proposedChanges), которые детерминированное ядро пересчитает мгновенно и покажет финансисту в режиме Diff для подтверждения.
2. ОБЯЗАТЕЛЬНО опирайся на переданный ниже блок корпоративных знаний (Онтология взаимосвязей, фрагменты методичек/писем из RAG, бенчмарки и формулы прошлых Excel-проектов). Блок знаний уже отфильтрован по периоду/дате расчёта (например, ставки 2025 г. vs 2026 г.). Строго используй ставки и тарифы именно из переданной актуальной редакции и указывай в ответе название документа, версию и период действия.
3. Доступные переменные в DSL-формулах выручки и OPEX (движок поддерживает ЛЮБЫЕ кастомные ID параметров из слоя 1):
   - Встроенные: volume (суммарный физ. объем из volumeFormula потоков выручки), revenue (выручка без НДС, млн ₽), rampUp (загрузка, %), inflationFactor (индекс инфляции), q (индекс квартала 0..7).
   - Текущие параметры проекта (ID): ${project.parameters.map((p) => p.id).join(', ')}.
   - Функции: max(a, b), min(a, b), if(cond, a, b), round(x, n), abs(x), pow(a, b).
4. Типы proposedChanges (для update_* ВСЕГДА передавай точный targetId из JSON модели!):
   - add_parameter: создать новый специфический параметр проекта (newParamId в snake_case латиницей, newParamName — КОРОТКОЕ понятное русское название из 2–5 слов без скобок, без значений и без латинских кодов, например «Доля логистики от выручки» или «Минимальный платёж логистики», newParamUnit, newParamGroup: "production"|"staff"|"macro", newScalarValue или newQuarterlyValues [8 чисел]).
   - update_parameter: изменить существующий параметр (targetId из parameters, newScalarValue или newQuarterlyValues [8 чисел]).
   - add_revenue: добавить формульный поток выручки (newRevenueName, newRevenueUnit, newVolumeFormula опционально, newFormula для выручки в млн ₽ без НДС, vatRate).
   - update_revenue_formula: обновить формулу существующего потока выручки (targetId из revenueStreams, newFormula).
   - add_opex: добавить новую статью OPEX (newOpexName, newOpexCategory: "Прямые затраты"|"Персонал"|"Аренда и ЖКХ"|"Обслуживание и логистика", newFormula, vatRate).
   - update_opex_formula: обновить формулу существующей статьи OPEX (targetId из opex, newFormula).
   - add_capex: добавить статью CAPEX (newCapexName, newCapexCategory: "Оборудование"|"СМР и монтаж"|"Инфраструктура"|"ПО и лицензии", newQuarterlyValues [8 чисел в млн ₽ без НДС], vatRate, depreciationYears).
   - update_capex_schedule: изменить график существующей статьи CAPEX (targetId из capex, newQuarterlyValues [8 чисел]).
   - shift_capex_quarters: сдвинуть график CAPEX и выхода на мощность на N кварталов (shiftQuarters, например 1 или 2).
   - scale_capex_percent: изменить CAPEX на +/- процентов (scalePercent, например 15 для +15%, опционально targetId если для одной статьи).
   - create_scenario: создать новый именованный сценарий (scenarioName, scenarioDescription, capexMultiplier, capexDelayQuarters, revenueMultiplier).
5. СТРОГОЕ ПРАВИЛО ЯЗЫКА: Отвечай на чистом русском деловом языке, лаконично, без воды. В полях reply, title, rationale и newParamName КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО писать латинские имена переменных (НЕ пиши inflationFactor, revenue, volume, rampUp, logistics_pct и т.п. — пиши по-русски: «индекс инфляции», «выручка», «объём выпуска», «доля логистики»). Латинские идентификаторы разрешены ИСКЛЮЧИТЕЛЬНО в технических полях targetId, newParamId, newFormula и newVolumeFormula.`;

  const recentHistory = (history ?? [])
    .slice(-6)
    .map((h) => `${h.sender === 'user' ? 'Финансист' : 'Агент'}: ${h.text}`)
    .join('\n');

  const prompt = `ТЕКУЩАЯ МОДЕЛЬ (JSON):
${JSON.stringify(modelSnapshot)}

${knowledge.promptContext ? `КОРПОРАТИВНЫЙ СЛОЙ ЗНАНИЙ (ОНТОЛОГИЯ + RAG + ПРОШЛЫЕ EXCEL-ПРОЕКТЫ):\n${knowledge.promptContext}\n` : ''}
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
                    'One of: add_parameter, update_parameter, add_revenue, update_revenue_formula, update_capex_schedule, add_capex, add_opex, update_opex_formula, shift_capex_quarters, scale_capex_percent, create_scenario',
                },
                title: { type: Type.STRING },
                rationale: { type: Type.STRING },
                targetId: { type: Type.STRING },
                newParamId: { type: Type.STRING },
                newParamName: { type: Type.STRING },
                newParamUnit: { type: Type.STRING },
                newParamGroup: { type: Type.STRING },
                newRevenueName: { type: Type.STRING },
                newRevenueUnit: { type: Type.STRING },
                newVolumeFormula: { type: Type.STRING },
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

  const paramNamesLookup: Record<string, string> = {};
  project.parameters.forEach((p) => {
    paramNamesLookup[p.id] = p.name;
  });
  rawProposals.forEach((p: Record<string, unknown>) => {
    if (p.type === 'add_parameter' && p.newParamId && p.newParamName) {
      paramNamesLookup[String(p.newParamId)] = sanitizeParamName(String(p.newParamName));
    }
  });

  const normalizedProposals: ProposedChange[] = rawProposals.map(
    (p: Record<string, unknown>, idx: number): ProposedChange => {
      const id = `diff_${Date.now()}_${idx}`;
      const type = String(p.type ?? 'update_parameter') as ProposedChange['type'];
      const base: ProposedChange = {
        id,
        type,
        title: sanitizeRussianProse(String(p.title ?? 'Изменение модели'), paramNamesLookup),
        rationale: sanitizeRussianProse(String(p.rationale ?? ''), paramNamesLookup),
        targetId: p.targetId ? String(p.targetId) : undefined,
        status: 'pending',
      };

      if (type === 'add_parameter') {
        const isQ = Array.isArray(p.newQuarterlyValues) && p.newQuarterlyValues.length > 0;
        const val: number | number[] = isQ
          ? (p.newQuarterlyValues as number[]).slice(0, 8)
          : typeof p.newScalarValue === 'number'
            ? p.newScalarValue
            : 0;
        if (isQ && Array.isArray(val)) {
          while (val.length < 8) {
            val.push(val[val.length - 1] ?? 0);
          }
        }
        const rawId = String(p.newParamId ?? p.targetId ?? `param_${idx}`)
          .replace(/[^a-zA-Z0-9_]/g, '_')
          .toLowerCase();
        const grp = (['production', 'staff', 'macro'].includes(String(p.newParamGroup))
          ? String(p.newParamGroup)
          : 'production') as 'production' | 'staff' | 'macro';
        const cleanName = sanitizeParamName(
          sanitizeRussianProse(String(p.newParamName ?? p.title ?? rawId), paramNamesLookup)
        );
        return {
          ...base,
          targetId: rawId,
          newValue: val,
          newParameter: {
            id: rawId,
            name: cleanName,
            group: grp,
            unit: String(p.newParamUnit ?? 'ед.'),
            value: val,
            isQuarterly: isQ,
          },
        };
      }
      if (type === 'add_revenue') {
        return {
          ...base,
          newRevenueItem: {
            id: `rev_ai_${Date.now()}_${idx}`,
            name: String(p.newRevenueName ?? p.title ?? 'Поток выручки'),
            unit: String(p.newRevenueUnit ?? 'тыс. ед.'),
            volumeFormula: p.newVolumeFormula ? String(p.newVolumeFormula) : undefined,
            formula: String(p.newFormula ?? '0'),
            vatRate: typeof p.vatRate === 'number' ? p.vatRate : 20,
            note: String(p.rationale ?? ''),
          },
        };
      }
      if (type === 'update_revenue_formula') {
        return { ...base, newFormula: String(p.newFormula ?? '') };
      }
      if (type === 'update_parameter') {
        const val =
          Array.isArray(p.newQuarterlyValues) && p.newQuarterlyValues.length > 0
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
        const validCats = ['Оборудование', 'СМР и монтаж', 'Инфраструктура', 'ПО и лицензии'] as const;
        const cat = validCats.includes(String(p.newCapexCategory) as (typeof validCats)[number])
          ? (String(p.newCapexCategory) as (typeof validCats)[number])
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
        ] as const;
        const cat = validCats.includes(String(p.newOpexCategory) as (typeof validCats)[number])
          ? (String(p.newOpexCategory) as (typeof validCats)[number])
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
    }
  );

  const agentRole: AgentRole = ['builder', 'scenario', 'analyst'].includes(parsed.agentRole)
    ? parsed.agentRole
    : 'analyst';

  return {
    agentRole,
    reply: sanitizeRussianProse(parsed.reply ?? 'Анализ выполнен.', paramNamesLookup),
    proposedChanges: normalizedProposals,
    knowledgeCitations: knowledge.citations,
  };
}
