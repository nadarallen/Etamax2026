/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS, like the other scripts */
// Loads a self-contained TypeScript module from src/ for node:test, using the existing compiler.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

module.exports = function loadTs(relativePath) {
    const filename = path.resolve(__dirname, '../..', relativePath);
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    const mod = new Module(filename);
    mod.filename = filename;
    mod.paths = Module._nodeModulePaths(path.dirname(filename));
    mod._compile(outputText, filename);
    return mod.exports;
};
