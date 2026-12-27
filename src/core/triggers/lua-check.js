/**
 * Is this text a program that the Lua 5.1 inside DCS takes? It is read, never run. DCS says nothing when it refuses a script: the mission
 * starts without it. The rules and the limits are those of Lua's own reader, down to the ones that look odd.
 */
import { END_OF_FILE, ScriptError, Tokens } from './lua-tokens.js';

const MAX_LOCALS = 200,
  MAX_UPVALUES = 60,
  MAX_LEVELS = 199; // Lua says 200, and the call that loads the script is one of them
const BLOCK_ENDS = new Set(['else', 'elseif', 'end', 'until', END_OF_FILE]);
const VALUES = new Set(['number', 'string', 'nil', 'true', 'false']);
const UNARY = new Set(['not', '-', '#']),
  UNARY_PRIORITY = 8;
/** How tightly each sign holds what is on its left and on its right. */
const PRIORITY = new Map(
  Object.entries({
    or: [1, 1],
    and: [2, 2],
    '<': [3, 3],
    '>': [3, 3],
    '<=': [3, 3],
    '>=': [3, 3],
    '~=': [3, 3],
    '==': [3, 3],
    '..': [5, 4],
    '+': [6, 6],
    '-': [6, 6],
    '*': [7, 7],
    '/': [7, 7],
    '%': [7, 7],
    '^': [10, 9],
  }),
);
/** The libraries that DCS closes to missions, unless the owner of the machine has opened them. */
const CLOSED = new Set(['os', 'io', 'lfs', 'require', 'package', 'loadlib']);

/**
 * @param {string} text
 * @returns {{ ok: true, closed: { name: string, line: number }[] } | { ok: false, line: number, why: string, limit: string | null }}
 *   `closed`: the closed libraries that it calls, and where it first does
 */
export function checkLua(text) {
  try {
    return { ok: true, closed: new Program(text).read() };
  } catch (error) {
    if (!(error instanceof ScriptError)) throw error;
    return { ok: false, line: error.line, why: error.why, limit: error.limit };
  }
}

class Program {
  constructor(text) {
    this.tokens = new Tokens(text);
    this.scope = null;
    this.levels = 0;
    this.closed = new Map();
  }

  read() {
    this.openFunction(true);
    this.block();
    if (!this.is(END_OF_FILE)) this.unexpected();
    return [...this.closed].map(([name, line]) => ({ name, line }));
  }

  // -------------------------------------------------------------- words

  is(kind) {
    return this.tokens.kind === kind;
  }

  skip(kind) {
    if (!this.is(kind)) return false;
    this.tokens.next();
    return true;
  }

  expect(kind) {
    if (!this.skip(kind)) this.tokens.fail(`'${kind}' expected near '${this.tokens.value}'`);
  }

  name() {
    const { value } = this.tokens;
    this.expect('name');
    return value;
  }

  unexpected() {
    this.tokens.fail(`unexpected symbol near '${this.tokens.value}'`);
  }

  deeper(read) {
    if (++this.levels > MAX_LEVELS) this.tokens.fail('too many syntax levels', 'levels');
    read();
    this.levels--;
  }

  // -------------------------------------------------------------- names

  openFunction(takesMore) {
    this.scope = { outer: this.scope, locals: [], upvalues: new Set(), takesMore, loops: 0 };
  }

  addLocals(names) {
    const { locals } = this.scope;
    locals.push(...names);
    if (locals.length > MAX_LOCALS) this.tokens.fail(`more than ${MAX_LOCALS} local variables`, 'locals');
  }

  /** Runs `read`, then forgets the locals it added. */
  scoped(read) {
    const { locals } = this.scope,
      { length } = locals;
    read();
    locals.length = length;
  }

  use(name) {
    if (!this.reaches(this.scope, name) && CLOSED.has(name) && !this.closed.has(name)) this.closed.set(name, this.tokens.line);
  }

  /** Is the name a local here, or one of a function around, which every function on the way then holds? */
  reaches(scope, name) {
    if (!scope) return false;
    if (scope.locals.includes(name) || scope.upvalues.has(name)) return true;
    if (!this.reaches(scope.outer, name)) return false;
    scope.upvalues.add(name);
    if (scope.upvalues.size > MAX_UPVALUES) this.tokens.fail(`more than ${MAX_UPVALUES} upvalues`, 'upvalues');
    return true;
  }

  // -------------------------------------------------------------- statements

  block() {
    this.deeper(() => this.scoped(() => this.statements()));
  }

  statements() {
    while (!BLOCK_ENDS.has(this.tokens.kind)) {
      const last = this.statement();
      this.skip(';');
      if (last) return;
    }
  }

  /** Reads one statement. True for the ones that must be the last of their block. */
  statement() {
    const { kind } = this.tokens;
    if (kind === 'return' || kind === 'break') {
      this.tokens.next();
      if (kind === 'break' && !this.scope.loops) this.tokens.fail('no loop to break');
      if (kind === 'return' && !BLOCK_ENDS.has(this.tokens.kind) && !this.is(';')) this.expressions();
      return true;
    }
    const read = STATEMENTS[kind];
    if (!read) this.assignmentOrCall();
    else {
      this.tokens.next();
      read.call(this);
    }
    return false;
  }

  ifStatement() {
    do {
      this.expression();
      this.expect('then');
      this.block();
    } while (this.skip('elseif'));
    if (this.skip('else')) this.block();
    this.expect('end');
  }

  loop() {
    this.scope.loops++;
    this.block();
    this.scope.loops--;
  }

  whileStatement() {
    this.expression();
    this.expect('do');
    this.loop();
    this.expect('end');
  }

  doStatement() {
    this.block();
    this.expect('end');
  }

  /** The condition of a repeat sees the locals of its block. */
  repeatStatement() {
    this.scoped(() => {
      this.scope.loops++;
      this.deeper(() => this.statements());
      this.scope.loops--;
      this.expect('until');
      this.expression();
    });
  }

  /** Lua keeps three locals of its own for each loop. */
  forStatement() {
    const names = [this.name()];
    if (this.skip('=')) {
      this.expression();
      this.expect(',');
      this.expression();
      if (this.skip(',')) this.expression();
    } else {
      while (this.skip(',')) names.push(this.name());
      this.expect('in');
      this.expressions();
    }
    this.expect('do');
    this.scoped(() => {
      this.addLocals(['(for)', '(for)', '(for)', ...names]);
      this.loop();
    });
    this.expect('end');
  }

  functionStatement() {
    this.use(this.name());
    while (this.skip('.')) this.name();
    const method = this.skip(':');
    if (method) this.name();
    this.functionBody(method);
  }

  localStatement() {
    if (this.skip('function')) {
      this.addLocals([this.name()]);
      this.functionBody(false);
      return;
    }
    const names = [this.name()];
    while (this.skip(',')) names.push(this.name());
    if (this.skip('=')) this.expressions();
    this.addLocals(names);
  }

  assignmentOrCall() {
    let what = this.suffixed();
    if (what === 'call') return;
    while (this.skip(',')) what = what === 'variable' ? this.suffixed() : this.tokens.fail('syntax error');
    if (what !== 'variable') this.tokens.fail(`syntax error near '${this.tokens.value}'`);
    this.expect('=');
    this.expressions();
  }

  // -------------------------------------------------------------- expressions

  functionBody(method) {
    const names = method ? ['self'] : [];
    let takesMore = false;
    this.expect('(');
    while (!this.is(')')) {
      takesMore = this.skip('...');
      if (takesMore) break;
      names.push(this.name());
      if (!this.skip(',')) break;
      if (this.is(')')) this.unexpected();
    }
    this.expect(')');
    this.openFunction(takesMore);
    this.addLocals(takesMore ? [...names, 'arg'] : names);
    this.block();
    this.scope = this.scope.outer;
    this.expect('end');
  }

  expressions() {
    do this.expression();
    while (this.skip(','));
  }

  /** An expression whose signs all hold tighter than `limit`. */
  expression(limit = 0) {
    this.deeper(() => {
      if (UNARY.has(this.tokens.kind)) {
        this.tokens.next();
        this.expression(UNARY_PRIORITY);
      } else this.simple();
      for (let sign = PRIORITY.get(this.tokens.kind); sign && sign[0] > limit; sign = PRIORITY.get(this.tokens.kind)) {
        this.tokens.next();
        this.expression(sign[1]);
      }
    });
  }

  simple() {
    if (VALUES.has(this.tokens.kind)) this.tokens.next();
    else if (this.is('{')) this.table();
    else if (this.skip('function')) this.functionBody(false);
    else if (this.is('...')) {
      if (!this.scope.takesMore) this.tokens.fail("cannot use '...' outside a vararg function");
      this.tokens.next();
    } else this.suffixed();
  }

  table() {
    this.expect('{');
    while (!this.is('}')) {
      if (this.skip('[')) {
        this.expression();
        this.expect(']');
        this.expect('=');
      } else if (this.is('name') && this.tokens.peek() === '=') {
        this.tokens.next();
        this.tokens.next();
      }
      this.expression();
      if (!this.skip(',') && !this.skip(';')) break;
    }
    this.expect('}');
  }

  /** A name or a bracket, and what follows it. Says what it ends as: `variable` can be given a value, `call` can stand alone. */
  suffixed() {
    let what = this.primary();
    for (;;) {
      if (this.skip('.')) {
        this.name();
        what = 'variable';
      } else if (this.skip('[')) {
        this.expression();
        this.expect(']');
        what = 'variable';
      } else if (this.skip(':')) {
        this.name();
        this.callArguments();
        what = 'call';
      } else if (this.is('(') || this.is('string') || this.is('{')) {
        this.callArguments();
        what = 'call';
      } else return what;
    }
  }

  primary() {
    if (this.is('name')) {
      this.use(this.tokens.value);
      this.tokens.next();
      return 'variable';
    }
    if (!this.skip('(')) this.unexpected();
    this.expression();
    this.expect(')');
    return 'value';
  }

  callArguments() {
    const { line, lastLine } = this.tokens;
    if (this.skip('string')) return;
    if (this.is('{')) {
      this.table();
      return;
    }
    if (this.is('(') && line !== lastLine) this.tokens.fail('ambiguous syntax (function call x new statement)');
    if (!this.skip('(')) this.tokens.fail(`function arguments expected near '${this.tokens.value}'`);
    if (!this.is(')')) this.expressions();
    this.expect(')');
  }
}

const STATEMENTS = {
  if: Program.prototype.ifStatement,
  while: Program.prototype.whileStatement,
  do: Program.prototype.doStatement,
  for: Program.prototype.forStatement,
  repeat: Program.prototype.repeatStatement,
  function: Program.prototype.functionStatement,
  local: Program.prototype.localStatement,
};
