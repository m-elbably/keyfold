export interface EnvPair {
  key: string;
  value: string;
}

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/;
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };

export type EnvLineKind = 'blank' | 'comment' | 'pair' | 'continued' | 'invalid';

export interface EnvScan {
  lines: string[];
  /** One entry per line; 'continued' marks the later lines of a multi-line quoted value. */
  kinds: EnvLineKind[];
  /** Each pair with the index of the line it starts on. */
  pairs: (EnvPair & { line: number })[];
}

// Scans the common .env dialect: comments, `export`, single and double quotes
// (double quotes support \n \r \t \" \\ and may span lines). Lines that are not
// KEY=VALUE, blank or comments are 'invalid'.
export function scanDotenv(text: string): EnvScan {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const kinds: EnvLineKind[] = [];
  const pairs: EnvScan['pairs'] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = LINE.exec(lines[i]);
    if (!match) {
      const trimmed = lines[i].trim();
      kinds.push(!trimmed ? 'blank' : trimmed.startsWith('#') ? 'comment' : 'invalid');
      continue;
    }
    const start = i;
    kinds.push('pair');
    const key = match[1];
    let raw = match[2];
    let value: string;
    if (raw.startsWith('"')) {
      // Join following lines until the closing unescaped quote.
      while (!/^"(?:[^"\\]|\\.)*"/s.test(raw) && i + 1 < lines.length) {
        raw += `\n${lines[++i]}`;
        kinds.push('continued');
      }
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
    pairs.push({ key, value, line: start });
  }
  return { lines, kinds, pairs };
}

// Pairs only; pass `skipped` to collect the invalid lines.
export function parseDotenv(text: string, skipped?: string[]): EnvPair[] {
  const { lines, kinds, pairs } = scanDotenv(text);
  if (skipped) kinds.forEach((kind, i) => kind === 'invalid' && skipped.push(lines[i]));
  return pairs.map(({ key, value }) => ({ key, value }));
}

export function duplicateKeys(pairs: readonly EnvPair[]): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const { key } of pairs) (seen.has(key) ? dupes : seen).add(key);
  return [...dupes];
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

export interface EnvChanges {
  added: string[];
  changed: string[];
  removed: string[];
}

// What applying bulk-edit text would do to the fields, by key.
export function envFieldChanges(fields: readonly EnvField[], text: string): EnvChanges {
  const before = new Map(fields.filter(isBulkEditable).map((field) => [field.label, field.value]));
  const after = new Map(parseDotenv(text).map(({ key, value }) => [key, value]));
  const added: string[] = [];
  const changed: string[] = [];
  for (const [key, value] of after) {
    if (!before.has(key)) added.push(key);
    else if (before.get(key) !== value) changed.push(key);
  }
  return { added, changed, removed: [...before.keys()].filter((key) => !after.has(key)) };
}

// Import: adds the pairs as hidden fields; a field that already has the label gets the new value.
export function mergeEnvFields<T extends EnvField>(fields: readonly T[], text: string): { fields: T[]; changes: EnvChanges } {
  const next = [...fields];
  const added = new Set<string>();
  const changed = new Set<string>();
  for (const { key, value } of parseDotenv(text)) {
    const index = next.findIndex((field) => field.type !== 3 && field.label === key);
    if (index < 0) {
      added.add(key);
      next.push({ type: 1, label: key, value } as T);
    } else {
      if (!added.has(key) && next[index].value !== value) changed.add(key);
      next[index] = { ...next[index], value };
    }
  }
  return { fields: next, changes: { added: [...added], changed: [...changed], removed: [] } };
}
