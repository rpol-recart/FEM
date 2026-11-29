import { Type } from '@google/genai';
import type {
  AgentAuditRequest,
  AgentAuditResponse,
} from '../../shared/contracts/api';
import type { AuditFinding } from '../../shared/contracts/model';
import { computeFinancialModel } from '../engine/calcEngine';
import { retrieveHybridKnowledge } from '../knowledge/knowledgeEngine';
import { GEMINI_MODEL, getGeminiClient } from './geminiClient';
import { sanitizeRussianProse } from './proseSanitizer';

export async function runAuditAgent(req: AgentAuditRequest): Promise<AgentAuditResponse> {
  const { project, activeScenarioId } = req;
  const computed = computeFinancialModel(project, activeScenarioId);
  const ai = getGeminiClient();

  const knowledge = await retrieveHybridKnowledge(
    `Аудит ФЭМ ${project.name} ${project.industry} налог индексация WACC тариф ТОиР страхование CAPEX OPEX`,
    project,
    5,
    { asOfDate: req.asOfDate }
  );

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
    contents: `Проведи финансовый аудит модели с опорой на корпоративную базу знаний (Онтология, методички, письма, прошлые Excel-проекты) и верни 3–5 конкретных замечаний:\n\nМОДЕЛЬ:\n${JSON.stringify(summary)}\n\n${knowledge.promptContext ? `КОРПОРАТИВНЫЕ ЗНАНИЯ:\n${knowledge.promptContext}` : ''}`,
    config: {
      systemInstruction: `Ты — Агент-аудитор (опытный финансовый директор).
Ищи логические и методологические пробелы в модели, сверяясь с корпоративной онтологией, регламентами ФЭМ, письмами и бенчмарками прошлых Excel-проектов:
- двойная индексация затрат на инфляцию;
- забытые обязательные статьи OPEX (ТОиР, страхование, газоочистка, логистика);
- несоответствие налоговых ставок, тарифов и WACC письмам и регламентам, действующим на дату расчёта модели (указывай редакцию и период действия документа);
- отклонения от удельных норм и бенчмарков прошлых проектов.
Для каждого замечания укажи knowledgeSource (название документа/правила онтологии или прошлого проекта, если опирался на него) и готовый запрос (suggestedPrompt) для Агента-методолога, чтобы исправить проблему в один клик. Пиши кратко и предметно на чистом русском языке без латинских имен переменных (не пиши inflationFactor, revenue и т.п. в тексте).`,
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
                knowledgeSource: { type: Type.STRING },
              },
              required: ['severity', 'title', 'detail'],
            },
          },
        },
        required: ['findings'],
      },
    },
  });

  const auditParamLookup: Record<string, string> = {};
  project.parameters.forEach((p) => {
    auditParamLookup[p.id] = p.name;
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  const findings: AuditFinding[] = (parsed.findings ?? []).map(
    (f: Record<string, unknown>, idx: number): AuditFinding => ({
      id: `ai_audit_${Date.now()}_${idx}`,
      severity: (['error', 'warning', 'info'].includes(String(f.severity))
        ? String(f.severity)
        : 'warning') as AuditFinding['severity'],
      source: 'ai',
      title: sanitizeRussianProse(String(f.title ?? 'Замечание аудита'), auditParamLookup),
      detail: sanitizeRussianProse(String(f.detail ?? ''), auditParamLookup),
      targetSection: ['parameters', 'capex', 'opex', 'cashflow'].includes(String(f.targetSection))
        ? (String(f.targetSection) as AuditFinding['targetSection'])
        : undefined,
      targetId: f.targetId ? String(f.targetId) : undefined,
      suggestedPrompt: f.suggestedPrompt
        ? sanitizeRussianProse(String(f.suggestedPrompt), auditParamLookup)
        : undefined,
      knowledgeSource: f.knowledgeSource ? String(f.knowledgeSource) : undefined,
    })
  );

  return {
    findings,
    knowledgeCitations: knowledge.citations,
  };
}
