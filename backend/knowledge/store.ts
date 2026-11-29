import fs from 'fs';
import path from 'path';
import type {
  KnowledgeChunk,
  KnowledgeDocument,
  KnowledgeStorePublicView,
  OntologyEntity,
  OntologyRelation,
} from '../../shared/contracts/knowledge';
import { BACKEND_CONFIG } from '../config';
import { createInitialKnowledgeStore, KnowledgeStoreData } from './knowledgeSeed';

let cachedStore: KnowledgeStoreData | null = null;

export function loadKnowledgeStore(): KnowledgeStoreData {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(BACKEND_CONFIG.knowledgeStorePath)) {
      const raw = fs.readFileSync(BACKEND_CONFIG.knowledgeStorePath, 'utf-8');
      const parsed = JSON.parse(raw) as KnowledgeStoreData;
      if (parsed && Array.isArray(parsed.documents) && Array.isArray(parsed.entities)) {
        cachedStore = parsed;
        return cachedStore;
      }
    }
  } catch (err) {
    console.warn('Knowledge store read failed, re-seeding:', err);
  }
  cachedStore = createInitialKnowledgeStore();
  saveKnowledgeStore(cachedStore);
  return cachedStore;
}

/**
 * Atomic JSON store persistence (write to temp file inside data dir + rename)
 * to avoid half-written/corrupted JSON files on concurrent writes or interruptions.
 */
export function saveKnowledgeStore(store: KnowledgeStoreData): void {
  cachedStore = store;
  try {
    const dir = BACKEND_CONFIG.knowledgeDataDir;
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = path.join(
      dir,
      `.knowledge-store.${process.pid}.${Date.now()}.tmp`
    );
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpPath, BACKEND_CONFIG.knowledgeStorePath);
  } catch (err) {
    console.warn('Knowledge store write failed:', err);
  }
}

export function getPublicKnowledgeView(): KnowledgeStorePublicView {
  const store = loadKnowledgeStore();
  const chunksByDoc = new Map<string, KnowledgeChunk[]>();
  for (const ch of store.chunks) {
    const arr = chunksByDoc.get(ch.docId) ?? [];
    arr.push(ch);
    chunksByDoc.set(ch.docId, arr);
  }

  const documents: KnowledgeDocument[] = store.documents.map((doc) => {
    const docChunks = chunksByDoc.get(doc.id) ?? [];
    return {
      ...doc,
      chunkCount: docChunks.length,
      previewChunks: docChunks.slice(0, 8).map((c) => ({
        id: c.id,
        sectionTitle: c.sectionTitle,
        text: c.text,
      })),
    };
  });

  const embeddedChunksCount = store.chunks.filter(
    (c) => Array.isArray(c.embedding) && c.embedding.length > 0
  ).length;

  return {
    documents,
    entities: store.entities,
    relations: store.relations,
    pastProjects: store.pastProjects,
    stats: {
      documentsCount: store.documents.length,
      chunksCount: store.chunks.length,
      embeddedChunksCount,
      entitiesCount: store.entities.length,
      relationsCount: store.relations.length,
      pastProjectsCount: store.pastProjects.length,
    },
  };
}

export function addManualOntologyEntity(
  input: Omit<OntologyEntity, 'id'> & { id?: string }
): OntologyEntity {
  const store = loadKnowledgeStore();
  const cleanId = (
    input.id ||
    `ent_${input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 18)}_${Date.now().toString().slice(-4)}`
  )
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .toLowerCase();

  const entity: OntologyEntity = {
    ...input,
    id: cleanId,
    sourceDocName: input.sourceDocName || 'Ручная запись методолога',
  };
  store.entities.push(entity);
  saveKnowledgeStore(store);
  return entity;
}

export function addManualOntologyRelation(
  input: Omit<OntologyRelation, 'id'>
): OntologyRelation {
  const store = loadKnowledgeStore();
  const rel: OntologyRelation = {
    ...input,
    id: `rel_man_${Date.now()}`,
    sourceDocName: input.sourceDocName || 'Ручная связь методолога',
  };
  store.relations.push(rel);
  saveKnowledgeStore(store);
  return rel;
}

export function deleteKnowledgeDocument(docId: string): boolean {
  const store = loadKnowledgeStore();
  const before = store.documents.length;
  store.documents = store.documents.filter((d) => d.id !== docId);
  store.chunks = store.chunks.filter((c) => c.docId !== docId);
  store.pastProjects = store.pastProjects.filter((p) => p.sourceDocId !== docId);
  if (store.documents.length !== before) {
    saveKnowledgeStore(store);
    return true;
  }
  return false;
}

export function deleteOntologyRelation(relId: string): boolean {
  const store = loadKnowledgeStore();
  const before = store.relations.length;
  store.relations = store.relations.filter((r) => r.id !== relId);
  if (store.relations.length !== before) {
    saveKnowledgeStore(store);
    return true;
  }
  return false;
}
