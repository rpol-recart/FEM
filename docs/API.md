# Справочник REST API

Все серверные эндпоинты смонтированы под префиксом `/api` в `backend/app.ts`.
Точные TypeScript-интерфейсы запросов и ответов определены в [`shared/contracts/api.ts`](../shared/contracts/api.ts).

---

## Общие соглашения

- **Формат:** `application/json` (кроме `/api/export/xlsx`, который возвращает бинарный `.xlsx`).
- **Лимит тела запроса:** `15mb` (`BACKEND_CONFIG.jsonBodyLimit`). При превышении возвращается `413`.
- **Валидация:** каждый `POST`-маршрут проверяет тело запроса через функции в `backend/validation/requestValidators.ts`. При ошибке валидации возвращается `400`.
- **Формат ошибок:** все ошибки и неизвестные маршруты `/api/*` возвращают JSON:
  ```json
  { "error": "Человекочитаемое описание ошибки" }
  ```
- **Коды ответов:**
  - `200` — успешно
  - `400` — ошибка валидации или некорректный JSON
  - `404` — ресурс или маршрут API не найден
  - `413` — превышен лимит размера тела запроса (15 МБ)
  - `500` / `502` / `429` — внутренняя ошибка сервера или внешнего AI API

---

## 1. Системные эндпоинты

### `GET /api/health`
Проверка работоспособности бэкенда.

**Ответ (`200`):**
```json
{
  "ok": true,
  "service": "fem-lab-backend"
}
```

---

## 2. Расчётное ядро и экспорт (`backend/routes/modelRoutes.ts`)

### `POST /api/model/evaluate`
Авторитетный пересчёт финансовой модели, preview-состояния с учётом Diff, сравнения сценариев, Waterfall, Tornado, детерминированного аудита и влияния каждого Diff на KPI.

- **Запрос (`EvaluateModelRequest`):**
  ```json
  {
    "project": { "...": "FinancialProject" },
    "activeScenarioId": "base",
    "pendingChanges": [],
    "shockPct": 15
  }
  ```
  - `shockPct` (опционально): `10 | 15 | 25` (по умолчанию `15`).
- **Ответ (`EvaluateModelResponse`):**
  `{ computed, previewProject, previewComputed, scenarioComparisons, waterfallQuarterly, waterfallBridge, tornadoBars, deterministicAudit, diffImpacts }`.

### `POST /api/model/apply-diffs`
Детерминированное применение выбранных/ожидающих Diff-изменений к модели.

- **Запрос (`ApplyDiffsRequest`):**
  ```json
  {
    "project": { "...": "FinancialProject" },
    "changes": [ { "...": "ProposedChange" } ],
    "includePending": false
  }
  ```
- **Ответ (`ApplyDiffsResponse`):** `{ project: FinancialProject }`.

### `POST /api/export/xlsx`
Генерация 4-листовой Excel-книги (`.xlsx`) с рабочими формулами Excel и экранированием текстовых полей от формульных инъекций.

- **Запрос (`ExportXlsxRequest`):**
  ```json
  {
    "project": { "...": "FinancialProject" },
    "activeScenarioId": "base"
  }
  ```
- **Ответ (`200`):** бинарный поток `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` с заголовком `Content-Disposition: attachment; filename="..."`.

---

## 3. AI-агенты (`backend/routes/agentRoutes.ts`)

### `POST /api/agent/chat`
Запрос к агенту-методологу / аналитику сценариев с автоматическим подтягиванием контекста из корпоративной базы знаний.

- **Запрос (`AgentChatRequest`):**
  - `project: FinancialProject`
  - `activeScenarioId: string`
  - `userMessage: string`
  - `chatHistory?: Array<{ role: 'user' | 'assistant'; content: string }>`
- **Ответ (`AgentChatResponse`):** `{ reply, agentRole, proposedChanges, citations }`.

### `POST /api/agent/ingest`
Парсинг загруженного документа (КП, смета, технико-экономическое обоснование в тексте, PDF, изображении или Excel) с предложением правок в Diff.

- **Запрос (`AgentIngestRequest`):**
  - `project: FinancialProject`
  - `fileName: string`
  - `mimeType?: string`
  - `base64Data?: string`
  - `textContent?: string`
- **Ответ (`AgentIngestResponse`):** `{ document, reply, proposedChanges }`.

### `POST /api/agent/audit`
Глубокий AI-аудит финансовой модели на соответствие нормативам и регламентам из базы знаний.

- **Запрос (`AgentAuditRequest`):**
  - `project: FinancialProject`
  - `activeScenarioId: string`
- **Ответ (`AgentAuditResponse`):** `{ findings: AuditFinding[] }`.

---

## 4. Корпоративная база знаний и мастер Excel (`backend/routes/knowledgeRoutes.ts`)

### `GET /api/knowledge`
Возвращает текущее публичное состояние базы знаний (документы, узлы и связи онтологии, прошлые Excel-проекты, статистику) и список демо-шаблонов.

- **Ответ (`KnowledgeOverviewResponse`):** `{ store, demoTemplates }`.

### `POST /api/knowledge/ingest`
Индексация нового документа в базу знаний с двухуровневым автоматическим определением сроков действия (серия документов `documentFamily` + хронология отдельных параметров `parameterKey`, автопоиск заменяемой редакции и глобальный пересчёт временных осей).

- **Запрос (`KnowledgeIngestRequest`):**
  - `fileName: string`
  - `category: 'methodology' | 'letter' | 'past_excel_project' | 'benchmark'`
  - `industry?: string`
  - `mimeType?: string`
  - `base64Data?: string`
  - `textContent?: string`
  - `version?: string` — редакция/версия документа (по умолчанию определяется автоматически)
  - `effectiveFrom?: string` — дата начала действия (`YYYY-MM-DD`; по умолчанию извлекается из текста/имени файла)
  - `effectiveTo?: string | null` — фиксированная дата окончания (опционально; по умолчанию `null` — действует до выхода новой редакции)
  - `supersedesDocId?: string` — ручное указание заменяемого документа (по умолчанию находится автоматически)
- **Ответ (`KnowledgeIngestResponse`):** `{ document, chunksIndexed, embeddedCount, addedEntities, addedRelations, addedPastProject, supersededDoc, supersedeMatchMode, supersedeReason, autoDetectedEffectiveFrom, autoDetectedFamily, conflictsDetected, updatedEntitiesCount, reconcileSummary, store }`.

### `POST /api/knowledge/reconcile`
Глобальный пересчёт временных осей всех неархивных документов (`documentFamily`) и параметров онтологии (`parameterKey`) в хронологическом порядке (идемпотентно закрывает старые периоды датой `новая_дата − 1 день` и оставляет актуальные бессрочными).

- **Ответ (`ReconcileKnowledgeTimelinesResponse`):** `{ summary, store }`.

### `POST /api/knowledge/query`
Выполнение гибридного поиска с учётом даты расчёта (векторные эмбеддинги + BM25 + подграф онтологии + похожие прошлые проекты).

- **Запрос (`KnowledgeQueryRequest`):**
  - `query: string`
  - `project?: FinancialProject`
  - `asOfDate?: string` — дата расчёта (`YYYY-MM-DD` или год `YYYY`; если не задана, год может определяться автоматически из текста запроса, например «за 2025 год»)
  - `includeArchived?: boolean` — включать ли архивные документы (по умолчанию `false`)
- **Ответ (`KnowledgeQueryResponse`):** `{ query, effectiveAsOfDate, ragMatches, matchedEntities, matchedRelations, matchedPastProjects }`.

### `PATCH /api/knowledge/document/:id`
Обновление метаданных жизненного цикла документа (статус `active | superseded | archived`, версия, период действия `effectiveFrom`/`effectiveTo`, ссылка `supersedesDocId`) с автоматическим пересчётом временных осей. Возвращает `404`, если документ не найден.

- **Запрос (`UpdateKnowledgeDocumentRequest`):** `{ status?, version?, effectiveFrom?, effectiveTo?, supersedesDocId? }`.
- **Ответ (`UpdateKnowledgeDocumentResponse`):** `{ document, store }`.

### `POST /api/knowledge/ontology/entity`
Ручное добавление узла в онтологию.

- **Запрос (`CreateOntologyEntityRequest`):**
  - `name: string`
  - `kind: 'equipment' | 'process' | 'driver' | 'cost_item' | 'tax_rule' | 'benchmark' | 'project_case'`
  - `industry: string`
  - `description: string`
  - `typicalRange?: string`
  - `dslFormulaTemplate?: string`
- **Ответ:** `{ entity, store }`.

### `POST /api/knowledge/ontology/relation`
Ручное добавление связи между узлами онтологии.

- **Запрос (`CreateOntologyRelationRequest`):**
  - `sourceId: string`
  - `targetId: string`
  - `relationType: 'drives' | 'requires_opex' | 'requires_capex' | 'governed_by' | 'benchmark_for' | 'derived_from'`
  - `label: string`
  - `formulaHint?: string`
- **Ответ:** `{ relation, store }`.

### `DELETE /api/knowledge/document/:id`
Удаление документа и его RAG-чанков из базы знаний. Возвращает `404`, если документ не найден.

- **Ответ (`200`):** `{ ok: true, store }`.

### `DELETE /api/knowledge/ontology/relation/:id`
Удаление связи онтологии по идентификатору. Возвращает `404`, если связь не найдена.

- **Ответ (`200`):** `{ ok: true, store }`.

### `POST /api/knowledge/excel/analyze`
Шаг 1 мастера Excel: парсинг `.xlsx` / текста и формирование черновика `ExcelReviewDraft` + уточняющих вопросов агента.

- **Запрос (`ExcelAnalyzeRequest`):** `{ fileName, base64Data?, textContent?, industry? }`.
- **Ответ (`ExcelAnalyzeResponse`):** `{ draft, assistantIntro, questions }`.

### `POST /api/knowledge/excel/refine`
Шаг 2 мастера Excel: уточнение черновика на основе диалога с пользователем.

- **Запрос (`ExcelRefineRequest`):** `{ draft, userMessage, history? }`.
- **Ответ (`ExcelRefineResponse`):** `{ draft, reply, updatedFields }`.

### `POST /api/knowledge/excel/commit`
Шаг 3 мастера Excel: сохранение проверенного черновика в базу знаний (документ, RAG-чанки, карточка прошлого проекта, сущности и связи онтологии).

- **Запрос (`ExcelCommitRequest`):** `{ draft: ExcelReviewDraft }`.
- **Ответ (`ExcelCommitResponse`):** `{ pastProject, document, chunksIndexed, embeddedCount, addedEntities, addedRelations, store }`.
