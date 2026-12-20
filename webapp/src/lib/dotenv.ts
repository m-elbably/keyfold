export interface EnvPair {
  key: string;
  value: string;
}

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/;
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };

// Parses the common .env dialect: comments, `export`, single and double quotes
// (double quotes support \n \r \t \" \\ and may span lines). Lines that are not
// KEY=VALUE are skipped; pass `skipped` to collect those that are not blank or comments.
export function parseDotenv(text: string, skipped?: string[]): EnvPair[] {
  const pairs: EnvPair[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const match = LINE.exec(lines[i]);
    if (!match) {
      if (skipped && lines[i].trim() && !lines[i].trim().startsWith('#')) skipped.push(lines[i]);
      continue;
    }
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

interface EnvField {
  type: number;
  label: string;
  value: string;
}

// Text (0) and hidden (1) fields whose label works as a .env key; checkbox and linked fields,
// and labels like "Security question", are left out of bulk editing.
function isBulkEditable(field: EnvField): boolean {
  return (field.type === 0 || field.type === 1) && LINE.test(`${field.label}=`);
}

export function envFieldsText(fields: readonly EnvField[]): string {
  return toDotenv(fields.filter(isBulkEditable).map((field) => ({ key: field.label, value: field.value })));
}

// Bulk edit: the text becomes the full list of editable fields, in its order. A known label keeps
// its field (and type); a new one becomes a hidden field; a removed line removes its field.
// Fields outside bulk editing are kept, after them. Lines that are not KEY=VALUE are returned
// in `invalid`, so the caller can refuse to drop them silently.
export function replaceEnvFields<T extends EnvField>(fields: readonly T[], text: string): { fields: T[]; invalid: string[] } {
  const invalid: string[] = [];
  const editable = fields.filter(isBulkEditable);
  const next = parseDotenv(text, invalid).map(({ key, value }) => {
    const previous = editable.find((field) => field.label === key);
    return previous ? { ...previous, value } : ({ type: 1, label: key, value } as T);
  });
  return { fields: [...next, ...fields.filter((field) => !isBulkEditable(field))], invalid };
}
