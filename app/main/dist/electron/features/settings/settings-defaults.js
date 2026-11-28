"use strict";
const { normalizeCoreType } = require("../../core/clash-core/core-selection");
const { resolveTapMode } = require("../../core/network/legacy-tap-policy");

const DEFAULT_TRAY_ORDERS = [["icon"], ["status", "traffic", "text"]];
const RESERVED_CONFIG_KEYS = new Set([
    "external-controller", "secret", "mixed-port", "port", "socks-port"
]);

function mergeSettings(settings = {}) {
    const { legacyTapEnabled: _legacyTapEnabled, ...saved } = settings;
    return {
        ...saved,
        ...Object.fromEntries(["shortcutSystemProxy", "shortcutTun", "shortcutMixin", "shortcutGlobalMode",
            "shortcutRuleMode", "shortcutDirectMode", "shortcutScriptMode", "shortcutRunTrayScript",
            "shortcutShowHideDashboard"].map(key => [key, settings[key] ?? ""])),
        showNewVersionIcon: settings.showNewVersionIcon !== false,
        hideAfterStartup: settings.hideAfterStartup === true,
        startupConfigFields: Array.isArray(settings.startupConfigFields) ? settings.startupConfigFields.filter(key => typeof key === "string" && key && !RESERVED_CONFIG_KEYS.has(key))
    : ["external-ui", "external-ui-name", "external-ui-url"],
        randomControllerPort: settings.randomControllerPort !== false,
        runTimeFormat: settings.runTimeFormat || "hh : mm : ss",
        trayOrders: settings.trayOrders || cloneDefaultTrayOrders(),
        hideTrayIcon: settings.hideTrayIcon === true,
        connShowProcess: settings.connShowProcess !== false,
        connProxyDisconnect: settings.connProxyDisconnect !== false,
        legacyTapMode: resolveTapMode(settings),
        tapAllowMulticast: settings.tapAllowMulticast === true,
        showTrayProxyDelayIndicator:
            settings.showTrayProxyDelayIndicator !== false,
        trayProxiesStyle: settings.trayProxiesStyle ?? 2,   // 2 = hidden，默认不显示代理组
        checkForUpdates: settings.checkForUpdates !== false,
        actionScriptsEnabled: settings.actionScriptsEnabled !== false,
        disableLoadingAdsLink: settings.disableLoadingAdsLink !== false,
        allowRemoteProfileParsers: settings.allowRemoteProfileParsers === true,
        allowHttpExternalLinks: settings.allowHttpExternalLinks === true,
        skipMihomoVerification: settings.skipMihomoVerification === true,   // 新增，默认 false = service 模式校验核心二进制哈希
        useSystemMihomo: settings.useSystemMihomo === true,   // 新增，默认 false = 用包内二进制
        proxyCore: normalizeCoreType(settings.proxyCore)
    };
}

function cloneDefaultTrayOrders() {
    return DEFAULT_TRAY_ORDERS.map(group => [...group]);
}

module.exports = { mergeSettings };
