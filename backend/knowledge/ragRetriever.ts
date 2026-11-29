import type {
  KnowledgeCitation,
  KnowledgeDocument,
  KnowledgeQueryResponse,
  OntologyEntity,
  OntologyRelation,
} from '../../shared/contracts/knowledge';
import type { FinancialProject } from '../../shared/contracts/model';
import {
  cosineSimilarity,
  embedTextsSafe,
  ensureChunkEmbeddings,
  lexicalSimilarity,
  tokenizeText,
} from './embeddings';
import { loadKnowledgeStore } from './store';
import {
  formatIsoToRu,
  formatValidityPeriodRu,
  isDocumentEffectiveAt,
  isRangeEffectiveAt,
  resolveEffectiveAsOfDate,
} from './temporal';

export interface HybridRetrievalOptions {
  /** Explicit calculation date (YYYY-MM-DD) or year (YYYY) */
  asOfDate?: string;
  /** Whether archived documents should be included */
  includeArchived?: boolean;
}

/**
 * Hybrid Knowledge Retrieval (Temporal Vector RAG + Ontology 1-hop Subgraph + Past Excel Projects Memory).
 * Filters documents, chunks, entities, and relations to those effective on `effectiveAsOfDate`
 * so calculating for 2025 pulls 2025 rates/regulations while 2026 pulls 2026+ rates/regulations.
 */
export async function retrieveHybridKnowledge(
  query: string,
  project?: FinancialProject,
  topK = 5,
  options?: HybridRetrievalOptions
): Promise<{
  searchResult: KnowledgeQueryResponse;
  promptContext: string;
  citations: KnowledgeCitation[];
}> {
  const store = loadKnowledgeStore();
  await ensureChunkEmbeddings();

  const includeArchived = Boolean(options?.includeArchived);
  const effectiveAsOfDate = resolveEffectiveAsOfDate(query, options?.asOfDate, project);
  const docsById = new Map<string, KnowledgeDocument>(store.documents.map((d) => [d.id, d]));

  const isDocValid = (docId?: string): boolean => {
    if (!docId) return true;
    const doc = docsById.get(docId);
    if (!doc) return true;
    return isDocumentEffectiveAt(doc, effectiveAsOfDate, docsById, includeArchived);
  };

  const isEntityValid = (ent: OntologyEntity): boolean => {
    const doc = ent.sourceDocId ? docsById.get(ent.sourceDocId) : undefined;
    if (doc && doc.status === 'archived' && !includeArchived) return false;
    if (ent.effectiveFrom !== undefined || ent.effectiveTo !== undefined) {
      return isRangeEffectiveAt(ent.effectiveFrom, ent.effectiveTo, effectiveAsOfDate);
    }
    return isDocValid(ent.sourceDocId);
  };

  const isRelationValid = (rel: OntologyRelation): boolean => {
    const doc = rel.sourceDocId ? docsById.get(rel.sourceDocId) : undefined;
    if (doc && doc.status === 'archived' && !includeArchived) return false;
    if (rel.effectiveFrom !== undefined || rel.effectiveTo !== undefined) {
      return isRangeEffectiveAt(rel.effectiveFrom, rel.effectiveTo, effectiveAsOfDate);
    }
    return isDocValid(rel.sourceDocId);
  };

  const projectContextParts: string[] = [];
  if (project) {
    projectContextParts.push(project.name, project.industry);
    project.parameters.slice(0, 12).forEach((p) => projectContextParts.push(p.name, p.id));
    project.capex.slice(0, 8).forEach((c) => projectContextParts.push(c.name, c.category));
    project.opex.slice(0, 8).forEach((o) => projectContextParts.push(o.name, o.formula));
  }

  const combinedQuery = `${query} ${projectContextParts.join(' ')}`.trim();
  const queryTokens = tokenizeText(combinedQuery);
  const directQueryTokens = tokenizeText(query);

  // 1. Temporal Vector + Lexical Hybrid RAG Search
  const [queryVec] = await embedTextsSafe([combinedQuery.slice(0, 1500)]);

  const eligibleChunks = store.chunks.filter((ch) => isDocValid(ch.docId));

  const scoredChunks = eligibleChunks.map((chunk) => {
    const doc = docsById.get(chunk.docId);
    const lexDirect = lexicalSimilarity(directQueryTokens, `${chunk.sectionTitle} ${chunk.text}`);
    const lexFull = lexicalSimilarity(
      queryTokens,
      `${chunk.docName} ${chunk.sectionTitle} ${chunk.text}`
    );
    const lexScore = directQueryTokens.length > 0 ? lexDirect * 0.65 + lexFull * 0.35 : lexFull;

    let finalScore = lexScore;
    let matchMode: 'hybrid' | 'lexical' = 'lexical';

    if (queryVec && Array.isArray(chunk.embedding) && chunk.embedding.length === queryVec.length) {
      const cos = Math.max(0, cosineSimilarity(queryVec, chunk.embedding));
      finalScore = cos * 0.68 + lexScore * 0.32;
      matchMode = 'hybrid';
    }

    if (chunk.category === 'methodology' || chunk.category === 'letter') {
      finalScore += 0.04;
    }

    // Mild freshness boost for newer effective editions covering the target date
    if (doc?.effectiveFrom && doc.effectiveFrom <= effectiveAsOfDate) {
      const yearNum = Number(doc.effectiveFrom.slice(0, 4));
      if (Number.isFinite(yearNum) && yearNum >= 2025) {
        finalScore += Math.min(0.03, (yearNum - 2024) * 0.01);
      }
    }

    return { chunk, doc, score: finalScore, matchMode };
  });

  scoredChunks.sort((a, b) => b.score - a.score);
  const topChunks = scoredChunks.slice(0, topK).filter((x) => x.score > 0.08);

  // 2. Temporal Ontology Subgraph Retrieval (1-hop traversal + corporate rules)
  const activeEntities = store.entities.filter(isEntityValid);
  const entityMap = new Map(activeEntities.map((e) => [e.id, e]));

  const scoredEntities = activeEntities.map((ent) => {
    const text = `${ent.name} ${ent.industry} ${ent.description} ${ent.typicalRange ?? ''} ${ent.dslFormulaTemplate ?? ''}`;
    let score = lexicalSimilarity(queryTokens, text);
    if (project && ent.industry.toLowerCase().includes(project.industry.toLowerCase().slice(0, 6))) {
      score += 0.25;
    }
    if (ent.kind === 'tax_rule') {
      score += 0.18;
    }
    return { ent, score };
  });
  scoredEntities.sort((a, b) => b.score - a.score);

  const seedEntityIds = new Set(
    scoredEntities
      .slice(0, 6)
      .filter((x) => x.score > 0.12)
      .map((x) => x.ent.id)
  );

  const matchedRelationsRaw: OntologyRelation[] = [];
  const expandedEntityIds = new Set<string>(seedEntityIds);

  for (const rel of store.relations) {
    if (!entityMap.has(rel.sourceId) || !entityMap.has(rel.targetId)) continue;
    if (!isRelationValid(rel)) continue;
    if (seedEntityIds.has(rel.sourceId) || seedEntityIds.has(rel.targetId)) {
      matchedRelationsRaw.push(rel);
      expandedEntityIds.add(rel.sourceId);
      expandedEntityIds.add(rel.targetId);
    }
  }

  const matchedEntities = Array.from(expandedEntityIds)
    .map((id) => entityMap.get(id))
    .filter((e): e is OntologyEntity => Boolean(e))
    .slice(0, 10);

  const matchedRelations = matchedRelationsRaw.slice(0, 10).map((r) => ({
    ...r,
    sourceName: entityMap.get(r.sourceId)?.name ?? r.sourceId,
    targetName: entityMap.get(r.targetId)?.name ?? r.targetId,
  }));

  // 3. Past Excel Projects Memory Retrieval (exclude archived past projects)
  const eligiblePastProjects = store.pastProjects.filter((pp) => {
    if (!pp.sourceDocId) return true;
    const doc = docsById.get(pp.sourceDocId);
    if (!doc) return true;
    return includeArchived || doc.status !== 'archived';
  });

  const scoredProjects = eligiblePastProjects.map((pp) => {
    const text = `${pp.name} ${pp.industry} ${pp.keyBenchmarks.map((b) => b.metric).join(' ')} ${pp.lessonsLearned.join(' ')}`;
    let score = lexicalSimilarity(queryTokens, text);
    if (project && pp.industry.toLowerCase().includes(project.industry.toLowerCase().slice(0, 6))) {
      score += 0.35;
    }
    return { pp, score };
  });
  scoredProjects.sort((a, b) => b.score - a.score);
  const matchedPastProjects = scoredProjects
    .slice(0, 2)
    .filter((x) => x.score > 0.1)
    .map((x) => x.pp);

  // 4. Structured prompt context for LLM Agents
  const contextLines: string[] = [
    `=== АКТУАЛЬНОСТЬ НОРМАТИВОВ И ДОКУМЕНТОВ НА ДАТУ РАСЧЁТА: ${formatIsoToRu(effectiveAsOfDate)} (${effectiveAsOfDate}) ===`,
    `Используй строго ставки, тарифы и регламенты из приведенных ниже документов, действовавших на эту дату.`,
  ];

  if (matchedRelations.length > 0 || matchedEntities.length > 0) {
    contextLines.push('\n=== КОРПОРАТИВНАЯ ОНТОЛОГИЯ ВЗАИМОСВЯЗЕЙ И ПРАВИЛ ===');
    matchedRelations.forEach((r) => {
      contextLines.push(
        `- [${r.sourceName}] --(${r.label})--> [${r.targetName}]${r.formulaHint ? ` | Шаблон DSL: ${r.formulaHint}` : ''}`
      );
    });
    matchedEntities
      .filter((e) => e.dslFormulaTemplate || e.typicalRange || e.kind === 'tax_rule')
      .slice(0, 6)
      .forEach((e) => {
        const periodTag =
          e.effectiveFrom || e.effectiveTo
            ? ` [действует: ${formatValidityPeriodRu(e.effectiveFrom, e.effectiveTo)}]`
            : '';
        contextLines.push(
          `• ${e.name}${e.typicalRange ? ` (${e.typicalRange})` : ''}${periodTag}: ${e.description}${e.dslFormulaTemplate ? ` | DSL: ${e.dslFormulaTemplate}` : ''}`
        );
      });
  }

  if (topChunks.length > 0) {
    contextLines.push('\n=== РЕЛЕВАНТНЫЕ ФРАГМЕНТЫ МЕТОДИЧЕК, ПИСЕМ И ДОКУМЕНТОВ (RAG) ===');
    topChunks.forEach((m, idx) => {
      const verTag = m.doc?.version ? `, ${m.doc.version}` : '';
      const periodTag =
        m.doc?.effectiveFrom || m.doc?.effectiveTo
          ? `, действует: ${formatValidityPeriodRu(m.doc.effectiveFrom, m.doc.effectiveTo)}`
          : '';
      contextLines.push(
        `[RAG #${idx + 1} | ${m.chunk.docName}${verTag}${periodTag} — ${m.chunk.sectionTitle}]: ${m.chunk.text}`
      );
    });
  }

  if (matchedPastProjects.length > 0) {
    contextLines.push('\n=== ПАМЯТЬ ПРОШЛЫХ EXCEL-ПРОЕКТОВ (БЕНЧМАРКИ И УРОКИ) ===');
    matchedPastProjects.forEach((pp) => {
      const bm = pp.keyBenchmarks.map((b) => `${b.metric}: ${b.value} ${b.unit}`).join('; ');
      const formulas = pp.extractedFormulas
        .slice(0, 3)
        .map((f) => `${f.label}: ${f.formula}`)
        .join(' | ');
      contextLines.push(
        `- ${pp.name} (${pp.year}, ${pp.sourceFileName}): CAPEX ${pp.capexMln} млн ₽, Выручка ${pp.annualRevenueMln} млн ₽/г, EBITDA ${pp.ebitdaMarginPct}%, IRR ${pp.irrPct ?? '—'}%. Нормативы: ${bm}. Уроки: ${pp.lessonsLearned.join(' ')}${formulas ? `. Формулы Excel: ${formulas}` : ''}`
      );
    });
  }

  const citations: KnowledgeCitation[] = [];
  topChunks.slice(0, 3).forEach((m) => {
    citations.push({
      kind: 'rag',
      title: m.chunk.sectionTitle,
      detail: m.chunk.text.slice(0, 140) + (m.chunk.text.length > 140 ? '…' : ''),
      fullText: m.chunk.text,
      source: m.chunk.docName,
      score: Math.round(Math.min(0.99, m.score) * 100),
      docId: m.chunk.docId,
      chunkId: m.chunk.id,
      version: m.doc?.version,
      status: m.doc?.status,
      effectiveFrom: m.doc?.effectiveFrom,
      effectiveTo: m.doc?.effectiveTo,
    });
  });
  matchedRelations.slice(0, 2).forEach((r) => {
    const fullDetail = r.formulaHint ? `${r.label}\nФормула: ${r.formulaHint}` : r.label;
    const relDoc = r.sourceDocId ? docsById.get(r.sourceDocId) : undefined;
    citations.push({
      kind: 'ontology',
      title: `${r.sourceName} → ${r.targetName}`,
      detail: r.formulaHint ? `${r.label} (${r.formulaHint})` : r.label,
      fullText: fullDetail,
      source: r.sourceDocName ?? 'Онтология ФЭМ Лаб',
      docId: r.sourceDocId,
      entityId: r.sourceId,
      version: relDoc?.version,
      effectiveFrom: r.effectiveFrom ?? relDoc?.effectiveFrom,
      effectiveTo: r.effectiveTo !== undefined ? r.effectiveTo : relDoc?.effectiveTo,
    });
  });
  matchedPastProjects.slice(0, 1).forEach((pp) => {
    const bm = pp.keyBenchmarks.map((b) => `• ${b.metric}: ${b.value} ${b.unit}`).join('\n');
    const lessons = pp.lessonsLearned.map((l) => `• ${l}`).join('\n');
    citations.push({
      kind: 'past_project',
      title: pp.name,
      detail: `CAPEX ${pp.capexMln} млн ₽ · EBITDA ${pp.ebitdaMarginPct}% · IRR ${pp.irrPct ?? '—'}%`,
      fullText: [
        `${pp.name} (${pp.year}, ${pp.industry})`,
        `CAPEX: ${pp.capexMln} млн ₽ · Выручка/год: ${pp.annualRevenueMln} млн ₽ · OPEX/год: ${pp.annualOpexMln} млн ₽ · EBITDA: ${pp.ebitdaMarginPct}% · IRR: ${pp.irrPct ?? '—'}%`,
        bm ? `Нормативы:\n${bm}` : '',
        lessons ? `Уроки реализации:\n${lessons}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      source: pp.sourceFileName,
      docId: pp.sourceDocId,
      pastProjectId: pp.id,
    });
  });

  return {
    searchResult: {
      query,
      effectiveAsOfDate,
      ragMatches: topChunks.map((m) => ({
        chunkId: m.chunk.id,
        docId: m.chunk.docId,
        docName: m.chunk.docName,
        category: m.chunk.category,
        sectionTitle: m.chunk.sectionTitle,
        text: m.chunk.text,
        score: Math.round(Math.min(0.99, m.score) * 100),
        matchMode: m.matchMode,
        version: m.doc?.version,
        status: m.doc?.status,
        effectiveFrom: m.doc?.effectiveFrom,
        effectiveTo: m.doc?.effectiveTo,
      })),
      matchedEntities,
      matchedRelations,
      matchedPastProjects,
    },
    promptContext: contextLines.join('\n'),
    citations,
  };
}
