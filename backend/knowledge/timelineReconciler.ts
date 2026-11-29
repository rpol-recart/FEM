import type {
  KnowledgeDocCategory,
  KnowledgeDocument,
  OntologyEntity,
  TimelineReconcileSummary,
} from '../../shared/contracts/knowledge';
import type { KnowledgeStoreData } from './knowledgeSeed';
import {
  normalizeDocumentFamily,
  normalizeParameterKey,
  subtractOneDayIso,
} from './temporal';

const CATEGORY_PRIORITY: Record<KnowledgeDocCategory, number> = {
  letter: 4,
  methodology: 3,
  benchmark: 2,
  past_excel_project: 1,
};

function compareChronologicalDocs(a: KnowledgeDocument, b: KnowledgeDocument): number {
  const da = a.effectiveFrom || '0000-01-01';
  const db = b.effectiveFrom || '0000-01-01';
  if (da !== db) return da.localeCompare(db);

  const pa = CATEGORY_PRIORITY[a.category] ?? 0;
  const pb = CATEGORY_PRIORITY[b.category] ?? 0;
  if (pa !== pb) return pa - pb;

  const va = a.version || '';
  const vb = b.version || '';
  if (va !== vb) return va.localeCompare(vb);

  return a.id.localeCompare(b.id);
}

/**
 * Two-Level Automatic Temporal Reconciler (SCD Type 2):
 *
 * Level 1 — Document Series (`documentFamily` + explicit `supersedesDocId` links):
 *   Sorts every series chronologically by `effectiveFrom`.
 *   All non-final editions automatically become `superseded` with `effectiveTo = next.effectiveFrom - 1 day`.
 *   The latest edition automatically becomes `active` with `effectiveTo = null` (open-ended),
 *   unless a fixed end date was explicitly locked (`effectiveToLocked`).
 *   Handles out-of-order uploads AND reactivates previous editions if a newer doc is deleted/archived.
 *
 * Level 2 — Individual Parameter/Norm Timelines (`parameterKey`):
 *   Groups all non-archived ontology entities sharing a `parameterKey` (e.g. `wacc_base`, `elec_tariff_vn`),
 *   sorts chronologically by `effectiveFrom`, and closes each previous value's `effectiveTo` to
 *   `next.effectiveFrom - 1 day` while leaving the latest value open-ended (`null`).
 *   Crucially supports partial overrides (e.g. a CFO memo changing ONLY WACC without superseding
 *   the rest of the Investment Committee Regulation).
 *
 * Level 3 — Ontology Relations:
 *   Aligns relation temporal bounds with their target entity or owning document.
 */
export function reconcileKnowledgeTimelines(
  store: KnowledgeStoreData
): TimelineReconcileSummary {
  let closedDocsCount = 0;
  let reactivatedDocsCount = 0;
  let closedEntitiesCount = 0;
  let reopenedEntitiesCount = 0;

  // 0. Backfill normalized documentFamily on non-project docs if missing
  for (const doc of store.documents) {
    if (!doc.documentFamily && doc.category !== 'past_excel_project') {
      const normalized = normalizeDocumentFamily(doc.name);
      if (normalized) {
        doc.documentFamily = normalized;
      }
    }
  }

  const nonArchivedDocs = store.documents.filter((d) => (d.status ?? 'active') !== 'archived');
  const nonArchivedById = new Map<string, KnowledgeDocument>(
    nonArchivedDocs.map((d) => [d.id, d])
  );

  // 1. Build connected lineage groups via Union-Find:
  //    - explicit supersedesDocId / supersededByDocId links
  //    - shared documentFamily (for methodology / letter / benchmark)
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let cur = id;
    while (parent.get(cur) && parent.get(cur) !== cur) {
      cur = parent.get(cur)!;
    }
    let walk = id;
    while (parent.get(walk) && parent.get(walk) !== cur) {
      const nxt = parent.get(walk)!;
      parent.set(walk, cur);
      walk = nxt;
    }
    return cur;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const doc of nonArchivedDocs) {
    parent.set(doc.id, doc.id);
  }

  // Link by explicit supersedes/supersededBy edges
  for (const doc of nonArchivedDocs) {
    if (doc.supersedesDocId && nonArchivedById.has(doc.supersedesDocId)) {
      union(doc.id, doc.supersedesDocId);
    }
    if (doc.supersededByDocId && nonArchivedById.has(doc.supersededByDocId)) {
      union(doc.id, doc.supersededByDocId);
    }
  }

  // Link by shared documentFamily (excluding distinct past_excel_project cases)
  const familyGroups = new Map<string, KnowledgeDocument[]>();
  for (const doc of nonArchivedDocs) {
    if (doc.category === 'past_excel_project') continue;
    const fam = doc.documentFamily?.trim();
    if (!fam) continue;
    const list = familyGroups.get(fam) ?? [];
    list.push(doc);
    familyGroups.set(fam, list);
  }
  for (const list of familyGroups.values()) {
    for (let i = 1; i < list.length; i++) {
      union(list[0].id, list[i].id);
    }
  }

  // Group into lineage chains
  const components = new Map<string, KnowledgeDocument[]>();
  for (const doc of nonArchivedDocs) {
    const root = find(doc.id);
    const list = components.get(root) ?? [];
    list.push(doc);
    components.set(root, list);
  }

  // Reconcile each document chain chronologically
  for (const chain of components.values()) {
    chain.sort(compareChronologicalDocs);

    for (let i = 0; i < chain.length; i++) {
      const doc = chain[i];
      const prev = i > 0 ? chain[i - 1] : undefined;
      const next = i < chain.length - 1 ? chain[i + 1] : undefined;

      const prevStatus = doc.status ?? 'active';
      const prevEffectiveTo = doc.effectiveTo ?? null;

      doc.supersedesDocId = prev?.id;
      doc.supersededByDocId = next?.id;

      if (next) {
        doc.status = 'superseded';
        if (!doc.effectiveToLocked && next.effectiveFrom) {
          if (!doc.effectiveFrom || next.effectiveFrom > doc.effectiveFrom) {
            doc.effectiveTo = subtractOneDayIso(next.effectiveFrom);
          } else {
            doc.effectiveTo = next.effectiveFrom;
          }
        }
        if (prevStatus !== 'superseded' || prevEffectiveTo !== (doc.effectiveTo ?? null)) {
          closedDocsCount++;
        }
      } else {
        doc.status = 'active';
        if (!doc.effectiveToLocked) {
          doc.effectiveTo = null;
        }
        if (prevStatus === 'superseded') {
          reactivatedDocsCount++;
        }
      }
    }
  }

  // Clean dangling references on archived docs
  const allDocsById = new Map<string, KnowledgeDocument>(store.documents.map((d) => [d.id, d]));

  // 2. Reconcile Individual Parameter / Ontology Entity Timelines (`parameterKey`)
  for (const ent of store.entities) {
    const ownerDoc = ent.sourceDocId ? allDocsById.get(ent.sourceDocId) : undefined;
    if (!ent.effectiveFrom && ownerDoc?.effectiveFrom) {
      ent.effectiveFrom = ownerDoc.effectiveFrom;
    }
    if (ent.parameterKey) {
      ent.parameterKey = normalizeParameterKey(ent.parameterKey);
    }
  }

  const entitiesByParamKey = new Map<string, OntologyEntity[]>();
  for (const ent of store.entities) {
    const ownerDoc = ent.sourceDocId ? allDocsById.get(ent.sourceDocId) : undefined;
    if (ownerDoc && ownerDoc.status === 'archived') continue;
    if (!ent.parameterKey) continue;
    const arr = entitiesByParamKey.get(ent.parameterKey) ?? [];
    arr.push(ent);
    entitiesByParamKey.set(ent.parameterKey, arr);
  }

  for (const versions of entitiesByParamKey.values()) {
    versions.sort((a, b) => {
      const da = a.effectiveFrom || '0000-01-01';
      const db = b.effectiveFrom || '0000-01-01';
      if (da !== db) return da.localeCompare(db);

      const docA = a.sourceDocId ? allDocsById.get(a.sourceDocId) : undefined;
      const docB = b.sourceDocId ? allDocsById.get(b.sourceDocId) : undefined;
      const pa = docA ? (CATEGORY_PRIORITY[docA.category] ?? 0) : 0;
      const pb = docB ? (CATEGORY_PRIORITY[docB.category] ?? 0) : 0;
      if (pa !== pb) return pa - pb;

      return a.id.localeCompare(b.id);
    });

    for (let i = 0; i < versions.length; i++) {
      const ent = versions[i];
      const next = i < versions.length - 1 ? versions[i + 1] : undefined;
      const prevTo = ent.effectiveTo ?? null;

      if (next) {
        if (!ent.effectiveToLocked && next.effectiveFrom) {
          if (!ent.effectiveFrom || next.effectiveFrom > ent.effectiveFrom) {
            ent.effectiveTo = subtractOneDayIso(next.effectiveFrom);
          } else {
            // Same start date override (e.g. CFO memo overrides Regulation on the same date)
            ent.effectiveTo = subtractOneDayIso(next.effectiveFrom);
          }
        }
        if (prevTo !== (ent.effectiveTo ?? null)) {
          closedEntitiesCount++;
        }
      } else if (!ent.effectiveToLocked) {
        const ownerDoc = ent.sourceDocId ? allDocsById.get(ent.sourceDocId) : undefined;
        // If this parameter is the latest known version across all docs, keep it open-ended
        // unless its owning document was explicitly closed with a fixed end date.
        const targetTo = ownerDoc?.effectiveToLocked ? (ownerDoc.effectiveTo ?? null) : null;
        if (prevTo !== targetTo) {
          ent.effectiveTo = targetTo;
          if (prevTo && !targetTo) {
            reopenedEntitiesCount++;
          }
        }
      }
    }
  }

  // Sync non-parameterKey entities with their owning document's validity
  for (const ent of store.entities) {
    if (ent.parameterKey) continue;
    if (ent.effectiveToLocked) continue;
    const ownerDoc = ent.sourceDocId ? allDocsById.get(ent.sourceDocId) : undefined;
    if (!ownerDoc || ownerDoc.status === 'archived') continue;

    const prevTo = ent.effectiveTo ?? null;
    if (ownerDoc.status === 'superseded' && ownerDoc.effectiveTo) {
      ent.effectiveTo = ownerDoc.effectiveTo;
      if (prevTo !== ent.effectiveTo) closedEntitiesCount++;
    } else if (ownerDoc.status === 'active') {
      const targetTo = ownerDoc.effectiveTo ?? null;
      if (prevTo !== targetTo) {
        ent.effectiveTo = targetTo;
        if (prevTo && !targetTo) reopenedEntitiesCount++;
      }
    }
  }

  // 3. Sync relation temporal windows with target entity (if temporal) or source document
  const entityById = new Map<string, OntologyEntity>(store.entities.map((e) => [e.id, e]));
  for (const rel of store.relations) {
    const tgt = entityById.get(rel.targetId);
    const src = entityById.get(rel.sourceId);
    const ownerDoc = rel.sourceDocId ? allDocsById.get(rel.sourceDocId) : undefined;

    if (tgt && (tgt.parameterKey || tgt.effectiveFrom || tgt.effectiveTo !== undefined)) {
      rel.effectiveFrom = tgt.effectiveFrom ?? rel.effectiveFrom;
      rel.effectiveTo = tgt.effectiveTo ?? null;
    } else if (src && (src.parameterKey || src.effectiveFrom || src.effectiveTo !== undefined)) {
      rel.effectiveFrom = src.effectiveFrom ?? rel.effectiveFrom;
      rel.effectiveTo = src.effectiveTo ?? null;
    } else if (ownerDoc) {
      rel.effectiveFrom = ownerDoc.effectiveFrom ?? rel.effectiveFrom;
      rel.effectiveTo = ownerDoc.effectiveTo ?? null;
    }
  }

  return {
    closedDocsCount,
    reactivatedDocsCount,
    closedEntitiesCount,
    reopenedEntitiesCount,
    parameterTimelinesCount: entitiesByParamKey.size,
  };
}
