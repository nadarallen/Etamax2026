/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS, like the other scripts */
const test = require('node:test');
const assert = require('node:assert/strict');
const { unsetGeneratedPasswords } = require('./2026-12-22-unset-generated-password');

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
