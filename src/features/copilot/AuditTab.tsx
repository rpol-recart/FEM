import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Info,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { AuditFinding } from '../../../shared/contracts/model';

interface AuditTabProps {
  auditFindings: AuditFinding[];
  isRunningAudit: boolean;
  onRunAiAudit: () => void;
  onJumpToRow: (
    section: 'parameters' | 'capex' | 'opex' | 'cashflow',
    rowId?: string
  ) => void;
  onFixWithAgent: (prompt: string) => void;
}

export const AuditTab: React.FC<AuditTabProps> = ({
  auditFindings,
  isRunningAudit,
  onRunAiAudit,
  onJumpToRow,
  onFixWithAgent,
}) => {
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="px-3.5 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
        <div>
          <div className="text-xs font-semibold text-slate-900">
            Агент-аудитор модели
          </div>
          <div className="text-[11px] text-slate-500">
            Детерминированные проверки + анализ CFO
          </div>
        </div>
        <button
          type="button"
          onClick={onRunAiAudit}
          disabled={isRunningAudit}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
        >
          {isRunningAudit ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>AI-аудит</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {auditFindings.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 bg-white border border-slate-200 rounded-lg">
            Критических расхождений не обнаружено. Запустите AI-аудит для проверки полноты статей OPEX и допущений.
          </div>
        ) : (
          auditFindings.map((f) => {
            const isErr = f.severity === 'error';
            const isWarn = f.severity === 'warning';
            return (
              <div
                key={f.id}
                className="p-3 bg-white border border-slate-200 rounded-lg space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      isErr
                        ? 'text-red-700'
                        : isWarn
                          ? 'text-amber-700'
                          : 'text-slate-600'
                    }`}
                  >
                    {isErr ? (
                      <AlertCircle className="w-3.5 h-3.5" />
                    ) : isWarn ? (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    ) : (
                      <Info className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isErr ? 'Критично' : isWarn ? 'Предупреждение' : 'Рекомендация'}
                    </span>
                  </span>
                  <span className="text-slate-400">
                    {f.source === 'ai' ? 'AI-аудит' : 'Ядро'}
                  </span>
                </div>

                <div className="text-xs font-semibold text-slate-900">{f.title}</div>
                <p className="text-xs text-slate-600 leading-relaxed">{f.detail}</p>
                {f.knowledgeSource && (
                  <div className="inline-flex items-center gap-1 text-[10px] text-blue-700 bg-blue-50 border border-blue-200/70 px-1.5 py-0.5 rounded-xs">
                    <BookOpen className="w-3 h-3 shrink-0" />
                    <span className="truncate">База знаний: {f.knowledgeSource}</span>
                  </div>
                )}

                <div className="pt-1.5 flex items-center gap-3">
                  {f.targetSection && (
                    <button
                      type="button"
                      onClick={() => onJumpToRow(f.targetSection!, f.targetId)}
                      className="text-[11px] font-medium text-slate-700 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Показать в таблице</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                  {f.suggestedPrompt && (
                    <button
                      type="button"
                      onClick={() => onFixWithAgent(f.suggestedPrompt!)}
                      className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                    >
                      Исправить через агента
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
