"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { defineComponent } = require("../../main/dist/electron/features/renderer-ui/component");
const {
    FEEDBACK_LINKS,
    createFeedbackPage
} = require("../../main/dist/electron/features/feedback/page");

class Labels {
    imageIsOnWay() { return "loading"; }
    imageFailedLoad() { return "failed"; }
    developer() { return "developer"; }
    relevance() { return "relevance"; }
    docs() { return "docs"; }
    disclaimerStatement() { return "disclaimer"; }
    disclaimerStatementDescribe() { return "statement"; }
    credits() { return "credits"; }
    other() { return "other"; }
    advertisementOriginal() { return "ads"; }
}

function createPage(overrides = {}) {
    const opened = [];
    const saved = [];
    const page = createFeedbackPage({
        defineComponent,
        escCaptureComponent: {},
        getLanguage: () => new Labels(),
        modifyState: { language: 0, adImages: "https://example/ads?t=" },
        cache: { get: () => [{ img: "cached", click: "https://cached.test/" }], put: (...args) => saved.push(args) },
        keys: { AD_IMAGES: "ads" },
        publicContent: { getAds: async () => ({ status: 200, data: { feedback: [{ img: "fresh", click: "https://fresh.test/path" }] } }) },
        shell: { openExternal: value => opened.push(value) },
        ...overrides
    });
    return { page, opened, saved };
}

test("feedback page owns external links and clears advertisements without a remote refresh", async () => {
    let requests = 0;
    const { page, opened, saved } = createPage({
        publicContent: { getAds: async () => { requests++; return { status: 200, data: { feedback: [] } }; } }
    });
    const vm = {
        ...page.data(),
        ...page.methods,
        settings: { disableLoadingAdsLink: false },
        adImages: [{ img: "stale", click: "https://stale.test/" }]
    };
    vm.select(2);
    assert.equal(opened[0], FEEDBACK_LINKS[2]);
    let enter;
    page.beforeRouteEnter({}, {}, callback => { enter = callback; });
    await enter(vm);
    assert.deepEqual(vm.adImages, []);
    assert.equal(requests, 0);
    assert.deepEqual(saved, []);
    vm.adImages = [{ img: "fresh", click: "https://fresh.test/path" }];
    vm.adClick(0);
    assert.equal(opened[1], "https://fresh.test/path");
    vm.adImages = [{ click: "file:///C:/malware.exe" }];
    assert.equal(vm.adClick(0), false);
    assert.equal(opened.length, 2);
});

test("feedback lazy image preserves loading, loaded and failed states", () => {
    const { page } = createPage();
    const lazy = page.components.LazyImageView;
    const vm = { ...lazy.data(), ...lazy.methods };
    assert.equal(lazy.computed.isDefault.call(vm), true);
    vm.imgLoaded();
    assert.equal(lazy.computed.isLoaded.call(vm), true);
    vm.imgFailed();
    assert.equal(lazy.computed.isFailed.call(vm), true);
});

test("feedback page leaves vertical space above every title", () => {
    const styles = fs.readFileSync(path.resolve(__dirname, "../../main/dist/electron/styles.css"), "utf8");
    assert.match(styles, /\.title\[data-v-4a737543\]\s*\{[^}]*margin-top:\s*0\.618em;/);
});

test("feedback page does not mount advertisement content even when legacy state is set", () => {
    const Vue = require("../../main/node_modules/vue");
    const { createTranslator } = require("../../main/dist/electron/core/i18n/language");
    const nodes = node => !node ? [] : [node, ...(node.children || node.componentOptions?.children || []).flatMap(nodes)];
    for (const locale of [0, 1]) {
        const labels = createTranslator(locale);
        const { page } = createPage({ getLanguage: () => labels });
        const vm = new Vue({ ...page, computed: { settings: () => ({ disableLoadingAdsLink: true }) } });
        vm.isShowAds = true;
        vm.adImages = [{ img: "https://fixture.test/image.png" }];
        const rendered = nodes(vm._render());
        assert.equal(rendered.some(node => node.text === labels.advertisementOriginal()), false);
        assert.equal(rendered.some(node => node.text === labels.advertisementsDisabled()), false);
        assert.equal(rendered.some(node => node.text === labels.advertisementRisk()), false);
        assert.equal(rendered.some(node => node.componentOptions?.tag === "lazy-image-view"), false);
        const card = rendered.find(node => node.tag === "pre");
        assert.ok(card);
        assert.equal(card.data.style.height, "auto");
        assert.equal(card.data.style.maxHeight, "80%");
        assert.equal(card.data.style.width, "min(480px, calc(100% - 32px))");
        vm.$destroy();
    }
});
