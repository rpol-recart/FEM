import React, { useMemo, useState } from 'react';
import { SlidersHorizontal, TrendingUp } from 'lucide-react';
import type {
  TornadoBar,
  WaterfallStep,
} from '../../../shared/contracts/model';
import { formatDeltaRu, formatNumberRu } from '../../utils/formatters';

type WaterfallMode = 'quarterly' | 'bridge';
type ShockAmplitude = 10 | 15 | 25;

interface WaterfallAndTornadoChartsProps {
  activeScenarioName: string;
  baseNpv: number;
  waterfallQuarterly: WaterfallStep[];
  waterfallBridge: WaterfallStep[];
  tornadoBars: TornadoBar[];
  shockPct: ShockAmplitude;
  onChangeShockPct: (shock: ShockAmplitude) => void;
}

export const WaterfallAndTornadoCharts: React.FC<WaterfallAndTornadoChartsProps> = ({
  activeScenarioName,
  baseNpv,
  waterfallQuarterly,
  waterfallBridge,
  tornadoBars,
  shockPct,
  onChangeShockPct,
}) => {
  const [waterfallMode, setWaterfallMode] = useState<WaterfallMode>('quarterly');
  const [hoveredStepId, setHoveredStepId] = useState<string | null>(null);
  const [hoveredDriverId, setHoveredDriverId] = useState<string | null>(null);

  const waterfallSteps: WaterfallStep[] =
    waterfallMode === 'quarterly' ? waterfallQuarterly : waterfallBridge;

  const hoveredStep =
    waterfallSteps.find((s) => s.id === hoveredStepId) ?? null;

  const hoveredDriver =
    tornadoBars.find((b) => b.driverId === hoveredDriverId) ??
    tornadoBars[0] ??
    null;

  // Waterfall SVG geometry
  const wfGeometry = useMemo(() => {
    const allPoints = waterfallSteps.flatMap((s) => [s.start, s.end, 0]);
    const rawMax = Math.max(...allPoints, 10);
    const rawMin = Math.min(...allPoints, -10);
    const padSpan = (rawMax - rawMin) * 0.16 || 10;
    const maxVal = rawMax + padSpan;
    const minVal = rawMin - padSpan;
    const range = maxVal - minVal || 1;

    const W = 680;
    const H = 290;
    const padL = 54;
    const padR = 18;
    const padT = 26;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const yScale = (v: number) => padT + ((maxVal - v) / range) * plotH;
    const zeroY = yScale(0);
    const colStep = plotW / Math.max(waterfallSteps.length, 1);
    const barW = Math.min(48, Math.max(24, colStep * 0.56));
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(
      (t) => maxVal - t * (maxVal - minVal)
    );

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      maxVal,
      minVal,
      yScale,
      zeroY,
      colStep,
      barW,
      ticks,
    };
  }, [waterfallSteps]);

  // Tornado axis scaling (symmetric around base NPV)
  const tornadoScale = useMemo(() => {
    const deltas = tornadoBars.flatMap((b) => [
      Math.abs(b.lowDelta),
      Math.abs(b.highDelta),
    ]);
    const maxDelta = Math.max(...deltas, 5) * 1.12;
    const zeroDelta = -baseNpv;
    const zeroInRange = Math.abs(zeroDelta) <= maxDelta;
    const zeroPct = 50 + (zeroDelta / maxDelta) * 50;
    return { maxDelta, baseNpv, zeroInRange, zeroPct };
  }, [tornadoBars, baseNpv]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* WATERFALL CHART (7 cols on XL) */}
      <section className="xl:col-span-7 border border-slate-200 rounded-lg p-5 bg-white flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <div className="flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-blue-700 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Каскадная диаграмма CashFlow (Waterfall)
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {waterfallMode === 'quarterly'
                  ? `Прогрессия свободного денежного потока по кварталам · сценарий «${activeScenarioName}»`
                  : `Факторный мост от выручки с НДС до итогового FCF · сценарий «${activeScenarioName}»`}
              </p>
            </div>

            {/* Waterfall Mode Toggle */}
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md shrink-0">
              <button
                type="button"
                onClick={() => {
                  setWaterfallMode('quarterly');
                  setHoveredStepId(null);
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  waterfallMode === 'quarterly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                По кварталам
              </button>
              <button
                type="button"
                onClick={() => {
                  setWaterfallMode('bridge');
                  setHoveredStepId(null);
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  waterfallMode === 'bridge'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Структура (Bridge)
              </button>
            </div>
          </div>

          {/* Clean Legend */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 mb-2">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-emerald-600 rounded-xs inline-block" />
              Приток (+)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-red-600/85 rounded-xs inline-block" />
              Отток (−)
            </span>
            {waterfallMode === 'bridge' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-slate-700 rounded-xs inline-block" />
                Промежуточный итог (OCF)
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 bg-blue-700 rounded-xs inline-block" />
              Итоговый FCF
            </span>
          </div>

          {/* True Floating-Bar Waterfall SVG */}
          <svg
            viewBox={`0 0 ${wfGeometry.W} ${wfGeometry.H}`}
            className="w-full h-auto overflow-visible select-none"
            role="img"
            aria-label="Каскадная диаграмма денежного потока Waterfall"
          >
            {wfGeometry.ticks.map((tick, idx) => {
              const y = wfGeometry.yScale(tick);
              return (
                <g key={idx}>
                  <line
                    x1={wfGeometry.padL}
                    x2={wfGeometry.W - wfGeometry.padR}
                    y1={y}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={wfGeometry.padL - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono tabular-nums"
                  >
                    {formatNumberRu(tick, 0)}
                  </text>
                </g>
              );
            })}

            <line
              x1={wfGeometry.padL}
              x2={wfGeometry.W - wfGeometry.padR}
              y1={wfGeometry.zeroY}
              y2={wfGeometry.zeroY}
              stroke="#64748B"
              strokeWidth={1.25}
            />

            {/* Dashed step connectors */}
            {waterfallSteps.map((step, i) => {
              if (i >= waterfallSteps.length - 1) return null;
              const nextStep = waterfallSteps[i + 1];
              const x1 =
                wfGeometry.padL +
                wfGeometry.colStep * i +
                wfGeometry.colStep / 2 +
                wfGeometry.barW / 2;
              const x2 =
                wfGeometry.padL +
                wfGeometry.colStep * (i + 1) +
                wfGeometry.colStep / 2 -
                wfGeometry.barW / 2;
              const yLevel = wfGeometry.yScale(
                nextStep.kind === 'total' || nextStep.kind === 'subtotal'
                  ? step.end
                  : nextStep.start
              );

              return (
                <line
                  key={`conn_${step.id}`}
                  x1={x1}
                  x2={x2}
                  y1={yLevel}
                  y2={yLevel}
                  stroke="#94A3B8"
                  strokeWidth={1}
                  strokeDasharray="3 2"
                />
              );
            })}

            {/* Floating Waterfall Bars */}
            {waterfallSteps.map((step, i) => {
              const cx =
                wfGeometry.padL +
                wfGeometry.colStep * i +
                wfGeometry.colStep / 2;
              const bx = cx - wfGeometry.barW / 2;
              const yStart = wfGeometry.yScale(step.start);
              const yEnd = wfGeometry.yScale(step.end);
              const barTop = Math.min(yStart, yEnd);
              const barH = Math.max(2.5, Math.abs(yEnd - yStart));
              const isHovered = hoveredStepId === step.id;

              const fill =
                step.kind === 'total'
                  ? step.value < 0
                    ? '#B91C1C'
                    : '#1D4ED8'
                  : step.kind === 'subtotal'
                    ? '#334155'
                    : step.kind === 'positive'
                      ? '#16A34A'
                      : '#DC2626';

              const isAbove = step.value >= 0;
              const labelY = isAbove ? barTop - 6 : barTop + barH + 12;

              const formattedVal =
                step.kind === 'total' || step.kind === 'subtotal'
                  ? formatNumberRu(step.value, 1)
                  : formatDeltaRu(step.value, 1);

              return (
                <g
                  key={step.id}
                  onMouseEnter={() => setHoveredStepId(step.id)}
                  onMouseLeave={() => setHoveredStepId(null)}
                  className="cursor-pointer"
                >
                  {isHovered && (
                    <rect
                      x={wfGeometry.padL + wfGeometry.colStep * i + 2}
                      y={wfGeometry.padT - 8}
                      width={wfGeometry.colStep - 4}
                      height={wfGeometry.plotH + 14}
                      fill="#F1F5F9"
                      rx={4}
                    />
                  )}

                  <rect
                    x={bx}
                    y={barTop}
                    width={wfGeometry.barW}
                    height={barH}
                    fill={fill}
                    opacity={isHovered ? 1 : 0.88}
                    rx={2}
                  />

                  <text
                    x={cx}
                    y={labelY}
                    textAnchor="middle"
                    className={`text-[10px] font-mono tabular-nums ${
                      step.kind === 'total' || isHovered
                        ? 'fill-slate-900 font-semibold'
                        : 'fill-slate-600'
                    }`}
                  >
                    {formattedVal}
                  </text>

                  <text
                    x={cx}
                    y={wfGeometry.H - 12}
                    textAnchor="middle"
                    className={`text-[10px] ${
                      step.kind === 'total' ||
                      step.kind === 'subtotal' ||
                      isHovered
                        ? 'fill-slate-900 font-semibold'
                        : 'fill-slate-500'
                    }`}
                  >
                    {step.shortLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs min-h-[28px]">
          {hoveredStep ? (
            <>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-900">
                  {hoveredStep.label}
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-500">{hoveredStep.detail}</span>
              </div>
              <div className="flex items-center gap-3 font-mono tabular-nums">
                <span
                  className={
                    hoveredStep.value < 0
                      ? 'text-red-700 font-semibold'
                      : 'text-emerald-700 font-semibold'
                  }
                >
                  Шаг: {formatDeltaRu(hoveredStep.value, 1, ' млн ₽')}
                </span>
                <span className="text-slate-600">
                  Итого на шаге: {formatNumberRu(hoveredStep.end, 1)} млн ₽
                </span>
              </div>
            </>
          ) : (
            <span className="text-slate-400">
              Наведите на столбец диаграммы для просмотра вклада шага и накопленного остатка
            </span>
          )}
        </div>
      </section>

      {/* TORNADO SENSITIVITY CHART (5 cols on XL) */}
      <section className="xl:col-span-5 border border-slate-200 rounded-lg p-5 bg-white flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-slate-700 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Диаграмма Торнадо (чувствительность NPV)
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Опорный NPV:{' '}
                <span className="font-mono tabular-nums font-medium text-slate-800">
                  {formatNumberRu(baseNpv, 1)} млн ₽
                </span>{' '}
                · ранжирование по размаху
              </p>
            </div>

            {/* Dynamic Shock Amplitude Switcher */}
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md shrink-0">
              {([10, 15, 25] as ShockAmplitude[]).map((amp) => (
                <button
                  key={amp}
                  type="button"
                  onClick={() => onChangeShockPct(amp)}
                  className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded transition-colors cursor-pointer ${
                    shockPct === amp
                      ? 'bg-white text-slate-900 font-semibold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ±{amp}%
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-3">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-red-600/85 rounded-xs inline-block" />
                Ухудшение фактора
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-emerald-600/85 rounded-xs inline-block" />
                Улучшение фактора
              </span>
            </div>
            {tornadoScale.zeroInRange && (
              <span className="text-[10px] text-amber-700 font-medium">
                Пунктир: NPV = 0
              </span>
            )}
          </div>

          <div className="relative space-y-3 pt-1">
            {tornadoBars.map((bar) => {
              const negDelta = Math.min(bar.lowDelta, bar.highDelta, 0);
              const posDelta = Math.max(bar.lowDelta, bar.highDelta, 0);
              const negPct = Math.min(
                100,
                (Math.abs(negDelta) / tornadoScale.maxDelta) * 100
              );
              const posPct = Math.min(
                100,
                (Math.abs(posDelta) / tornadoScale.maxDelta) * 100
              );
              const isActive = hoveredDriver?.driverId === bar.driverId;

              return (
                <div
                  key={bar.driverId}
                  onMouseEnter={() => setHoveredDriverId(bar.driverId)}
                  onClick={() => setHoveredDriverId(bar.driverId)}
                  className={`space-y-1 p-1.5 -mx-1.5 rounded-md transition-colors cursor-pointer ${
                    isActive ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-medium text-slate-800 truncate">
                      {bar.driverName}{' '}
                      <span className="text-slate-400 font-normal font-mono text-[11px]">
                        ({bar.deltaLabel})
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-[11px] shrink-0">
                      <span className="text-red-700">
                        {formatDeltaRu(negDelta, 1)}
                      </span>
                      <span className="text-slate-300 mx-1">/</span>
                      <span className="text-emerald-700">
                        {formatDeltaRu(posDelta, 1)}
                      </span>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 h-5 bg-slate-50 border border-slate-200/80 rounded-xs overflow-hidden relative">
                    {tornadoScale.zeroInRange && (
                      <div
                        style={{ left: `${tornadoScale.zeroPct}%` }}
                        className="absolute top-0 bottom-0 border-l border-dashed border-amber-600/90 z-10 pointer-events-none"
                        title="Граница NPV = 0 млн ₽"
                      />
                    )}
                    <div className="flex justify-end items-center border-r border-slate-400">
                      <div
                        style={{ width: `${negPct}%` }}
                        className={`h-3.5 rounded-l-xs transition-all duration-200 ${
                          isActive ? 'bg-red-700' : 'bg-red-600/80'
                        }`}
                      />
                    </div>
                    <div className="flex justify-start items-center">
                      <div
                        style={{ width: `${posPct}%` }}
                        className={`h-3.5 rounded-r-xs transition-all duration-200 ${
                          isActive ? 'bg-emerald-700' : 'bg-emerald-600/85'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {hoveredDriver && (
          <div className="mt-4 pt-3 border-t border-slate-100 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900">
                {hoveredDriver.driverName}
              </span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                Размах: {formatNumberRu(hoveredDriver.spread, 1)} млн ₽
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px] font-mono tabular-nums">
              <div className="text-red-700">
                Стресс ({hoveredDriver.lowParamLabel}) → NPV{' '}
                {formatNumberRu(hoveredDriver.lowNpv, 1)}
              </div>
              <div className="text-emerald-700 text-right">
                Апсайд ({hoveredDriver.highParamLabel}) → NPV{' '}
                {formatNumberRu(hoveredDriver.highNpv, 1)}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
