import { FinancialProject, PERIODS, ProposedChange } from '../../shared/contracts/model';

const Q_COUNT = PERIODS.length;

export function shiftSchedule(arr: number[], shift: number): number[] {
  if (!shift || shift === 0) return [...arr];
  const out = Array<number>(Q_COUNT).fill(0);
  for (let i = 0; i < Q_COUNT; i++) {
    const target = i + shift;
    if (target >= 0 && target < Q_COUNT) {
      out[target] += arr[i];
    }
  }
  return out;
}

function findByIdOrName<T extends { id: string; name: string }>(
  list: T[],
  targetId?: string,
  targetName?: string
): T | undefined {
  if (targetId) {
    const byId = list.find((x) => x.id === targetId);
    if (byId) return byId;
    const tLow = targetId.trim().toLowerCase();
    const byExactName = list.find((x) => x.name.trim().toLowerCase() === tLow);
    if (byExactName) return byExactName;
    const byPartial = list.find(
      (x) =>
        x.name.toLowerCase().includes(tLow) || tLow.includes(x.name.toLowerCase())
    );
    if (byPartial) return byPartial;
  }
  if (targetName) {
    const nLow = targetName.trim().toLowerCase();
    return list.find(
      (x) =>
        x.name.toLowerCase() === nLow ||
        x.name.toLowerCase().includes(nLow)
    );
  }
  return undefined;
}

/**
 * Applies pending or accepted AI diffs onto a cloned FinancialProject so we can compute live preview deltas.
 */
export function applyProposedChangesToProject(
  project: FinancialProject,
  changes: ProposedChange[],
  includePending = true
): FinancialProject {
  const clone: FinancialProject = JSON.parse(JSON.stringify(project));

  const active = changes.filter((c) =>
    includePending ? c.status === 'pending' || c.status === 'accepted' : c.status === 'accepted'
  );

  for (const ch of active) {
    if (
      ch.type === 'update_parameter' &&
      (ch.targetId || ch.targetName) &&
      ch.newValue !== undefined
    ) {
      const param = findByIdOrName(clone.parameters, ch.targetId, ch.targetName);
      if (param) {
        param.value = ch.newValue;
        param.origin = ch.status === 'pending' ? 'ai_proposed' : 'input';
        if (ch.sourceRef) param.sourceRef = ch.sourceRef;
      }
    } else if (ch.type === 'add_parameter' && ch.newParameter) {
      const existing = clone.parameters.find((p) => p.id === ch.newParameter!.id);
      if (existing) {
        existing.value = ch.newValue !== undefined ? ch.newValue : ch.newParameter.value;
        existing.name = ch.newParameter.name || existing.name;
        existing.unit = ch.newParameter.unit || existing.unit;
        existing.origin = ch.status === 'pending' ? 'ai_proposed' : 'input';
        if (ch.sourceRef) existing.sourceRef = ch.sourceRef;
      } else {
        clone.parameters.push({
          ...ch.newParameter,
          value: ch.newValue !== undefined ? ch.newValue : ch.newParameter.value,
          origin: ch.status === 'pending' ? 'ai_proposed' : 'input',
          sourceRef: ch.sourceRef ?? ch.newParameter.sourceRef,
        });
      }
    } else if (ch.type === 'add_revenue' && ch.newRevenueItem) {
      if (!clone.revenueStreams) clone.revenueStreams = [];
      const exists = clone.revenueStreams.some((r) => r.id === ch.newRevenueItem!.id);
      if (!exists) {
        clone.revenueStreams.push({
          ...ch.newRevenueItem,
          origin: ch.status === 'pending' ? 'ai_proposed' : 'link',
          sourceRef: ch.sourceRef ?? ch.newRevenueItem.sourceRef,
        });
      }
    } else if (
      ch.type === 'update_revenue_formula' &&
      (ch.targetId || ch.targetName) &&
      ch.newFormula
    ) {
      const rev = findByIdOrName(clone.revenueStreams ?? [], ch.targetId, ch.targetName);
      if (rev) {
        rev.formula = ch.newFormula;
        rev.origin = ch.status === 'pending' ? 'ai_proposed' : 'link';
        if (ch.sourceRef) rev.sourceRef = ch.sourceRef;
      }
    } else if (
      ch.type === 'update_capex_schedule' &&
      (ch.targetId || ch.targetName) &&
      Array.isArray(ch.newValue)
    ) {
      const item = findByIdOrName(clone.capex, ch.targetId, ch.targetName);
      if (item) {
        item.schedule = ch.newValue.slice(0, Q_COUNT);
        while (item.schedule.length < Q_COUNT) item.schedule.push(0);
        item.origin = ch.status === 'pending' ? 'ai_proposed' : 'input';
        if (ch.sourceRef) item.sourceRef = ch.sourceRef;
      }
    } else if (ch.type === 'add_capex' && ch.newCapexItem) {
      const exists = clone.capex.some((c) => c.id === ch.newCapexItem!.id);
      if (!exists) {
        const sched = (ch.newCapexItem.schedule ?? []).slice(0, Q_COUNT);
        while (sched.length < Q_COUNT) sched.push(0);
        clone.capex.push({
          ...ch.newCapexItem,
          schedule: sched,
          origin: ch.status === 'pending' ? 'ai_proposed' : 'input',
          sourceRef: ch.sourceRef ?? ch.newCapexItem.sourceRef,
        });
      }
    } else if (ch.type === 'add_opex' && ch.newOpexItem) {
      const exists = clone.opex.some((o) => o.id === ch.newOpexItem!.id);
      if (!exists) {
        clone.opex.push({
          ...ch.newOpexItem,
          origin: ch.status === 'pending' ? 'ai_proposed' : 'link',
          sourceRef: ch.sourceRef ?? ch.newOpexItem.sourceRef,
        });
      }
    } else if (
      ch.type === 'update_opex_formula' &&
      (ch.targetId || ch.targetName) &&
      ch.newFormula
    ) {
      const op = findByIdOrName(clone.opex, ch.targetId, ch.targetName);
      if (op) {
        op.formula = ch.newFormula;
        op.origin = ch.status === 'pending' ? 'ai_proposed' : 'link';
        if (ch.sourceRef) op.sourceRef = ch.sourceRef;
      }
    } else if (ch.type === 'shift_capex_quarters' && typeof ch.shiftQuarters === 'number') {
      const shift = Math.round(ch.shiftQuarters);
      clone.capex.forEach((c) => {
        c.schedule = shiftSchedule(c.schedule, shift);
        if (ch.status === 'pending') c.origin = 'ai_proposed';
      });
      const rampParam = clone.parameters.find((p) => p.id === 'ramp_up');
      if (rampParam && Array.isArray(rampParam.value)) {
        rampParam.value = shiftSchedule(rampParam.value, shift);
        if (ch.status === 'pending') rampParam.origin = 'ai_proposed';
      }
    } else if (ch.type === 'scale_capex_percent' && typeof ch.scalePercent === 'number') {
      const factor = 1 + ch.scalePercent / 100;
      clone.capex.forEach((c) => {
        if (!ch.targetId || c.id === ch.targetId) {
          c.schedule = c.schedule.map((v) => Math.round(v * factor * 100) / 100);
          if (ch.status === 'pending') c.origin = 'ai_proposed';
        }
      });
    } else if (ch.type === 'create_scenario' && ch.newScenario) {
      const id = `sc_${ch.id}`;
      if (!clone.scenarios.some((s) => s.id === id)) {
        clone.scenarios.push({ id, ...ch.newScenario });
      }
    }
  }

  return clone;
}
