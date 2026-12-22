/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS, like the other scripts */
/**
 * One-off, idempotent migration: removes the legacy plain-text `generatedPassword`
 * field from every user document.
 *
 *   MONGODB_URI=... npm run migrate:unset-generated-password -- --dry-run   (count only)
 *   MONGODB_URI=... npm run migrate:unset-generated-password                (apply)
 *
 * The URI is read from the environment only; no .env file is loaded.
 */
const mongoose = require('mongoose');

const FILTER = { generatedPassword: { $exists: true } };

// Uses the native collection: the app schema no longer declares the field,
// so a Mongoose strict-mode update would silently drop the $unset.
async function unsetGeneratedPasswords(users, { dryRun }) {
    if (dryRun) {
        return { matched: await users.countDocuments(FILTER), modified: 0 };
    }

    const res = await users.updateMany(FILTER, { $unset: { generatedPassword: '' } });
    return { matched: res.matchedCount, modified: res.modifiedCount };
}

async function main(args) {
    // Refuse unknown arguments so a mistyped --dry-run cannot write.
    const unknown = args.filter(arg => arg !== '--dry-run');
    if (unknown.length > 0) {
        throw new Error(`Unknown argument(s): ${unknown.join(' ')}. Only --dry-run is supported.`);
    }
    const dryRun = args.includes('--dry-run');

    const uri = process.env.MONGODB_URI;
    if (!uri) {
        throw new Error('MONGODB_URI is not set');
    }

    await mongoose.connect(uri);
    try {
        const { db } = mongoose.connection;
        const { matched, modified } = await unsetGeneratedPasswords(db.collection('users'), { dryRun });
        console.log(dryRun
            ? `[dry-run] database "${db.databaseName}": ${matched} user(s) have generatedPassword. Nothing changed.`
            : `database "${db.databaseName}": removed generatedPassword from ${modified} of ${matched} matching user(s).`);
    } finally {
        await mongoose.disconnect();
    }
}

if (require.main === module) {
    main(process.argv.slice(2)).catch(error => {
        console.error('Migration failed:', error.message);
        process.exitCode = 1;
    });
}

module.exports = { unsetGeneratedPasswords };
