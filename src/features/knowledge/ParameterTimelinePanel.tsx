import React, { useMemo } from 'react';
import { Calendar, Clock, RefreshCw } from 'lucide-react';
import type {
  KnowledgeDocument,
  OntologyEntity,
} from '../../../shared/contracts/knowledge';
import { formatValidityPeriodRu } from './constants';

interface ParameterTimelinePanelProps {
  entities: OntologyEntity[];
  documents: KnowledgeDocument[];
  isReconciling: boolean;
  onReconcile: () => void;
  onSelectEntity: (entityId: string) => void;
}

const PARAMETER_LABELS: Record<string, string> = {
  wacc_base: 'Ставка дисконтирования WACC',
  elec_tariff_vn: 'Тариф на электроэнергию (ВН / СН2)',
  contingency_smr: 'Резерв Contingency по СМР',
  profit_tax_rate: 'Налог на прибыль и НДС',
  toir_rate: 'ТОиР и запчасти оборудования',
  insurance_rate: 'Страхование имущества и ОС',
  payroll_tax_rate: 'Страховые взносы на ФОТ',
  no_double_indexation: 'Запрет двойной индексации',
};

export const ParameterTimelinePanel: React.FC<ParameterTimelinePanelProps> = ({
  entities,
  documents,
  isReconciling,
  onReconcile,
  onSelectEntity,
}) => {
  const docsById = useMemo(
    () => new Map(documents.map((d) => [d.id, d])),
    [documents]
  );

  const timelines = useMemo(() => {
    const groups = new Map<string, OntologyEntity[]>();
    for (const ent of entities) {
      if (!ent.parameterKey) continue;
      const owner = ent.sourceDocId ? docsById.get(ent.sourceDocId) : undefined;
      if (owner?.status === 'archived') continue;
      const list = groups.get(ent.parameterKey) ?? [];
      list.push(ent);
      groups.set(ent.parameterKey, list);
    }

    return Array.from(groups.entries())
      .map(([key, versions]) => {
        const sorted = [...versions].sort((a, b) =>
          (a.effectiveFrom || '0000-01-01').localeCompare(b.effectiveFrom || '0000-01-01')
        );
        const latest = sorted[sorted.length - 1];
        const title =
          PARAMETER_LABELS[key] ??
          latest?.name.replace(/\s*\([^)]*20\d{2}[^)]*\)\s*$/i, '').trim() ??
          key;
        return { key, title, versions: sorted };
      })
      .sort((a, b) => {
        if (b.versions.length !== a.versions.length) {
          return b.versions.length - a.versions.length;
        }
        return a.title.localeCompare(b.title, 'ru');
      });
  }, [entities, docsById]);

  if (timelines.length === 0) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <Clock className="w-3.5 h-3.5 text-blue-700" />
            <span>Хронология нормативов и ставок по периодам ({timelines.length})</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Сроки окончания рассчитываются автоматически при выходе новой редакции документа или частичного письма (открытый период = действует до новой редакции)
          </div>
        </div>
        <button
          type="button"
          disabled={isReconciling}
          onClick={onReconcile}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors cursor-pointer disabled:opacity-50"
          title="Пересчитать сроки действия документов и параметров в хронологическом порядке"
        >
          <RefreshCw className={`w-3 h-3 ${isReconciling ? 'animate-spin' : ''}`} />
          <span>Пересчитать сроки</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {timelines.map((tl) => (
          <div
            key={tl.key}
            className="p-2.5 bg-slate-50/70 border border-slate-200/80 rounded-lg space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">{tl.title}</span>
              <span className="text-[10px] font-mono text-slate-400">{tl.key}</span>
            </div>

            <div className="flex flex-wrap items-stretch gap-1.5">
              {tl.versions.map((ver, idx) => {
                const isLatest = idx === tl.versions.length - 1 && !ver.effectiveTo;
                const doc = ver.sourceDocId ? docsById.get(ver.sourceDocId) : undefined;
                return (
                  <button
                    key={ver.id}
                    type="button"
                    onClick={() => onSelectEntity(ver.id)}
                    className={`flex-1 min-w-[155px] text-left p-2 rounded-md border transition-colors cursor-pointer ${
                      isLatest
                        ? 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-400'
                        : 'bg-white border-slate-200 hover:border-blue-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span
                        className={`inline-flex items-center gap-0.5 font-mono ${
                          isLatest ? 'text-emerald-800 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        <Calendar className="w-2.5 h-2.5 shrink-0" />
                        <span>{formatValidityPeriodRu(ver.effectiveFrom, ver.effectiveTo)}</span>
                      </span>
                      {isLatest && (
                        <span className="text-[9px] font-semibold text-emerald-700">
                          актуально
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-slate-900 mt-0.5 leading-snug">
                      {ver.typicalRange || ver.name}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate mt-0.5">
                      {doc?.version ? `${doc.version} · ` : ''}
                      {ver.sourceDocName || 'Корпоративная норма'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
