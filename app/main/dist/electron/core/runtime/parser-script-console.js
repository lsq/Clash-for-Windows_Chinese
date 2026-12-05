"use strict";

const MAX_TEXT_LENGTH = 8192;

function createParserScriptConsole({ emit = () => {}, format = (...args) => args.map(String).join(" ") } = {}) {
    function send(level, args) {
        let text = "";
        try { text = format(...args); }
        catch (_error) { text = args.map(String).join(" "); }
        if (typeof text !== "string") text = String(text);
        if (text.length > MAX_TEXT_LENGTH) text = `${text.slice(0, MAX_TEXT_LENGTH)}…`;
        try { emit(level, text); }
        catch (_error) {}
    }
    return {
        log: (...args) => send("info", args),
        info: (...args) => send("info", args),
        debug: (...args) => send("info", args),
        trace: (...args) => send("info", args),
        warn: (...args) => send("warn", args),
        error: (...args) => send("error", args),
        assert(condition, ...args) { if (!condition) send("error", ["Assertion failed:", ...args]); },
        dir: (...args) => send("info", args),
        table: (...args) => send("info", args),
        time() {},
        timeEnd() {},
        group() {},
        groupEnd() {},
        clear() {}
    };
}

module.exports = { createParserScriptConsole };
