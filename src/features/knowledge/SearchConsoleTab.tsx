import React from 'react';
import { Loader2, Search } from 'lucide-react';
import type { KnowledgeQueryResponse } from '../../../shared/contracts/knowledge';
import { ReadableFormula } from '../../components/FormulaDisplay';
import { formatNumberRu } from '../../utils/formatters';
import { CATEGORY_LABELS, PRESET_QUERIES } from './constants';

interface SearchConsoleTabProps {
  projectName: string;
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  isSearching: boolean;
  searchResult: KnowledgeQueryResponse | null;
  paramNamesMap: Record<string, string>;
  onRunSearch: (overrideQuery?: string) => void;
}

export const SearchConsoleTab: React.FC<SearchConsoleTabProps> = ({
  projectName,
  searchQuery,
  onChangeSearchQuery,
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
            Проверка гибридного поиска (Векторный RAG + Обход Онтологии + Прошлые Excel-проекты)
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Проверьте, какой именно контекст из базы знаний получат агенты при ответе на ваш вопрос по проекту «{projectName}»
          </div>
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
              placeholder="Например: правила индексации OPEX, ставка налога на прибыль, расход электроэнергии ДСП..."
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="text-xs font-semibold text-slate-900">
              1. Найденные фрагменты RAG ({searchResult.ragMatches.length})
            </div>
            {searchResult.ragMatches.length === 0 ? (
              <div className="text-xs text-slate-500">Релевантных фрагментов не найдено.</div>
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
                    <div className="text-[10.5px] text-slate-400">
                      {CATEGORY_LABELS[m.category]} · {m.docName}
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
      )}
    </div>
  );
};
