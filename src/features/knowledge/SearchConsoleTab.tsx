import React from 'react';
import { Calendar, Loader2, Search } from 'lucide-react';
import type { KnowledgeQueryResponse } from '../../../shared/contracts/knowledge';
import { ReadableFormula } from '../../components/FormulaDisplay';
import { formatNumberRu } from '../../utils/formatters';
import {
  CATEGORY_LABELS,
  DOC_STATUS_LABELS,
  PRESET_QUERIES,
  formatIsoDateRu,
  formatValidityPeriodRu,
} from './constants';

interface SearchConsoleTabProps {
  projectName: string;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  asOfDate: string;
  onChangeAsOfDate: (date: string) => void;
  includeArchived: boolean;
  onChangeIncludeArchived: (val: boolean) => void;
  isSearching: boolean;
  searchResult: KnowledgeQueryResponse | null;
  paramNamesMap: Record<string, string>;
  onRunSearch: (overrideQuery?: string, overrideAsOfDate?: string) => void;
}

const QUICK_DATES: Array<{ label: string; value: string }> = [
  { label: 'Авто по запросу', value: '' },
  { label: '2025 год', value: '2025-07-01' },
  { label: '2026 год', value: '2026-07-01' },
  { label: '2027 год', value: '2027-07-01' },
];

export const SearchConsoleTab: React.FC<SearchConsoleTabProps> = ({
  projectName,
  searchQuery,
  onChangeSearchQuery,
  asOfDate,
  onChangeAsOfDate,
  includeArchived,
  onChangeIncludeArchived,
  isSearching,
  searchResult,
  paramNamesMap,
  onRunSearch,
}) => {
  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div>
          <div className="text-xs font-semibold text-slate-900">
            Проверка гибридного поиска с учётом срока действия документов (RAG + Онтология + Прошлые проекты)
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Проверьте, какие ставки, тарифы и регламенты получат агенты по проекту «{projectName}» на выбранную дату или год расчёта
          </div>
        </div>

        {/* Temporal Date Selector */}
        <div className="flex flex-wrap items-center gap-2 p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
            <Calendar className="w-3.5 h-3.5 text-blue-600" />
            <span>Дата / год расчёта:</span>
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {QUICK_DATES.map((qd) => (
              <button
                key={qd.label}
                type="button"
                onClick={() => {
                  onChangeAsOfDate(qd.value);
                  if (searchQuery.trim()) {
                    onRunSearch(searchQuery, qd.value);
                  }
                }}
                className={`px-2 py-1 text-[11px] rounded border transition-colors cursor-pointer ${
                  asOfDate === qd.value
                    ? 'bg-blue-700 text-white border-blue-700 font-medium'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {qd.label}
              </button>
            ))}
          </div>
          <input
            type="date"
            value={asOfDate}
            onChange={(e) => onChangeAsOfDate(e.target.value)}
            title="Произвольная дата расчёта"
            className="px-2 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded text-slate-700"
          />
          <label className="inline-flex items-center gap-1.5 ml-auto text-[11px] text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => onChangeIncludeArchived(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Включая архив</span>
          </label>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRunSearch();
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              placeholder="Например: ставка WACC и тариф электроэнергии за 2025 год..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching || !searchQuery.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md cursor-pointer"
          >
            {isSearching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>Найти контекст</span>
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {PRESET_QUERIES.map((pq) => (
            <button
              key={pq}
              type="button"
              onClick={() => onRunSearch(pq)}
              className="px-2.5 py-1 text-[11px] text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer transition-colors"
            >
              {pq}
            </button>
          ))}
        </div>
      </div>

      {searchResult && (
        <div className="space-y-3">
          {searchResult.effectiveAsOfDate && (
            <div className="px-3 py-2 bg-blue-50/70 border border-blue-200 rounded-lg text-xs text-blue-900 flex flex-wrap items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-blue-700 shrink-0" />
              <span>
                Применён фильтр актуальности на дату расчёта:{' '}
                <strong className="font-mono">
                  {formatIsoDateRu(searchResult.effectiveAsOfDate)}
                </strong>{' '}
                (отбираются только документы и нормы, действовавшие в этот период).
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="text-xs font-semibold text-slate-900">
                1. Найденные фрагменты RAG ({searchResult.ragMatches.length})
              </div>
              {searchResult.ragMatches.length === 0 ? (
                <div className="text-xs text-slate-500">
                  Релевантных фрагментов, действовавших на эту дату, не найдено.
                </div>
              ) : (
                <div className="space-y-2">
                  {searchResult.ragMatches.map((m) => (
                    <div
                      key={m.chunkId}
                      className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{m.sectionTitle}</span>
                        <span className="font-mono text-[10.5px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded-xs shrink-0">
                          {m.score}% · {m.matchMode === 'hybrid' ? 'Вектор+Лексика' : 'Лексика'}
                        </span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{m.text}</p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500 pt-0.5">
                        <span>
                          {CATEGORY_LABELS[m.category]} · {m.docName}
                        </span>
                        {m.version && (
                          <span className="font-mono px-1.5 py-0.25 rounded bg-blue-50 text-blue-700 border border-blue-200">
                            {m.version}
                          </span>
                        )}
                        {(m.effectiveFrom || m.effectiveTo) && (
                          <span className="font-mono px-1.5 py-0.25 rounded bg-white border border-slate-200 text-slate-600">
                            {formatValidityPeriodRu(m.effectiveFrom, m.effectiveTo)}
                          </span>
                        )}
                        {m.status && m.status !== 'active' && (
                          <span className="px-1.5 py-0.25 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            {DOC_STATUS_LABELS[m.status]}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-900">
                  2. Активированные связи онтологии ({searchResult.matchedRelations.length})
                </div>
                <div className="space-y-1.5">
                  {searchResult.matchedRelations.map((r) => (
                    <div
                      key={r.id}
                      className="p-2 bg-violet-50/50 border border-violet-200/80 rounded-md text-xs space-y-0.5"
                    >
                      <div className="font-semibold text-slate-900">
                        {r.sourceName} → {r.targetName}
                      </div>
                      <div className="text-[11px] text-slate-600">{r.label}</div>
                      {r.formulaHint && (
                        <div className="pt-0.5">
                          <ReadableFormula
                            formula={r.formulaHint}
                            paramNames={paramNamesMap}
                            allowRawToggle
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-900">
                  3. Похожие прошлые Excel-проекты ({searchResult.matchedPastProjects.length})
                </div>
                <div className="space-y-2">
                  {searchResult.matchedPastProjects.map((pp) => (
                    <div
                      key={pp.id}
                      className="p-2.5 bg-emerald-50/50 border border-emerald-200/80 rounded-md text-xs space-y-1"
                    >
                      <div className="font-semibold text-slate-900">{pp.name}</div>
                      <div className="font-mono text-[11px] text-slate-700">
                        CAPEX {formatNumberRu(pp.capexMln, 0)} млн ₽ · EBITDA {pp.ebitdaMarginPct}% · IRR{' '}
                        {pp.irrPct ?? '—'}%
                      </div>
                      <div className="text-[10.5px] text-slate-500">{pp.sourceFileName}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
