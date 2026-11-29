import type {
  KnowledgeDocCategory,
  KnowledgeDocStatus,
  OntologyEntityKind,
  OntologyRelationType,
} from '../../../shared/contracts/knowledge';

export type KbSubTab = 'ontology' | 'projects' | 'documents' | 'search';

export interface KnowledgeFocusTarget {
  kind: 'rag' | 'ontology' | 'past_project';
  docId?: string;
  chunkId?: string;
  entityId?: string;
  pastProjectId?: string;
  source?: string;
  title?: string;
  seq: number;
}

export const CATEGORY_LABELS: Record<KnowledgeDocCategory, string> = {
  methodology: 'Методичка / Регламент',
  letter: 'Служебное письмо',
  past_excel_project: 'Прошлый Excel-проект',
  benchmark: 'Справочник нормативов',
};

export const DOC_STATUS_LABELS: Record<KnowledgeDocStatus, string> = {
  active: 'Актуален',
  superseded: 'Заменён',
  archived: 'Архив',
};

export const ENTITY_KIND_LABELS: Record<OntologyEntityKind, string> = {
  equipment: 'Оборудование',
  process: 'Передел / Процесс',
  driver: 'Драйвер',
  cost_item: 'Статья CAPEX/OPEX',
  tax_rule: 'Правило / Налог',
  benchmark: 'Норматив',
  project_case: 'Кейс',
};

export const RELATION_TYPE_LABELS: Record<OntologyRelationType, string> = {
  drives: 'определяет драйвер',
  requires_opex: 'требует OPEX',
  requires_capex: 'требует CAPEX',
  governed_by: 'регулируется правилом',
  benchmark_for: 'бенчмарк для',
  derived_from: 'выводится из',
};

export const PRESET_QUERIES = [
  'Ставка WACC, налог на прибыль и тариф электроэнергии за 2025 год',
  'Ставка WACC, налог на прибыль и тариф электроэнергии на 2026 год',
  'Какие статьи OPEX и CAPEX обязательны при вводе электропечи ДСП-120?',
  'Удельный расход электроэнергии, вскрыша и НДПИ для ГОК',
  'Нормативы ТОиР, амортизации и страхования промышленного оборудования',
];

export function formatIsoDateRu(iso?: string | null): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export function formatValidityPeriodRu(
  effectiveFrom?: string,
  effectiveTo?: string | null
): string {
  if (effectiveFrom && effectiveTo) {
    return `${formatIsoDateRu(effectiveFrom)} — ${formatIsoDateRu(effectiveTo)}`;
  }
  if (effectiveFrom) {
    return `с ${formatIsoDateRu(effectiveFrom)}`;
  }
  if (effectiveTo) {
    return `по ${formatIsoDateRu(effectiveTo)}`;
  }
  return 'бессрочно';
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}
