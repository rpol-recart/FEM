import {
  AuditFinding,
  ComputedModelResult,
  FinancialProject,
} from '../../shared/contracts/model';

export function runDeterministicAudit(
  project: FinancialProject,
  computed: ComputedModelResult
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  if (computed.kpis.minCashBalance < -0.1) {
    findings.push({
      id: 'det_cash_gap',
      severity: 'error',
      source: 'deterministic',
      title: `Потребность в финансировании ${Math.abs(computed.kpis.minCashBalance).toFixed(1)} млн ₽`,
      detail: `Пиковый отрицательный накопленный поток приходится на ${computed.kpis.minCashQuarter}. Убедитесь, что заложен кредитный лимит или собственный капитал на покрытие инвестиционной фазы.`,
      targetSection: 'cashflow',
      targetId: 'cf_cumulative',
      suggestedPrompt:
        'Проанализируй кассовый разрыв и предложи способы снизить пиковую потребность в финансировании.',
    });
  }

  const pendingAiCapex = project.capex.filter((c) => c.origin === 'ai_proposed');
  const pendingAiOpex = project.opex.filter((o) => o.origin === 'ai_proposed');
  if (pendingAiCapex.length + pendingAiOpex.length > 0) {
    findings.push({
      id: 'det_unreviewed_ai',
      severity: 'warning',
      source: 'deterministic',
      title: `Есть неподтвержденные ИИ-статьи (${pendingAiCapex.length + pendingAiOpex.length})`,
      detail: `Статьи с фиолетовым маркером предложены агентом и требуют проверки финансистом перед отправкой модели в инвесткомитет.`,
      targetSection: pendingAiCapex.length > 0 ? 'capex' : 'opex',
      targetId: pendingAiCapex[0]?.id ?? pendingAiOpex[0]?.id,
    });
  }

  const hasFleetOrHeavyCapex = project.capex.some((c) =>
    /погрузчик|транспорт|грузовик|склад|линии/i.test(c.name)
  );
  const hasInsuranceOrLogistics = project.opex.some((o) =>
    /страхов|логист|гсм|доставк/i.test(o.name)
  );
  if (hasFleetOrHeavyCapex && !hasInsuranceOrLogistics) {
    findings.push({
      id: 'det_missing_logistics',
      severity: 'warning',
      source: 'deterministic',
      title: 'В OPEX не учтены логистика и страхование имущества',
      detail:
        'В CAPEX присутствуют производственные линии и складская техника, но в реестре OPEX отсутствуют статьи на страхование основных средств и транспортную логистику готовой продукции.',
      targetSection: 'opex',
      targetId: project.opex[0]?.id,
      suggestedPrompt:
        'Добавь в OPEX статью «Логистика и доставка»: 3.5% от выручки, но не менее 1.1 млн ₽ в квартал с учетом инфляции.',
    });
  }

  if (computed.kpis.npv < 0) {
    findings.push({
      id: 'det_negative_npv',
      severity: 'error',
      source: 'deterministic',
      title: `Отрицательный NPV (${computed.kpis.npv.toFixed(1)} млн ₽)`,
      detail:
        'При текущей ставке дисконтирования проект не окупается на горизонте 8 кварталов. Проверьте отпускную цену, темпы выхода на проектную мощность или структуру CAPEX.',
      targetSection: 'cashflow',
      targetId: 'cf_fcf',
      suggestedPrompt:
        'На сколько процентов нужно поднять отпускную цену или снизить CAPEX, чтобы вывести NPV в положительную зону?',
    });
  }

  for (const op of project.opex) {
    const vals = computed.opexByItem[op.id] ?? [];
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sum <= 0.001) {
      findings.push({
        id: `det_zero_opex_${op.id}`,
        severity: 'warning',
        source: 'deterministic',
        title: `Нулевой расчет по статье «${op.name}»`,
        detail: `Формула «${op.formula}» дает 0 во всех кварталах. Проверьте имена переменных драйверов.`,
        targetSection: 'opex',
        targetId: op.id,
      });
    }
  }

  if (computed.kpis.paybackQuarters === null) {
    findings.push({
      id: 'det_no_payback',
      severity: 'info',
      source: 'deterministic',
      title: 'Окупаемость выходит за пределы горизонта 2 лет',
      detail:
        'Накопленный денежный поток не пересекает ноль к концу 2027 Q4. Рекомендуется проверить терминальную стоимость или расширить горизонт.',
      targetSection: 'cashflow',
      targetId: 'cf_cumulative',
    });
  }

  return findings;
}
