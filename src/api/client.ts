import type {
  AgentAuditRequest,
  AgentAuditResponse,
  AgentChatRequest,
  AgentChatResponse,
  AgentIngestRequest,
  AgentIngestResponse,
  ApplyDiffsRequest,
  ApplyDiffsResponse,
  CreateOntologyEntityRequest,
  CreateOntologyEntityResponse,
  CreateOntologyRelationRequest,
  CreateOntologyRelationResponse,
  DeleteKnowledgeStoreItemResponse,
  EvaluateModelRequest,
  EvaluateModelResponse,
  ExcelAnalyzeRequest,
  ExcelAnalyzeResponse,
  ExcelCommitRequest,
  ExcelCommitResponse,
  ExcelRefineRequest,
  ExcelRefineResponse,
  ExportXlsxRequest,
  KnowledgeIngestRequest,
  KnowledgeIngestResponse,
  KnowledgeOverviewResponse,
  KnowledgeQueryApiResponse,
  KnowledgeQueryRequest,
  ReconcileKnowledgeTimelinesResponse,
  UpdateKnowledgeDocumentRequest,
  UpdateKnowledgeDocumentResponse,
} from '../../shared/contracts/api';

const API_BASE = '/api';

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  fallbackError = 'Ошибка обращения к серверу'
): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
    ...options,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(
      typeof data?.error === 'string' && data.error ? data.error : fallbackError
    );
  }
  return data as T;
}

export const apiClient = {
  model: {
    evaluate: (payload: EvaluateModelRequest, signal?: AbortSignal) =>
      requestJson<EvaluateModelResponse>(
        '/model/evaluate',
        {
          method: 'POST',
          body: JSON.stringify(payload),
          signal,
        },
        'Ошибка расчёта финансовой модели'
      ),

    applyDiffs: (payload: ApplyDiffsRequest) =>
      requestJson<ApplyDiffsResponse>(
        '/model/apply-diffs',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Ошибка применения правок к модели'
      ),

    exportXlsx: async (payload: ExportXlsxRequest): Promise<Blob> => {
      const resp = await fetch(`${API_BASE}/export/xlsx`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err?.error || 'Не удалось сформировать Excel-файл');
      }
      return resp.blob();
    },
  },

  agent: {
    chat: (payload: AgentChatRequest) =>
      requestJson<AgentChatResponse>(
        '/agent/chat',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Ошибка обращения к LLM-агенту'
      ),

    ingest: (payload: AgentIngestRequest) =>
      requestJson<AgentIngestResponse>(
        '/agent/ingest',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Не удалось разобрать документ.'
      ),

    audit: (payload: AgentAuditRequest) =>
      requestJson<AgentAuditResponse>(
        '/agent/audit',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Ошибка AI-аудита'
      ),
  },

  knowledge: {
    overview: () =>
      requestJson<KnowledgeOverviewResponse>(
        '/knowledge',
        { method: 'GET' },
        'Не удалось загрузить базу знаний'
      ),

    ingest: (payload: KnowledgeIngestRequest) =>
      requestJson<KnowledgeIngestResponse>(
        '/knowledge/ingest',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Ошибка индексации документа'
      ),

    reconcileTimelines: () =>
      requestJson<ReconcileKnowledgeTimelinesResponse>(
        '/knowledge/reconcile',
        { method: 'POST' },
        'Ошибка пересчёта сроков действия'
      ),

    query: (payload: KnowledgeQueryRequest) =>
      requestJson<KnowledgeQueryApiResponse>(
        '/knowledge/query',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Ошибка поиска по базе знаний'
      ),

    createEntity: (payload: CreateOntologyEntityRequest) =>
      requestJson<CreateOntologyEntityResponse>(
        '/knowledge/ontology/entity',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Не удалось добавить узел онтологии'
      ),

    createRelation: (payload: CreateOntologyRelationRequest) =>
      requestJson<CreateOntologyRelationResponse>(
        '/knowledge/ontology/relation',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Не удалось добавить связь в онтологию'
      ),

    updateDocument: (docId: string, payload: UpdateKnowledgeDocumentRequest) =>
      requestJson<UpdateKnowledgeDocumentResponse>(
        `/knowledge/document/${encodeURIComponent(docId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
        'Ошибка обновления метаданных документа'
      ),

    deleteDocument: (docId: string) =>
      requestJson<DeleteKnowledgeStoreItemResponse>(
        `/knowledge/document/${encodeURIComponent(docId)}`,
        { method: 'DELETE' },
        'Ошибка удаления документа'
      ),

    deleteRelation: (relationId: string) =>
      requestJson<DeleteKnowledgeStoreItemResponse>(
        `/knowledge/ontology/relation/${encodeURIComponent(relationId)}`,
        { method: 'DELETE' },
        'Ошибка удаления связи онтологии'
      ),

    excelAnalyze: (payload: ExcelAnalyzeRequest) =>
      requestJson<ExcelAnalyzeResponse>(
        '/knowledge/excel/analyze',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Не удалось разобрать Excel-файл'
      ),

    excelRefine: (payload: ExcelRefineRequest) =>
      requestJson<ExcelRefineResponse>(
        '/knowledge/excel/refine',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Ошибка обновления разбора'
      ),

    excelCommit: (payload: ExcelCommitRequest) =>
      requestJson<ExcelCommitResponse>(
        '/knowledge/excel/commit',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        'Ошибка сохранения в базу знаний'
      ),
  },
};
