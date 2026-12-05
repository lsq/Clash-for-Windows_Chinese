"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const vm = require("node:vm");
const { createBoundedLogWriter } = require("../../main/dist/electron/core/runtime/bounded-log-writer");
const { createParserScriptConsole } = require("../../main/dist/electron/core/runtime/parser-script-console");
const { writeAtomic } = require("../../main/dist/electron/core/storage/atomic-file");
const { createScriptModuleCompiler } = require("../../main/dist/electron/core/runtime/script-module");

test("script module compiler injects console without blocking a script-local console", () => {
    const events = [];
    const injected = { log: text => events.push(["injected", text]) };
    const compile = createScriptModuleCompiler({ Module, vm, path }).compile;
    const module = compile(`
module.exports.run = sink => {
  console.log("injected");
  {
    const console = { log: text => sink.push(["local", text]) };
    console.log("script-local");
  }
};
`, "", { console: injected });
    module.run(events);
    assert.deepEqual(events, [["injected", "injected"], ["local", "script-local"]]);
});

test("script module compiler loads ESM parsers and captures their console output", async () => {
    const events = [];
    const logger = createParserScriptConsole({
        emit: (level, text) => events.push([level, text]),
        format: (...args) => args.map(String).join(" ")
    });
    const compile = createScriptModuleCompiler({
        Module, vm, path, fs, os, pathToFileURL,
        resolveSpecifier: specifier => require.resolve(specifier, { paths: [path.join(__dirname, "../../main")] })
    }).compile;
    const source = `
import fs from "fs";
console.log("esm import", fs.existsSync("."));
export const parse = async (content, context) => {
  console.log("esm bare");
  context.console.warn("esm context");
  return content + "\\nesm";
};
`;
    const parserModule = await compile(source, "", { console: logger });
    assert.equal(await parserModule.parse("a", { console: logger }), "a\nesm");
    assert.deepEqual(events, [
        ["info", "esm import true"],
        ["info", "esm bare"],
        ["warn", "esm context"]
    ]);
    assert.notEqual(globalThis.console, logger);

    const defaultModule = await compile(`export default async content => content + "\\ndefault";`);
    assert.equal(await defaultModule.parse("a"), "a\ndefault");
});

test("parser script console maps console methods to bounded log events", () => {
    const events = [];
    const console = createParserScriptConsole({
        emit: (level, text) => events.push([level, text]),
        format: (...args) => args.map(String).join(" ")
    });
    console.log("plain", "text");
    console.warn("warning");
    console.error("failed");
    console.assert(false, "assertion", "failed");
    console.assert(true, "ignored");
    console.log("x".repeat(9000));
    assert.deepEqual(events.slice(0, 4), [
        ["info", "plain text"],
        ["warn", "warning"],
        ["error", "failed"],
        ["error", "Assertion failed: assertion failed"]
    ]);
    assert.ok(events[4][1].endsWith("…"));
    assert.ok(events[4][1].length <= 8193);
});

test("bounded parser log appends formatted lines, keeps the newest tail and rejects symbolic links", t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "cfw-parser-log-"));
    const file = path.join(root, "cfw-parser.log");
    t.after(() => {
        try { fs.unlinkSync(file); }
        catch (_error) {}
        fs.rmSync(root, { recursive: true, force: true });
    });
    const makeWriter = (maxBytes, headroom = 0) => createBoundedLogWriter({
        fs, path, file, writeAtomic, maxBytes, headroom,
        now: () => "2026-06-24T12:00:00.000Z", clock: () => 0, platform: process.platform
    });
    fs.writeFileSync(file, 'time="old" level=info job=1 msg="kept?"\n');
    const first = makeWriter(2 * 1024 * 1024);
    first.prepare();
    first.write(7, "info", "second line");
    first.write(7, "warn", "third\nline");
    first.write(7, "error", 'backslash\\ quote" carriage\rreturn\nnewline');
    const initial = fs.readFileSync(file, "utf8");
    assert.match(initial, /msg="kept\?"/);
    assert.match(initial, /time="2026-06-24T12:00:00.000Z" level=info job=7 msg="second line"/);
    assert.match(initial, /level=warn job=7 msg="third\\nline"/);
    assert.match(initial, /msg="backslash\\\\ quote\\" carriage\\rreturn\\nnewline"/);

    const capped = makeWriter(70, 0);
    capped.prepare();
    capped.write(8, "error", "latest");
    const cappedText = fs.readFileSync(file, "utf8");
    assert.ok(fs.statSync(file).size <= 70);
    assert.match(cappedText, /job=8 msg="latest"/);
    assert.equal(cappedText.split("\n").filter(Boolean).length, 1);

    fs.unlinkSync(file);
    fs.symlinkSync(path.join(root, "elsewhere.log"), file);
    const linked = makeWriter(1024);
    assert.throws(() => linked.prepare(), /symbolic link/);
    fs.unlinkSync(file);
});
