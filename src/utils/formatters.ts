export function formatNumberRu(val: number, decimals = 1): string {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.abs(val) < 0.005 ? 0 : val;
  const formatted = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(rounded));
  return rounded < 0 ? `(${formatted})` : formatted;
}

export function formatDeltaRu(delta: number, decimals = 1, suffix = ''): string {
  if (!Number.isFinite(delta) || Math.abs(delta) < 0.01) return `0${suffix}`;
  const sign = delta > 0 ? '+' : '−';
  const abs = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(delta));
  return `${sign}${abs}${suffix}`;
}
