import { useCallback, useEffect, useRef, useState } from 'react';
import type { EvaluateModelResponse } from '../../shared/contracts/api';
import type { FinancialProject, ProposedChange } from '../../shared/contracts/model';
import { apiClient } from '../api/client';

interface UseModelEvaluationParams {
  project: FinancialProject;
  activeScenarioId: string;
  pendingChanges: ProposedChange[];
  shockPct: 10 | 15 | 25;
  onError: (message: string) => void;
}

/**
 * Authoritative backend calculation synchronization hook.
 * Uses immediate evaluation on initial mount and light debouncing (120ms) on rapid edits,
 * cancels stale requests with AbortController, and exposes explicit retry state on failure.
 */
export function useModelEvaluation({
  project,
  activeScenarioId,
  pendingChanges,
  shockPct,
  onError,
}: UseModelEvaluationParams) {
  const [evaluation, setEvaluation] = useState<EvaluateModelResponse | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState<number>(0);
  const hasLoadedOnceRef = useRef<boolean>(false);

  const retryEvaluation = useCallback(() => {
    setEvalError(null);
    setRetryToken((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const delayMs = hasLoadedOnceRef.current ? 120 : 0;

    const timer = setTimeout(() => {
      apiClient.model
        .evaluate(
          {
            project,
            activeScenarioId,
            pendingChanges,
            shockPct,
          },
          controller.signal
        )
        .then((res) => {
          hasLoadedOnceRef.current = true;
          setEvaluation(res);
          setEvalError(null);
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          const msg = err instanceof Error ? err.message : 'Ошибка пересчёта модели';
          setEvalError(msg);
          onError(msg);
        });
    }, delayMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [project, activeScenarioId, pendingChanges, shockPct, retryToken, onError]);

  return { evaluation, evalError, retryEvaluation };
}
