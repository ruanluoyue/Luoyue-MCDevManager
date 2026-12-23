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
  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    require: (id) => {
      if (Object.prototype.hasOwnProperty.call(localModules, id)) {
        return localModules[id];
      }
      throw new Error(`Unexpected require: ${id}`);
    },
    console,
  });
  return mod.exports;
}

test("parseSubmissionQuotaList parses NetEase items/submission-quota schema accurately", async () => {
  const mod = await loadTsModule("../lib/mcdev-release-types.ts");

  const parsed = mod.parseSubmissionQuotaList({
    status: "ok",
    data: {
      quota_list: [
        { platform: "pe", pool: "non_skin", used: 3, limit: 10 },
        { platform: "pe", pool: "skin", used: 0, limit: 0 },
        { platform: "pe", pool: "custom_pool", used: 5, limit: 5 },
      ],
    },
  });

  assert.equal(parsed.length, 3);

  assert.deepEqual(
    {
      platform: parsed[0].platform,
      pool: parsed[0].pool,
      used: parsed[0].used,
      limit: parsed[0].limit,
      remaining: parsed[0].remaining,
      unlimited: parsed[0].unlimited,
      exhausted: parsed[0].exhausted,
    },
    {
      platform: "pe",
      pool: "non_skin",
      used: 3,
      limit: 10,
      remaining: 7,
      unlimited: false,
      exhausted: false,
    },
  );
  assert.equal(mod.getSubmissionQuotaPoolLabel(parsed[0].pool), "非皮肤类");
  assert.equal(mod.formatSubmissionQuotaText(parsed[0]), "已用 3 / 上限 10");

  assert.equal(parsed[1].unlimited, true);
  assert.equal(parsed[1].remaining, null);
  assert.equal(parsed[1].exhausted, false);
  assert.equal(mod.getSubmissionQuotaPoolLabel(parsed[1].pool), "皮肤类");
  assert.equal(mod.formatSubmissionQuotaText(parsed[1]), "不限制");

  assert.equal(parsed[2].exhausted, true);
  assert.equal(parsed[2].remaining, 0);
  assert.equal(mod.getSubmissionQuotaPoolLabel(parsed[2].pool), "custom_pool");

  // Matches PE pri_type 4 (skin) vs others (non_skin)
  assert.equal(mod.findQuotaForPriType(parsed, 4)?.pool, "skin");
  assert.equal(mod.findQuotaForPriType(parsed, 2)?.pool, "non_skin");
  assert.equal(mod.findQuotaForPriType(parsed, 1)?.pool, "non_skin");
  assert.equal(mod.findQuotaForPriType(parsed, 6)?.pool, "non_skin");

  // Handles empty / malformed payload gracefully
  assert.equal(mod.parseSubmissionQuotaList(null).length, 0);
  assert.equal(mod.parseSubmissionQuotaList({ status: "ok", data: {} }).length, 0);
});

test("extractQuotaExceededFromError extracts NetEase used/limit fields from fail payloads", async () => {
  const mod = await loadTsModule("../lib/mcdev-release-types.ts");

  assert.deepEqual(
    { ...mod.extractQuotaExceededFromError({ status: "fail", msg: "提审次数已达上限", used: 10, limit: 10 }) },
    { used: 10, limit: 10 },
  );
  assert.deepEqual(
    { ...mod.extractQuotaExceededFromError({ status: "fail", data: { used: 5, limit: 5 } }) },
    { used: 5, limit: 5 },
  );
  assert.equal(mod.extractQuotaExceededFromError({ status: "fail", msg: "普通错误" }), null);
});

test("release route, ReleasePanel, and ReleaseWorkEditorModal wire NetEase submission-quota cleanly", async () => {
  const [routeSrc, panelSrc, editorSrc] = await Promise.all([
    readFile(new URL("../app/api/mcdev/release/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/release-panel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/release-work-editor-modal.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(routeSrc, /items\/submission-quota/);
  assert.match(routeSrc, /action === "quota"/);
  assert.match(routeSrc, /quotaExceeded: true/);
  assert.match(panelSrc, /action=quota&category=pe/);
  assert.match(panelSrc, /release-quota-bar/);
  assert.match(panelSrc, /findQuotaForPriType/);
  assert.match(editorSrc, /quotaList\?: ReleaseSubmissionQuotaItem\[\]/);
  assert.match(editorSrc, /findQuotaForPriType/);
});
