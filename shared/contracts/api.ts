import type {
  AgentRole,
  AuditFinding,
  ComputedModelResult,
  DiffKpiImpact,
  FinancialProject,
  ProposedChange,
  ScenarioComparisonEntry,
  SourceDocument,
  TornadoBar,
  WaterfallStep,
} from './model';
import type {
  DemoKnowledgeUploadTemplate,
  ExcelReviewDraft,
  KnowledgeCitation,
  KnowledgeDocCategory,
  KnowledgeDocument,
  KnowledgeQueryResponse,
  KnowledgeStorePublicView,
  OntologyEntity,
  OntologyEntityKind,
  OntologyRelation,
  OntologyRelationType,
  PastProjectRecord,
} from './knowledge';

/**
 * Model Calculation Engine API Contracts (Port Target: Python FastAPI)
 */
export interface EvaluateModelRequest {
  project: FinancialProject;
  activeScenarioId: string;
  pendingChanges?: ProposedChange[];
  shockPct?: number;
}

export interface EvaluateModelResponse {
  baseComputed: ComputedModelResult;
  computed: ComputedModelResult;
  previewProject: FinancialProject;
  previewComputed: ComputedModelResult;
  deterministicAudit: AuditFinding[];
  scenarioComparisons: ScenarioComparisonEntry[];
  waterfallQuarterly: WaterfallStep[];
  waterfallBridge: WaterfallStep[];
  tornadoBars: TornadoBar[];
  diffImpacts: Record<string, DiffKpiImpact | null>;
}

export interface ApplyDiffsRequest {
  project: FinancialProject;
  changes: ProposedChange[];
  includePending?: boolean;
}

export interface ApplyDiffsResponse {
  project: FinancialProject;
}

export interface ExportXlsxRequest {
  project: FinancialProject;
  activeScenarioId: string;
}

/**
 * AI Agents API Contracts (Port Target: Python AI Service)
 */
export interface AgentChatRequest {
  message: string;
  project: FinancialProject;
  activeScenarioId: string;
  history?: Array<{ sender: string; text: string }>;
}

export interface AgentChatResponse {
  agentRole: AgentRole;
  reply: string;
  proposedChanges: ProposedChange[];
  knowledgeCitations?: KnowledgeCitation[];
}

export interface AgentIngestRequest {
  fileName: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
  project: FinancialProject;
}

export interface AgentIngestResponse {
  document: SourceDocument;
  summary: string;
  proposedChanges: ProposedChange[];
}

export interface AgentAuditRequest {
  project: FinancialProject;
  activeScenarioId: string;
}

export interface AgentAuditResponse {
  findings: AuditFinding[];
  knowledgeCitations?: KnowledgeCitation[];
}

/**
 * Knowledge Layer API Contracts
 */
export interface KnowledgeOverviewResponse {
  store: KnowledgeStorePublicView;
  demoTemplates: DemoKnowledgeUploadTemplate[];
}

export interface KnowledgeIngestRequest {
  fileName: string;
  category?: KnowledgeDocCategory;
  industry?: string;
  mimeType?: string;
  base64Data?: string;
  textContent?: string;
}

export interface KnowledgeIngestResponse {
  document: KnowledgeDocument;
  chunksIndexed: number;
  embeddedCount: number;
  addedEntities: OntologyEntity[];
  addedRelations: OntologyRelation[];
  addedPastProject?: PastProjectRecord;
  store: KnowledgeStorePublicView;
}

export interface KnowledgeQueryRequest {
  query: string;
  project?: FinancialProject;
}

export type KnowledgeQueryApiResponse = KnowledgeQueryResponse;

export interface CreateOntologyEntityRequest {
  name: string;
  kind?: OntologyEntityKind;
  industry?: string;
  unit?: string;
  typicalRange?: string;
  dslFormulaTemplate?: string;
  description: string;
}

export interface CreateOntologyEntityResponse {
  entity: OntologyEntity;
  store: KnowledgeStorePublicView;
}

export interface CreateOntologyRelationRequest {
  sourceId: string;
  targetId: string;
  relationType?: OntologyRelationType;
  label: string;
  formulaHint?: string;
}

export interface CreateOntologyRelationResponse {
  relation: OntologyRelation;
  store: KnowledgeStorePublicView;
}

export interface DeleteKnowledgeStoreItemResponse {
  ok: boolean;
  store: KnowledgeStorePublicView;
}

export interface ExcelAnalyzeRequest {
  fileName: string;
  base64Data?: string;
  textContent?: string;
}

export interface ExcelAnalyzeResponse {
  draft: ExcelReviewDraft;
  agentReply: string;
  agentQuestions: string[];
}

export interface ExcelRefineRequest {
  draft: ExcelReviewDraft;
  userMessage: string;
  history?: Array<{ sender: 'user' | 'agent'; text: string }>;
}

export interface ExcelRefineResponse {
  updatedDraft: ExcelReviewDraft;
  agentReply: string;
}

export interface ExcelCommitRequest {
  draft: ExcelReviewDraft;
}

export interface ExcelCommitResponse {
  pastProject: PastProjectRecord;
  addedEntitiesCount: number;
  addedRelationsCount: number;
  chunksIndexed: number;
  embeddedCount: number;
  store: KnowledgeStorePublicView;
}
