/** Is the whole name in the text, as words of their own? « SA-6 » is not in « SA-60 ». */
export function mentions(text, name) {
  const [where, what] = [text.toLowerCase(), name.toLowerCase()],
    isWord = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  for (let at = where.indexOf(what); at >= 0; at = where.indexOf(what, at + 1))
    if (!isWord(where[at - 1]) && !isWord(where[at + what.length])) return true;
  return false;
}
