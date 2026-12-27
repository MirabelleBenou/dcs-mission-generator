/**
 * What the core says when it will not do something: a code that the screen turns into a sentence, and the values that go into it.
 * Never a sentence here.
 */
export class Refusal extends Error {
  /**
   * @param {string} code
   * @param {object} [params]  plain JSON
   */
  constructor(code, params = {}) {
    super(`${code} ${JSON.stringify(params)}`);
    this.name = 'Refusal';
    this.code = code;
    this.params = params;
  }
}
