import fs from 'fs';
import path from 'path';
import type {
  KnowledgeChunk,
  KnowledgeDocument,
  KnowledgeStorePublicView,
  OntologyEntity,
  OntologyRelation,
  TimelineReconcileSummary,
} from '../../shared/contracts/knowledge';
import type { UpdateKnowledgeDocumentRequest } from '../../shared/contracts/api';
import { BACKEND_CONFIG } from '../config';
import { createInitialKnowledgeStore, KnowledgeStoreData } from './knowledgeSeed';
import { normalizeExactIsoDate } from './temporal';
import { reconcileKnowledgeTimelines } from './timelineReconciler';

let cachedStore: KnowledgeStoreData | null = null;

/**
 * Safely upgrades persisted v1 stores to v2 (temporal validity + 2025/2026 seeded norms)
 * while preserving all user-uploaded documents, chunks, ontology items, and past projects.
 */
function migrateKnowledgeStore(store: KnowledgeStoreData): boolean {
  let dirty = false;
  const seed = createInitialKnowledgeStore();
  const seedDocsById = new Map(seed.documents.map((d) => [d.id, d]));

  // 1. Backfill status & temporal fields on existing documents
  for (const doc of store.documents) {
    if (!doc.status) {
      doc.status = 'active';
      dirty = true;
    }
    const seedMatch = seedDocsById.get(doc.id);
    if (seedMatch && (store.version ?? 1) < 2) {
      doc.status = seedMatch.status;
      doc.version = doc.version ?? seedMatch.version;
      doc.effectiveFrom = doc.effectiveFrom ?? seedMatch.effectiveFrom;
      doc.effectiveTo = doc.effectiveTo !== undefined ? doc.effectiveTo : seedMatch.effectiveTo;
      doc.supersedesDocId = doc.supersedesDocId ?? seedMatch.supersedesDocId;
      doc.supersededByDocId = doc.supersededByDocId ?? seedMatch.supersededByDocId;
      doc.summary = seedMatch.summary;
      dirty = true;
    }
  }

  if ((store.version ?? 1) < 2) {
    // 2. Insert new 2025 historical seed documents if missing
    const existingDocIds = new Set(store.documents.map((d) => d.id));
    for (const seedDoc of seed.documents) {
      if (!existingDocIds.has(seedDoc.id)) {
        store.documents.push(seedDoc);
        existingDocIds.add(seedDoc.id);
        dirty = true;
      }
    }

    // 3. Insert missing seed chunks & refresh ch_method_1 text with 2026 WACC/Contingency
    const existingChunkIds = new Set(store.chunks.map((c) => c.id));
    for (const seedChunk of seed.chunks) {
      if (!existingChunkIds.has(seedChunk.id)) {
        store.chunks.push(seedChunk);
        existingChunkIds.add(seedChunk.id);
        dirty = true;
      } else if (seedChunk.id === 'ch_method_1') {
        const ex = store.chunks.find((c) => c.id === 'ch_method_1');
        if (ex && !ex.text.includes('18,5%')) {
          ex.sectionTitle = seedChunk.sectionTitle;
          ex.text = seedChunk.text;
          ex.embedding = undefined;
          dirty = true;
        }
      }
    }

    // 4. Insert temporal seed entities (2025 & 2026 WACC, 2025 energy tariff) and backfill dates
    const existingEntitiesById = new Map(store.entities.map((e) => [e.id, e]));
    for (const seedEnt of seed.entities) {
      const existing = existingEntitiesById.get(seedEnt.id);
      if (!existing) {
        store.entities.push(seedEnt);
        existingEntitiesById.set(seedEnt.id, seedEnt);
        dirty = true;
      } else {
        if (seedEnt.effectiveFrom && !existing.effectiveFrom) {
          existing.effectiveFrom = seedEnt.effectiveFrom;
          dirty = true;
        }
        if (seedEnt.effectiveTo !== undefined && existing.effectiveTo === undefined) {
          existing.effectiveTo = seedEnt.effectiveTo;
          dirty = true;
        }
        if (seedEnt.id === 'ent_elec_power' && existing.typicalRange === '5,45–6,15 ₽/кВт·ч без НДС') {
          existing.typicalRange = seedEnt.typicalRange;
          existing.description = seedEnt.description;
          dirty = true;
        }
      }
    }

    // 5. Insert missing temporal relations & backfill sourceDocId/dates
    const existingRelsById = new Map(store.relations.map((r) => [r.id, r]));
    for (const seedRel of seed.relations) {
      const existing = existingRelsById.get(seedRel.id);
      if (!existing) {
        store.relations.push(seedRel);
        existingRelsById.set(seedRel.id, seedRel);
        dirty = true;
      } else {
        if (seedRel.sourceDocId && !existing.sourceDocId) {
          existing.sourceDocId = seedRel.sourceDocId;
          dirty = true;
        }
        if (seedRel.effectiveFrom && !existing.effectiveFrom) {
          existing.effectiveFrom = seedRel.effectiveFrom;
          dirty = true;
        }
        if (seedRel.effectiveTo !== undefined && existing.effectiveTo === undefined) {
          existing.effectiveTo = seedRel.effectiveTo;
          dirty = true;
        }
      }
    }

    store.version = 2;
    dirty = true;
  }

  // v2 -> v3: backfill documentFamily, parameterKey, contingency_smr entities, and run automatic timeline reconciliation
  if ((store.version ?? 1) < 3) {
    for (const doc of store.documents) {
      const seedMatch = seedDocsById.get(doc.id);
      if (seedMatch) {
        if (seedMatch.documentFamily && !doc.documentFamily) {
          doc.documentFamily = seedMatch.documentFamily;
        }
        if (seedMatch.autoSupersededReason && !doc.autoSupersededReason) {
          doc.autoSupersededReason = seedMatch.autoSupersededReason;
        }
      }
    }

    const existingEntitiesById = new Map(store.entities.map((e) => [e.id, e]));
    for (const seedEnt of seed.entities) {
      const existing = existingEntitiesById.get(seedEnt.id);
      if (!existing) {
        store.entities.push(seedEnt);
        existingEntitiesById.set(seedEnt.id, seedEnt);
      } else if (seedEnt.parameterKey && !existing.parameterKey) {
        existing.parameterKey = seedEnt.parameterKey;
      }
    }

    reconcileKnowledgeTimelines(store);
    store.version = 3;
    dirty = true;
  }

  return dirty;
}

export function loadKnowledgeStore(): KnowledgeStoreData {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(BACKEND_CONFIG.knowledgeStorePath)) {
      const raw = fs.readFileSync(BACKEND_CONFIG.knowledgeStorePath, 'utf-8');
      const parsed = JSON.parse(raw) as KnowledgeStoreData;
      if (parsed && Array.isArray(parsed.documents) && Array.isArray(parsed.entities)) {
        const migrated = migrateKnowledgeStore(parsed);
        cachedStore = parsed;
        if (migrated) {
          saveKnowledgeStore(cachedStore);
        }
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
      status: doc.status ?? 'active',
      chunkCount: docChunks.length,
      previewChunks: docChunks.slice(0, 50).map((c) => ({
        id: c.id,
        sectionTitle: c.sectionTitle,
        text: c.text,
      })),
    };
  });

  const embeddedChunksCount = store.chunks.filter(
    (c) => Array.isArray(c.embedding) && c.embedding.length > 0
  ).length;
  const activeDocumentsCount = documents.filter((d) => d.status === 'active').length;
  const historicalDocumentsCount = documents.filter((d) => d.status !== 'active').length;

  return {
    documents,
    entities: store.entities,
    relations: store.relations,
    pastProjects: store.pastProjects,
    stats: {
      documentsCount: store.documents.length,
      activeDocumentsCount,
      historicalDocumentsCount,
      chunksCount: store.chunks.length,
      embeddedChunksCount,
      entitiesCount: store.entities.length,
      relationsCount: store.relations.length,
      pastProjectsCount: store.pastProjects.length,
    },
  };
}

export function updateKnowledgeDocumentMetadata(
  docId: string,
  patch: UpdateKnowledgeDocumentRequest
): KnowledgeDocument | null {
  const store = loadKnowledgeStore();
  const doc = store.documents.find((d) => d.id === docId);
  if (!doc) return null;

  const prevEffectiveFrom = doc.effectiveFrom;
  const prevEffectiveTo = doc.effectiveTo;

  if (patch.status !== undefined) {
    doc.status = patch.status;
  }
  if (patch.version !== undefined) {
    doc.version = patch.version.trim() || undefined;
  }
  if (patch.effectiveFrom !== undefined) {
    doc.effectiveFrom = patch.effectiveFrom
      ? (normalizeExactIsoDate(patch.effectiveFrom) ?? undefined)
      : undefined;
  }
  if (patch.effectiveTo !== undefined) {
    if (patch.effectiveTo) {
      doc.effectiveTo = normalizeExactIsoDate(patch.effectiveTo) ?? null;
      doc.effectiveToLocked = Boolean(doc.effectiveTo);
    } else {
      doc.effectiveTo = null;
      doc.effectiveToLocked = false;
    }
  }
  if (patch.supersedesDocId !== undefined) {
    if (!patch.supersedesDocId) {
      doc.supersedesDocId = undefined;
    } else if (patch.supersedesDocId !== doc.id) {
      const oldDoc = store.documents.find((d) => d.id === patch.supersedesDocId);
      if (oldDoc) {
        doc.supersedesDocId = oldDoc.id;
        oldDoc.supersededByDocId = doc.id;
        if (oldDoc.documentFamily && !doc.documentFamily) {
          doc.documentFamily = oldDoc.documentFamily;
        }
      }
    }
  }

  // Keep doc-owned temporal entities/relations aligned if their start date matched the doc's previous start date
  if (patch.effectiveFrom !== undefined) {
    for (const ent of store.entities) {
      if (ent.sourceDocId === doc.id && ent.effectiveFrom === prevEffectiveFrom) {
        ent.effectiveFrom = doc.effectiveFrom;
      }
    }
    for (const rel of store.relations) {
      if (rel.sourceDocId === doc.id && rel.effectiveFrom === prevEffectiveFrom) {
        rel.effectiveFrom = doc.effectiveFrom;
      }
    }
  }
  if (patch.effectiveTo !== undefined) {
    for (const ent of store.entities) {
      if (ent.sourceDocId === doc.id && ent.effectiveTo === prevEffectiveTo) {
        ent.effectiveTo = doc.effectiveTo;
        ent.effectiveToLocked = doc.effectiveToLocked;
      }
    }
  }

  reconcileKnowledgeTimelines(store);
  saveKnowledgeStore(store);
  return { ...doc };
}

export function reconcileStoreTimelines(): TimelineReconcileSummary {
  const store = loadKnowledgeStore();
  const summary = reconcileKnowledgeTimelines(store);
  saveKnowledgeStore(store);
  return summary;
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
  // Remove entities & relations owned exclusively by the deleted document, and clear dangling pointers
  store.entities = store.entities.filter((e) => e.sourceDocId !== docId);
  store.relations = store.relations.filter((r) => r.sourceDocId !== docId);
  for (const d of store.documents) {
    if (d.supersedesDocId === docId) d.supersedesDocId = undefined;
    if (d.supersededByDocId === docId) d.supersededByDocId = undefined;
  }
  if (store.documents.length !== before) {
    // Re-reconcile timelines so deleting a newer edition automatically re-opens the previous edition!
    reconcileKnowledgeTimelines(store);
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
