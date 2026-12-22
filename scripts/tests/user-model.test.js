/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS, like the other scripts */
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts');

const User = loadTs('src/models/User.ts').default;

// Reproduction with a database: insert a user carrying generatedPassword through the native
// driver; User.findOne().lean() must not return the field.
test('legacy plain-text field is excluded from queries by default', () => {
    assert.equal(User.schema.path('generatedPassword').options.select, false);
});

test('writes to the legacy field are discarded', () => {
    const user = new User({ name: 'n', email: 'n@example.invalid', generatedPassword: 'p' });
    assert.equal(user.toObject().generatedPassword, undefined);
    user.generatedPassword = 'q';
    assert.equal(user.toObject().generatedPassword, undefined);
});
