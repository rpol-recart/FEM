import {
  extractFormulaIdentifiers,
  FormulaToken,
  tokenizeFormula,
} from '../../shared/formula/tokenizer';
import { BACKEND_CONFIG } from '../config';

/**
 * Safe deterministic recursive-descent math expression evaluator (no eval / no Function).
 * Supports +, -, *, /, ^, parentheses, comparisons, and functions: min, max, abs, round, if, pow, clamp.
 * Hardened with own-property variable lookups, max expression length, and recursion depth guards.
 */

export { extractFormulaIdentifiers };

export function evaluateSafeFormula(
  expression: string,
  variables: Record<string, number>
): number {
  if (!expression || !expression.trim()) return 0;
  if (expression.length > BACKEND_CONFIG.maxFormulaLength) return 0;

  try {
    const tokens = tokenizeFormula(expression);
    let pos = 0;
    let depth = 0;

    const enter = (): void => {
      depth++;
      if (depth > BACKEND_CONFIG.maxFormulaRecursionDepth) {
        throw new Error('Formula recursion depth exceeded');
      }
    };
    const leave = (): void => {
      depth--;
    };

    const peek = (): FormulaToken => tokens[pos] ?? { type: 'EOF', value: '' };
    const consume = (): FormulaToken => tokens[pos++] ?? { type: 'EOF', value: '' };

    const parseComparison = (): number => {
      enter();
      try {
        let left = parseAdditive();
        while (
          peek().type === 'OP' &&
          ['>', '<', '>=', '<=', '==', '!='].includes(peek().value)
        ) {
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
      } finally {
        leave();
      }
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
      enter();
      try {
        let base = parseUnary();
        if (peek().type === 'OP' && peek().value === '^') {
          consume();
          const exp = parsePower();
          base = Math.pow(base, exp);
        }
        return base;
      } finally {
        leave();
      }
    };

    const parseUnary = (): number => {
      enter();
      try {
        if (peek().type === 'OP' && peek().value === '-') {
          consume();
          return -parseUnary();
        }
        if (peek().type === 'OP' && peek().value === '+') {
          consume();
          return parseUnary();
        }
        return parsePrimary();
      } finally {
        leave();
      }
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
        if (Object.prototype.hasOwnProperty.call(variables, name)) {
          const val = variables[name];
          return typeof val === 'number' && Number.isFinite(val) ? val : 0;
        }
        return 0;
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
