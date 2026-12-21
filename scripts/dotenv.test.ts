import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateKeys, envFieldChanges, envFieldsText, mergeEnvFields, parseDotenv, replaceEnvFields, scanDotenv, toDotenv } from '../webapp/src/lib/dotenv';

test('parses comments, export, quotes and escapes', () => {
  const text = [
    '# comment',
    '',
    'export API_KEY=abc123 # trailing',
    "SINGLE='raw \\n kept'",
    'DOUBLE="line1\\nline2 \\"q\\""',
    'MULTI="a',
    'b"',
    'EMPTY=',
    'not a pair',
  ].join('\n');
  assert.deepEqual(parseDotenv(text), [
    { key: 'API_KEY', value: 'abc123' },
    { key: 'SINGLE', value: 'raw \\n kept' },
    { key: 'DOUBLE', value: 'line1\nline2 "q"' },
    { key: 'MULTI', value: 'a\nb' },
    { key: 'EMPTY', value: '' },
  ]);
});

test('toDotenv round-trips through parseDotenv', () => {
  const pairs = [
    { key: 'URL', value: 'postgres://u:p@host:5432/db' },
    { key: 'SPACES', value: 'has spaces = and # hash' },
    { key: 'QUOTES', value: `it's "quoted" \\ back` },
    { key: 'NEWLINES', value: 'a\nb\tc' },
    { key: 'EMPTY', value: '' },
  ];
  assert.deepEqual(parseDotenv(toDotenv(pairs)), pairs);
});

test('bulk edit replaces text and hidden fields and keeps the rest', () => {
  const fields = [
    { type: 0, label: 'REGION', value: 'eu-west-1' },
    { type: 1, label: 'API_KEY', value: 'old' },
    { type: 2, label: 'DEBUG', value: 'true' },
    { type: 0, label: 'Security question', value: 'pet' },
    { type: 1, label: 'GONE', value: 'x' },
  ];
  const text = envFieldsText(fields);
  assert.equal(text, 'REGION=eu-west-1\nAPI_KEY=old\nGONE=x');
  const { fields: next, invalid } = replaceEnvFields(fields, 'API_KEY="new value"\nREGION=eu-central-1\nNEW=1\nbad line\n# note');
  assert.deepEqual(invalid, ['bad line']);
  assert.deepEqual(next, [
    { type: 1, label: 'API_KEY', value: 'new value' },
    { type: 0, label: 'REGION', value: 'eu-central-1' },
    { type: 1, label: 'NEW', value: '1' },
    { type: 2, label: 'DEBUG', value: 'true' },
    { type: 0, label: 'Security question', value: 'pet' },
  ]);
  // Unchanged text gives back the same fields.
  assert.deepEqual(replaceEnvFields(fields, text).fields.map((f) => f.label), ['REGION', 'API_KEY', 'GONE', 'DEBUG', 'Security question']);
});

test('scan marks each line for the editor', () => {
  const scan = scanDotenv('# note\nA=1\n\nB="x\ny"\nbad\nA=2');
  assert.deepEqual(scan.kinds, ['comment', 'pair', 'blank', 'pair', 'continued', 'invalid', 'pair']);
  assert.deepEqual(scan.pairs.map((p) => p.line), [1, 3, 6]);
  assert.deepEqual(duplicateKeys(scan.pairs), ['A']);
});

test('change summary compares bulk text with the fields', () => {
  const fields = [
    { type: 0, label: 'KEEP', value: '1' },
    { type: 1, label: 'EDIT', value: 'old' },
    { type: 1, label: 'DROP', value: 'x' },
    { type: 2, label: 'FLAG', value: 'true' },
  ];
  assert.deepEqual(envFieldChanges(fields, 'KEEP=1\nEDIT=new\n# DROP=x\nNEW=y'), {
    added: ['NEW'],
    changed: ['EDIT'],
    removed: ['DROP'],
  });
  assert.deepEqual(envFieldChanges(fields, envFieldsText(fields)), { added: [], changed: [], removed: [] });
});

test('import adds new keys as hidden fields, updates known ones and removes nothing', () => {
  const fields = [
    { type: 0, label: 'REGION', value: 'eu' },
    { type: 1, label: 'KEY', value: 'old' },
    { type: 3, label: 'LINKED', value: '' },
  ];
  const { fields: next, changes } = mergeEnvFields(fields, 'KEY=new\nREGION=eu\nADD=1\nADD=2\nLINKED=x');
  assert.deepEqual(next, [
    { type: 0, label: 'REGION', value: 'eu' },
    { type: 1, label: 'KEY', value: 'new' },
    { type: 3, label: 'LINKED', value: '' },
    { type: 1, label: 'ADD', value: '2' },
    { type: 1, label: 'LINKED', value: 'x' },
  ]);
  assert.deepEqual(changes, { added: ['ADD', 'LINKED'], changed: ['KEY'], removed: [] });
});
