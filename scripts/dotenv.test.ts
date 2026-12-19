import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDotenv, toDotenv } from '../webapp/src/lib/dotenv';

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
