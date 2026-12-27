/** The words of a Lua text, one after the other. `lua.js` makes the tables. */

const RE_NUMBER = /0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const RE_NAME = /[A-Za-z_]\w*/y;
const RE_LONG_BRACKET = /\[(=*)\[/y;
const ESCAPES = { a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
const KEYWORDS = /^(?:and|break|do|else|elseif|end|for|function|if|in|local|not|or|repeat|return|then|until|while)$/;

/** A text that is not a Lua table of data. `line` counts from 1. */
export class LuaError extends Error {
  constructor(why, line) {
    super(`line ${line}: ${why}`);
    this.name = 'LuaError';
    this.why = why;
    this.line = line;
  }
}

/** Reads the words of a Lua text, one after the other, from `at`. */
export class Reader {
  constructor(text, at) {
    this.text = text;
    this.at = at;
  }

  fail(why, at = this.at) {
    let line = 1;
    for (let i = this.text.indexOf('\n'); i >= 0 && i < at; i = this.text.indexOf('\n', i + 1)) line++;
    throw new LuaError(why, line);
  }

  match(pattern) {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.text);
    if (found) this.at = pattern.lastIndex;
    return found;
  }

  /** The name that starts here, or undefined. */
  word() {
    return this.match(RE_NAME)?.[0];
  }

  /** Goes past the spaces and the comments, and gives the code of the next character (NaN at the end). */
  next() {
    const { text } = this;
    for (;;) {
      const c = text.charCodeAt(this.at);
      if (c === 32 || (c >= 9 && c <= 13)) this.at++;
      else if (c === 45 && text.charCodeAt(this.at + 1) === 45) this.comment();
      else return c;
    }
  }

  comment() {
    this.at += 2;
    const open = this.match(RE_LONG_BRACKET);
    if (open) this.longEnd(open[1]);
    else {
      const end = this.text.indexOf('\n', this.at);
      this.at = end < 0 ? this.text.length : end;
    }
  }

  /** The end of a long bracket: `level` is the run of = between its two brackets. */
  longEnd(level) {
    const from = this.at,
      close = `]${level}]`,
      end = this.text.indexOf(close, from);
    if (end < 0) this.fail('a long text or a comment does not end', from);
    this.at = end + close.length;
    return this.text.slice(from, end);
  }

  string() {
    const { text } = this,
      from = this.at++,
      closing = text.charCodeAt(from);
    let out = '',
      plain = this.at;
    for (;;) {
      const c = text.charCodeAt(this.at);
      if (c === closing) return out + text.slice(plain, this.at++);
      if (Number.isNaN(c) || c === 10 || c === 13) this.fail('a text does not end on its line', from);
      if (c === 92) {
        out += text.slice(plain, this.at++) + this.escape();
        plain = this.at;
      } else this.at++;
    }
  }

  escape() {
    const { text } = this,
      c = text[this.at];
    if (c >= '0' && c <= '9') return this.bytes();
    this.at++;
    if (c === '\r' || c === '\n') {
      if (c === '\r' && text[this.at] === '\n') this.at++;
      return '\n';
    }
    return ESCAPES[c] ?? c ?? this.fail('a text does not end');
  }

  /** A run of \ddd, which name bytes: those of a UTF-8 character come back as that character, the others are kept apart (see `quote`). */
  bytes() {
    const found = [];
    for (;;) {
      const digits = /^\d{1,3}/.exec(this.text.slice(this.at, this.at + 3))[0];
      if (Number(digits) > 255) this.fail('a character number is over 255');
      found.push(Number(digits));
      this.at += digits.length;
      const again = this.text[this.at + 1];
      if (this.text[this.at] !== '\\' || !(again >= '0' && again <= '9')) return textOfBytes(found);
      this.at++;
    }
  }

  number() {
    const from = this.at,
      found = this.match(RE_NUMBER);
    if (!found || /[\w.]/.test(this.text[this.at] ?? '')) this.fail('this is not a number', from);
    const value = Number(found[0]);
    if (!Number.isFinite(value)) this.fail('a number is too large', from);
    return value;
  }

  /** Anything but a table. A bare name is a variable that nobody set, so its value is nil: undefined here. */
  scalar(c) {
    if (c === 34 || c === 39) return this.string();
    if ((c >= 48 && c <= 57) || c === 46) return this.number();
    if (c === 45) {
      this.at++;
      this.next();
      return -this.number();
    }
    const long = c === 91 && this.match(RE_LONG_BRACKET);
    if (long) return this.longEnd(long[1]).replace(/\r\n?/g, '\n').replace(/^\n/, '');
    const word = this.word();
    if (word === 'true' || word === 'false') return word === 'true';
    if (!word || KEYWORDS.test(word)) this.fail('a value is missing or is not data');
    return undefined;
  }

  /** The key of the entry that starts here, or undefined for a value without one. */
  key(c) {
    const { text, at } = this;
    if (c === 91 && text[at + 1] !== '[' && text[at + 1] !== '=') {
      this.at++;
      const key = this.scalar(this.next());
      if (key === undefined) this.fail('a key has no value', at);
      if (this.next() !== 93) this.fail('a key has no closing bracket', at);
      this.at++;
      this.equals();
      return key;
    }
    const word = this.word();
    if (word && this.next() === 61) {
      this.at++;
      return word;
    }
    this.at = at;
    return undefined;
  }

  equals() {
    if (this.next() !== 61) this.fail('= is missing after a key');
    this.at++;
  }

  /** Goes past a separator; false if there is none. */
  separator() {
    const c = this.next();
    if (c !== 44 && c !== 59) return false;
    this.at++;
    return true;
  }
}

function textOfBytes(bytes) {
  let out = '',
    i = 0;
  while (i < bytes.length) {
    const lead = bytes[i],
      length = lead < 0x80 ? 1 : lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 0;
    const character = length ? utf8(bytes.slice(i, i + length)) : null;
    // the low surrogates U+DC80..U+DCFF stand for the bytes that are no character, as Python does: they are written back as \ddd
    out += character ?? String.fromCharCode(0xdc00 + lead);
    i += character === null ? 1 : length;
  }
  return out;
}

function utf8(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}
