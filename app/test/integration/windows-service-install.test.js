"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { createServiceModeManager } = require("../../main/dist/electron/features/service-mode/service-mode-manager");
const { createServiceCredentials } = require("../../main/dist/electron/core/network/service-credentials");

test("Windows installer copies the complete authenticated service payload", { skip: process.platform !== "win32" }, async t => {
    const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cfw-install-")));
    t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
    const home = path.join(temporary, "profile"), programFiles = path.join(temporary, "Program Files");
    fs.mkdirSync(home); fs.mkdirSync(programFiles);
    const installed = path.join(programFiles, "Clash for Windows Service");
    const files = path.resolve(__dirname, "../../clash_core/win_x64/static/files");
    const credentials = createServiceCredentials({ fs, path, crypto, home });
    let copied = false;
    const manager = createServiceModeManager({
        fs, path, platform: "win32", arch: "x64", programFiles,
        getFilesPath: () => files, getClashPath: () => home,
        prepareCredentials: () => credentials,
        serviceApi: { ping: async () => { assert.ok(copied); return { status: 200 }; } },
        sudoExec(command, _options, callback) {
            try {
                // Scheduling and ACL policy have separate checks; this test must
                // never register a real system task or alter host permissions.
                assert.ok(command.includes("&& schtasks /create"));
                fs.mkdirSync(installed, { recursive: true });
                fs.mkdirSync(path.join(installed, "cores"), { recursive: true });
                const source = path.join(files, "win/x64/service");
                const common = path.join(source, "../../common");
                const sourceManifest = JSON.parse(fs.readFileSync(path.join(source, "core-hashes.json"), "utf8"));
                fs.copyFileSync(path.join(common, "clash-core-service.ps1"), path.join(installed, "clash-core-service.ps1"));
                fs.copyFileSync(path.join(common, "clash-core-service.cmd"), path.join(installed, "clash-core-service.cmd"));
                fs.copyFileSync(path.join(source, "core-hashes.json"), path.join(installed, "core-hashes.json"));
                fs.copyFileSync(path.join(common, "schtasks.xml"), path.join(installed, "schtasks.xml"));
                fs.copyFileSync(credentials.file, path.join(installed, "service-config.json"));
                for (const core of [...sourceManifest.cores, ...(sourceManifest.dependencies || [])]) {
                    fs.copyFileSync(path.join(source, "..", core.name), path.join(installed, "cores", core.name));
                }
                const policy = JSON.parse(fs.readFileSync(path.join(installed, "service-config.json")));
                assert.ok(policy.token === credentials.credentials.token);
                assert.equal(policy.dataDirectory, home);
                const manifest = JSON.parse(fs.readFileSync(path.join(installed, "core-hashes.json")));
                for (const core of manifest.cores) {
                    const digest = crypto.createHash("sha256").update(fs.readFileSync(path.join(installed, "cores", core.name))).digest("hex");
                    assert.equal(digest, core.sha256.toLowerCase());
                }
                for (const file of ["clash-core-service.cmd", "clash-core-service.ps1", "schtasks.xml"]) assert.ok(fs.statSync(path.join(installed, file)).size > 0);
                copied = true; callback(null, "", "");
            } catch (error) { callback(error); }
        }
    });
    await manager.installService();
    assert.ok(copied);
});
