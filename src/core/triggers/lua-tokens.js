/** The words of a Lua 5.1 program, one after the other, as the Lua inside DCS cuts them. */

const RE_BLANK = /[ \t\v\f]+/y;
const RE_WORD = /[A-Za-z_][A-Za-z0-9_]*/y;
const RE_NUMBER = /[0-9.]+(?:[eE][+-]?)?[A-Za-z0-9_]*/y; // what Lua takes for one number, good or bad
const RE_GOOD_NUMBER = /^(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/;
const RE_SIGN = /\.\.\.|\.\.|==|~=|<=|>=|[-+*/%^#<>=(){}[\];:,.]/y;
const RE_LONG = /\[(=*)\[/y;
const RE_LINE_BREAK = /\r\n|\n\r|\n|\r/g;
const RE_TO_LINE_END = /[^\n\r]*/y;
const RE_PLAIN = { '"': /[^"\\\n\r]*/y, "'": /[^'\\\n\r]*/y };
const RE_ESCAPE = /\\(?:(\d{1,3})|\r\n|\n\r|[^])/y;
const KEYWORDS = new Set(
  'and break do else elseif end false for function if in local nil not or repeat return then true until while'.split(' '),
);

export const END_OF_FILE = '';

/** What is wrong with a program: `line`, and `why`, in the words of a programmer. `limit` names what there is too much of. */
export class ScriptError extends Error {
  constructor(line, why, limit = null) {
    super(`line ${line}: ${why}`);
    this.line = line;
    this.why = why;
    this.limit = limit;
  }
}

/**
 * Reads the words of a text. `kind` is `name`, `number`, `string`, END_OF_FILE, or the word itself for a sign or a keyword; `line` is
 * where the word ends, `lastLine` where the one before it did.
 */
export class Tokens {
  constructor(text) {
    this.text = text;
    this.at = 0;
    this.lineNow = 1;
    this.kind = '';
    this.value = '';
    this.line = 1;
    this.lastLine = 1;
    this.ahead = null;
    this.next();
  }

  /** Goes to the next word. */
  next() {
    this.lastLine = this.line;
    if (this.ahead) {
      ({ kind: this.kind, value: this.value, line: this.line } = this.ahead);
      this.ahead = null;
      return;
    }
    this.read();
  }

  /** The kind of the word after this one. */
  peek() {
    if (!this.ahead) {
      const { kind, value, line } = this;
      this.read();
      this.ahead = { kind: this.kind, value: this.value, line: this.line };
      Object.assign(this, { kind, value, line });
    }
    return this.ahead.kind;
  }

  fail(why, limit) {
    throw new ScriptError(this.line, why, limit);
  }

  read() {
    this.skipBlanks();
    const word = this.take(RE_WORD);
    if (word !== null) return this.found(KEYWORDS.has(word) ? word : 'name', word);
    const c = this.text[this.at] ?? '';
    if (c === '') return this.found(END_OF_FILE, 'end of file');
    if (c === '"' || c === "'") return this.readString(c);
    if (/\d/.test(c) || (c === '.' && /\d/.test(this.text[this.at + 1] ?? ''))) return this.readNumber();
    if (c === '[' && /[=[]/.test(this.text[this.at + 1] ?? '')) return this.readLongString();
    const sign = this.take(RE_SIGN);
    if (sign === null) this.failHere(`unexpected symbol near '${c}'`);
    return this.found(sign, sign);
  }

  found(kind, value) {
    this.kind = kind;
    this.value = value;
    this.line = this.lineNow;
  }

  failHere(why) {
    throw new ScriptError(this.lineNow, why);
  }

  take(pattern) {
    pattern.lastIndex = this.at;
    const match = pattern.exec(this.text);
    if (!match) return null;
    this.at = pattern.lastIndex;
    return match[0];
  }

  skipBlanks() {
    for (;;) {
      const c = this.text[this.at];
      if (c === '\n' || c === '\r') this.lineBreak();
      else if (c === '-' && this.text[this.at + 1] === '-') this.skipComment();
      else if (this.take(RE_BLANK) === null) return;
    }
  }

  lineBreak() {
    const pair = this.text.slice(this.at, this.at + 2);
    this.at += pair === '\r\n' || pair === '\n\r' ? 2 : 1;
    this.lineNow++;
  }

  skipComment() {
    this.at += 2;
    if (this.takeLong('comment') === null) this.take(RE_TO_LINE_END);
  }

  /** What two long brackets hold, or null if there are none here. */
  takeLong(what) {
    const open = this.take(RE_LONG);
    if (open === null) return null;
    const from = this.at,
      to = this.text.indexOf(open.replaceAll('[', ']'), from);
    if (to < 0) this.failHere(`unfinished long ${what}`);
    const inside = this.text.slice(from, to);
    if (open === '[[' && inside.includes('[[')) this.failHere("'[[' inside '[[ ]]'");
    this.at = to + open.length;
    this.lineNow += inside.match(RE_LINE_BREAK)?.length ?? 0;
    return inside;
  }

  readLongString() {
    const text = this.takeLong('string');
    if (text === null) this.failHere('invalid long string delimiter');
    this.found('string', text);
  }

  readString(quote) {
    const from = ++this.at;
    for (;;) {
      this.take(RE_PLAIN[quote]);
      const c = this.text[this.at];
      if (c === quote) break;
      if (c !== '\\' || this.at + 1 >= this.text.length) this.failHere('unfinished string');
      const escape = this.take(RE_ESCAPE);
      if (Number(/^\\(\d+)$/.exec(escape)?.[1] ?? 0) > 255) this.failHere('escape sequence too large');
      if (/[\n\r]/.test(escape)) this.lineNow++;
    }
    this.found('string', this.text.slice(from, this.at++));
  }

  readNumber() {
    const number = this.take(RE_NUMBER);
    if (!RE_GOOD_NUMBER.test(number)) this.failHere(`malformed number near '${number}'`);
    this.found('number', number);
  }
}
