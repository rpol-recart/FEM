import React from 'react';
import { FileText } from 'lucide-react';
import {
  ComputedModelResult,
  FinancialProject,
  PERIODS,
  SelectedCellInfo,
  SourceDocument,
} from '../../../shared/contracts/model';
import { ParamMeta, ReadableFormula } from '../../components/FormulaDisplay';
import { formatNumberRu } from '../../utils/formatters';

interface FormulaVarValue {
  id: string;
  label: string;
  value: string;
}

interface InspectorTabProps {
  project: FinancialProject;
  inspectorProject: FinancialProject;
  inspectorComputed: ComputedModelResult;
  selectedCell: SelectedCellInfo | null;
  activeDocument: SourceDocument | null;
  displayedDoc: SourceDocument | null;
  activeHighlightLine: number | null;
  docViewerRef: React.RefObject<HTMLDivElement | null>;
  paramNamesMap: Record<string, string>;
  paramMetaMap: Record<string, ParamMeta>;
  formulaVarValues: FormulaVarValue[];
  onSelectDocument: (docId: string) => void;
  onApproveAiOrigin: (section: 'parameters' | 'capex' | 'opex', id: string) => void;
  onJumpToRow: (
    section: 'parameters' | 'capex' | 'opex' | 'cashflow',
    rowId?: string
  ) => void;
}

export const InspectorTab: React.FC<InspectorTabProps> = ({
  project,
  inspectorProject,
  inspectorComputed,
  selectedCell,
  activeDocument,
  displayedDoc,
  activeHighlightLine,
  docViewerRef,
  paramNamesMap,
  paramMetaMap,
  formulaVarValues,
  onSelectDocument,
  onApproveAiOrigin,
  onJumpToRow,
}) => {
  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
      {/* Selected Cell Lineage Card */}
      <div className="p-3.5 bg-white border border-slate-200 rounded-lg space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500">
              {selectedCell
                ? `${
                    selectedCell.section === 'parameters'
                      ? 'Слой 1 · Параметры'
                      : selectedCell.section === 'capex'
                        ? 'Слой 2 · CAPEX'
                        : selectedCell.section === 'opex'
                          ? 'Слой 2 · OPEX'
                          : 'Слой 3 · CashFlow'
                  }${
                    selectedCell.quarterIndex !== null
                      ? ` · ${PERIODS[selectedCell.quarterIndex]}`
                      : ''
                  }`
                : 'Инспектор ячейки'}
            </div>
            <div className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
              {selectedCell ? selectedCell.rowName : 'Выберите ячейку в таблице'}
            </div>
          </div>
          {selectedCell && (
            <div className="text-right shrink-0">
              <div className="text-sm font-bold font-mono tabular-nums text-slate-900">
                {formatNumberRu(
                  selectedCell.value,
                  Math.abs(selectedCell.value * 10 - Math.round(selectedCell.value * 10)) > 1e-4
                    ? 2
                    : 1
                )}
              </div>
              <div className="text-[11px] text-slate-500">{selectedCell.unit ?? ''}</div>
            </div>
          )}
        </div>

        {selectedCell?.origin === 'ai_proposed' &&
          selectedCell.section !== 'cashflow' && (
            <div className="p-2.5 bg-violet-50 border border-violet-200 rounded-md flex items-center justify-between gap-2">
              <span className="text-[11px] text-violet-900">
                Предложено ИИ — ожидает ревью
              </span>
              <button
                type="button"
                onClick={() =>
                  onApproveAiOrigin(
                    selectedCell.section as 'parameters' | 'capex' | 'opex',
                    selectedCell.rowId
                  )
                }
                className="px-2 py-1 text-[11px] font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded cursor-pointer"
              >
                Подтвердить
              </button>
            </div>
          )}

        {/* Formula & Variable Breakdown */}
        {selectedCell?.formula && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="text-[11px] font-semibold text-slate-600">
              Формула и дерево зависимостей
            </div>
            <div className="p-2 bg-slate-50 border border-slate-200/80 rounded-md">
              <ReadableFormula
                formula={selectedCell.formula}
                paramNames={paramNamesMap}
                paramMeta={paramMetaMap}
                allowRawToggle
              />
            </div>

            {formulaVarValues.length > 0 && selectedCell.rowId !== 'cf_depr' && (
              <div className="divide-y divide-slate-100 text-xs">
                {formulaVarValues.map((fv) => (
                  <div
                    key={fv.id}
                    className="py-1.5 flex items-center justify-between gap-2"
                  >
                    <span className="text-slate-600 truncate">{fv.label}</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                      {fv.value}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Detailed Item-by-Item Breakdown for Layer 3 CashFlow Rows */}
        {selectedCell?.section === 'cashflow' && selectedCell.rowId === 'cf_depr' && (() => {
          const q = selectedCell.quarterIndex ?? 0;
          const items = inspectorComputed.depreciationByItem ?? [];
          const activeItems = items.filter((d) => (d.values[q] ?? 0) > 0);
          return (
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <div className="p-2 bg-blue-50/60 border border-blue-200/70 rounded-md text-[11px] text-slate-700 leading-relaxed">
                <span className="font-semibold text-slate-900">Правило расчёта:</span>{' '}
                Линейная амортизация по каждому объекту CAPEX:
                <div className="font-mono text-[10.5px] text-blue-900 mt-0.5">
                  Стоимость без НДС ÷ (Срок службы × 4 кв.)
                </div>
                <span className="text-slate-500">
                  Начисляется со следующего квартала после завершения вложений по объекту.
                </span>
              </div>

              {items.length === 0 ? (
                <div className="text-[11px] text-slate-500">
                  Статьи CAPEX в модели отсутствуют.
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-700 flex items-center justify-between">
                    <span>Разбивка по объектам CAPEX ({PERIODS[q]}):</span>
                    <span className="text-slate-400 font-normal">
                      активно {activeItems.length} из {items.length}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-md bg-slate-50/40">
                    {items.map((d) => {
                      const qVal = d.values[q] ?? 0;
                      const isActive = qVal > 0;
                      const startLabel =
                        d.startDeprQ < PERIODS.length ? PERIODS[d.startDeprQ] : 'после горизонта 2027 Q4';
                      return (
                        <div key={d.itemId} className="p-2 text-[11px] space-y-0.5">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onJumpToRow('capex', d.itemId)}
                              className="font-medium text-slate-800 hover:text-blue-700 text-left leading-snug cursor-pointer"
                              title="Показать этот объект в разделе CAPEX"
                            >
                              {d.name}
                            </button>
                            <span
                              className={`font-mono tabular-nums font-semibold shrink-0 ${
                                isActive ? 'text-red-700' : 'text-slate-400'
                              }`}
                            >
                              {isActive ? `−${formatNumberRu(qVal, 2)}` : '0,0'} млн ₽
                            </span>
                          </div>
                          <div className="text-[10.5px] text-slate-500 flex flex-wrap items-center justify-between gap-1">
                            {d.totalCapexExclVat > 0 && d.depreciationYears > 0 ? (
                              <span className="font-mono">
                                {formatNumberRu(d.totalCapexExclVat, 1)} млн ÷ ({d.depreciationYears} л. × 4 кв.) ={' '}
                                {formatNumberRu(d.quarterlyDepr, 2)}/кв.
                              </span>
                            ) : (
                              <span>Нет вложений CAPEX или срок = 0</span>
                            )}
                            <span
                              className={
                                isActive ? 'text-emerald-700 font-medium' : 'text-amber-700'
                              }
                            >
                              {isActive
                                ? `введён с ${startLabel}`
                                : d.totalCapexExclVat > 0
                                  ? `старт с ${startLabel}`
                                  : ''}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between text-xs font-semibold pt-1 px-1">
                    <span className="text-slate-700">Итого за {PERIODS[q]}:</span>
                    <span className="font-mono tabular-nums text-red-700">
                      {formatNumberRu(selectedCell.value, 2)} млн ₽
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {selectedCell?.section === 'cashflow' && selectedCell.rowId === 'cf_opex' && (() => {
          const q = selectedCell.quarterIndex ?? 0;
          return (
            <div className="space-y-1.5 pt-2 border-t border-slate-100">
              <div className="text-[11px] font-semibold text-slate-700">
                Слагаемые OPEX за {PERIODS[q]}:
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-md bg-slate-50/40 text-[11px]">
                {inspectorProject.opex.map((o) => {
                  const v = inspectorComputed.opexByItem[o.id]?.[q] ?? 0;
                  return (
                    <div key={o.id} className="px-2 py-1.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onJumpToRow('opex', o.id)}
                        className="text-slate-700 hover:text-blue-700 truncate text-left cursor-pointer"
                      >
                        {o.name}
                      </button>
                      <span className="font-mono tabular-nums font-medium text-red-700 shrink-0">
                        −{formatNumberRu(v, 2)} млн ₽
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {selectedCell?.section === 'cashflow' && selectedCell.rowId === 'cf_icf' && (() => {
          const q = selectedCell.quarterIndex ?? 0;
          return (
            <div className="space-y-1.5 pt-2 border-t border-slate-100">
              <div className="text-[11px] font-semibold text-slate-700">
                Отток CAPEX с НДС за {PERIODS[q]}:
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-md bg-slate-50/40 text-[11px]">
                {inspectorProject.capex.map((c) => {
                  const base = inspectorComputed.capexByItem[c.id]?.[q] ?? 0;
                  const inclVat = base * (1 + c.vatRate / 100);
                  return (
                    <div key={c.id} className="px-2 py-1.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onJumpToRow('capex', c.id)}
                        className="text-slate-700 hover:text-blue-700 truncate text-left cursor-pointer"
                      >
                        {c.name} <span className="text-slate-400">(+{c.vatRate}% НДС)</span>
                      </button>
                      <span
                        className={`font-mono tabular-nums font-medium shrink-0 ${
                          inclVat > 0 ? 'text-red-700' : 'text-slate-400'
                        }`}
                      >
                        {inclVat > 0 ? `−${formatNumberRu(inclVat, 1)}` : '0,0'} млн ₽
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {selectedCell?.section === 'cashflow' && selectedCell.rowId === 'cf_vat' && (() => {
          const q = selectedCell.quarterIndex ?? 0;
          const outVat = inspectorComputed.revenueOutputVat?.[q] ?? 0;
          const inOpexVat = inspectorComputed.opexInputVat?.[q] ?? 0;
          const inCapexVat = inspectorComputed.capexInputVat?.[q] ?? 0;
          return (
            <div className="space-y-1.5 pt-2 border-t border-slate-100 text-[11px]">
              <div className="font-semibold text-slate-700">
                Компоненты НДС за {PERIODS[q]}:
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-md bg-slate-50/40">
                <div className="px-2 py-1.5 flex justify-between">
                  <span className="text-slate-600">+ Входящий НДС по CAPEX (возмещение)</span>
                  <span className="font-mono text-emerald-700">+{formatNumberRu(inCapexVat, 2)}</span>
                </div>
                <div className="px-2 py-1.5 flex justify-between">
                  <span className="text-slate-600">+ Входящий НДС по OPEX (вычет)</span>
                  <span className="font-mono text-emerald-700">+{formatNumberRu(inOpexVat, 2)}</span>
                </div>
                <div className="px-2 py-1.5 flex justify-between">
                  <span className="text-slate-600">− Исходящий НДС с выручки</span>
                  <span className="font-mono text-red-700">−{formatNumberRu(outVat, 2)}</span>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Split-Screen Source Document Viewer with Highlighted Citation */}
      <div
        ref={docViewerRef}
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <FileText className="w-3.5 h-3.5 text-blue-700 shrink-0" />
            <span className="text-xs font-semibold text-slate-800 truncate">
              Первоисточник (трассировка)
            </span>
          </div>
          <select
            value={displayedDoc?.id ?? ''}
            onChange={(e) => onSelectDocument(e.target.value)}
            className="text-[11px] text-slate-700 bg-white border border-slate-200 rounded px-1.5 py-0.5 max-w-[155px] truncate focus:outline-none"
          >
            {project.documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        {displayedDoc ? (
          <div className="p-3.5 space-y-3">
            <div className="text-[11px] text-slate-500">
              {displayedDoc.name} · {displayedDoc.uploadedAt}
            </div>
            <p className="text-xs text-slate-600">{displayedDoc.summary}</p>

            {/* Linked Model Drivers from this Document */}
            {(() => {
              const linkedRows: Array<{
                section: 'parameters' | 'capex' | 'opex';
                sectionLabel: string;
                id: string;
                name: string;
                line: number;
              }> = [
                ...project.parameters
                  .filter((p) => p.sourceRef?.docId === displayedDoc.id)
                  .map((p) => ({
                    section: 'parameters' as const,
                    sectionLabel: 'Параметр',
                    id: p.id,
                    name: p.name,
                    line: p.sourceRef!.lineNumber,
                  })),
                ...project.capex
                  .filter((c) => c.sourceRef?.docId === displayedDoc.id)
                  .map((c) => ({
                    section: 'capex' as const,
                    sectionLabel: 'CAPEX',
                    id: c.id,
                    name: c.name,
                    line: c.sourceRef!.lineNumber,
                  })),
                ...project.opex
                  .filter((o) => o.sourceRef?.docId === displayedDoc.id)
                  .map((o) => ({
                    section: 'opex' as const,
                    sectionLabel: 'OPEX',
                    id: o.id,
                    name: o.name,
                    line: o.sourceRef!.lineNumber,
                  })),
              ];

              if (linkedRows.length === 0) return null;
              return (
                <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-md space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-700">
                    Связанные статьи модели ({linkedRows.length})
                  </div>
                  <div className="space-y-1">
                    {linkedRows.map((lr) => (
                      <button
                        key={`${lr.section}_${lr.id}`}
                        type="button"
                        onClick={() => onJumpToRow(lr.section, lr.id)}
                        className="w-full text-left flex items-center justify-between gap-2 text-[11px] px-1.5 py-1 hover:bg-white rounded transition-colors cursor-pointer"
                      >
                        <span className="truncate text-slate-800">{lr.name}</span>
                        <span className="text-slate-400 font-mono shrink-0">
                          {lr.sectionLabel} · #{lr.line}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {displayedDoc.pages.map((page) => (
              <div
                key={page.pageNumber}
                className="border border-slate-200 rounded-md overflow-hidden"
              >
                <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600 flex items-center justify-between">
                  <span className="truncate">{page.title}</span>
                  <span className="font-mono text-slate-400 shrink-0">
                    Стр. {page.pageNumber}
                  </span>
                </div>
                <div className="p-2 space-y-1 font-mono text-[11px] leading-relaxed bg-white">
                  {page.lines.map((line) => {
                    const isCited =
                      activeHighlightLine === line.lineNumber &&
                      (!selectedCell?.sourceRef ||
                        selectedCell.sourceRef.docId === displayedDoc.id ||
                        activeDocument?.id === displayedDoc.id);
                    return (
                      <div
                        key={line.lineNumber}
                        className={`px-1.5 py-1 rounded-xs transition-colors ${
                          isCited
                            ? 'bg-amber-100/90 text-slate-950 ring-1 ring-amber-300 font-medium'
                            : 'text-slate-600'
                        }`}
                      >
                        {line.text}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4 text-xs text-slate-500">
            Нет привязанного документа. Загрузите смету или КП в левой панели.
          </div>
        )}
      </div>
    </div>
  );
};
