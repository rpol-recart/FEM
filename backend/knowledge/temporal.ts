import type { KnowledgeDocument } from '../../shared/contracts/knowledge';
import { PERIODS } from '../../shared/contracts/model';
import type { FinancialProject } from '../../shared/contracts/model';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RU_DATE_RE = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const YEAR_ONLY_RE = /^(20\d{2})$/;
const YEAR_QUARTER_RE = /^(20\d{2})[-\s]?[QqКк]([1-4])$/;

/**
 * Normalizes a strict calendar date to YYYY-MM-DD (accepts YYYY-MM-DD or DD.MM.YYYY).
 */
export function normalizeExactIsoDate(input?: string | null): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (ISO_DATE_RE.test(trimmed)) {
    const dt = new Date(`${trimmed}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === trimmed) {
      return trimmed;
    }
    return null;
  }

  const ruMatch = RU_DATE_RE.exec(trimmed);
  if (ruMatch) {
    const [, dd, mm, yyyy] = ruMatch;
    const candidate = `${yyyy}-${mm}-${dd}`;
    const dt = new Date(`${candidate}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === candidate) {
      return candidate;
    }
  }

  return null;
}

/**
 * Normalizes a calculation date / year input ("2025", "2025 Q2", "2025-07-01", "01.07.2025")
 * into a comparable YYYY-MM-DD date string.
 */
export function normalizeAsOfDate(input?: string | null): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const exact = normalizeExactIsoDate(trimmed);
  if (exact) return exact;

  const yearMatch = YEAR_ONLY_RE.exec(trimmed);
  if (yearMatch) {
    return `${yearMatch[1]}-07-01`;
  }

  const qMatch = YEAR_QUARTER_RE.exec(trimmed);
  if (qMatch) {
    const year = qMatch[1];
    const q = Number(qMatch[2]);
    const midMonth = String((q - 1) * 3 + 2).padStart(2, '0');
    return `${year}-${midMonth}-15`;
  }

  return null;
}

/**
 * Extracts an explicit calculation year mentioned in Russian or English query text
 * (e.g., "посчитай за 2025 год", "тарифы на 2025", "в 2027 г.", "ставки 2025").
 */
export function extractYearFromQuery(query: string): number | null {
  if (!query) return null;

  // Priority 1: explicit Russian/English temporal preposition or year suffix
  const explicitPreposition =
    /(?:за|на|в|от|по|для|к|с)\s+(20[2-3]\d)\b/i.exec(query) ??
    /\b(20[2-3]\d)\s*(?:год\S*|г\.?|q[1-4]|кв\.?)/i.exec(query) ??
    /(?:ставк\S*|тариф\S*|норм\S*|регламент\S*|wacc|ндс|налог\S*)\s+(20[2-3]\d)\b/i.exec(query);

  if (explicitPreposition) {
    const y = Number(explicitPreposition[1]);
    if (y >= 2020 && y <= 2035) return y;
  }

  // Priority 2: standalone year (2024..2035) not preceded by equipment/doc number markers
  const standaloneMatches = query.matchAll(/(?<![№\-#A-Za-zА-Яа-я0-9])(202[4-9]|203[0-5])(?![0-9])/g);
  for (const m of standaloneMatches) {
    const y = Number(m[1]);
    if (y >= 2024 && y <= 2035) return y;
  }

  return null;
}

/**
 * Resolves the effective calculation date (YYYY-MM-DD) for temporal RAG & Ontology filtering:
 *  1) Explicit asOfDate parameter if provided
 *  2) Year detected inside the user's natural-language query (e.g. "за 2025 год" -> "2025-07-01")
 *  3) Default calculation start year of the model (PERIODS[0], e.g. "2026 Q1" -> "2026-07-01")
 */
export function resolveEffectiveAsOfDate(
  query: string,
  explicitAsOfDate?: string | null,
  _project?: FinancialProject
): string {
  const fromExplicit = normalizeAsOfDate(explicitAsOfDate);
  if (fromExplicit) return fromExplicit;

  const queryYear = extractYearFromQuery(query);
  if (queryYear) {
    return `${queryYear}-07-01`;
  }

  const firstPeriod = PERIODS[0] ?? '2026 Q1';
  const periodYearMatch = /(20\d{2})/.exec(firstPeriod);
  const fallbackYear = periodYearMatch ? periodYearMatch[1] : String(new Date().getFullYear());
  return `${fallbackYear}-07-01`;
}

/**
 * Subtracts one calendar day from a YYYY-MM-DD ISO string (UTC-safe).
 */
export function subtractOneDayIso(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Checks whether an optional [effectiveFrom, effectiveTo] date interval covers asOfDate.
 */
export function isRangeEffectiveAt(
  effectiveFrom: string | undefined,
  effectiveTo: string | null | undefined,
  asOfDate: string
): boolean {
  if (effectiveFrom && asOfDate < effectiveFrom) return false;
  if (effectiveTo && asOfDate > effectiveTo) return false;
  return true;
}

/**
 * Determines whether a KnowledgeDocument is legally/methodologically effective at `asOfDate`:
 * - `archived` documents are excluded unless `includeArchived` is true.
 * - `superseded` documents REMAIN VALID inside their historical `[effectiveFrom, effectiveTo]` window
 *   (so calculating for 2025 pulls 2025 rates, while calculating for 2026 excludes them).
 * - If a `superseded` document has no explicit `effectiveTo`, its end cutoff is inferred from
 *   its superseding document's `effectiveFrom` (or excluded if neither has dates).
 */
export function isDocumentEffectiveAt(
  doc: KnowledgeDocument,
  asOfDate: string,
  docsById: Map<string, KnowledgeDocument>,
  includeArchived = false
): boolean {
  const status = doc.status ?? 'active';
  if (status === 'archived' && !includeArchived) {
    return false;
  }

  if (doc.effectiveFrom && asOfDate < doc.effectiveFrom) {
    return false;
  }

  if (doc.effectiveTo) {
    if (asOfDate > doc.effectiveTo) {
      return false;
    }
    return true;
  }

  if (status === 'superseded') {
    const newer = doc.supersededByDocId ? docsById.get(doc.supersededByDocId) : undefined;
    if (newer?.effectiveFrom) {
      return asOfDate < newer.effectiveFrom;
    }
    return false;
  }

  return true;
}

/**
 * Formats an ISO date YYYY-MM-DD to Russian DD.MM.YYYY.
 */
export function formatIsoToRu(iso?: string | null): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

/**
 * Human-readable Russian validity window label for prompts and citations.
 */
export function formatValidityPeriodRu(
  effectiveFrom?: string,
  effectiveTo?: string | null
): string {
  if (effectiveFrom && effectiveTo) {
    return `${formatIsoToRu(effectiveFrom)} — ${formatIsoToRu(effectiveTo)}`;
  }
  if (effectiveFrom) {
    return `с ${formatIsoToRu(effectiveFrom)}`;
  }
  if (effectiveTo) {
    return `по ${formatIsoToRu(effectiveTo)}`;
  }
  return 'бессрочно';
}

const CYR_TO_LAT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function transliterateToSlug(input: string): string {
  return input
    .toLowerCase()
    .split('')
    .map((ch) => CYR_TO_LAT[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
}

/**
 * Computes a deterministic document series/lineage key from a filename or title
 * by stripping file extensions, version tags (v4.2, ред. 2025), document numbers, and years (2020-2035).
 * Example: "Письмо_Главного_Энергетика_Тарифы_2027.txt" -> "pismo_glavnogo_energetika_tarify"
 */
export function normalizeDocumentFamily(nameOrFamily: string): string {
  const withoutExt = nameOrFamily.replace(/\.(pdf|xlsx|xls|docx|doc|txt|csv|md)$/i, '');
  const stripped = withoutExt
    .replace(/\b(?:v|ver|версия|ред\.?|редакция)\s*\d+(?:[._]\d+)*\b/gi, ' ')
    .replace(/№\s*[a-zа-яё0-9\-/]+/gi, ' ')
    .replace(/\b20[2-3]\d\b/g, ' ')
    .replace(/\b(?:год|года|гг|fact|факт|архив)\b/gi, ' ');
  return transliterateToSlug(stripped).slice(0, 64);
}

/**
 * Normalizes a canonical parameterKey (snake_case ASCII, stripped of trailing year suffixes).
 */
export function normalizeParameterKey(rawKey?: string | null): string | undefined {
  if (!rawKey || typeof rawKey !== 'string') return undefined;
  const slug = transliterateToSlug(rawKey)
    .replace(/_20[2-3]\d(?:_\d+)?$/g, '')
    .replace(/^ent_/, '')
    .slice(0, 48);
  return slug || undefined;
}

const RU_MONTHS: Record<string, string> = {
  январ: '01', феврал: '02', март: '03', апрел: '04', ма: '05', июн: '06',
  июл: '07', август: '08', сентябр: '09', октябр: '10', ноябр: '11', декабр: '12',
};

function parseRuVerbalDate(dayStr: string, monthWord: string, yearStr: string): string | null {
  const lower = monthWord.toLowerCase();
  const entry = Object.entries(RU_MONTHS).find(([stem]) => lower.startsWith(stem));
  if (!entry) return null;
  const dd = dayStr.padStart(2, '0');
  return normalizeExactIsoDate(`${yearStr}-${entry[1]}-${dd}`);
}

/**
 * Deterministic fallback extractor for effectiveFrom (and explicitly closed effectiveTo)
 * from Russian financial documents & filenames.
 * NOTE: By domain design, effectiveTo stays `null` (open-ended) unless the text explicitly
 * writes a closed interval like "с 01.01.2025 по 31.12.2025".
 */
export function extractDateHintsFromText(
  fileName: string,
  text: string
): { effectiveFrom?: string; effectiveTo?: string | null; explicitEndDate: boolean } {
  const head = `${fileName}\n${text.slice(0, 4000)}`;

  // 1. Explicit closed interval: "с DD.MM.YYYY по DD.MM.YYYY"
  const closedRange =
    /с\s+(\d{2}\.\d{2}\.\d{4})\s+(?:по|до)\s+(\d{2}\.\d{2}\.\d{4})/i.exec(head);
  if (closedRange) {
    const fromIso = normalizeExactIsoDate(closedRange[1]);
    const toIso = normalizeExactIsoDate(closedRange[2]);
    if (fromIso && toIso && toIso >= fromIso) {
      return { effectiveFrom: fromIso, effectiveTo: toIso, explicitEndDate: true };
    }
  }

  // 2. Explicit start date: "с 01.01.2027" / "действует с 01.01.2027" / "вступает в силу с 15.07.2026"
  const explicitFromNumeric =
    /(?:действ\S*\s+с|вступ\S*\s+в\s+силу\s+с|срок\s+действия[:\s]+с|с)\s+(\d{2}\.\d{2}\.\d{4})/i.exec(
      head
    );
  if (explicitFromNumeric) {
    const fromIso = normalizeExactIsoDate(explicitFromNumeric[1]);
    if (fromIso) return { effectiveFrom: fromIso, effectiveTo: null, explicitEndDate: false };
  }

  // 3. Verbal Russian start date: "с 1 января 2027"
  const explicitFromVerbal =
    /с\s+(\d{1,2})\s+([а-яё]+)\s+(20[2-3]\d)/i.exec(head);
  if (explicitFromVerbal) {
    const fromIso = parseRuVerbalDate(
      explicitFromVerbal[1],
      explicitFromVerbal[2],
      explicitFromVerbal[3]
    );
    if (fromIso) return { effectiveFrom: fromIso, effectiveTo: null, explicitEndDate: false };
  }

  // 4. Document date: "от 14.01.2026"
  const docDateMatch = /от\s+(\d{2}\.\d{2}\.\d{4})/i.exec(head);
  if (docDateMatch) {
    const fromIso = normalizeExactIsoDate(docDateMatch[1]);
    if (fromIso) return { effectiveFrom: fromIso, effectiveTo: null, explicitEndDate: false };
  }

  // 5. Target year in text or filename: "на 2027 год", "Тарифы_2027", "v4.1_2025"
  const targetYearMatch =
    /(?:на|за|с)\s+(20[2-3]\d)\s*(?:год|г\.?)/i.exec(head) ??
    /(?:_|[^0-9])(20[2-3]\d)(?:\.|_|\b)/.exec(fileName);
  if (targetYearMatch) {
    return {
      effectiveFrom: `${targetYearMatch[1]}-01-01`,
      effectiveTo: null,
      explicitEndDate: false,
    };
  }

  return { effectiveTo: null, explicitEndDate: false };
}
