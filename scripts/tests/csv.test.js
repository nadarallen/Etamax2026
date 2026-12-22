/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS, like the other scripts */
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts');

const { toCsvCell, toCsvRow } = loadTs('src/lib/csv.ts');

test('quotes, commas and newlines stay inside one cell', () => {
    assert.equal(toCsvCell('a"b'), '"a""b"');
    assert.equal(toCsvCell('a,b'), '"a,b"');
    assert.equal(toCsvCell('a\r\nb'), '"a\r\nb"');
});

test('formula prefixes are neutralised', () => {
    for (const lead of ['=', '+', '-', '@', '\t', '\r']) {
        assert.equal(toCsvCell(`${lead}1+1`), `"'${lead}1+1"`);
    }
    assert.equal(toCsvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
});

test('ordinary and missing values', () => {
    assert.equal(toCsvRow(['Asha', 'a@example.invalid', 7, undefined, null]), '"Asha","a@example.invalid","7","",""');
});
