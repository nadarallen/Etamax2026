/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS, like the other scripts */
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveDryRun, unsetGeneratedPasswords } = require('./2026-12-22-unset-generated-password');

function fakeCollection(count) {
    const calls = [];
    return {
        calls,
        countDocuments: async filter => {
            calls.push(['countDocuments', filter]);
            return count;
        },
        updateMany: async (filter, update) => {
            calls.push(['updateMany', filter, update]);
            return { matchedCount: count, modifiedCount: count };
        },
    };
}

const FILTER = { generatedPassword: { $exists: true } };

test('dry run only counts', async () => {
    const users = fakeCollection(3);
    assert.deepEqual(await unsetGeneratedPasswords(users, { dryRun: true }), { matched: 3, modified: 0 });
    assert.deepEqual(users.calls, [['countDocuments', FILTER]]);
});

test('apply unsets the field on matching users', async () => {
    const users = fakeCollection(2);
    assert.deepEqual(await unsetGeneratedPasswords(users, { dryRun: false }), { matched: 2, modified: 2 });
    assert.deepEqual(users.calls, [['updateMany', FILTER, { $unset: { generatedPassword: '' } }]]);
});

test('writes only with an explicit --apply', () => {
    assert.equal(resolveDryRun([], {}), true);
    assert.equal(resolveDryRun(['--dry-run'], {}), true);
    assert.equal(resolveDryRun(['--apply'], {}), false);
    assert.equal(resolveDryRun(['--apply', '--dry-run'], {}), true);
});

test('npm swallowing --dry-run never writes', () => {
    assert.equal(resolveDryRun([], { npm_config_dry_run: 'true' }), true);
    assert.equal(resolveDryRun(['--apply'], { npm_config_dry_run: 'true' }), true);
});

test('unknown arguments are refused', () => {
    assert.throws(() => resolveDryRun(['--aply'], {}), /Unknown argument/);
});
