/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS, like the other scripts */
/**
 * One-off, idempotent migration: removes the legacy plain-text `generatedPassword`
 * field from every user document.
 *
 *   npm run migrate:unset-generated-password                (dry run: count only, the default)
 *   npm run migrate:unset-generated-password -- --apply     (write)
 *
 * MONGODB_URI is read from the environment only; no .env file is loaded. Set it without
 * leaving the password in shell history: `read -rs MONGODB_URI && export MONGODB_URI`
 */
const mongoose = require('mongoose');

const FILTER = { generatedPassword: { $exists: true } };

// Uses the native collection, so the result does not depend on how (or whether)
// the app schema declares the legacy field.
async function unsetGeneratedPasswords(users, { dryRun }) {
    if (dryRun) {
        return { matched: await users.countDocuments(FILTER), modified: 0 };
    }

    const res = await users.updateMany(FILTER, { $unset: { generatedPassword: '' } });
    return { matched: res.matchedCount, modified: res.modifiedCount };
}

// Writes only with an explicit --apply. `npm run <script> --dry-run` (no `--`) reaches
// the script as npm_config_dry_run instead of an argument, so that wins over --apply.
function resolveDryRun(args, env = process.env) {
    const unknown = args.filter(arg => arg !== '--apply' && arg !== '--dry-run');
    if (unknown.length > 0) {
        throw new Error(`Unknown argument(s): ${unknown.join(' ')}. Use --apply or --dry-run.`);
    }
    return !args.includes('--apply') || args.includes('--dry-run') || env.npm_config_dry_run === 'true';
}

async function main(args) {
    const dryRun = resolveDryRun(args);

    const uri = process.env.MONGODB_URI;
    if (!uri) {
        throw new Error('MONGODB_URI is not set');
    }

    await mongoose.connect(uri);
    try {
        const { db } = mongoose.connection;
        const { matched, modified } = await unsetGeneratedPasswords(db.collection('users'), { dryRun });
        console.log(dryRun
            ? `[dry-run] database "${db.databaseName}": ${matched} user(s) have generatedPassword. Nothing changed; run with -- --apply to write.`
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

module.exports = { resolveDryRun, unsetGeneratedPasswords };
