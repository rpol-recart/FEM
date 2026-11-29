export type KnowledgeDocCategory =
  | 'methodology'
  | 'letter'
  | 'past_excel_project'
  | 'benchmark';

export type KnowledgeDocStatus = 'active' | 'superseded' | 'archived';

export type OntologyEntityKind =
  | 'equipment'
  | 'process'
  | 'driver'
  | 'cost_item'
  | 'tax_rule'
  | 'benchmark'
  | 'project_case';

export type OntologyRelationType =
  | 'drives'
  | 'requires_opex'
  | 'requires_capex'
  | 'governed_by'
  | 'benchmark_for'
  | 'derived_from';

export interface OntologyEntity {
  id: string;
  name: string;
  kind: OntologyEntityKind;
  industry: string;
  unit?: string;
  typicalRange?: string;
  dslFormulaTemplate?: string;
  description: string;
  sourceDocId?: string;
  sourceDocName?: string;
  /** Canonical key linking temporal versions of the same norm/parameter (e.g. wacc_base, elec_tariff_vn) */
  parameterKey?: string;
  /** Optional ISO date YYYY-MM-DD when this rule/benchmark takes effect */
  effectiveFrom?: string;
  /** Optional ISO date YYYY-MM-DD when this rule/benchmark expires (null = open-ended until superseded) */
  effectiveTo?: string | null;
  /** True only when an explicit fixed expiration date was stated in text or pinned by user */
  effectiveToLocked?: boolean;
}

export interface OntologyRelation {
  id: string;
  sourceId: string;
  targetId: string;
  relationType: OntologyRelationType;
  label: string;
  formulaHint?: string;
  sourceDocId?: string;
  sourceDocName?: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
}

export interface KnowledgeChunk {
  id: string;
  docId: string;
  docName: string;
  category: KnowledgeDocCategory;
  sectionTitle: string;
  text: string;
  /** Vector embedding from gemini-embedding-2 (kept server-side, omitted from light UI payloads) */
  embedding?: number[];
}

export interface KnowledgeDocument {
  id: string;
  name: string;
  category: KnowledgeDocCategory;
  fileType: 'xlsx' | 'pdf' | 'docx' | 'txt' | 'csv';
  industry: string;
  uploadedAt: string;
  summary: string;
  chunkCount: number;
  extractedEntitiesCount: number;
  extractedRelationsCount: number;
  /** Lifecycle status: active (current), superseded (replaced by newer version, valid in its historical window), archived (hidden by default) */
  status: KnowledgeDocStatus;
  /** Edition / version label, e.g. "v4.2", "Ред. 2025" */
  version?: string;
  /** Canonical series/lineage identifier linking editions of the same document (e.g. reglament_fem_investkomiteta) */
  documentFamily?: string;
  /** Inclusive ISO start date (YYYY-MM-DD) when the document's rates/rules apply */
  effectiveFrom?: string;
  /** Inclusive ISO end date (YYYY-MM-DD) when the document stops applying; null means open-ended until a newer edition arrives */
  effectiveTo?: string | null;
  /** True only when a fixed end date was explicitly stated in the document or pinned manually */
  effectiveToLocked?: boolean;
  /** Older document ID replaced by this edition */
  supersedesDocId?: string;
  /** Newer document ID that replaced this edition */
  supersededByDocId?: string;
  /** Explanation when predecessor was linked automatically */
  autoSupersededReason?: string;
  sheets?: string[];
  previewChunks?: Array<{ id: string; sectionTitle: string; text: string }>;
}

export interface TimelineReconcileSummary {
  closedDocsCount: number;
  reactivatedDocsCount: number;
  closedEntitiesCount: number;
  reopenedEntitiesCount: number;
  parameterTimelinesCount: number;
}

export interface KnowledgeConflictNotice {
  entityId: string;
  entityName: string;
  field: 'typicalRange' | 'dslFormulaTemplate' | 'description';
  previousValue: string;
  newValue: string;
  previousSourceDoc?: string;
}

export interface PastProjectBenchmark {
  metric: string;
  value: string;
  unit: string;
}

export interface ExtractedExcelFormula {
  sheet: string;
  cell: string;
  label: string;
  formula: string;
}

export interface PastProjectRecord {
  id: string;
  name: string;
  year: number;
  industry: string;
  sourceDocId?: string;
  sourceFileName: string;
  sheets: string[];
  capexMln: number;
  annualRevenueMln: number;
  annualOpexMln: number;
  ebitdaMarginPct: number;
  irrPct: number | null;
  npvMln: number | null;
  paybackYears: number | null;
  keyBenchmarks: PastProjectBenchmark[];
  extractedFormulas: ExtractedExcelFormula[];
  lessonsLearned: string[];
  createdAt: string;
}

export interface KnowledgeCitation {
  kind: 'rag' | 'ontology' | 'past_project';
  title: string;
  detail: string;
  fullText?: string;
  source: string;
  score?: number;
  docId?: string;
  chunkId?: string;
  entityId?: string;
  pastProjectId?: string;
  version?: string;
  status?: KnowledgeDocStatus;
  effectiveFrom?: string;
  effectiveTo?: string | null;
}

export interface KnowledgeStorePublicView {
  documents: KnowledgeDocument[];
  entities: OntologyEntity[];
  relations: OntologyRelation[];
  pastProjects: PastProjectRecord[];
  stats: {
    documentsCount: number;
    activeDocumentsCount?: number;
    historicalDocumentsCount?: number;
    chunksCount: number;
    embeddedChunksCount: number;
    entitiesCount: number;
    relationsCount: number;
    pastProjectsCount: number;
  };
}

export interface KnowledgeQueryResponse {
  query: string;
  /** Effective calculation date (YYYY-MM-DD) used for temporal filtering */
  effectiveAsOfDate?: string;
  ragMatches: Array<{
    chunkId: string;
    docId?: string;
    docName: string;
    category: KnowledgeDocCategory;
    sectionTitle: string;
    text: string;
    score: number;
    matchMode: 'hybrid' | 'lexical';
    version?: string;
    status?: KnowledgeDocStatus;
    effectiveFrom?: string;
    effectiveTo?: string | null;
  }>;
  matchedEntities: OntologyEntity[];
  matchedRelations: Array<
    OntologyRelation & {
      sourceName: string;
      targetName: string;
    }
  >;
  matchedPastProjects: PastProjectRecord[];
}

export interface ExcelSheetPreview {
  name: string;
  rowCount: number;
  formulaCount: number;
  previewRows: string[][];
}

export interface ExcelReviewDraft {
  fileName: string;
  summary: string;
  industry: string;
  sheets: ExcelSheetPreview[];
  workbookText: string;
  extractedFormulas: ExtractedExcelFormula[];
  pastProject: {
    name: string;
    year: number;
    capexMln: number;
    annualRevenueMln: number;
    annualOpexMln: number;
    ebitdaMarginPct: number;
    irrPct: number | null;
    npvMln: number | null;
    paybackYears: number | null;
    keyBenchmarks: PastProjectBenchmark[];
    lessonsLearned: string[];
  };
  entities: Array<OntologyEntity & { selected: boolean }>;
  relations: Array<
    Omit<OntologyRelation, 'id'> & {
      id: string;
      sourceName: string;
      targetName: string;
      selected: boolean;
    }
  >;
  sections: Array<{ sectionTitle: string; text: string; selected: boolean }>;
}

export interface DemoKnowledgeUploadTemplate {
  id: string;
  title: string;
  fileName: string;
  category: KnowledgeDocCategory;
  industry: string;
  description: string;
  textContent: string;
  version?: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  supersedesDocId?: string;
}
