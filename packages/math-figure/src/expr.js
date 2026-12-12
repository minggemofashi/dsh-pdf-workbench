/**
 * A tiny expression compiler for `plot` specs.
 *
 * The model writes `sin(x)/x`, never code: the whole grammar is numbers, one
 * variable, `pi`/`e`, five operators, parentheses and a fixed function table.
 * Anything else is rejected by name before a single point is sampled, so a spec
 * can never run arbitrary JavaScript or Python.
 *
 * @module math-figure/expr
 */

/** Functions a plot expression may call, mapped to their implementation. */
const FUNCTIONS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  log: Math.log,
  ln: Math.log,
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  sign: Math.sign,
}

/** Constants that may appear by name. */
const CONSTANTS = { pi: Math.PI, e: Math.E }

/** Longest accepted expression; longer means the model is guessing. */
export const MAX_EXPRESSION = 160

/**
 * A rejected expression; the message names the token and the allowed table.
 */
export class ExpressionError extends Error {
  /**
   * @param {string} message - what is wrong.
   */
  constructor(message) {
    super(message)
    this.name = 'ExpressionError'
    this.code = 'bad_expression'
  }
}

/**
 * One lexical token; `kind` says which variant of `value` it carries.
 * @typedef {{ kind: 'number', value: number }
 *   | { kind: 'name', value: string }
 *   | { kind: 'operator', value: string }} Token
 */

/**
 * @param {string} source - one expression.
 * @param {readonly string[]} variables - variable names this type allows.
 * @returns {Token[]} tokens.
 */
function tokenize(source, variables) {
  /** @type {Token[]} */
  const tokens = []
  let index = 0
  while (index < source.length) {
    const character = source[index]
    if (/\s/u.test(character)) {
      index += 1
      continue
    }
    if (/[0-9.]/u.test(character)) {
      const match = /^\d*\.?\d+(?:[eE][+-]?\d+)?/u.exec(source.slice(index))
      if (match === null) throw new ExpressionError(`“${source.slice(index)}” 不是合法数字`)
      tokens.push({ kind: 'number', value: Number(match[0]) })
      index += match[0].length
      continue
    }
    if (/[A-Za-z]/u.test(character)) {
      const match = /^[A-Za-z]+/u.exec(source.slice(index))
      if (match === null) throw new ExpressionError(`“${source.slice(index)}” 不是合法名称`)
      tokens.push({ kind: 'name', value: match[0].toLowerCase() })
      index += match[0].length
      continue
    }
    if ('+-*/^()'.includes(character)) {
      tokens.push({ kind: 'operator', value: character })
      index += 1
      continue
    }
    throw new ExpressionError(`表达式里不能有 “${character}”；只允许数字、${variables.join('/')}、pi、e、+ - * / ^、括号和函数`)
  }
  return tokens
}

/**
 * Parse tokens into an AST with a recursive-descent parser.
 * @param {Token[]} tokens - token list.
 * @param {readonly string[]} variables - variable names this type allows.
 * @returns {object} AST node.
 */
function parse(tokens, variables) {
  let position = 0

  const peek = () => tokens[position]
  const eat = value => {
    const token = tokens[position]
    if (token === undefined || token.value !== value) return false
    position += 1
    return true
  }
  const expect = value => {
    if (!eat(value)) {
      const found = peek() === undefined ? '表达式结束' : `“${peek().value}”`
      throw new ExpressionError(`缺少 “${value}”，却遇到 ${found}`)
    }
  }

  const parseExpression = () => {
    let left = parseTerm()
    for (;;) {
      if (eat('+')) {
        left = { kind: 'binary', operator: '+', left, right: parseTerm() }
      } else if (eat('-')) {
        left = { kind: 'binary', operator: '-', left, right: parseTerm() }
      } else {
        return left
      }
    }
  }

  const parseTerm = () => {
    let left = parseUnary()
    for (;;) {
      if (eat('*')) {
        left = { kind: 'binary', operator: '*', left, right: parseUnary() }
      } else if (eat('/')) {
        left = { kind: 'binary', operator: '/', left, right: parseUnary() }
      } else {
        return left
      }
    }
  }

  const parseUnary = () => {
    if (eat('-')) return { kind: 'negate', operand: parseUnary() }
    if (eat('+')) return parseUnary()
    return parsePower()
  }

  const parsePower = () => {
    const base = parseAtom()
    if (eat('^')) return { kind: 'binary', operator: '^', left: base, right: parseUnary() }
    return base
  }

  const parseAtom = () => {
    const token = peek()
    if (token === undefined) throw new ExpressionError(`表达式不完整（末尾缺一个数或 ${variables[0]}）`)
    if (token.kind === 'number') {
      position += 1
      return { kind: 'number', value: token.value }
    }
    if (token.kind === 'name') {
      position += 1
      const name = token.value
      if (variables.includes(name)) return { kind: 'variable' }
      if (name in CONSTANTS) return { kind: 'number', value: CONSTANTS[name] }
      if (name in FUNCTIONS) {
        expect('(')
        const argument = parseExpression()
        expect(')')
        return { kind: 'call', name, argument }
      }
      throw new ExpressionError(
        `不认识的名称 “${name}”；可用函数：${Object.keys(FUNCTIONS).join('、')}，变量只有 ${variables.join('、')}，常量只有 pi 和 e`
      )
    }
    if (eat('(')) {
      const inner = parseExpression()
      expect(')')
      return inner
    }
    throw new ExpressionError(`“${token.value}” 出现在不该出现的位置`)
  }

  const ast = parseExpression()
  if (position !== tokens.length) {
    throw new ExpressionError(`表达式后面还有多余内容：“${tokens[position].value}”`)
  }
  return ast
}

/**
 * Evaluate one AST node at x.
 * @param {object} node - AST node.
 * @param {number} x - sample point.
 * @returns {number} value (may be NaN for an empty domain).
 */
function evaluate(node, x) {
  switch (node.kind) {
    case 'number':
      return node.value
    case 'variable':
      return x
    case 'negate':
      return -evaluate(node.operand, x)
    case 'call':
      return FUNCTIONS[node.name](evaluate(node.argument, x))
    case 'binary': {
      const left = evaluate(node.left, x)
      const right = evaluate(node.right, x)
      if (node.operator === '+') return left + right
      if (node.operator === '-') return left - right
      if (node.operator === '*') return left * right
      if (node.operator === '/') return left / right
      return left ** right
    }
    default:
      return Number.NaN
  }
}

/**
 * Compile one expression into a function of its argument.
 * @param {string} source - the expression.
 * @param {string | readonly string[]} [variables] - the variable name(s) this
 *   expression may use; `x` for `plot`, `t`/`theta` for polar and parametric.
 * @returns {{ source: string, evaluate: (x: number) => number }} compiled form.
 */
export function compileExpression(source, variables = 'x') {
  const allowed = Array.isArray(variables) ? variables : [variables]
  const text = String(source ?? '').trim()
  if (text === '') throw new ExpressionError('函数表达式不能为空')
  if (text.length > MAX_EXPRESSION) {
    throw new ExpressionError(`函数表达式太长（${text.length} > ${MAX_EXPRESSION} 字）`)
  }
  const ast = parse(tokenize(text, allowed), allowed)
  return {
    source: text,
    evaluate: x => evaluate(ast, x),
  }
}
