import test from 'node:test';
import assert from 'node:assert/strict';
import { envFieldsText, parseDotenv, replaceEnvFields, toDotenv } from '../webapp/src/lib/dotenv';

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
