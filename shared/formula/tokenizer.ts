/**
 * Shared platform-agnostic formula lexer & identifier extractor.
 * Single source of truth used by both Backend calculation engine and Frontend formula presentation.
 */

export type FormulaTokenType = 'NUMBER' | 'IDENT' | 'OP' | 'LPAREN' | 'RPAREN' | 'COMMA' | 'EOF';

export interface FormulaToken {
  type: FormulaTokenType;
  value: string;
}

export const RESERVED_FORMULA_FUNCTIONS: ReadonlySet<string> = new Set([
  'min',
  'max',
  'abs',
  'round',
  'if',
  'pow',
  'clamp',
]);

export function tokenizeFormula(expr: string): FormulaToken[] {
  const tokens: FormulaToken[] = [];
  let i = 0;
  const len = expr.length;

  while (i < len) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < len && /[0-9.]/.test(expr[i])) {
        num += expr[i++];
      }
      tokens.push({ type: 'NUMBER', value: num });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < len && /[a-zA-Z0-9_]/.test(expr[i])) {
        ident += expr[i++];
      }
      tokens.push({ type: 'IDENT', value: ident });
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'COMMA', value: ',' });
      i++;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '>=' || two === '<=' || two === '==' || two === '!=') {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }
    if ('+-*/^<>'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }
    i++;
  }
  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

export function extractFormulaIdentifiers(expression: string): string[] {
  const tokens = tokenizeFormula(expression);
  const found = new Set<string>();
  for (const t of tokens) {
    if (t.type === 'IDENT' && !RESERVED_FORMULA_FUNCTIONS.has(t.value.toLowerCase())) {
      found.add(t.value);
    }
  }
  return Array.from(found);
}
