import React, { useMemo, useRef, useState } from 'react';
import { Delete, Code2, Check, X } from 'lucide-react';
import {
  ComputedModelResult,
  FinancialProject,
  ModelParameter,
  ProposedChange,
} from '../../shared/contracts/model';
import { formulaToReadableChips } from '../utils/formulaDisplay';
import { formatNumberRu } from '../utils/formatters';

export interface ParamMeta {
  id: string;
  name: string;
  unit?: string;
  valueHint?: string;
}

/**
 * Builds a comprehensive Russian name lookup map from active project parameters
 * plus any newly proposed parameters in pending Diffs.
 */
export function buildParamNamesMap(
  project?: FinancialProject | null,
  pendingChanges?: ProposedChange[],
  extraParams?: Array<{ id: string; name: string }>
): Record<string, string> {
  const map: Record<string, string> = {};
  project?.parameters.forEach((p) => {
    map[p.id] = p.name;
  });
  pendingChanges?.forEach((ch) => {
    if (ch.type === 'add_parameter' && ch.newParameter) {
      map[ch.newParameter.id] = ch.newParameter.name;
    }
  });
  extraParams?.forEach((p) => {
    map[p.id] = p.name;
  });
  return map;
}

/**
 * Builds hover-tooltip metadata (Russian name, unit, current numeric value) for variables.
 */
export function buildParamMetaMap(
  project?: FinancialProject | null,
  computed?: ComputedModelResult | null,
  quarterIndex = 0,
  extraParams?: Array<{ id: string; name: string; unit?: string; value?: number | number[] }>
): Record<string, ParamMeta> {
  const map: Record<string, ParamMeta> = {
    volume: {
      id: 'volume',
      name: 'Объем выпуска',
      unit: 'тыс. ед.',
      valueHint: computed ? `${formatNumberRu(computed.volume[quarterIndex] ?? 0, 1)} тыс. ед.` : undefined,
    },
    revenue: {
      id: 'revenue',
      name: 'Выручка (без НДС)',
      unit: 'млн ₽',
      valueHint: computed
        ? `${formatNumberRu(computed.revenueExclVat[quarterIndex] ?? 0, 1)} млн ₽`
        : undefined,
    },
    rampUp: {
      id: 'rampUp',
      name: 'Загрузка мощностей',
      unit: '%',
      valueHint: computed ? `${formatNumberRu(computed.rampUp[quarterIndex] ?? 0, 0)}%` : undefined,
    },
    inflationFactor: {
      id: 'inflationFactor',
      name: 'Накопленный индекс инфляции',
      valueHint: computed ? formatNumberRu(computed.inflationFactor[quarterIndex] ?? 1, 3) : undefined,
    },
    q: {
      id: 'q',
      name: 'Номер квартала (от 0 до 7)',
      valueHint: String(quarterIndex),
    },
    CAPEX_Depreciation: {
      id: 'CAPEX_Depreciation',
      name: 'Амортизация CAPEX',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.depreciation[quarterIndex] ?? 0, 2)} млн ₽` : undefined,
    },
    OPEX: {
      id: 'OPEX',
      name: 'Операционные расходы (без НДС)',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.opexTotalExclVat[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    EBITDA: {
      id: 'EBITDA',
      name: 'EBITDA',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.ebitda[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    OCF: {
      id: 'OCF',
      name: 'Операционный поток (OCF)',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.operatingCashFlow[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    ICF: {
      id: 'ICF',
      name: 'Инвестиционный поток (ICF)',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.investingCashFlow[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    FCF: {
      id: 'FCF',
      name: 'Свободный поток (FCF)',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.freeCashFlow[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    CAPEX_CashOut_incl_VAT: {
      id: 'CAPEX_CashOut_incl_VAT',
      name: 'Отток CAPEX с НДС',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.capexCashOutInclVat[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    revenue_incl_VAT: {
      id: 'revenue_incl_VAT',
      name: 'Выручка с НДС',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.revenueInclVat[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    OPEX_incl_VAT: {
      id: 'OPEX_incl_VAT',
      name: 'OPEX с НДС',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.opexCashOutInclVat[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    profitTax: {
      id: 'profitTax',
      name: 'Налог на прибыль',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.profitTax[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    vatBalance: {
      id: 'vatBalance',
      name: 'Сальдо НДС',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.vatBalance[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
    EBIT_after_loss_offset: {
      id: 'EBIT_after_loss_offset',
      name: 'Налоговая база EBIT',
      unit: 'млн ₽',
      valueHint: computed ? `${formatNumberRu(computed.ebit[quarterIndex] ?? 0, 1)} млн ₽` : undefined,
    },
  };

  const addParam = (p: { id: string; name: string; unit?: string; value?: number | number[] }) => {
    let valueHint: string | undefined;
    if (p.value !== undefined) {
      const v = Array.isArray(p.value) ? p.value[quarterIndex] ?? p.value[0] ?? 0 : p.value;
      valueHint = `${formatNumberRu(v, 2)} ${p.unit ?? ''}`.trim();
    }
    map[p.id] = { id: p.id, name: p.name, unit: p.unit, valueHint };
  };

  project?.parameters.forEach(addParam);
  extraParams?.forEach(addParam);
  return map;
}

interface ReadableFormulaProps {
  formula: string;
  paramNames?: Record<string, string>;
  paramMeta?: Record<string, ParamMeta>;
  tone?: 'neutral' | 'before' | 'after';
  size?: 'xs' | 'sm';
  showEquals?: boolean;
  allowRawToggle?: boolean;
  className?: string;
}

export const ReadableFormula: React.FC<ReadableFormulaProps> = ({
  formula,
  paramNames = {},
  paramMeta,
  tone = 'neutral',
  size = 'xs',
  showEquals = true,
  allowRawToggle = false,
  className = '',
}) => {
  const [showRaw, setShowRaw] = useState(false);
  const chips = useMemo(() => formulaToReadableChips(formula, paramNames), [formula, paramNames]);

  if (!formula || !formula.trim()) {
    return <span className="text-[11px] text-slate-400 italic">Формула не задана</span>;
  }

  const varClass =
    tone === 'before'
      ? 'bg-red-100/80 text-red-900 border-red-200/90'
      : tone === 'after'
        ? 'bg-emerald-100/80 text-emerald-950 border-emerald-200/90'
        : 'bg-emerald-50 text-emerald-900 border-emerald-200/80';

  const textSize = size === 'sm' ? 'text-xs' : 'text-[11px]';

  return (
    <div className={`inline-flex flex-wrap items-center gap-1 leading-relaxed ${className}`}>
      {showRaw ? (
        <span className="font-mono text-[11px] text-slate-700 break-all">
          {showEquals ? `= ${formula}` : formula}
        </span>
      ) : (
        <>
          {showEquals && <span className="font-mono text-slate-400 text-[11px] mr-0.5">=</span>}
          {chips.map((chip, idx) => {
            if (chip.kind === 'var') {
              const meta = paramMeta?.[chip.raw];
              const tooltip = meta?.valueHint
                ? `${meta.name}: ${meta.valueHint}`
                : meta?.unit
                  ? `${meta.name} (${meta.unit})`
                  : chip.label;
              return (
                <span
                  key={idx}
                  title={tooltip}
                  className={`px-1.5 py-0.5 ${textSize} font-medium border rounded-xs leading-tight ${varClass}`}
                >
                  {chip.label}
                </span>
              );
            }
            if (chip.kind === 'fn') {
              return (
                <span
                  key={idx}
                  className={`${textSize} font-semibold text-blue-700 tracking-tight`}
                >
                  {chip.label}
                </span>
              );
            }
            if (chip.kind === 'num') {
              return (
                <span
                  key={idx}
                  className={`${textSize} font-mono tabular-nums font-semibold text-slate-800`}
                >
                  {chip.label}
                </span>
              );
            }
            return (
              <span key={idx} className={`${textSize} font-mono text-slate-500 px-0.5`}>
                {chip.label}
              </span>
            );
          })}
        </>
      )}

      {allowRawToggle && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setShowRaw((v) => !v);
          }}
          title={showRaw ? 'Показать по-русски' : 'Показать техническую запись'}
          className="ml-1 inline-flex items-center gap-0.5 text-[10px] text-slate-400 hover:text-slate-700 cursor-pointer"
        >
          <Code2 className="w-3 h-3" />
          <span>{showRaw ? 'Рус.' : 'Код'}</span>
        </button>
      )}
    </div>
  );
};

interface VisualFormulaEditorProps {
  value: string;
  onChange: (nextFormula: string) => void;
  parameters: Array<Pick<ModelParameter, 'id' | 'name' | 'unit' | 'value'>>;
  extraParamNames?: Record<string, string>;
  onSave?: () => void;
  onCancel?: () => void;
  saveLabel?: string;
  placeholder?: string;
  compact?: boolean;
}

const SYSTEM_VARS: Array<{ id: string; label: string; hint: string }> = [
  { id: 'volume', label: 'Объем выпуска', hint: 'Квартальный выпуск продукции' },
  { id: 'revenue', label: 'Выручка', hint: 'Квартальная выручка без НДС, млн ₽' },
  { id: 'rampUp', label: 'Загрузка мощностей', hint: 'График освоения, %' },
  { id: 'inflationFactor', label: 'Индекс инфляции', hint: 'Накопленный коэффициент индексации' },
  { id: 'q', label: '№ квартала', hint: 'Номер квартала (0..7)' },
];

const OPERATORS: Array<{ insert: string; label: string; title: string }> = [
  { insert: ' * ', label: '×', title: 'Умножить' },
  { insert: ' / ', label: '÷', title: 'Разделить' },
  { insert: ' + ', label: '+', title: 'Прибавить' },
  { insert: ' - ', label: '−', title: 'Вычесть' },
  { insert: '(', label: '(', title: 'Открыть скобку' },
  { insert: ')', label: ')', title: 'Закрыть скобку' },
  { insert: ' / 100', label: '÷ 100', title: 'Перевод процентов в доли' },
  { insert: ' / 1000', label: '÷ 1000', title: 'Перевод тыс. ₽ в млн ₽' },
];

const FUNCTIONS: Array<{ insert: string; label: string; title: string }> = [
  { insert: 'max(revenue * 0.03, 1.0)', label: 'МАКС(a, b)', title: 'Максимум из двух значений (например, минимум платежа)' },
  { insert: 'min(revenue * 0.1, 10)', label: 'МИН(a, b)', title: 'Минимум из двух значений (потолок затрат)' },
  { insert: 'if(q >= 2, 1, 0)', label: 'ЕСЛИ(усл., да, нет)', title: 'Условная формула по кварталу или показателю' },
];

export const VisualFormulaEditor: React.FC<VisualFormulaEditorProps> = ({
  value,
  onChange,
  parameters,
  extraParamNames = {},
  onSave,
  onCancel,
  saveLabel = 'Сохранить',
  placeholder = 'Выберите параметры ниже или введите коэффициент...',
  compact = false,
}) => {
  const [numDraft, setNumDraft] = useState('');
  const [showRawInput, setShowRawInput] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const paramNames = useMemo(() => {
    const m: Record<string, string> = { ...extraParamNames };
    parameters.forEach((p) => {
      m[p.id] = p.name;
    });
    return m;
  }, [parameters, extraParamNames]);

  const insertToken = (token: string, autoMultiply = false) => {
    const trimmed = value.trimEnd();
    let prefix = '';
    if (autoMultiply && trimmed.length > 0) {
      const lastChar = trimmed[trimmed.length - 1];
      if (!['+', '-', '*', '/', '(', ',', '='].includes(lastChar)) {
        prefix = ' * ';
      } else if (lastChar !== '(') {
        prefix = ' ';
      }
    }
    const next = `${trimmed}${prefix}${token}`.replace(/\s{2,}/g, ' ').trimStart();
    onChange(next);
  };

  const handleInsertNumber = () => {
    const cleaned = numDraft.trim().replace(',', '.');
    if (!cleaned || Number.isNaN(Number(cleaned))) return;
    insertToken(cleaned, true);
    setNumDraft('');
  };

  const handleBackspaceToken = () => {
    const trimmed = value.trimEnd();
    if (!trimmed) return;
    // Remove last identifier/number/operator token cleanly
    const next = trimmed.replace(/\s*([a-zA-Z0-9_.]+|[+\-*/(),])$/, '').trimEnd();
    onChange(next);
  };

  return (
    <div className={`bg-white border border-blue-200 rounded-lg ${compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'} shadow-xs`}>
      {/* Live Russian Formula Preview */}
      <div className="flex items-start justify-between gap-2 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-md min-h-[34px]">
        <div className="flex-1 min-w-0">
          {value.trim() ? (
            <ReadableFormula formula={value} paramNames={paramNames} size="sm" />
          ) : (
            <span className="text-xs text-slate-400">{placeholder}</span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleBackspaceToken}
            disabled={!value.trim()}
            title="Удалить последний элемент"
            className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 disabled:opacity-40 rounded cursor-pointer"
          >
            <Delete className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChange('')}
            disabled={!value.trim()}
            title="Очистить формулу"
            className="px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-red-700 disabled:opacity-40 cursor-pointer"
          >
            Очистить
          </button>
          <button
            type="button"
            onClick={() => setShowRawInput((v) => !v)}
            title="Ручное редактирование строки формулы"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] rounded cursor-pointer ${
              showRawInput
                ? 'bg-slate-900 text-white'
                : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-800'
            }`}
          >
            <Code2 className="w-3 h-3" />
            <span>Строка</span>
          </button>
        </div>
      </div>

      {/* Optional direct text editing input */}
      {showRawInput && (
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && onSave) {
              e.preventDefault();
              onSave();
            } else if (e.key === 'Escape' && onCancel) {
              onCancel();
            }
          }}
          className="w-full px-2.5 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
          placeholder="Прямой ввод формулы..."
        />
      )}

      {/* Operations + Quick Number Insert */}
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {OPERATORS.map((op) => (
            <button
              key={op.label}
              type="button"
              title={op.title}
              onClick={() => insertToken(op.insert, false)}
              className="px-2 py-1 text-xs font-mono font-semibold text-slate-700 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 border border-slate-200/80 rounded cursor-pointer transition-colors"
            >
              {op.label}
            </button>
          ))}
        </div>

        <div className="h-4 w-px bg-slate-200 mx-0.5 hidden sm:block" />

        <div className="flex items-center gap-1">
          <input
            type="text"
            inputMode="decimal"
            value={numDraft}
            onChange={(e) => setNumDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleInsertNumber();
              }
            }}
            placeholder="Число (напр. 0.05)"
            className="w-28 px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded focus:bg-white focus:border-blue-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleInsertNumber}
            className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded cursor-pointer whitespace-nowrap"
          >
            + Число
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {FUNCTIONS.map((fn) => (
            <button
              key={fn.label}
              type="button"
              title={fn.title}
              onClick={() => insertToken(fn.insert, true)}
              className="px-2 py-1 text-[11px] font-semibold text-blue-800 bg-blue-50/70 hover:bg-blue-100 border border-blue-200/80 rounded cursor-pointer transition-colors"
            >
              {fn.label}
            </button>
          ))}
        </div>
      </div>

      {/* System Variables */}
      <div className="space-y-1">
        <div className="text-[10.5px] font-medium text-slate-500">
          Системные показатели (кликните для вставки)
        </div>
        <div className="flex flex-wrap gap-1">
          {SYSTEM_VARS.map((sv) => (
            <button
              key={sv.id}
              type="button"
              title={sv.hint}
              onClick={() => insertToken(sv.id, true)}
              className="px-2 py-1 text-[11px] font-medium text-indigo-900 bg-indigo-50/70 hover:bg-indigo-100 border border-indigo-200/80 rounded-xs cursor-pointer transition-colors"
            >
              + {sv.label}
            </button>
          ))}
        </div>
      </div>

      {/* Project Layer 1 Parameters */}
      {parameters.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10.5px] font-medium text-slate-500">
            Параметры проекта (Слой 1)
          </div>
          <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
            {parameters.map((p) => (
              <button
                key={p.id}
                type="button"
                title={p.unit ? `${p.name} (${p.unit})` : p.name}
                onClick={() => insertToken(p.id, true)}
                className="px-2 py-1 text-[11px] font-medium text-emerald-950 bg-emerald-50/80 hover:bg-emerald-100 border border-emerald-200/90 rounded-xs cursor-pointer transition-colors"
              >
                + {p.name}
                {p.unit && <span className="text-emerald-700/75 ml-1 font-normal">({p.unit})</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Optional Save / Cancel Actions */}
      {(onSave || onCancel) && (
        <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-slate-100">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Отмена</span>
            </button>
          )}
          {onSave && (
            <button
              type="button"
              onClick={onSave}
              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saveLabel}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
