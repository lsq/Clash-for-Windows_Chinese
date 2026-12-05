"use strict";

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_HEADROOM = 64 * 1024;
const DEFAULT_RATE_LIMIT = 256;
const RATE_WINDOW_MS = 1000;

function createBoundedLogWriter({
    fs, path, file, writeAtomic,
    maxBytes = DEFAULT_MAX_BYTES,
    headroom = DEFAULT_HEADROOM,
    rateLimit = DEFAULT_RATE_LIMIT,
    now = () => new Date().toISOString(),
    clock = () => Date.now(),
    platform = process.platform
}) {
    let trackedSize = null;
    let windowStart = 0;
    let windowCount = 0;
    let rateWarned = false;
    let disabled = false;
    const normalize = value => platform === "win32" ? value.toLowerCase() : value;

    function assertSafe() {
        let stats;
        try { stats = fs.lstatSync(file); }
        catch (error) { if (error.code === "ENOENT") return; throw error; }
        if (stats.isSymbolicLink()) throw new Error("Parser log file is a symbolic link");
        if (normalize(fs.realpathSync(file)) !== normalize(file)) throw new Error("Parser log file escapes its directory");
    }

    function trimTo(target) {
        assertSafe();
        if (!fs.existsSync(file)) { trackedSize = 0; return; }
        const descriptor = fs.openSync(file, "r");
        let content = "";
        try {
            const size = fs.fstatSync(descriptor).size;
            const offset = Math.max(0, size - Math.max(0, target));
            const buffer = Buffer.alloc(size - offset);
            fs.readSync(descriptor, buffer, 0, buffer.length, offset);
            content = buffer.toString("utf8");
        } finally {
            fs.closeSync(descriptor);
        }
        const firstNewline = content.indexOf("\n");
        if (firstNewline >= 0) content = content.slice(firstNewline + 1);
        writeAtomic({ fs, path, file, content });
        trackedSize = Buffer.byteLength(content, "utf8");
    }

    function prepare() {
        assertSafe();
        const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
        if (size > maxBytes) trimTo(maxBytes);
        else trackedSize = size;
    }

    function format(level, job, text) {
        const safeLevel = ["info", "warn", "error"].includes(level) ? level : "info";
        const safeJob = Number.isSafeInteger(job) && job > 0 ? job : 0;
        const body = String(text == null ? "" : text)
            .replace(/\\/g, "\\\\")
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n")
            .replace(/"/g, '\\"');
        return `time="${now()}" level=${safeLevel} job=${safeJob} msg="${body}"\n`;
    }

    function append(job, level, text) {
        assertSafe();
        const line = format(level, job, text);
        const bytes = Buffer.byteLength(line, "utf8");
        if (bytes > maxBytes) return;
        fs.appendFileSync(file, line, { encoding: "utf8", mode: 0o600 });
        trackedSize = (trackedSize === null ? fs.statSync(file).size : trackedSize) + bytes;
        if (trackedSize > maxBytes) trimTo(Math.max(0, maxBytes - Math.min(headroom, maxBytes)));
    }

    function write(job, level, text) {
        if (disabled) return;
        const current = clock();
        if (current - windowStart >= RATE_WINDOW_MS) {
            windowStart = current;
            windowCount = 0;
            rateWarned = false;
        }
        if (windowCount >= rateLimit) {
            if (!rateWarned) {
                rateWarned = true;
                append(job, "warn", `parser log rate limit reached (${rateLimit}/s)`);
            }
            return;
        }
        windowCount += 1;
        append(job, level, text);
    }

    return { prepare, write, disable() { disabled = true; } };
}

module.exports = { createBoundedLogWriter };
