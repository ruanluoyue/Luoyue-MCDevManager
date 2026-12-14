import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

async function loadTsModule(relativePath, localModules = {}) {
  const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const customRequire = (id) => {
    if (Object.prototype.hasOwnProperty.call(localModules, id)) {
      return localModules[id];
    }
    throw new Error(`Unexpected require: ${id}`);
  };
  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    require: customRequire,
    console,
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
  });
  return mod.exports;
}

const EXPECTED_LOCALES = [
  "zh-CN",
  "zh-TW",
  "zh-HK",
  "en",
  "ja",
  "ko",
  "de",
  "es",
  "fr",
  "ru",
];

const LOCALE_FILE_MAP = {
  "zh-TW": "../lib/i18n/locales/zh-tw.ts",
  "zh-HK": "../lib/i18n/locales/zh-hk.ts",
  en: "../lib/i18n/locales/en.ts",
  ja: "../lib/i18n/locales/ja.ts",
  ko: "../lib/i18n/locales/ko.ts",
  de: "../lib/i18n/locales/de.ts",
  es: "../lib/i18n/locales/es.ts",
  fr: "../lib/i18n/locales/fr.ts",
  ru: "../lib/i18n/locales/ru.ts",
};

async function loadI18nModules() {
  const types = await loadTsModule("../lib/i18n/types.ts");
  const uiMeta = await loadTsModule("../lib/i18n/ui-meta.ts", { "./types": types });
  const runtime = await loadTsModule("../lib/i18n/runtime.ts", {
    "./types": types,
    "./ui-meta": uiMeta,
  });
  return { types, uiMeta, runtime };
}

test("APP_LOCALE_OPTIONS exposes all 10 locales in order with zh-CN default", async () => {
  const { types } = await loadI18nModules();
  assert.equal(types.DEFAULT_APP_LOCALE, "zh-CN");
  assert.deepEqual(
    Array.from(types.APP_LOCALE_OPTIONS.map((item) => item.id)),
    EXPECTED_LOCALES,
  );
  assert.equal(types.resolveAppLocale(null), "zh-CN");
  assert.equal(types.resolveAppLocale("unknown"), "zh-CN");
  assert.equal(types.resolveAppLocale("zh-tw"), "zh-TW");
  assert.equal(types.resolveAppLocale("zh-Hant-HK"), "zh-HK");
  assert.equal(types.resolveAppLocale("en-US"), "en");
  assert.equal(types.resolveAppLocale("ja-JP"), "ja");
  assert.equal(types.resolveAppLocale("ko-KR"), "ko");
  assert.equal(types.resolveAppLocale("de-DE"), "de");
  assert.equal(types.resolveAppLocale("es-MX"), "es");
  assert.equal(types.resolveAppLocale("fr-CA"), "fr");
  assert.equal(types.resolveAppLocale("ru-RU"), "ru");
});

test("APP_LOCALE_INIT_SCRIPT restores saved locale before paint and tolerates blocked storage", async () => {
  const { types } = await loadI18nModules();
  const doc = { documentElement: { lang: "zh-CN", dataset: {} } };
  vm.runInNewContext(types.APP_LOCALE_INIT_SCRIPT, {
    document: doc,
    localStorage: {
      getItem: (key) => (key === types.APP_LOCALE_KEY ? "ja" : null),
    },
  });
  assert.equal(doc.documentElement.lang, "ja");
  assert.equal(doc.documentElement.dataset.locale, "ja");

  const fallbackDoc = { documentElement: { lang: "zh-CN", dataset: {} } };
  vm.runInNewContext(types.APP_LOCALE_INIT_SCRIPT, {
    document: fallbackDoc,
    localStorage: {
      getItem: () => {
        throw new Error("blocked");
      },
    },
  });
  assert.equal(fallbackDoc.documentElement.lang, "zh-CN");
});

test("all 9 non-default locale dictionaries compile cleanly, have contextual terms, and distinguish zh-TW vs zh-HK", async () => {
  const { runtime } = await loadI18nModules();
  const loaded = new Map();

  for (const [id, relPath] of Object.entries(LOCALE_FILE_MAP)) {
    const dictMod = await loadTsModule(relPath);
    const compiled = runtime.compileLocaleDictionary(id, dictMod.dictionary);
    assert.ok(compiled.exact.size >= 2200, `${id} exact size too small: ${compiled.exact.size}`);
    const totalTemplates = Array.from(compiled.buckets.values()).reduce(
      (sum, list) => sum + list.length,
      0,
    );
    assert.ok(totalTemplates >= 300, `${id} template count too small: ${totalTemplates}`);

    // Domain sanity: 联大商品 must never be mistranslated as "United University"
    const lobby = runtime.translateTextWithCompiled("联大商品", compiled);
    assert.ok(lobby.length > 0);
    assert.doesNotMatch(lobby, /united university|union university/i);

    // Language switcher itself must be localized in every locale
    const langHeading = runtime.translateTextWithCompiled("界面语言", compiled);
    assert.notEqual(langHeading, "界面语言", `${id} should translate 界面语言`);

    loaded.set(id, compiled);
  }

  // Verify authentic Taiwan vs Hong Kong differentiation
  const tw = loaded.get("zh-TW");
  const hk = loaded.get("zh-HK");
  let distinctCount = 0;
  for (const [k, twVal] of tw.exact.entries()) {
    const hkVal = hk.exact.get(k);
    if (hkVal && hkVal !== twVal) distinctCount += 1;
  }
  assert.ok(distinctCount >= 500, `expected >= 500 zh-TW vs zh-HK regional differences, got ${distinctCount}`);
  assert.notEqual(
    runtime.translateTextWithCompiled("最近登录账号", tw),
    runtime.translateTextWithCompiled("最近登录账号", hk),
  );
});

test("runtime translates templates, preserves user-entity slots, and distributes React sibling text runs", async () => {
  const { runtime } = await loadI18nModules();
  const enDict = await loadTsModule(LOCALE_FILE_MAP.en);
  const en = runtime.compileLocaleDictionary("en", enDict.dictionary);

  // Exact + whitespace preservation
  assert.equal(runtime.translateTextWithCompiled("  保存设置  ", en), "  Save Preferences  ");

  // Safe recursion on known UI status inside template
  const autoDark = runtime.translateTextWithCompiled("自动 · 深色", en);
  assert.doesNotMatch(autoDark, /深色|自动/);

  // User entity slot (account/mod/player ID) must NOT be recursively translated even if equal to a UI word
  const switchAcc = runtime.translateTextWithCompiled("快速切换到 设置", en);
  assert.ok(switchAcc.includes("设置"), `expected account nickname preserved, got: ${switchAcc}`);

  const playerOrder = runtime.translateTextWithCompiled("玩家ID 12345678 · 购买时间 2026-12-13", en);
  assert.ok(playerOrder.includes("12345678"));
  assert.ok(playerOrder.includes("2026-12-13"));
  assert.doesNotMatch(playerOrder, /玩家|购买时间/);

  // Adjacent sibling React Text nodes: ["最新评论（", "42", " 条）"]
  const sources = ["最新评论（", "42", " 条）"];
  const match = runtime.matchTextWithCompiled(sources.join(""), en);
  assert.ok(match, "expected comment count template to match");
  const distributed = runtime.distributeRunTranslation(sources, match);
  assert.equal(distributed.length, 3);
  assert.equal(distributed[1], "42", "dynamic React count node must stay untouched in place");
  assert.equal(distributed.join(""), match.translated);
});

test("createDomTranslator skips data-no-i18n user content, marks close aria-labels, and restores zh-CN", async () => {
  const { runtime } = await loadI18nModules();
  const enDict = await loadTsModule(LOCALE_FILE_MAP.en);
  const en = runtime.compileLocaleDictionary("en", enDict.dictionary);

  function makeText(text) {
    return { nodeType: 3, nodeValue: text, nextSibling: null, parentElement: null };
  }
  function makeEl(tag, attrs = {}, children = []) {
    const attrStore = new Map(Object.entries(attrs));
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      isContentEditable: false,
      isConnected: true,
      parentElement: null,
      childNodes: children,
      getAttribute: (k) => (attrStore.has(k) ? attrStore.get(k) : null),
      setAttribute: (k, v) => attrStore.set(k, String(v)),
      hasAttribute: (k) => attrStore.has(k),
      removeAttribute: (k) => attrStore.delete(k),
    };
    children.forEach((c, idx) => {
      c.parentElement = el;
      c.nextSibling = children[idx + 1] ?? null;
    });
    return el;
  }

  const uiHeadingText = makeText("保存设置");
  const closeBtn = makeEl("button", { "aria-label": "关闭设置" }, [uiHeadingText]);
  const modNameText = makeText("工作台"); // Resource literally named after a UI word!
  const modNameEl = makeEl("strong", { "data-no-i18n": "true" }, [modNameText]);
  const commentText = makeText("保存设置"); // Player comment literally matching a UI word!
  const commentEl = makeEl("p", { "data-no-i18n": "true" }, [commentText]);
  const root = makeEl("div", {}, [closeBtn, modNameEl, commentEl]);

  const translator = runtime.createDomTranslator();
  translator.setCompiled(en, root);

  assert.equal(uiHeadingText.nodeValue, "Save Preferences");
  assert.notEqual(closeBtn.getAttribute("aria-label"), "关闭设置");
  assert.equal(closeBtn.getAttribute("data-i18n-aria"), "关闭设置");
  // User content protected by data-no-i18n MUST remain untouched
  assert.equal(modNameText.nodeValue, "工作台");
  assert.equal(commentText.nodeValue, "保存设置");

  // Switching back to zh-CN restores exact original text & attributes
  translator.setCompiled(null, root);
  assert.equal(uiHeadingText.nodeValue, "保存设置");
  assert.equal(closeBtn.getAttribute("aria-label"), "关闭设置");
  assert.equal(closeBtn.hasAttribute("data-i18n-aria"), false);
});

test("settings places language switcher at bottom of Basic tab and Android persists luoyue-ui-locale", async () => {
  const [settingsSrc, bridgeSrc, androidHtml, mobileNavSrc, androidMainSrc, communitySrc] =
    await Promise.all([
      readFile(new URL("../app/income-settings.tsx", import.meta.url), "utf8"),
      readFile(new URL("../android-spa/api-bridge.ts", import.meta.url), "utf8"),
      readFile(new URL("../android-spa/index.html", import.meta.url), "utf8"),
      readFile(new URL("../app/components/mobile-nav-overlay.tsx", import.meta.url), "utf8"),
      readFile(new URL("../android-spa/main.tsx", import.meta.url), "utf8"),
      readFile(new URL("../app/components/community-panel.tsx", import.meta.url), "utf8"),
    ]);

  // Language switcher must sit below Cache Cleanup inside Basic tab (before TAB 2: 界面外观)
  const cacheIdx = settingsSrc.indexOf("清除缓存与空间释放");
  const langIdx = settingsSrc.indexOf('aria-label="语言设置"');
  const appearanceTabIdx = settingsSrc.indexOf("{/* TAB 2: 界面外观 */}");
  assert.ok(cacheIdx > 0 && langIdx > cacheIdx && langIdx < appearanceTabIdx);
  assert.match(settingsSrc, /previewLocale/);
  assert.match(settingsSrc, /saveAppLocale/);
  assert.match(settingsSrc, /data-no-i18n="true"/);

  // Android SharedPreferences mirror + cache cleanup keepPrefixes + pre-paint script
  assert.match(bridgeSrc, /"luoyue-ui-locale"/);
  assert.match(androidHtml, /localStorage\.getItem\("luoyue-ui-locale"\)/);

  // Mobile/Android navigation must work regardless of translated aria-label
  assert.match(mobileNavSrc, /data-nav-id/);
  assert.match(androidMainSrc, /data-nav-id/);
  assert.match(androidMainSrc, /data-i18n-aria\^="关闭"/);
  assert.match(androidMainSrc, /AppLocaleRuntime/);

  // Resource names, player comments, and player nicknames must carry data-no-i18n="true"
  // and nicknames inside .message-subline must use inline <bdi> (never nested <span> which hits .message-row span { display: block }).
  assert.match(communitySrc, /data-no-i18n="true">\{readString\(comment, \["res_name"/);
  assert.match(communitySrc, /data-no-i18n="true">\{readString\(comment, \["user_comment"/);
  assert.match(communitySrc, /<bdi data-no-i18n="true">\{readString\(comment, \["nickname"/);
  assert.match(communitySrc, /<bdi data-no-i18n="true">\{readString\(feedback, \["commit_nickname"/);
});
