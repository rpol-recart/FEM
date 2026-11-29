import type {
  KnowledgeChunk,
  KnowledgeDocument,
  OntologyEntity,
  OntologyRelation,
  PastProjectRecord,
} from '../../shared/contracts/knowledge';

export interface KnowledgeStoreData {
  version: number;
  documents: KnowledgeDocument[];
  chunks: KnowledgeChunk[];
  entities: OntologyEntity[];
  relations: OntologyRelation[];
  pastProjects: PastProjectRecord[];
}

export interface DemoKnowledgeUploadTemplate {
  id: string;
  title: string;
  fileName: string;
  category: 'methodology' | 'letter' | 'past_excel_project' | 'benchmark';
  industry: string;
  description: string;
  textContent: string;
}

export const DEMO_KNOWLEDGE_TEMPLATES: DemoKnowledgeUploadTemplate[] = [
  {
    id: 'demo_kb_cfo_letter',
    title: 'Письмо финдиректора №142-ФЭМ о ставке WACC и налоге на прибыль 25%',
    fileName: 'Письмо_ФД_142_Ставки_2026.txt',
    category: 'letter',
    industry: 'Общекорпоративная методология',
    description: 'Служебная записка об актуализации налога на прибыль (25%), WACC 18.5% и запрете двойной индексации OPEX.',
    textContent: `СЛУЖЕБНАЯ ЗАПИСКА № 142-ФЭМ от 14.01.2026
Кому: Руководителям инвестиционных проектов, Департаменту ФЭМ
От: Заместителя генерального директора по экономике и финансам
Тема: Обязательные макроэкономические параметры ФЭМ на 2026–2028 гг.

1. В связи с изменениями НК РФ с 2025 года во всех финансово-экономических моделях инвестиционных проектов ставка налога на прибыль устанавливается строго на уровне 25% (ранее 20%).
2. Базовая ставка дисконтирования (WACC, номинальная в рублях) для проектов модернизации и ввода нового оборудования в металлургии и горнодобыче утверждена на уровне 18,5% годовых. Для гринфилд-строительства новых цехов применяется премия за риск +2,0 п.п. (итого WACC 20,5%).
3. Строгий запрет двойной индексации: если параметр цены (электроэнергия, сырье, ФОТ) задан в номинальных ценах или статья уже умножается на индекс инфляции, повторное применение индексации в формуле OPEX запрещено. Аудитор обязан помечать двойную индексацию как критическую ошибку.
4. Резерв на непредвиденные расходы (Contingency) по СМР и монтажу тяжелого оборудования — не менее 10% от стоимости СМР без НДС.
5. Срок возмещения входного НДС по CAPEX принимается равным 1 кварталу (если не указан ускоренный порядок).`,
  },
  {
    id: 'demo_kb_mnlz_excel',
    title: 'Прошлый проект Excel: Реконструкция МНЛЗ-2 (Металлургия, 2024)',
    fileName: 'ФЭМ_МНЛЗ2_Реконструкция_2024_Факт.xlsx',
    category: 'past_excel_project',
    industry: 'Металлургия',
    description: 'Итоговая Excel-модель реконструкции машины непрерывного литья заготовок с фактическими KPI и формулами.',
    textContent: `EXCEL WORKBOOK: ФЭМ_МНЛЗ2_Реконструкция_2024_Факт.xlsx
Листы: [Параметры, CAPEX, OPEX, CashFlow, План-Факт]

=== Лист: Параметры ===
Мощность МНЛЗ-2 после реконструкции: 420 тыс. т/год (105 тыс. т/квартал)
Выход годного непрерывнолитой заготовки: 96,4% (рост с 93,8%)
Удельный расход огнеупоров и кристаллизаторов: 1,45 тыс. ₽/т
Удельный расход электроэнергии на передел МНЛЗ: 28 кВт·ч/т (тариф 5,9 ₽/кВт·ч)
Численность персонала участка: 64 чел., средняя зарплата 135 тыс. ₽/мес (+30% страховые взносы)
Ставка дисконтирования WACC: 17,5%

=== Лист: CAPEX (млн ₽ без НДС) ===
Оборудование кристаллизатора и зоны вторичного охлаждения: 1 180 млн ₽ (амортизация 12 лет)
СМР, фундамент и модернизация мостового крана: 460 млн ₽ (амортизация 20 лет)
АСУ ТП и система термоконтроля: 145 млн ₽ (амортизация 5 лет)
ИТОГО CAPEX: 1 785 млн ₽ без НДС (факт +11,4% к смете ТЭО из-за задержки поставки гидроцилиндров на 1 квартал)

=== Лист: OPEX (Формулы Excel) ===
B12 Огнеупоры и сменное оборудование: =Параметры!B5 * 1.45 * Инфляция!C2
B13 Электроэнергия МНЛЗ: =(Параметры!B5 * 28 * 5.9 / 1000) * Инфляция!C2
B14 Текущий ремонт и ТОиР (4.5% от CAPEX оборудования в год): =1180 * 0.045 / 4 * Инфляция!C2
B15 ФОТ с отчислениями: =64 * 135 * 3 * 1.30 / 1000 * Инфляция!C2

=== Лист: CashFlow (Фактические итоги) ===
Годовая дополнительная выручка / эффект передела: 2 140 млн ₽/год
Годовой OPEX: 1 190 млн ₽/год
Рентабельность EBITDA: 44,4%
IRR проекта: 27,8%
NPV (при WACC 17,5%): +492 млн ₽
Срок окупаемости (DPP): 3,4 года
Уроки проекта: задержка поставки импортной гидравлики сдвинула пуск на 1 квартал; в расчете OPEX изначально не заложили замену роликов ЗВО (+38 млн ₽/год).`,
  },
  {
    id: 'demo_kb_mining_norms',
    title: 'Справочник удельных норм ОГР и обогащения (ГОК, 2025)',
    fileName: 'Нормативы_ОГР_и_ГОК_2025.txt',
    category: 'benchmark',
    industry: 'Горнодобывающая отрасль',
    description: 'Отраслевые нормативы расхода дизтоплива, ВВ, мелющих шаров, НДПИ и ТОиР карьерной техники.',
    textContent: `ОТРАСЛЕВОЙ СПРАВОЧНИК НОРМАТИВОВ ГОРНОДОБЫЧИ И ОБОГАЩЕНИЯ (РЕД. 2025)

1. Открытые горные работы (ОГР):
- Коэффициент вскрыши: типовой диапазон 1,8–3,6 м³/т руды.
- Буровзрывные работы (БВР): удельные затраты 165–240 ₽/м³ горной массы.
- Дизельное топливо для карьерных самосвалов (130–220 т): 0,85–1,15 л на 1 т·км горной массы; в среднем 115–155 ₽/т руды при плече откатки 3,5 км.
- Шины крупногабаритные (КГШ) и ТОиР самосвалов: 6,5–8,5% от балансовой стоимости парка в год.

2. Обогатительная фабрика (дробление, измельчение, магнитная сепарация):
- Извлечение железа в концентрат (Fe 65–66%): 74–82%.
- Расход электроэнергии на измельчение и сепарацию: 38–52 кВт·ч на 1 т перерабатываемой руды.
- Мелющие шары и футеровка мельниц: 1,1–1,6 кг стали на 1 т руды (~140–210 ₽/т руды).
- Хвостовое хозяйство и экологические платежи: не менее 1,5% от прямых затрат обогащения.

3. Налогообложение (НДПИ):
- Базовая ставка НДПИ для железной руды с учетом рентного коэффициента Крента (3,5) и региональных льгот: 4,8%–6,5% от расчетной стоимости добытого полезного ископаемого (зависит от наличия статуса РИП/СЗПК).`,
  },
];

export function createInitialKnowledgeStore(): KnowledgeStoreData {
  const documents: KnowledgeDocument[] = [
    {
      id: 'kb_doc_method_fem',
      name: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
      category: 'methodology',
      fileType: 'pdf',
      industry: 'Общекорпоративная методология',
      uploadedAt: '12.01.2026',
      summary:
        'Корпоративный стандарт построения ФЭМ (Слой 1 Параметры → Слой 2 CAPEX/OPEX → Слой 3 CashFlow): ставки налогов, правила НДС, амортизации, ТОиР и запрет двойной индексации.',
      chunkCount: 4,
      extractedEntitiesCount: 5,
      extractedRelationsCount: 6,
    },
    {
      id: 'kb_doc_letter_energy',
      name: 'Письмо_Главного_Энергетика_Тарифы_2026.txt',
      category: 'letter',
      fileType: 'txt',
      industry: 'Металлургия и энергетика',
      uploadedAt: '03.02.2026',
      summary:
        'Актуальные тарифы на электроэнергию по высокой стороне (ВН, 5.45 ₽/кВт·ч без НДС) и прогноз ежегодной индексации 8.5% для электрометаллургических и обогатительных площадок.',
      chunkCount: 2,
      extractedEntitiesCount: 3,
      extractedRelationsCount: 3,
    },
    {
      id: 'kb_doc_xl_dsp100',
      name: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
      category: 'past_excel_project',
      fileType: 'xlsx',
      industry: 'Металлургия',
      uploadedAt: 'Архив 2023',
      summary:
        'Реализованный проект строительства электросталеплавильной печи ДСП-100: фактический CAPEX 3 620 млн ₽, расход электроэнергии 415 кВт·ч/т, электроды 2.4 кг/т, IRR 24.6%.',
      chunkCount: 2,
      extractedEntitiesCount: 4,
      extractedRelationsCount: 5,
      sheets: ['Параметры', 'CAPEX', 'OPEX', 'CashFlow', 'План-Факт'],
    },
    {
      id: 'kb_doc_xl_gok2024',
      name: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
      category: 'past_excel_project',
      fileType: 'xlsx',
      industry: 'Горнодобывающая отрасль',
      uploadedAt: 'Архив 2024',
      summary:
        'Реализованный проект секции сухой и мокрой магнитной сепарации на 3,2 млн т руды/год: CAPEX 4 850 млн ₽, извлечение Fe 77,5%, EBITDA 38,2%, IRR 22,1%.',
      chunkCount: 2,
      extractedEntitiesCount: 3,
      extractedRelationsCount: 3,
      sheets: ['Исходные', 'Горные_работы', 'CAPEX', 'OPEX', 'БДДС'],
    },
    {
      id: 'kb_doc_xl_jbi2024',
      name: 'ФЭМ_Завод_ЖБИ_Линия_Безопалубочная_2024.xlsx',
      category: 'past_excel_project',
      fileType: 'xlsx',
      industry: 'Строительство и стройматериалы',
      uploadedAt: 'Архив 2024',
      summary:
        'Ввод двух линий безопалубочного формования ЖБИ мощностью 48 тыс. м³/год: CAPEX 540 млн ₽, расход цемента 380 кг/м³, EBITDA 26,4%, окупаемость 3,1 года.',
      chunkCount: 2,
      extractedEntitiesCount: 2,
      extractedRelationsCount: 2,
      sheets: ['Параметры', 'Смета_CAPEX', 'Калькуляция_OPEX', 'CashFlow'],
    },
  ];

  const chunks: KnowledgeChunk[] = [
    {
      id: 'ch_method_1',
      docId: 'kb_doc_method_fem',
      docName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
      category: 'methodology',
      sectionTitle: 'Раздел 2.1 — Налоги, НДС и дисконтирование',
      text: 'Все расчеты CAPEX, OPEX и выручки в Слоях 1–2 ведутся строго БЕЗ НДС (в млн ₽). Входящий и исходящий НДС (20% для внутреннего рынка, 0% для экспорта) агрегируются в Слое 3 CashFlow. Ставка налога на прибыль с 2025 г. — 25% (перенос убытков прошлых лет не более 50% налоговой базы). Страховые взносы на ФОТ — 30%.',
    },
    {
      id: 'ch_method_2',
      docId: 'kb_doc_method_fem',
      docName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
      category: 'methodology',
      sectionTitle: 'Раздел 3.4 — Индексация и запрет двойного счета',
      text: 'Индексация операционных расходов выполняется через единый накопленный индекс инфляции по кварталам. Запрещено повторное умножение на индекс инфляции или дополнительное индексирование статей, которые уже рассчитываются как процент от проиндексированной выручки.',
    },
    {
      id: 'ch_method_3',
      docId: 'kb_doc_method_fem',
      docName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
      category: 'methodology',
      sectionTitle: 'Раздел 4.2 — Обязательные статьи OPEX при вводе оборудования',
      text: 'При добавлении в CAPEX производственного, металлургического, горного или кранового оборудования в реестре OPEX обязательно должны присутствовать: 1) ТОиР и запчасти (3–6% от CAPEX оборудования в год, т.е. 0.75–1.5% в квартал); 2) Страхование имущества (0.25–0.4% от CAPEX/год); 3) Электроэнергия/энергоресурсы; 4) Логистика и отгрузка готовой продукции.',
    },
    {
      id: 'ch_method_4',
      docId: 'kb_doc_method_fem',
      docName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
      category: 'methodology',
      sectionTitle: 'Раздел 5.1 — Амортизационные группы ОС',
      text: 'Сроки полезного использования (амортизации) в ФЭМ: электропечи, прокатные станы и краны тяжелого режима — 12–15 лет; карьерные самосвалы и спецтехника — 5–7 лет; производственные здания, фундаменты и СМР — 20–25 лет; АСУ ТП, КИПиА и ПО — 3–5 лет.',
    },
    {
      id: 'ch_letter_1',
      docId: 'kb_doc_letter_energy',
      docName: 'Письмо_Главного_Энергетика_Тарифы_2026.txt',
      category: 'letter',
      sectionTitle: 'Тариф на электроэнергию ВН (2026)',
      text: 'По договору с гарантирующим поставщиком средневзвешенная цена электроэнергии по уровню напряжения ВН на 2026 год составляет 5,45 ₽/кВт·ч без НДС (для СН2 — 6,15 ₽/кВт·ч без НДС). В ФЭМ закладывать базовый тариф 5,45–6,15 ₽/кВт·ч с ежегодной индексацией 8,5%.',
    },
    {
      id: 'ch_letter_2',
      docId: 'kb_doc_letter_energy',
      docName: 'Письмо_Главного_Энергетика_Тарифы_2026.txt',
      category: 'letter',
      sectionTitle: 'Плата за технологическое присоединение и резерв мощности',
      text: 'При вводе электропотребляющего оборудования свыше 5 МВт (ДСП, мельницы, компрессорные, ЦОД) необходимо закладывать в CAPEX техприсоединение (ориентир 18–26 млн ₽ за 1 МВт) и учитывать коэффициент спроса 0,85–0,92.',
    },
    {
      id: 'ch_xl_dsp_1',
      docId: 'kb_doc_xl_dsp100',
      docName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
      category: 'past_excel_project',
      sectionTitle: 'Лист Параметры и OPEX — ДСП-100',
      text: 'Фактические удельные показатели ЭСПЦ ДСП-100: расход металлолома 1,105 т/т жидкой стали (выход годного 90,5%), расход электроэнергии 415 кВт·ч/т, графитированные электроды 2,4 кг/т (цена 440 тыс. ₽/т), ферросплавы и известь 4,1 тыс. ₽/т, огнеупоры и ремонт футеровки 1,85 тыс. ₽/т.',
    },
    {
      id: 'ch_xl_dsp_2',
      docId: 'kb_doc_xl_dsp100',
      docName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
      category: 'past_excel_project',
      sectionTitle: 'Лист План-Факт — Уроки проекта ДСП-100',
      text: 'По итогам реализации проекта ДСП-100 фактический CAPEX составил 3 620 млн ₽ (+12% к ТЭО) из-за усиления подкрановых путей и газоочистки. IRR составил 24,6%, рентабельность EBITDA — 22,8%. Рекомендация для новых ФЭМ ЭСПЦ: обязательно выделять отдельную строку CAPEX на газоочистку и водооборотный цикл.',
    },
    {
      id: 'ch_xl_gok_1',
      docId: 'kb_doc_xl_gok2024',
      docName: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
      category: 'past_excel_project',
      sectionTitle: 'Лист Горные_работы и OPEX — ГОК',
      text: 'Факт ГОК (3,2 млн т руды/год): содержание Fe в руде 34,2%, выход концентрата 41,8% (Fe 65,5%), коэффициент вскрыши 2,4 м³/т, расход электроэнергии фабрики 44 кВт·ч/т руды, мелющие шары 1,35 кг/т руды, НДПИ 5,2% от расчетной стоимости.',
    },
    {
      id: 'ch_xl_gok_2',
      docId: 'kb_doc_xl_gok2024',
      docName: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
      category: 'past_excel_project',
      sectionTitle: 'Лист БДДС — Итоги ГОК',
      text: 'Итоги ГОК: CAPEX 4 850 млн ₽, выручка 7 420 млн ₽/год, OPEX 4 585 млн ₽/год, EBITDA 38,2%, IRR 22,1%, окупаемость 4,2 года. Урок: зимнее удорожание ГСМ и ремонтов самосвалов увеличивает OPEX Q1 и Q4 на 8–10%.',
    },
    {
      id: 'ch_xl_jbi_1',
      docId: 'kb_doc_xl_jbi2024',
      docName: 'ФЭМ_Завод_ЖБИ_Линия_Безопалубочная_2024.xlsx',
      category: 'past_excel_project',
      sectionTitle: 'Лист Калькуляция_OPEX — Цех ЖБИ',
      text: 'Факт завода ЖБИ (48 тыс. м³/год): расход цемента М500 380 кг/м³, инертные (щебень/песок) 1,85 т/м³, арматура преднапряженная 42 кг/м³, пропарка и электроэнергия 680 ₽/м³. Себестоимость 1 м³ ЖБИ — 11,4 тыс. ₽ без НДС при цене реализации 15,8 тыс. ₽/м³.',
    },
    {
      id: 'ch_xl_jbi_2',
      docId: 'kb_doc_xl_jbi2024',
      docName: 'ФЭМ_Завод_ЖБИ_Линия_Безопалубочная_2024.xlsx',
      category: 'past_excel_project',
      sectionTitle: 'Лист CashFlow — Итоги Цеха ЖБИ',
      text: 'Итоги проекта ЖБИ: CAPEX 540 млн ₽, выручка 758 млн ₽/год, EBITDA 26,4%, IRR 29,5%, срок окупаемости 3,1 года. Критический риск — сезонность строительного спроса (просадка отгрузки в Q1 на 25–30%).',
    },
  ];

  const entities: OntologyEntity[] = [
    {
      id: 'ent_dsp',
      name: 'Электродуговая печь (ДСП-100 / ДСП-120)',
      kind: 'equipment',
      industry: 'Металлургия',
      typicalRange: 'CAPEX 1 800–4 200 млн ₽',
      description: 'Основной плавильный агрегат ЭСПЦ; определяет выпуск жидкой стали, расход лома, электродов и электроэнергии.',
      sourceDocId: 'kb_doc_xl_dsp100',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
    {
      id: 'ent_gas_cleaning',
      name: 'Газоочистка и водооборотный цикл',
      kind: 'cost_item',
      industry: 'Металлургия',
      typicalRange: '12–18% от CAPEX печи',
      description: 'Обязательная экологическая инфраструктура для ЭСПЦ и литейных цехов.',
      sourceDocId: 'kb_doc_xl_dsp100',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
    {
      id: 'ent_scrap',
      name: 'Металлошихта и лом',
      kind: 'driver',
      industry: 'Металлургия',
      unit: 'т/т стали',
      typicalRange: '1,08–1,13 т/т',
      dslFormulaTemplate: 'volume * scrap_ratio * scrap_price_kt * inflationFactor',
      description: 'Ключевой прямой драйвер себестоимости выплавки стали (~55–65% OPEX).',
      sourceDocId: 'kb_doc_xl_dsp100',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
    {
      id: 'ent_elec_power',
      name: 'Электроэнергия на технологию (ВН)',
      kind: 'cost_item',
      industry: 'Металлургия и энергетика',
      unit: 'млн ₽/кв.',
      typicalRange: '5,45–6,15 ₽/кВт·ч без НДС',
      dslFormulaTemplate: '(volume * elec_kwh_per_t * elec_tariff / 1000) * inflationFactor',
      description: 'Зависит от физического выпуска, удельного расхода кВт·ч/т и тарифа ВН/СН2.',
      sourceDocId: 'kb_doc_letter_energy',
      sourceDocName: 'Письмо_Главного_Энергетика_Тарифы_2026.txt',
    },
    {
      id: 'ent_electrodes',
      name: 'Графитированные электроды и огнеупоры',
      kind: 'cost_item',
      industry: 'Металлургия',
      unit: 'кг/т стали',
      typicalRange: '2,2–2,8 кг/т',
      dslFormulaTemplate: 'volume * electrode_cost_kt * inflationFactor',
      description: 'Обязательная статья переменных затрат для электродуговых печей.',
      sourceDocId: 'kb_doc_xl_dsp100',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
    {
      id: 'ent_toir',
      name: 'ТОиР и запчасти оборудования',
      kind: 'cost_item',
      industry: 'Общекорпоративная методология',
      unit: '% от CAPEX/год',
      typicalRange: '3,0–6,0% от CAPEX/год',
      dslFormulaTemplate: '(equipment_capex * 0.045 / 4) * inflationFactor',
      description: 'Обязательная статья OPEX для любого тяжелого оборудования, кранов, печей и карьерной техники.',
      sourceDocId: 'kb_doc_method_fem',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'ent_insurance',
      name: 'Страхование имущества и ОС',
      kind: 'cost_item',
      industry: 'Общекорпоративная методология',
      unit: '% от CAPEX/год',
      typicalRange: '0,25–0,40% от CAPEX/год',
      dslFormulaTemplate: '(total_capex * 0.003 / 4) * inflationFactor',
      description: 'Обязательное страхование основных средств по регламенту Инвесткомитета.',
      sourceDocId: 'kb_doc_method_fem',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'ent_no_double_inf',
      name: 'Запрет двойной индексации',
      kind: 'tax_rule',
      industry: 'Общекорпоративная методология',
      description: 'Запрещается повторно умножать формулу OPEX на индекс инфляции или индексировать статьи, зависящие от уже проиндексированной выручки.',
      sourceDocId: 'kb_doc_method_fem',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'ent_tax_profit',
      name: 'Налог на прибыль и НДС (НК РФ)',
      kind: 'tax_rule',
      industry: 'Общекорпоративная методология',
      typicalRange: 'Прибыль 25% · НДС 20% / 0%',
      description: 'Слой 1–2 без НДС; НДС и перенос убытков (лимит 50% базы) рассчитываются в Слое 3 CashFlow.',
      sourceDocId: 'kb_doc_method_fem',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'ent_gok_fab',
      name: 'Обогатительная фабрика (ГОК)',
      kind: 'process',
      industry: 'Горнодобывающая отрасль',
      typicalRange: 'Извлечение Fe 74–82%',
      description: 'Дробление, измельчение и магнитная сепарация руды в концентрат.',
      sourceDocId: 'kb_doc_xl_gok2024',
      sourceDocName: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
    },
    {
      id: 'ent_stripping',
      name: 'Вскрыша и карьерный транспорт (ОГР)',
      kind: 'driver',
      industry: 'Горнодобывающая отрасль',
      unit: 'м³/т руды',
      typicalRange: '1,8–3,6 м³/т',
      dslFormulaTemplate: '(ore_mined_kt * stripping_ratio * stripping_cost / 1000) * inflationFactor',
      description: 'Вскрышные работы, БВР и откатка горной массы самосвалами.',
      sourceDocId: 'kb_doc_xl_gok2024',
      sourceDocName: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
    },
    {
      id: 'ent_ndpi',
      name: 'НДПИ на добычу руды',
      kind: 'cost_item',
      industry: 'Горнодобывающая отрасль',
      unit: '% от выручки / базы',
      typicalRange: '4,8–6,5%',
      dslFormulaTemplate: 'revenue * (ndpi_pct / 100)',
      description: 'Налог на добычу полезных ископаемых (зависит от выручки, без двойной индексации).',
      sourceDocId: 'kb_doc_xl_gok2024',
      sourceDocName: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
    },
    {
      id: 'ent_jbi_line',
      name: 'Линия формования ЖБИ',
      kind: 'equipment',
      industry: 'Строительство и стройматериалы',
      typicalRange: '20–30 тыс. м³/год на линию',
      description: 'Технологическая линия производства железобетонных плит и конструкций.',
      sourceDocId: 'kb_doc_xl_jbi2024',
      sourceDocName: 'ФЭМ_Завод_ЖБИ_Линия_Безопалубочная_2024.xlsx',
    },
    {
      id: 'ent_cement_arm',
      name: 'Цемент, инертные и арматура',
      kind: 'cost_item',
      industry: 'Строительство и стройматериалы',
      unit: 'тыс. ₽/м³',
      typicalRange: '6,8–8,9 тыс. ₽/м³',
      dslFormulaTemplate: 'volume * concrete_mat_cost * inflationFactor',
      description: 'Прямые материальные затраты на производство ЖБИ.',
      sourceDocId: 'kb_doc_xl_jbi2024',
      sourceDocName: 'ФЭМ_Завод_ЖБИ_Линия_Безопалубочная_2024.xlsx',
    },
    {
      id: 'ent_fot',
      name: 'ФОТ производственного персонала + 30%',
      kind: 'cost_item',
      industry: 'Общекорпоративная методология',
      unit: 'млн ₽/кв.',
      dslFormulaTemplate: '(headcount * avg_salary * 3 * (1 + payroll_tax_rate / 100) / 1000) * inflationFactor',
      description: 'Квартальный фонд оплаты труда с учетом страховых взносов 30%.',
      sourceDocId: 'kb_doc_method_fem',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'ent_crane',
      name: 'Мостовой кран и подкрановые пути',
      kind: 'equipment',
      industry: 'Строительство и монтаж',
      typicalRange: 'Амортизация 12–15 лет',
      description: 'Грузоподъемное оборудование цеха; требует усиления подкрановых путей и ежегодного освидетельствования.',
      sourceDocId: 'kb_doc_xl_dsp100',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
  ];

  const relations: OntologyRelation[] = [
    {
      id: 'rel_1',
      sourceId: 'ent_dsp',
      targetId: 'ent_scrap',
      relationType: 'drives',
      label: 'определяет расход металлошихты',
      formulaHint: 'volume * scrap_ratio * scrap_price_kt * inflationFactor',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
    {
      id: 'rel_2',
      sourceId: 'ent_dsp',
      targetId: 'ent_elec_power',
      relationType: 'requires_opex',
      label: 'потребляет 400–430 кВт·ч/т',
      formulaHint: '(volume * elec_kwh_per_t * elec_tariff / 1000) * inflationFactor',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
    {
      id: 'rel_3',
      sourceId: 'ent_dsp',
      targetId: 'ent_electrodes',
      relationType: 'requires_opex',
      label: 'требует графитированные электроды',
      formulaHint: 'volume * electrode_cost_kt * inflationFactor',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
    {
      id: 'rel_4',
      sourceId: 'ent_dsp',
      targetId: 'ent_gas_cleaning',
      relationType: 'requires_capex',
      label: 'требует газоочистку в CAPEX',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
    {
      id: 'rel_5',
      sourceId: 'ent_dsp',
      targetId: 'ent_toir',
      relationType: 'requires_opex',
      label: 'требует ТОиР 4–6% от CAPEX/год',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'rel_6',
      sourceId: 'ent_elec_power',
      targetId: 'ent_no_double_inf',
      relationType: 'governed_by',
      label: 'однократная индексация по инфляции',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'rel_7',
      sourceId: 'ent_ndpi',
      targetId: 'ent_no_double_inf',
      relationType: 'governed_by',
      label: 'процент от выручки — без повторной индексации',
      formulaHint: 'revenue * (ndpi_pct / 100)',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'rel_8',
      sourceId: 'ent_gok_fab',
      targetId: 'ent_stripping',
      relationType: 'drives',
      label: 'зависит от объема руды и вскрыши',
      sourceDocName: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
    },
    {
      id: 'rel_9',
      sourceId: 'ent_gok_fab',
      targetId: 'ent_elec_power',
      relationType: 'requires_opex',
      label: 'измельчение 38–52 кВт·ч/т руды',
      sourceDocName: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
    },
    {
      id: 'rel_10',
      sourceId: 'ent_gok_fab',
      targetId: 'ent_ndpi',
      relationType: 'requires_opex',
      label: 'облагается НДПИ 4,8–6,5%',
      sourceDocName: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
    },
    {
      id: 'rel_11',
      sourceId: 'ent_gok_fab',
      targetId: 'ent_toir',
      relationType: 'requires_opex',
      label: 'ТОиР мельниц и карьерного парка',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'rel_12',
      sourceId: 'ent_jbi_line',
      targetId: 'ent_cement_arm',
      relationType: 'drives',
      label: 'определяет расход цемента и арматуры',
      sourceDocName: 'ФЭМ_Завод_ЖБИ_Линия_Безопалубочная_2024.xlsx',
    },
    {
      id: 'rel_13',
      sourceId: 'ent_jbi_line',
      targetId: 'ent_toir',
      relationType: 'requires_opex',
      label: 'ТОиР формовочных машин и оснастки',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'rel_14',
      sourceId: 'ent_crane',
      targetId: 'ent_insurance',
      relationType: 'requires_opex',
      label: 'страхование ОПО и кранового хозяйства',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
    {
      id: 'rel_15',
      sourceId: 'ent_crane',
      targetId: 'ent_toir',
      relationType: 'requires_opex',
      label: 'ТОиР и освидетельствование путей',
      sourceDocName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
    },
    {
      id: 'rel_16',
      sourceId: 'ent_fot',
      targetId: 'ent_tax_profit',
      relationType: 'governed_by',
      label: 'страховые взносы 30% поверх оклада',
      sourceDocName: 'Регламент_ФЭМ_Инвесткомитета_v4.2.pdf',
    },
  ];

  const pastProjects: PastProjectRecord[] = [
    {
      id: 'past_dsp_100',
      name: 'ЭСПЦ: Строительство печи ДСП-100 (УралСталь)',
      year: 2023,
      industry: 'Металлургия',
      sourceDocId: 'kb_doc_xl_dsp100',
      sourceFileName: 'ФЭМ_ЭСПЦ_ДСП100_УралСталь_2023.xlsx',
      sheets: ['Параметры', 'CAPEX', 'OPEX', 'CashFlow', 'План-Факт'],
      capexMln: 3620,
      annualRevenueMln: 18400,
      annualOpexMln: 14205,
      ebitdaMarginPct: 22.8,
      irrPct: 24.6,
      npvMln: 1280,
      paybackYears: 3.8,
      keyBenchmarks: [
        { metric: 'Удельный CAPEX', value: '8,6', unit: 'тыс. ₽/т годовой мощности' },
        { metric: 'Электроэнергия', value: '415', unit: 'кВт·ч/т стали' },
        { metric: 'Расход металлолома', value: '1,105', unit: 'т/т стали' },
        { metric: 'Электроды', value: '2,4', unit: 'кг/т стали' },
      ],
      extractedFormulas: [
        {
          sheet: 'OPEX',
          cell: 'D14',
          label: 'Металлошихта (лом)',
          formula: '=Параметры!$C$6*Параметры!$C$12*Параметры!$C$13*Инфляция!D$3',
        },
        {
          sheet: 'OPEX',
          cell: 'D15',
          label: 'Электроэнергия печи',
          formula: '=(Параметры!$C$6*415*Параметры!$C$18/1000)*Инфляция!D$3',
        },
        {
          sheet: 'OPEX',
          cell: 'D19',
          label: 'ТОиР печи и газоочистки',
          formula: '=CAPEX!$K$20*0.048/4*Инфляция!D$3',
        },
      ],
      lessonsLearned: [
        'Фактический CAPEX превысил смету ТЭО на +12% из-за усиления подкрановых путей и газоочистки.',
        'Выход на проектную мощность (95%) занял 4 квартала вместо плановых 3.',
      ],
      createdAt: '2023-11-15',
    },
    {
      id: 'past_gok_2024',
      name: 'ГОК: Секция магнитной сепарации (3,2 млн т руды/год)',
      year: 2024,
      industry: 'Горнодобывающая отрасль',
      sourceDocId: 'kb_doc_xl_gok2024',
      sourceFileName: 'ФЭМ_ГОК_Магнитная_Сепарация_2024.xlsx',
      sheets: ['Исходные', 'Горные_работы', 'CAPEX', 'OPEX', 'БДДС'],
      capexMln: 4850,
      annualRevenueMln: 7420,
      annualOpexMln: 4585,
      ebitdaMarginPct: 38.2,
      irrPct: 22.1,
      npvMln: 1640,
      paybackYears: 4.2,
      keyBenchmarks: [
        { metric: 'Извлечение Fe', value: '77,5', unit: '%' },
        { metric: 'Коэф. вскрыши', value: '2,4', unit: 'м³/т руды' },
        { metric: 'Эл/энергия фабрики', value: '44', unit: 'кВт·ч/т руды' },
        { metric: 'НДПИ', value: '5,2', unit: '% от выручки' },
      ],
      extractedFormulas: [
        {
          sheet: 'Горные_работы',
          cell: 'E8',
          label: 'Выпуск концентрата (тыс. т)',
          formula: '=E5*(Исходные!$C$7/100)*(Исходные!$C$8/100)/(65.5/100)',
        },
        {
          sheet: 'OPEX',
          cell: 'E12',
          label: 'Вскрыша и БВР',
          formula: '=Горные_работы!E5*Исходные!$C$11*Исходные!$C$12/1000*Инфляция!E$2',
        },
        {
          sheet: 'OPEX',
          cell: 'E18',
          label: 'НДПИ',
          formula: '=БДДС!E4*Исходные!$C$20',
        },
      ],
      lessonsLearned: [
        'В зимние кварталы (Q1, Q4) расход дизтоплива и ремонты самосвалов выше на 8–10%.',
        'Резерв по хвостохранилищу нужно закладывать сразу в CAPEX инфраструктуры.',
      ],
      createdAt: '2024-09-20',
    },
    {
      id: 'past_jbi_2024',
      name: 'Цех ЖБИ: 2 линии безопалубочного формования (48 тыс. м³)',
      year: 2024,
      industry: 'Строительство и стройматериалы',
      sourceDocId: 'kb_doc_xl_jbi2024',
      sourceFileName: 'ФЭМ_Завод_ЖБИ_Линия_Безопалубочная_2024.xlsx',
      sheets: ['Параметры', 'Смета_CAPEX', 'Калькуляция_OPEX', 'CashFlow'],
      capexMln: 540,
      annualRevenueMln: 758,
      annualOpexMln: 558,
      ebitdaMarginPct: 26.4,
      irrPct: 29.5,
      npvMln: 215,
      paybackYears: 3.1,
      keyBenchmarks: [
        { metric: 'Расход цемента М500', value: '380', unit: 'кг/м³' },
        { metric: 'Арматура', value: '42', unit: 'кг/м³' },
        { metric: 'Себестоимость ЖБИ', value: '11,4', unit: 'тыс. ₽/м³' },
        { metric: 'Цена реализации', value: '15,8', unit: 'тыс. ₽/м³' },
      ],
      extractedFormulas: [
        {
          sheet: 'Калькуляция_OPEX',
          cell: 'C10',
          label: 'Цемент и инертные',
          formula: '=Параметры!C6*(0.38*8.4+1.85*1.65)*Инфляция!C$2',
        },
        {
          sheet: 'Калькуляция_OPEX',
          cell: 'C14',
          label: 'Пропарка и электроэнергия',
          formula: '=Параметры!C6*0.68*Инфляция!C$2',
        },
      ],
      lessonsLearned: [
        'Сезонность спроса в Q1 снижает отгрузку на 25–30%, требуется оборотный капитал под склад готовых плит.',
      ],
      createdAt: '2024-10-08',
    },
  ];

  return {
    version: 1,
    documents,
    chunks,
    entities,
    relations,
    pastProjects,
  };
}
