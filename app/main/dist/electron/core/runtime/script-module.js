"use strict";

const ESM_IMPORT = /(^|[^\w$.])import\s+(?!\()/m;
const ESM_EXPORT = /(^|[^\w$.])export\s+(?:default|const|let|var|function|async|class|\{)/m;
const SPECIFIER = /(\bfrom\s*|\bimport\s*)(["'])([^"'\n]+)\2/g;

function createScriptModuleCompiler({ Module, vm, path, fs, os, pathToFileURL, resolveSpecifier }) {
    const builtins = new Set(Module.builtinModules || []);
    let esmQueue = Promise.resolve();
    let sequence = 0;

    function serialize(action) {
        const result = esmQueue.then(action, action);
        esmQueue = result.then(() => {}, () => {});
        return result;
    }

    async function withConsole(logger, action) {
        if (!logger) return action();
        const previous = globalThis.console;
        globalThis.console = logger;
        try { return await action(); }
        finally { globalThis.console = previous; }
    }

    function resolveImportTarget(specifier, filename) {
        if (builtins.has(specifier) || builtins.has(specifier.replace(/^node:/, ""))) return specifier;
        if (/^[A-Za-z][A-Za-z\d+.-]*:/.test(specifier) || /^[A-Za-z]:[\\/]/.test(specifier)) return specifier;
        if (specifier.startsWith(".")) {
            return filename ? pathToFileURL(path.resolve(path.dirname(filename), specifier)).href : specifier;
        }
        if (typeof resolveSpecifier !== "function") return specifier;
        try { return pathToFileURL(resolveSpecifier(specifier)).href; }
        catch (_error) { return specifier; }
    }

    function rewriteSpecifiers(source, filename) {
        return source.replace(SPECIFIER, (match, prefix, quote, specifier) => {
            const target = resolveImportTarget(specifier, filename);
            return target === specifier ? match : `${prefix}${quote}${target}${quote}`;
        });
    }

    function normalizeEsmModule(namespace, logger) {
        const parse = typeof namespace.parse === "function"
            ? namespace.parse
            : typeof namespace.default === "function"
                ? namespace.default
                : namespace.default && typeof namespace.default.parse === "function"
                    ? namespace.default.parse
                    : null;
        if (!parse) return namespace;
        return Object.assign(Object.create(null), namespace, {
            parse: (...args) => serialize(() => withConsole(logger, () => parse.apply(namespace, args)))
        });
    }

    async function compileEsm(source, filename, options) {
        return serialize(async () => {
            const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cfw-parser-esm-"));
            const file = path.join(directory, "parser.mjs");
            try {
                fs.writeFileSync(file, rewriteSpecifiers(source, filename), { encoding: "utf8", mode: 0o600 });
                const target = `${pathToFileURL(file).href}?t=${Date.now()}-${++sequence}`;
                const namespace = await withConsole(options.console, () => import(target));
                return normalizeEsmModule(namespace, options.console);
            } finally {
                try { fs.unlinkSync(file); } catch (_error) {}
                try { fs.rmdirSync(directory); } catch (_error) {}
            }
        });
    }

    function compileCommonJs(source, filename, options) {
        const scriptName = filename || "parser.js";
        const module = new Module(scriptName);
        module.filename = scriptName;
        module.paths = Module._nodeModulePaths(path.dirname(scriptName));
        const hasConsole = Boolean(options.console);
        const parameters = ["exports", "require", "module", "__filename", "__dirname", "__cfwConsole"];
        const consoleBinding = hasConsole ? "const console = __cfwConsole;\n" : "";
        // The inner block lets legacy scripts declare their own console binding.
        const wrapper = `(function (${parameters.join(", ")}) {\n${consoleBinding}{\n${source}\n}\n})`;
        const compiled = vm.runInThisContext(wrapper, { filename: scriptName });
        compiled.apply(module.exports, [
            module.exports,
            module.require.bind(module),
            module,
            scriptName,
            path.dirname(scriptName),
            options.console
        ]);
        return module.exports;
    }

    function compile(source, filename = "", options = {}) {
        if (ESM_IMPORT.test(source) || ESM_EXPORT.test(source)) return compileEsm(source, filename, options);
        return compileCommonJs(source, filename, options);
    }

    return { compile };
}

module.exports = { createScriptModuleCompiler };
