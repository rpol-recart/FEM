/**
 * Public facade for the Corporate Knowledge Layer (Store + Embeddings/RAG + Excel Parser + Wizard).
 * Re-exports cohesive submodules so callers depend on a single stable entrypoint.
 */
export type { ExcelReviewDraft, ExcelSheetPreview } from '../../shared/contracts/knowledge';
export { ingestKnowledgeDocument } from './documentIngestor';
export { ensureChunkEmbeddings } from './embeddings';
export { parseExcelWorkbookBase64 } from './excelParser';
export {
  analyzeExcelProjectDraft,
  commitExcelProjectDraft,
  refineExcelProjectDraft,
} from './excelWizardService';
export { retrieveHybridKnowledge } from './ragRetriever';
export {
  addManualOntologyEntity,
  addManualOntologyRelation,
  deleteKnowledgeDocument,
  deleteOntologyRelation,
  getPublicKnowledgeView,
  loadKnowledgeStore,
  reconcileStoreTimelines,
  saveKnowledgeStore,
  updateKnowledgeDocumentMetadata,
} from './store';
