import type {
  KnowledgeCitation,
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

/**
 * Hybrid Knowledge Retrieval (Vector RAG + Ontology 1-hop Subgraph + Past Excel Projects Memory).
 * Used both by the interactive search console AND injected into every LLM agent prompt.
 */
export async function retrieveHybridKnowledge(
  query: string,
  project?: FinancialProject,
  topK = 5
): Promise<{
  searchResult: KnowledgeQueryResponse;
  promptContext: string;
  citations: KnowledgeCitation[];
}> {
  const store = loadKnowledgeStore();
  await ensureChunkEmbeddings();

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

  // 1. Vector + Lexical Hybrid RAG Search
  const [queryVec] = await embedTextsSafe([combinedQuery.slice(0, 1500)]);

  const scoredChunks = store.chunks.map((chunk) => {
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

    return { chunk, score: finalScore, matchMode };
  });

  scoredChunks.sort((a, b) => b.score - a.score);
  const topChunks = scoredChunks.slice(0, topK).filter((x) => x.score > 0.08);

  // 2. Ontology Subgraph Retrieval (1-hop traversal + corporate rules)
  const entityMap = new Map(store.entities.map((e) => [e.id, e]));
  const scoredEntities = store.entities.map((ent) => {
    const text = `${ent.name} ${ent.industry} ${ent.description} ${ent.dslFormulaTemplate ?? ''}`;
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

  // 3. Past Excel Projects Memory Retrieval
  const scoredProjects = store.pastProjects.map((pp) => {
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
  const contextLines: string[] = [];

  if (matchedRelations.length > 0 || matchedEntities.length > 0) {
    contextLines.push('=== КОРПОРАТИВНАЯ ОНТОЛОГИЯ ВЗАИМОСВЯЗЕЙ И ПРАВИЛ ===');
    matchedRelations.forEach((r) => {
      contextLines.push(
        `- [${r.sourceName}] --(${r.label})--> [${r.targetName}]${r.formulaHint ? ` | Шаблон DSL: ${r.formulaHint}` : ''}`
      );
    });
    matchedEntities
      .filter((e) => e.dslFormulaTemplate || e.typicalRange || e.kind === 'tax_rule')
      .slice(0, 6)
      .forEach((e) => {
        contextLines.push(
          `• ${e.name}${e.typicalRange ? ` (${e.typicalRange})` : ''}: ${e.description}${e.dslFormulaTemplate ? ` | DSL: ${e.dslFormulaTemplate}` : ''}`
        );
      });
  }

  if (topChunks.length > 0) {
    contextLines.push('\n=== РЕЛЕВАНТНЫЕ ФРАГМЕНТЫ МЕТОДИЧЕК, ПИСЕМ И ДОКУМЕНТОВ (RAG) ===');
    topChunks.forEach((m, idx) => {
      contextLines.push(
        `[RAG #${idx + 1} | ${m.chunk.docName} — ${m.chunk.sectionTitle}]: ${m.chunk.text}`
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
      source: m.chunk.docName,
      score: Math.round(Math.min(0.99, m.score) * 100),
    });
  });
  matchedRelations.slice(0, 2).forEach((r) => {
    citations.push({
      kind: 'ontology',
      title: `${r.sourceName} → ${r.targetName}`,
      detail: r.formulaHint ? `${r.label} (${r.formulaHint})` : r.label,
      source: r.sourceDocName ?? 'Онтология ФЭМ Лаб',
    });
  });
  matchedPastProjects.slice(0, 1).forEach((pp) => {
    citations.push({
      kind: 'past_project',
      title: pp.name,
      detail: `CAPEX ${pp.capexMln} млн ₽ · EBITDA ${pp.ebitdaMarginPct}% · IRR ${pp.irrPct ?? '—'}%`,
      source: pp.sourceFileName,
    });
  });

  return {
    searchResult: {
      query,
      ragMatches: topChunks.map((m) => ({
        chunkId: m.chunk.id,
        docName: m.chunk.docName,
        category: m.chunk.category,
        sectionTitle: m.chunk.sectionTitle,
        text: m.chunk.text,
        score: Math.round(Math.min(0.99, m.score) * 100),
        matchMode: m.matchMode,
      })),
      matchedEntities,
      matchedRelations,
      matchedPastProjects,
    },
    promptContext: contextLines.join('\n'),
    citations,
  };
}
