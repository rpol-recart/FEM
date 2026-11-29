export const PERIODS = [
  '2026 Q1',
  '2026 Q2',
  '2026 Q3',
  '2026 Q4',
  '2027 Q1',
  '2027 Q2',
  '2027 Q3',
  '2027 Q4',
] as const;

export type PeriodLabel = (typeof PERIODS)[number];

export interface SourceDocumentLine {
  lineNumber: number;
  text: string;
}

export interface SourceDocumentPage {
  pageNumber: number;
  title: string;
  lines: SourceDocumentLine[];
}

export interface SourceDocument {
  id: string;
  name: string;
  kind: 'pdf' | 'xlsx' | 'docx' | 'txt';
  uploadedAt: string;
  summary: string;
  pages: SourceDocumentPage[];
}

export interface SourceReference {
  docId: string;
  docName: string;
  page: number;
  lineNumber: number;
  quote: string;
}

export type CellOrigin = 'input' | 'formula' | 'link' | 'ai_proposed';

export interface ModelParameter {
  id: string;
  name: string;
  group: 'production' | 'staff' | 'macro';
  unit: string;
  /** Either a single scalar or an 8-quarter array */
  value: number | number[];
  isQuarterly?: boolean;
  origin: CellOrigin;
  description?: string;
  sourceRef?: SourceReference;
}

export interface CapexItem {
  id: string;
  name: string;
  category: 'Оборудование' | 'СМР и монтаж' | 'Инфраструктура' | 'ПО и лицензии';
  /** Amount per quarter in mln RUB (excl. VAT) */
  schedule: number[];
  vatRate: number; // %
  paymentDelayQuarters: number; // 0, 1, ...
  depreciationYears: number;
  origin: CellOrigin;
  sourceRef?: SourceReference;
  note?: string;
}

export interface OpexItem {
  id: string;
  name: string;
  category: 'Прямые затраты' | 'Персонал' | 'Аренда и ЖКХ' | 'Обслуживание и логистика';
  /** Safe deterministic DSL formula referencing parameters, volume, revenue, inflationFactor, q */
  formula: string;
  /** Optional explicit override values if fixed */
  fixedSchedule?: number[];
  vatRate: number; // %
  origin: CellOrigin;
  sourceRef?: SourceReference;
  note?: string;
}

export interface RevenueStream {
  id: string;
  name: string;
  unit: string;
  /** Optional DSL formula for physical production/sales volume in quarter q */
  volumeFormula?: string;
  /** Safe deterministic DSL formula for quarterly revenue excl. VAT (mln RUB) */
  formula: string;
  vatRate: number; // % (e.g. 20 domestic, 0 export)
  origin: CellOrigin;
  sourceRef?: SourceReference;
  note?: string;
}

export interface ScenarioModifier {
  id: string;
  name: string;
  description: string;
  isBase?: boolean;
  parameterOverrides: Record<string, number | number[]>;
  capexMultiplier?: number; // e.g. 1.15 for +15%
  capexDelayQuarters?: number; // e.g. 1 to shift capex & ramp-up by 1 quarter
  revenueMultiplier?: number;
}

export interface FinancialProject {
  id: string;
  name: string;
  industry: string;
  currency: 'млн ₽';
  documents: SourceDocument[];
  parameters: ModelParameter[];
  revenueStreams?: RevenueStream[];
  capex: CapexItem[];
  opex: OpexItem[];
  scenarios: ScenarioModifier[];
}

export interface ComputedRow {
  id: string;
  name: string;
  section: 'revenue' | 'capex' | 'opex' | 'cashflow';
  subGroup?: string;
  values: number[];
  total: number;
  origin: CellOrigin;
  formula?: string;
  unit?: string;
  isBold?: boolean;
  isPercent?: boolean;
  sourceRef?: SourceReference;
  dependsOn?: string[];
}

export interface ModelKPIs {
  npv: number;
  irr: number | null; // annualized %, null if unsolvable
  paybackQuarters: number | null;
  minCashBalance: number;
  minCashQuarter: string | null;
  totalCapex: number;
  totalOpex: number;
  totalRevenue: number;
  avgEbitdaMargin: number;
}

export interface DepreciationBreakdownItem {
  itemId: string;
  name: string;
  totalCapexExclVat: number;
  depreciationYears: number;
  startDeprQ: number;
  quarterlyDepr: number;
  values: number[];
}

export interface ComputedModelResult {
  periods: readonly string[];
  volume: number[];
  volumeByStream: Record<string, number[]>;
  rampUp: number[];
  inflationFactor: number[];
  revenueByStream: Record<string, number[]>;
  revenueExclVat: number[];
  revenueInclVat: number[];
  revenueOutputVat: number[];
  capexByItem: Record<string, number[]>;
  capexTotalExclVat: number[];
  capexCashOutInclVat: number[];
  capexInputVat: number[];
  depreciation: number[];
  depreciationByItem: DepreciationBreakdownItem[];
  opexByItem: Record<string, number[]>;
  opexTotalExclVat: number[];
  opexCashOutInclVat: number[];
  opexInputVat: number[];
  ebitda: number[];
  ebitdaMargin: number[];
  ebit: number[];
  profitTax: number[];
  vatBalance: number[];
  operatingCashFlow: number[];
  investingCashFlow: number[];
  freeCashFlow: number[];
  cumulativeCashFlow: number[];
  kpis: ModelKPIs;
}

export interface TornadoBar {
  driverId: string;
  driverName: string;
  deltaLabel: string;
  lowParamLabel: string;
  highParamLabel: string;
  lowNpv: number;
  highNpv: number;
  baseNpv: number;
  lowDelta: number;
  highDelta: number;
  spread: number;
}

export interface WaterfallStep {
  id: string;
  label: string;
  shortLabel: string;
  value: number;
  start: number;
  end: number;
  kind: 'positive' | 'negative' | 'subtotal' | 'total';
  detail?: string;
}

export interface ScenarioComparisonEntry {
  scenario: ScenarioModifier;
  calc: ComputedModelResult;
  npvDelta: number;
  irrDelta: number | null;
  fcfTotal: number;
  baseFcfTotal: number;
  baseNpv: number;
}

export interface DiffKpiImpact {
  deltaNpv: number;
  deltaOpex: number;
  deltaCapex: number;
  deltaRevenue: number;
}

export interface AuditFinding {
  id: string;
  severity: 'error' | 'warning' | 'info';
  source: 'deterministic' | 'ai';
  title: string;
  detail: string;
  targetSection?: 'parameters' | 'capex' | 'opex' | 'cashflow';
  targetId?: string;
  suggestedPrompt?: string;
  knowledgeSource?: string;
}

export type DiffActionType =
  | 'update_parameter'
  | 'add_parameter'
  | 'add_revenue'
  | 'update_revenue_formula'
  | 'update_capex_schedule'
  | 'add_capex'
  | 'add_opex'
  | 'update_opex_formula'
  | 'shift_capex_quarters'
  | 'scale_capex_percent'
  | 'create_scenario';

export interface ProposedChange {
  id: string;
  type: DiffActionType;
  title: string;
  rationale: string;
  targetId?: string;
  targetName?: string;
  newValue?: number | number[];
  newFormula?: string;
  shiftQuarters?: number;
  scalePercent?: number;
  newParameter?: Omit<ModelParameter, 'origin'>;
  newRevenueItem?: Omit<RevenueStream, 'origin'>;
  newCapexItem?: Omit<CapexItem, 'origin'>;
  newOpexItem?: Omit<OpexItem, 'origin'>;
  newScenario?: Omit<ScenarioModifier, 'id'>;
  sourceRef?: SourceReference;
  status: 'pending' | 'accepted' | 'rejected';
}

export type AgentRole = 'builder' | 'scenario' | 'parser' | 'auditor' | 'analyst';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'agent';
  agentRole?: AgentRole;
  text: string;
  timestamp: string;
  proposalIds?: string[];
  knowledgeCitations?: Array<{
    kind: 'rag' | 'ontology' | 'past_project';
    title: string;
    detail: string;
    source: string;
    score?: number;
  }>;
  error?: boolean;
}

export interface SelectedCellInfo {
  section: 'parameters' | 'capex' | 'opex' | 'cashflow';
  rowId: string;
  rowName: string;
  quarterIndex: number | null;
  value: number;
  origin: CellOrigin;
  formula?: string;
  unit?: string;
  sourceRef?: SourceReference;
  upstreamIds?: string[];
}
