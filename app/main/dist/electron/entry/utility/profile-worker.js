"use strict";

const { createProfileWorkerRuntime } = require("../../features/profiles/profile-worker-runtime");
const { createTranslator } = require("../../core/i18n/language");
const { createParserScriptConsole } = require("../../core/runtime/parser-script-console");
const { createScriptModuleCompiler } = require("../../core/runtime/script-module");
const lodash = require("lodash");
const fs = require("fs");
const Module = require("module");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const util = require("util");
const vm = require("vm");

const compileScript = createScriptModuleCompiler({
    Module, vm, path, fs, os, pathToFileURL,
    resolveSpecifier: specifier => require.resolve(specifier)
}).compile;

createProfileWorkerRuntime({
    parentPort: process.parentPort,
    createLanguage: createTranslator,
    parserDependencies: {
        axios: require("axios"), got: require("got"), fs, path, yaml: require("yaml"),
        cloneDeep: lodash.cloneDeep, reduce: lodash.reduce, shuffle: lodash.shuffle,
        requireFromString: compileScript,
        createParserScriptConsole: options => createParserScriptConsole({
            ...options, format: util.format, inspect: util.inspect
        }),
        diff3Merge: require("node-diff3").merge, parseContentDisposition: require("content-disposition").parse,
        HttpsProxyAgent: require("hpagent").HttpsProxyAgent,
        createProfileTime: () => `${Date.now()}-${require("crypto").randomUUID()}.yml`
    }
});
