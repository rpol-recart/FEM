import React from 'react';
import { FileSpreadsheet, Scale } from 'lucide-react';
import type { PastProjectRecord } from '../../../shared/contracts/knowledge';
import { formatNumberRu } from '../../utils/formatters';

interface PastProjectsTabProps {
  projectName: string;
  pastProjects: PastProjectRecord[];
  onOpenExcelWizard: () => void;
  onAskAgentWithPrompt: (prompt: string) => void;
}

export const PastProjectsTab: React.FC<PastProjectsTabProps> = ({
  projectName,
  pastProjects,
  onOpenExcelWizard,
  onAskAgentWithPrompt,
}) => {
  return (
    <div className="space-y-3">
      <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-emerald-950">
            Загрузите Excel-модель старого проекта — агент разберет её вместе с вами
          </div>
          <div className="text-[11px] text-emerald-900/80 mt-0.5">
            Прочитаем все листы и формулы, обсудим НДС/нормативы и сохраним знания для расчёта новых проектов.
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenExcelWizard}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer shrink-0"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Загрузить и разобрать Excel (.xlsx)</span>
        </button>
      </div>

      {pastProjects.map((pp) => (
        <div
          key={pp.id}
          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">{pp.name}</h3>
                <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                  {pp.year}
                </span>
                <span className="text-[11px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                  {pp.industry}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Файл: <span className="font-mono text-slate-700">{pp.sourceFileName}</span> · Листы:{' '}
                {pp.sheets.join(', ')}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onAskAgentWithPrompt(
                  `Сравни текущую модель «${projectName}» с прошлым Excel-проектом «${pp.name}» (${pp.sourceFileName}): проверь удельный CAPEX, маржинальность EBITDA, формулы OPEX и учтены ли уроки прошлого проекта.`
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md cursor-pointer shrink-0"
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Сравнить с текущей моделью</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <div className="p-2 bg-slate-50 rounded-md border border-slate-200/70">
              <div className="text-[10px] text-slate-500">CAPEX (факт)</div>
              <div className="text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatNumberRu(pp.capexMln, 0)} млн ₽
              </div>
            </div>
            <div className="p-2 bg-slate-50 rounded-md border border-slate-200/70">
              <div className="text-[10px] text-slate-500">Выручка / год</div>
              <div className="text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatNumberRu(pp.annualRevenueMln, 0)} млн ₽
              </div>
            </div>
            <div className="p-2 bg-slate-50 rounded-md border border-slate-200/70">
              <div className="text-[10px] text-slate-500">OPEX / год</div>
              <div className="text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatNumberRu(pp.annualOpexMln, 0)} млн ₽
              </div>
            </div>
            <div className="p-2 bg-slate-50 rounded-md border border-slate-200/70">
              <div className="text-[10px] text-slate-500">EBITDA margin</div>
              <div className="text-xs font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                {formatNumberRu(pp.ebitdaMarginPct, 1)}%
              </div>
            </div>
            <div className="p-2 bg-slate-50 rounded-md border border-slate-200/70">
              <div className="text-[10px] text-slate-500">IRR</div>
              <div className="text-xs font-bold font-mono tabular-nums text-blue-700 mt-0.5">
                {pp.irrPct !== null ? `${formatNumberRu(pp.irrPct, 1)}%` : '—'}
              </div>
            </div>
            <div className="p-2 bg-slate-50 rounded-md border border-slate-200/70">
              <div className="text-[10px] text-slate-500">Окупаемость</div>
              <div className="text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {pp.paybackYears !== null ? `${formatNumberRu(pp.paybackYears, 1)} г.` : '—'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
            <div className="p-2.5 bg-slate-50/70 border border-slate-200/70 rounded-lg space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-700">
                Удельные нормативы и бенчмарки
              </div>
              <div className="divide-y divide-slate-200/60">
                {pp.keyBenchmarks.map((b, idx) => (
                  <div key={idx} className="py-1 flex items-center justify-between gap-2">
                    <span className="text-slate-600">{b.metric}</span>
                    <span className="font-mono font-semibold text-slate-900 shrink-0">
                      {b.value} <span className="font-normal text-slate-500">{b.unit}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-2.5 bg-slate-50/70 border border-slate-200/70 rounded-lg space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-700">
                Извлеченные формулы Excel ({pp.extractedFormulas.length})
              </div>
              <div className="space-y-1.5">
                {pp.extractedFormulas.slice(0, 4).map((f, idx) => (
                  <div key={idx} className="text-[11px]">
                    <div className="text-slate-700 font-medium">
                      {f.label}{' '}
                      <span className="text-[10px] font-mono text-slate-400">
                        ({f.sheet}!{f.cell})
                      </span>
                    </div>
                    <div className="font-mono text-[10.5px] text-emerald-800 bg-white border border-slate-200 px-1.5 py-0.5 rounded mt-0.5 break-all">
                      {f.formula}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-2.5 bg-amber-50/50 border border-amber-200/70 rounded-lg space-y-1.5">
              <div className="text-[11px] font-semibold text-amber-950">
                Уроки реализации (План-Факт)
              </div>
              <ul className="space-y-1 text-[11px] text-amber-950/90 list-disc pl-4">
                {pp.lessonsLearned.map((l, idx) => (
                  <li key={idx} className="leading-snug">
                    {l}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
