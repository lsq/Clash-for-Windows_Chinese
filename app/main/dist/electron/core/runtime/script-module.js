"use strict";

function createScriptModuleCompiler({ Module, vm, path }) {
    function compile(source, filename = "", options = {}) {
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
    return { compile };
}

module.exports = { createScriptModuleCompiler };
