export type KnowledgeDocCategory =
  | 'methodology'
  | 'letter'
  | 'past_excel_project'
  | 'benchmark';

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
  sheets?: string[];
  previewChunks?: Array<{ id: string; sectionTitle: string; text: string }>;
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
  source: string;
  score?: number;
}

export interface KnowledgeStorePublicView {
  documents: KnowledgeDocument[];
  entities: OntologyEntity[];
  relations: OntologyRelation[];
  pastProjects: PastProjectRecord[];
  stats: {
    documentsCount: number;
    chunksCount: number;
    embeddedChunksCount: number;
    entitiesCount: number;
    relationsCount: number;
    pastProjectsCount: number;
  };
}

export interface KnowledgeQueryResponse {
  query: string;
  ragMatches: Array<{
    chunkId: string;
    docName: string;
    category: KnowledgeDocCategory;
    sectionTitle: string;
    text: string;
    score: number;
    matchMode: 'hybrid' | 'lexical';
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
}
