import type {
  AgentAuditRequest,
  AgentChatRequest,
  AgentIngestRequest,
  ApplyDiffsRequest,
  CreateOntologyEntityRequest,
  CreateOntologyRelationRequest,
  EvaluateModelRequest,
  ExcelAnalyzeRequest,
  ExcelCommitRequest,
  ExcelRefineRequest,
  ExportXlsxRequest,
  KnowledgeIngestRequest,
  KnowledgeQueryRequest,
} from '../../shared/contracts/api';
import type {
  ExcelReviewDraft,
  KnowledgeDocCategory,
  OntologyEntityKind,
  OntologyRelationType,
} from '../../shared/contracts/knowledge';
import type { FinancialProject, ProposedChange } from '../../shared/contracts/model';

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

const VALID_DOC_CATEGORIES: ReadonlySet<KnowledgeDocCategory> = new Set([
  'methodology',
  'letter',
  'past_excel_project',
  'benchmark',
]);

const VALID_ENTITY_KINDS: ReadonlySet<OntologyEntityKind> = new Set([
  'equipment',
  'process',
  'driver',
  'cost_item',
  'tax_rule',
  'benchmark',
  'project_case',
]);

const VALID_RELATION_TYPES: ReadonlySet<OntologyRelationType> = new Set([
  'drives',
  'requires_opex',
  'requires_capex',
  'governed_by',
  'benchmark_for',
  'derived_from',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidProject(value: unknown): value is FinancialProject {
  if (!isPlainObject(value)) return false;
  return (
    isNonEmptyString(value.id) &&
    typeof value.name === 'string' &&
    Array.isArray(value.parameters) &&
    Array.isArray(value.capex) &&
    Array.isArray(value.opex) &&
    Array.isArray(value.scenarios)
  );
}

function isValidExcelDraft(value: unknown): value is ExcelReviewDraft {
  if (!isPlainObject(value)) return false;
  return (
    isNonEmptyString(value.fileName) &&
    typeof value.summary === 'string' &&
    typeof value.industry === 'string' &&
    isPlainObject(value.pastProject) &&
    Array.isArray(value.entities) &&
    Array.isArray(value.relations) &&
    Array.isArray(value.sections)
  );
}

export function validateEvaluateModelRequest(body: unknown): ValidationResult<EvaluateModelRequest> {
  if (!isPlainObject(body) || !isValidProject(body.project)) {
    return {
      ok: false,
      error: 'Требуется корректный объект финансовой модели (project с parameters, capex, opex, scenarios).',
    };
  }
  const shockPct =
    typeof body.shockPct === 'number' && Number.isFinite(body.shockPct) && body.shockPct > 0 && body.shockPct <= 90
      ? body.shockPct
      : 15;
  return {
    ok: true,
    data: {
      project: body.project,
      activeScenarioId: isNonEmptyString(body.activeScenarioId) ? body.activeScenarioId : 'base',
      pendingChanges: Array.isArray(body.pendingChanges)
        ? (body.pendingChanges as ProposedChange[])
        : [],
      shockPct,
    },
  };
}

export function validateApplyDiffsRequest(body: unknown): ValidationResult<ApplyDiffsRequest> {
  if (!isPlainObject(body) || !isValidProject(body.project) || !Array.isArray(body.changes)) {
    return { ok: false, error: 'Передайте корректный объект project и массив changes.' };
  }
  return {
    ok: true,
    data: {
      project: body.project,
      changes: body.changes as ProposedChange[],
      includePending: Boolean(body.includePending),
    },
  };
}

export function validateExportXlsxRequest(body: unknown): ValidationResult<ExportXlsxRequest> {
  if (!isPlainObject(body) || !isValidProject(body.project)) {
    return { ok: false, error: 'Не передана корректная финансовая модель для экспорта.' };
  }
  return {
    ok: true,
    data: {
      project: body.project,
      activeScenarioId: isNonEmptyString(body.activeScenarioId) ? body.activeScenarioId : 'base',
    },
  };
}

export function validateAgentChatRequest(body: unknown): ValidationResult<AgentChatRequest> {
  if (!isPlainObject(body) || !isNonEmptyString(body.message) || !isValidProject(body.project)) {
    return { ok: false, error: 'Требуется непустое сообщение и контекст финансовой модели.' };
  }
  const history = Array.isArray(body.history)
    ? body.history
        .filter((h): h is { sender: string; text: string } =>
          isPlainObject(h) && typeof h.sender === 'string' && typeof h.text === 'string'
        )
        .slice(-12)
    : undefined;
  return {
    ok: true,
    data: {
      message: body.message.trim(),
      project: body.project,
      activeScenarioId: isNonEmptyString(body.activeScenarioId) ? body.activeScenarioId : 'base',
      history,
    },
  };
}

export function validateAgentIngestRequest(body: unknown): ValidationResult<AgentIngestRequest> {
  if (
    !isPlainObject(body) ||
    !isNonEmptyString(body.fileName) ||
    !isValidProject(body.project) ||
    (!isNonEmptyString(body.base64Data) && !isNonEmptyString(body.textContent))
  ) {
    return { ok: false, error: 'Передайте модель, имя файла и содержимое сметы/КП для разбора.' };
  }
  return {
    ok: true,
    data: {
      fileName: body.fileName.trim(),
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
      base64Data: typeof body.base64Data === 'string' ? body.base64Data : undefined,
      textContent: typeof body.textContent === 'string' ? body.textContent : undefined,
      project: body.project,
    },
  };
}

export function validateAgentAuditRequest(body: unknown): ValidationResult<AgentAuditRequest> {
  if (!isPlainObject(body) || !isValidProject(body.project)) {
    return { ok: false, error: 'Отсутствует корректная модель для аудита.' };
  }
  return {
    ok: true,
    data: {
      project: body.project,
      activeScenarioId: isNonEmptyString(body.activeScenarioId) ? body.activeScenarioId : 'base',
    },
  };
}

export function validateKnowledgeIngestRequest(
  body: unknown
): ValidationResult<KnowledgeIngestRequest & { category: KnowledgeDocCategory }> {
  if (
    !isPlainObject(body) ||
    !isNonEmptyString(body.fileName) ||
    (!isNonEmptyString(body.base64Data) && !isNonEmptyString(body.textContent))
  ) {
    return { ok: false, error: 'Передайте файл (.xlsx, .pdf, .txt, .csv) или текст документа.' };
  }
  const rawCat = body.category as KnowledgeDocCategory | undefined;
  const category: KnowledgeDocCategory =
    rawCat && VALID_DOC_CATEGORIES.has(rawCat) ? rawCat : 'methodology';
  return {
    ok: true,
    data: {
      fileName: body.fileName.trim(),
      category,
      industry: typeof body.industry === 'string' ? body.industry.trim() : undefined,
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
      base64Data: typeof body.base64Data === 'string' ? body.base64Data : undefined,
      textContent: typeof body.textContent === 'string' ? body.textContent : undefined,
    },
  };
}

export function validateKnowledgeQueryRequest(body: unknown): ValidationResult<KnowledgeQueryRequest> {
  if (!isPlainObject(body) || !isNonEmptyString(body.query)) {
    return { ok: false, error: 'Введите поисковый запрос.' };
  }
  return {
    ok: true,
    data: {
      query: body.query.trim(),
      project: isValidProject(body.project) ? body.project : undefined,
    },
  };
}

export function validateCreateEntityRequest(
  body: unknown
): ValidationResult<Required<Pick<CreateOntologyEntityRequest, 'name' | 'kind' | 'industry' | 'description'>> & CreateOntologyEntityRequest> {
  if (!isPlainObject(body) || !isNonEmptyString(body.name) || !isNonEmptyString(body.description)) {
    return { ok: false, error: 'Укажите название и описание сущности онтологии.' };
  }
  const rawKind = body.kind as OntologyEntityKind | undefined;
  const kind: OntologyEntityKind = rawKind && VALID_ENTITY_KINDS.has(rawKind) ? rawKind : 'driver';
  return {
    ok: true,
    data: {
      name: body.name.trim(),
      kind,
      industry: isNonEmptyString(body.industry) ? body.industry.trim() : 'Общекорпоративная методология',
      unit: isNonEmptyString(body.unit) ? body.unit.trim() : undefined,
      typicalRange: isNonEmptyString(body.typicalRange) ? body.typicalRange.trim() : undefined,
      dslFormulaTemplate: isNonEmptyString(body.dslFormulaTemplate)
        ? body.dslFormulaTemplate.trim()
        : undefined,
      description: body.description.trim(),
    },
  };
}

export function validateCreateRelationRequest(
  body: unknown
): ValidationResult<Required<Pick<CreateOntologyRelationRequest, 'sourceId' | 'targetId' | 'relationType' | 'label'>> & CreateOntologyRelationRequest> {
  if (
    !isPlainObject(body) ||
    !isNonEmptyString(body.sourceId) ||
    !isNonEmptyString(body.targetId) ||
    !isNonEmptyString(body.label)
  ) {
    return { ok: false, error: 'Выберите исходный узел, целевой узел и описание связи.' };
  }
  const rawType = body.relationType as OntologyRelationType | undefined;
  const relationType: OntologyRelationType =
    rawType && VALID_RELATION_TYPES.has(rawType) ? rawType : 'drives';
  return {
    ok: true,
    data: {
      sourceId: body.sourceId.trim(),
      targetId: body.targetId.trim(),
      relationType,
      label: body.label.trim(),
      formulaHint: isNonEmptyString(body.formulaHint) ? body.formulaHint.trim() : undefined,
    },
  };
}

export function validateExcelAnalyzeRequest(body: unknown): ValidationResult<ExcelAnalyzeRequest> {
  if (
    !isPlainObject(body) ||
    !isNonEmptyString(body.fileName) ||
    (!isNonEmptyString(body.base64Data) && !isNonEmptyString(body.textContent))
  ) {
    return { ok: false, error: 'Передайте Excel-файл (.xlsx / .csv) или текст таблицы.' };
  }
  return {
    ok: true,
    data: {
      fileName: body.fileName.trim(),
      base64Data: typeof body.base64Data === 'string' ? body.base64Data : undefined,
      textContent: typeof body.textContent === 'string' ? body.textContent : undefined,
    },
  };
}

export function validateExcelRefineRequest(body: unknown): ValidationResult<ExcelRefineRequest> {
  if (!isPlainObject(body) || !isValidExcelDraft(body.draft) || !isNonEmptyString(body.userMessage)) {
    return { ok: false, error: 'Требуется корректный черновик разбора и комментарий пользователя.' };
  }
  const history = Array.isArray(body.history)
    ? body.history
        .filter((h): h is { sender: 'user' | 'agent'; text: string } =>
          isPlainObject(h) &&
          (h.sender === 'user' || h.sender === 'agent') &&
          typeof h.text === 'string'
        )
        .slice(-12)
    : undefined;
  return {
    ok: true,
    data: {
      draft: body.draft,
      userMessage: body.userMessage.trim(),
      history,
    },
  };
}

export function validateExcelCommitRequest(body: unknown): ValidationResult<ExcelCommitRequest> {
  if (!isPlainObject(body) || !isValidExcelDraft(body.draft)) {
    return { ok: false, error: 'Отсутствует корректный черновик для сохранения в базу знаний.' };
  }
  return {
    ok: true,
    data: { draft: body.draft },
  };
}
