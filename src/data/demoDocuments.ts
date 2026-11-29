import { FinancialProject } from '../types/model';

export interface DemoDocumentTemplate {
  id: string;
  fileName: string;
  title: string;
  industry: string;
  description: string;
  content: string;
}

export const DEMO_DOCUMENTS: DemoDocumentTemplate[] = [
  {
    id: 'demo_agro_teo',
    fileName: 'ТЭО_Агрокомплекс_Юг.txt',
    title: 'ТЭО: Тепличный агрокомплекс «Юг»',
    industry: 'Агропромышленный комплекс',
    description: 'Полное ТЭО с нуля: 4 блока теплиц, цены, урожайность, штат, CAPEX на 126 млн ₽ и OPEX.',
    content: `ТЕХНИКО-ЭКОНОМИЧЕСКОЕ ОБОСНОВАНИЕ ПРОЕКТА «АГРОКОМПЛЕКС ЮГ»
Дата: 22.11.2026 | Регион: Краснодарский край

РАЗДЕЛ 1. ПРОИЗВОДСТВЕННЫЕ ПАРАМЕТРЫ И ВЫРУЧКА
1. Количество тепличных блоков (lines_count): 4 шт.
2. Производственная мощность 1 блока (capacity_per_line): 65 тыс. кг томатов в квартал.
3. План выхода на проектную мощность по 8 кварталам (ramp_up): 0%, 30%, 65%, 85%, 90%, 95%, 95%, 95%.
4. Средняя оптовая отпускная цена (unit_price): 290 ₽/кг без НДС.
5. Прямые материальные затраты на семена, субстрат и удобрения (raw_cost_per_unit): 95 ₽/кг без НДС.

РАЗДЕЛ 2. ПЕРСОНАЛ, АРЕНДА И МАКРОПАРАМЕТРЫ
6. Штат агрокомплекса (headcount): 38 чел., средняя зарплата (avg_salary): 95 тыс. ₽/мес., взносы 30%.
7. Аренда земельного участка и коммуникаций: 3,5% от выручки (rent_percent), но не менее 2,2 млн ₽/кв. (rent_min_quarter).
8. Ставка дисконтирования WACC (discount_rate): 17% год., инфляция (inflation_rate): 7% год., НДС 20%, налог на прибыль 25%.

РАЗДЕЛ 3. СМЕТА CAPEX (ЦЕНЫ С НДС 20%)
9. Строительство металлоконструкций и остекление 4 теплиц: 72,0 млн ₽ с НДС (60,0 млн ₽ без НДС). График: Q1 2026 — 36,0 млн ₽, Q2 2026 — 24,0 млн ₽ (без НДС). Срок службы 10 лет.
10. Система досветки LED, капельного полива и климат-контроля: 36,0 млн ₽ с НДС (30,0 млн ₽ без НДС), поставка в Q2 2026. Срок службы 7 лет.
11. Газовая котельная и склад охлаждения: 18,0 млн ₽ с НДС (15,0 млн ₽ без НДС), Q1 2026 — 8,0 млн ₽, Q2 2026 — 7,0 млн ₽. Срок службы 10 лет.

РАЗДЕЛ 4. ОПЕРАЦИОННЫЕ РАСХОДЫ (OPEX, ДРАЙВЕРЫ)
12. Семена и удобрения: объем выпуска (volume) * raw_cost_per_unit / 1000 * inflationFactor (НДС 20%).
13. ФОТ персонала: headcount * avg_salary * 3 * (1 + payroll_tax_rate / 100) / 1000 * inflationFactor (НДС 0%).
14. Аренда площадки: max(revenue * (rent_percent / 100), rent_min_quarter) * inflationFactor (НДС 20%).
15. Обогрев и электроэнергия досветки: (2.4 + lines_count * 1.1) * inflationFactor (НДС 20%).
16. Охлаждаемая логистика в торговые сети: max(revenue * 0.04, 1.0) * inflationFactor (НДС 20%).`,
  },
  {
    id: 'demo_darkstore_kp',
    fileName: 'ТЭО_Сеть_Дарксторов_Экспресс.txt',
    title: 'ТЭО и КП: Сеть дарксторов «Экспресс»',
    industry: 'E-commerce и фулфилмент',
    description: 'Запуск 5 дарксторов: пропускная способность, тариф обработки заказа, ремонт, холодильники и курьерский OPEX.',
    content: `ИНВЕСТИЦИОННЫЙ ПАСПОРТ ПРОЕКТА «СЕТЬ ДАРКСТОРОВ ЭКСПРЕСС»
Дата: 25.11.2026 | Формат: 5 городских дарксторов по 450 м²

1. ПАРАМЕТРЫ ПРОЕКТА
- Количество дарксторов (lines_count): 5 шт.
- Пропускная способность 1 даркстора (capacity_per_line): 42 тыс. заказов в квартал.
- Кривая загрузки сети по 8 кварталам (ramp_up): 10%, 40%, 70%, 85%, 90%, 95%, 95%, 100%.
- Средняя комиссия и наценка на заказ (unit_price): 510 ₽/заказ без НДС.
- Прямая стоимость упаковки и сборки на заказ (raw_cost_per_unit): 85 ₽/заказ без НДС.
- Штат сборщиков и управляющих (headcount): 60 чел., средняя ЗП (avg_salary): 98 тыс. ₽/мес.
- Аренда помещений: 5,5% от выручки (rent_percent), но не менее 4,8 млн ₽ в квартал (rent_min_quarter).
- Ставка дисконтирования WACC (discount_rate): 19% год., индексация (inflation_rate): 7% год.

2. КАПИТАЛЬНЫЕ ВЛОЖЕНИЯ (CAPEX)
- Ремонт и адаптация 5 помещений: 30,0 млн ₽ с НДС (25,0 млн ₽ без НДС): Q1 2026 — 15,0 млн ₽, Q2 2026 — 10,0 млн ₽. Амортизация 5 лет.
- Холодильные камеры и стеллажи: 26,4 млн ₽ с НДС (22,0 млн ₽ без НДС): Q1 2026 — 12,0 млн ₽, Q2 2026 — 10,0 млн ₽. Амортизация 6 лет.
- Платформа WMS, мобильное приложение и терминалы: 8,0 млн ₽ без НДС (НДС 0%): Q1 2026 — 5,0 млн ₽, Q2 2026 — 3,0 млн ₽. Амортизация 3 года.

3. ОПЕРАЦИОННЫЕ ДРАЙВЕРЫ (OPEX)
- Упаковка и расходники: volume * raw_cost_per_unit / 1000 * inflationFactor (НДС 20%).
- ФОТ и страховые взносы: headcount * avg_salary * 3 * (1 + payroll_tax_rate / 100) / 1000 * inflationFactor (НДС 0%).
- Аренда 5 дарксторов: max(revenue * (rent_percent / 100), rent_min_quarter) * inflationFactor (НДС 20%).
- Курьерская доставка последней мили: volume * 0.125 * inflationFactor (НДС 20%).
- Маркетинг и привлечение клиентов: max(revenue * 0.05, 2.0) * inflationFactor (НДС 20%).`,
  },
  {
    id: 'demo_datacenter_smeta',
    fileName: 'Смета_Мини_ЦОД_Облако.txt',
    title: 'Смета и расчёт: Мини-ЦОД «Облако 4 МВт»',
    industry: 'ИТ-инфраструктура и ЦОД',
    description: '2 машзала по 140 стоек, высокий CAPEX на Tier III / ДГУ и маржинальный рекуррентный OPEX.',
    content: `СВОДНАЯ СМЕТА И КОММЕРЧЕСКИЕ ПАРАМЕТРЫ: МИНИ-ЦОД «ОБЛАКО»
Стандарт надежности: Tier III | Дата: 27.11.2026

1. КЛЮЧЕВЫЕ ПАРАМЕТРЫ
- Количество машинных залов (lines_count): 2 шт.
- Емкость одного зала (capacity_per_line): 140 стоек (тыс. усл. кВт-часов / экв. 140 ед.).
- Выход на коммерческую утилизацию (ramp_up): 0%, 20%, 50%, 75%, 85%, 92%, 95%, 95%.
- Квартальный тариф за 1 стойку (unit_price): 410 ₽ (тыс. ₽ в пересчете: 410 тыс. ₽/стойку — введите 410 в unit_price, 140 в capacity_per_line).
- Прямые затраты на электроэнергию охлаждения (raw_cost_per_unit): 115 ₽/ед. без НДС.
- Дежурная смена инженеров (headcount): 26 чел., средняя зарплата (avg_salary): 185 тыс. ₽/мес.
- Аренда техплощадки: 4% от выручки (rent_percent), мин. 3,8 млн ₽/кв. (rent_min_quarter).
- WACC (discount_rate): 18% год., индексация (inflation_rate): 6% год.

2. CAPEX ПО СМЕТЕ ГЕНПОДРЯДЧИКА
- Инженерные системы охлаждения и фальшпол Tier III: 96,0 млн ₽ с НДС (80,0 млн ₽ без НДС) — Q1: 45,0 млн ₽, Q2: 35,0 млн ₽. Срок службы 10 лет.
- Дизель-генераторные установки (ДГУ) и ИБП: 54,0 млн ₽ с НДС (45,0 млн ₽ без НДС) — Q1: 20,0 млн ₽, Q2: 25,0 млн ₽. Срок службы 8 лет.
- СКС, телеком-узлы и система мониторинга DCIM: 14,0 млн ₽ без НДС (НДС 0%) — Q2: 10,0 млн ₽, Q3: 4,0 млн ₽. Срок службы 5 лет.

3. OPEX ДРАЙВЕРЫ
- Электроэнергия серверных стоек: volume * raw_cost_per_unit / 1000 * inflationFactor (НДС 20%).
- ФОТ инженерной команды: headcount * avg_salary * 3 * (1 + payroll_tax_rate / 100) / 1000 * inflationFactor (НДС 0%).
- Аренда здания ЦОД: max(revenue * (rent_percent / 100), rent_min_quarter) * inflationFactor (НДС 20%).
- Регламентное обслуживание ДГУ, ИБП и чиллеров: (lines_count * 1.6 + 0.8) * inflationFactor (НДС 20%).
- Магистральные каналы связи и физическая охрана: 2.1 * inflationFactor (НДС 20%).`,
  },
  {
    id: 'demo_addon_kp',
    fileName: 'КП_Аспирация_и_Логистика.txt',
    title: 'Доп. КП: Аспирация, логистика и страхование',
    industry: 'Дополнительная смета к проекту',
    description: 'Готовое КП подрядчика для дозагрузки в существующий проект (+1 статья CAPEX и +2 формульных OPEX).',
    content: `КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ № 892-КП от 24.11.2026
Поставщик: ООО «ПромЛогистикСервис»

1. Система промышленной аспирации и очистки воздуха (СМР + оборудование):
   Стоимость: 14,4 млн ₽ с НДС 20% (12,0 млн ₽ без НДС).
   График поставки: Q2 2026 — 6,0 млн ₽, Q3 2026 — 6,0 млн ₽ (без НДС). Срок службы 8 лет.

2. Договор на внешнюю транспортную логистику готовой продукции (OPEX):
   Тариф: 3,2% от квартальной выручки без НДС, но не менее 1,2 млн ₽ в квартал с ежегодной индексацией. НДС 20%.

3. Страхование промышленного оборудования и ТМЦ (OPEX):
   Фиксированный взнос 0,65 млн ₽ в квартал с индексацией по инфляции (без НДС).`,
  },
];

export function downloadDemoDocumentFile(doc: DemoDocumentTemplate): void {
  const blob = new Blob([doc.content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = doc.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Creates a clean blank project ready to be populated from uploaded documents (ТЭО / сметы / КП)
 * or manual driver entry.
 */
export function createBlankProject(name: string, industry: string): FinancialProject {
  const id = `proj_${Date.now()}`;
  return {
    id,
    name: name.trim() || 'Новый инвестиционный проект',
    industry: industry.trim() || 'Проектное финансирование',
    currency: 'млн ₽',
    documents: [],
    parameters: [
      { id: 'lines_count', name: 'Количество линий / юнитов', group: 'production', unit: 'шт.', value: 1, origin: 'input' },
      { id: 'capacity_per_line', name: 'Мощность 1 юнита', group: 'production', unit: 'тыс. ед./кв.', value: 0, origin: 'input' },
      { id: 'ramp_up', name: 'Загрузка мощностей (Ramp-up)', group: 'production', unit: '%', value: [0, 0, 0, 0, 0, 0, 0, 0], isQuarterly: true, origin: 'input' },
      { id: 'unit_price', name: 'Отпускная цена (без НДС)', group: 'production', unit: '₽/ед.', value: 0, origin: 'input' },
      { id: 'raw_cost_per_unit', name: 'Прямые затраты на ед.', group: 'production', unit: '₽/ед.', value: 0, origin: 'input' },
      { id: 'headcount', name: 'Штат проекта', group: 'staff', unit: 'чел.', value: 0, origin: 'input' },
      { id: 'avg_salary', name: 'Средняя зарплата (gross)', group: 'staff', unit: 'тыс. ₽/мес.', value: 0, origin: 'input' },
      { id: 'payroll_tax_rate', name: 'Страховые взносы', group: 'staff', unit: '%', value: 30, origin: 'input' },
      { id: 'rent_percent', name: 'Аренда (% от выручки)', group: 'staff', unit: '%', value: 0, origin: 'input' },
      { id: 'rent_min_quarter', name: 'Минимальная аренда', group: 'staff', unit: 'млн ₽/кв.', value: 0, origin: 'input' },
      { id: 'discount_rate', name: 'Ставка дисконтирования (WACC)', group: 'macro', unit: '% год.', value: 18, origin: 'input' },
      { id: 'vat_rate', name: 'Ставка НДС', group: 'macro', unit: '%', value: 20, origin: 'input' },
      { id: 'profit_tax_rate', name: 'Налог на прибыль', group: 'macro', unit: '%', value: 25, origin: 'input' },
      { id: 'inflation_rate', name: 'Индексация цен и OPEX', group: 'macro', unit: '% год.', value: 7, origin: 'input' },
    ],
    capex: [],
    opex: [],
    scenarios: [
      {
        id: 'base',
        name: 'Базовый',
        description: 'Базовые параметры из загруженных документов',
        isBase: true,
        parameterOverrides: {},
        capexMultiplier: 1,
        capexDelayQuarters: 0,
        revenueMultiplier: 1,
      },
      {
        id: 'pessimistic',
        name: 'Пессимистичный',
        description: 'Задержка ввода на 1 кв., рост CAPEX +15%, выручка −10%',
        parameterOverrides: { discount_rate: 21 },
        capexMultiplier: 1.15,
        capexDelayQuarters: 1,
        revenueMultiplier: 0.9,
      },
      {
        id: 'optimistic',
        name: 'Оптимистичный',
        description: 'Выручка +8% и оптимизация CAPEX −5%',
        parameterOverrides: { discount_rate: 16 },
        capexMultiplier: 0.95,
        capexDelayQuarters: 0,
        revenueMultiplier: 1.08,
      },
    ],
  };
}
