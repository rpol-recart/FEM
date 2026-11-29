/**
 * Safe deterministic recursive-descent math expression evaluator (no eval / no Function).
 * Supports +, -, *, /, ^, parentheses, comparisons, and functions: min, max, abs, round, if, pow, clamp.
 */

type TokenType = 'NUMBER' | 'IDENT' | 'OP' | 'LPAREN' | 'RPAREN' | 'COMMA' | 'EOF';

interface Token {
  type: TokenType;
  value: string;
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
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
    // Two-character comparison operators
    const two = expr.slice(i, i + 2);
    if (['>=', '<=', '==', '!='].includes(two)) {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }
    if ('+-*/^<>'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }
    // Skip unknown characters safely
    i++;
  }
  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

export function evaluateSafeFormula(
  expression: string,
  variables: Record<string, number>
): number {
  if (!expression || !expression.trim()) return 0;
  try {
    const tokens = tokenize(expression);
    let pos = 0;

    const peek = (): Token => tokens[pos] ?? { type: 'EOF', value: '' };
    const consume = (): Token => tokens[pos++] ?? { type: 'EOF', value: '' };

    const parseComparison = (): number => {
      let left = parseAdditive();
      while (peek().type === 'OP' && ['>', '<', '>=', '<=', '==', '!='].includes(peek().value)) {
        const op = consume().value;
        const right = parseAdditive();
        if (op === '>') left = left > right ? 1 : 0;
        else if (op === '<') left = left < right ? 1 : 0;
        else if (op === '>=') left = left >= right ? 1 : 0;
        else if (op === '<=') left = left <= right ? 1 : 0;
        else if (op === '==') left = Math.abs(left - right) < 1e-9 ? 1 : 0;
        else if (op === '!=') left = Math.abs(left - right) >= 1e-9 ? 1 : 0;
      }
      return left;
    };

    const parseAdditive = (): number => {
      let left = parseMultiplicative();
      while (peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = parseMultiplicative();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseMultiplicative = (): number => {
      let left = parsePower();
      while (peek().type === 'OP' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value;
        const right = parsePower();
        if (op === '*') left = left * right;
        else left = Math.abs(right) < 1e-12 ? 0 : left / right;
      }
      return left;
    };

    const parsePower = (): number => {
      let base = parseUnary();
      if (peek().type === 'OP' && peek().value === '^') {
        consume();
        const exp = parsePower();
        base = Math.pow(base, exp);
      }
      return base;
    };

    const parseUnary = (): number => {
      if (peek().type === 'OP' && peek().value === '-') {
        consume();
        return -parseUnary();
      }
      if (peek().type === 'OP' && peek().value === '+') {
        consume();
        return parseUnary();
      }
      return parsePrimary();
    };

    const parsePrimary = (): number => {
      const tok = peek();
      if (tok.type === 'NUMBER') {
        consume();
        const n = parseFloat(tok.value);
        return Number.isFinite(n) ? n : 0;
      }
      if (tok.type === 'IDENT') {
        consume();
        const name = tok.value;
        // Function call
        if (peek().type === 'LPAREN') {
          consume();
          const args: number[] = [];
          if (peek().type !== 'RPAREN') {
            args.push(parseComparison());
            while (peek().type === 'COMMA') {
              consume();
              args.push(parseComparison());
            }
          }
          if (peek().type === 'RPAREN') consume();
          const fn = name.toLowerCase();
          if (fn === 'max') return args.length ? Math.max(...args) : 0;
          if (fn === 'min') return args.length ? Math.min(...args) : 0;
          if (fn === 'abs') return Math.abs(args[0] ?? 0);
          if (fn === 'round') {
            const digits = args[1] ?? 0;
            const factor = Math.pow(10, digits);
            return Math.round((args[0] ?? 0) * factor) / factor;
          }
          if (fn === 'pow') return Math.pow(args[0] ?? 0, args[1] ?? 1);
          if (fn === 'if') return (args[0] ?? 0) !== 0 ? (args[1] ?? 0) : (args[2] ?? 0);
          if (fn === 'clamp') {
            const v = args[0] ?? 0;
            const lo = args[1] ?? 0;
            const hi = args[2] ?? v;
            return Math.min(Math.max(v, lo), hi);
          }
          return 0;
        }
        return variables[name] ?? 0;
      }
      if (tok.type === 'LPAREN') {
        consume();
        const val = parseComparison();
        if (peek().type === 'RPAREN') consume();
        return val;
      }
      return 0;
    };

    const result = parseComparison();
    return Number.isFinite(result) ? result : 0;
  } catch {
    return 0;
  }
}

export function extractFormulaIdentifiers(expression: string): string[] {
  const reserved = new Set(['min', 'max', 'abs', 'round', 'if', 'pow', 'clamp']);
  const tokens = tokenize(expression);
  const found = new Set<string>();
  for (const t of tokens) {
    if (t.type === 'IDENT' && !reserved.has(t.value.toLowerCase())) {
      found.add(t.value);
    }
  }
  return Array.from(found);
}

export interface FormulaChip {
  kind: 'var' | 'op' | 'fn' | 'num';
  raw: string;
  label: string;
}

const BUILTIN_VAR_LABELS: Record<string, string> = {
  volume: 'Объем выпуска',
  revenue: 'Выручка',
  inflationFactor: 'Индекс инфляции',
  rampUp: 'Загрузка линий',
  q: '№ квартала',
};

const FN_LABELS: Record<string, string> = {
  max: 'МАКС',
  min: 'МИН',
  if: 'ЕСЛИ',
  round: 'ОКРУГЛ',
  abs: 'МОДУЛЬ',
  pow: 'СТЕПЕНЬ',
};

export function formulaToReadableChips(
  expression: string,
  paramNames: Record<string, string>
): FormulaChip[] {
  const tokens = tokenize(expression);
  const chips: FormulaChip[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'EOF') break;

    if (t.type === 'IDENT') {
      const next = tokens[i + 1];
      if (next && next.type === 'LPAREN') {
        chips.push({
          kind: 'fn',
          raw: t.value,
          label: FN_LABELS[t.value.toLowerCase()] ?? t.value.toUpperCase(),
        });
      } else {
        chips.push({
          kind: 'var',
          raw: t.value,
          label: paramNames[t.value] ?? BUILTIN_VAR_LABELS[t.value] ?? t.value,
        });
      }
    } else if (t.type === 'NUMBER') {
      chips.push({ kind: 'num', raw: t.value, label: t.value });
    } else if (t.type === 'OP') {
      const prettyOp =
        t.value === '*' ? '×' : t.value === '/' ? '÷' : t.value === '-' ? '−' : t.value;
      chips.push({ kind: 'op', raw: t.value, label: prettyOp });
    } else if (t.type === 'LPAREN' || t.type === 'RPAREN' || t.type === 'COMMA') {
      chips.push({ kind: 'op', raw: t.value, label: t.value });
    }
  }
  return chips;
}
