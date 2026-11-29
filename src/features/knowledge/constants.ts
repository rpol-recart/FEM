import type {
  KnowledgeDocCategory,
  OntologyEntityKind,
  OntologyRelationType,
} from '../../../shared/contracts/knowledge';

export type KbSubTab = 'ontology' | 'projects' | 'documents' | 'search';

export const CATEGORY_LABELS: Record<KnowledgeDocCategory, string> = {
  methodology: 'Методичка / Регламент',
  letter: 'Служебное письмо',
  past_excel_project: 'Прошлый Excel-проект',
  benchmark: 'Справочник нормативов',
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
  'Запрет двойной индексации OPEX и ставка налога на прибыль',
  'Какие статьи OPEX и CAPEX обязательны при вводе электропечи ДСП-120?',
  'Удельный расход электроэнергии, вскрыша и НДПИ для ГОК',
  'Нормативы ТОиР, амортизации и страхования промышленного оборудования',
];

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
