export interface EnvPair {
  key: string;
  value: string;
}

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/;
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };

// Parses the common .env dialect: comments, `export`, single and double quotes
// (double quotes support \n \r \t \" \\ and may span lines). Lines that are not
// KEY=VALUE are skipped.
export function parseDotenv(text: string): EnvPair[] {
  const pairs: EnvPair[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const match = LINE.exec(lines[i]);
    if (!match) continue;
    const key = match[1];
    let raw = match[2];
    let value: string;
    if (raw.startsWith('"')) {
      // Join following lines until the closing unescaped quote.
      while (!/^"(?:[^"\\]|\\.)*"/s.test(raw) && i + 1 < lines.length) raw += `\n${lines[++i]}`;
      const quoted = /^"((?:[^"\\]|\\.)*)"/s.exec(raw);
      value = quoted
        ? quoted[1].replace(/\\(.)/gs, (all, ch: string) => ESCAPES[ch] ?? all)
        : raw.slice(1);
    } else if (raw.startsWith("'")) {
      const end = raw.indexOf("'", 1);
      value = end > 0 ? raw.slice(1, end) : raw.slice(1);
    } else {
      value = raw.replace(/\s+#.*$/, '').trim();
    }
    pairs.push({ key, value });
  }
  return pairs;
}

export function toDotenv(pairs: readonly EnvPair[]): string {
  return pairs
    .map(({ key, value }) => {
      if (/^[A-Za-z0-9_./:@+,-]*$/.test(value)) return `${key}=${value}`;
      const escaped = value.replace(/[\\"\n\r\t]/g, (ch) => ({ '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' })[ch]!);
      return `${key}="${escaped}"`;
    })
    .join('\n');
}
