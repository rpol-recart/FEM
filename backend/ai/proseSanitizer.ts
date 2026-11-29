/**
 * Strips accidental raw Latin variable tokens (inflationFactor, revenue, volume, rampUp, snake_case IDs)
 * from human-facing Russian prose (reply, title, rationale, parameter names) while leaving
 * formula/targetId fields untouched for the deterministic calculation engine.
 */
export function sanitizeParamName(raw: string): string {
  return raw
    .replace(/\s*\([a-z][a-z0-9_]{1,}\)\s*$/i, '')
    .replace(/\s*—\s*[\d.,]+\s*[%₽а-яА-Я./\s]*$/u, '')
    .trim();
}

export function sanitizeRussianProse(
  text: string,
  extraParamNames?: Record<string, string>
): string {
  if (!text) return text;
  let out = text
    .replace(/(коэффициент[а-я]*|индекс[а-я]*)\s+[`«"]?inflationFactor[`»"]?/gi, '$1 инфляции')
    .replace(/(выручк[а-я]*)\s+[`«"]?revenue[`»"]?/gi, '$1')
    .replace(/(об[ъь][её]м[а-я]*)\s+[`«"]?volume[`»"]?/gi, '$1')
    .replace(/(загрузк[а-я]*)\s+[`«"]?rampUp[`»"]?/gi, '$1')
    .replace(/[`«"]?\binflationFactor\b[`»"]?/g, 'индекс инфляции')
    .replace(/[`«"]?\brampUp\b[`»"]?/g, 'загрузка мощностей')
    .replace(/[`«"]?\brevenue\b[`»"]?/g, 'выручка')
    .replace(/[`«"]?\bvolume\b[`»"]?/g, 'объём выпуска')
    .replace(/\s*\([a-z][a-z0-9_]{2,}\)/g, '');

  if (extraParamNames) {
    for (const [id, ruName] of Object.entries(extraParamNames)) {
      if (!/^[a-z][a-z0-9_]{2,}$/i.test(id) || !ruName) continue;
      const re = new RegExp(`[\`«"]?\\b${id}\\b[\`»"]?`, 'g');
      out = out.replace(re, `«${ruName}»`);
    }
  }
  return out;
}
