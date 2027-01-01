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
    Buffer,
    URL,
    console,
  });
  return mod.exports;
}

async function loadCloneHelpers() {
  const mailboxTypes = await loadTsModule("../lib/mcdev-mailbox-types.ts");
  const releaseTypes = await loadTsModule("../lib/mcdev-release-types.ts", {
    "./mcdev-mailbox-types": mailboxTypes,
  });
  const releasePayload = await loadTsModule("../lib/mcdev-release-payload.ts", {
    "./mcdev-mailbox-types": mailboxTypes,
    "./mcdev-release-types": releaseTypes,
  });
  const lobbyGoods = await loadTsModule("../lib/mcdev-lobby-goods.ts", {
    "./mcdev-release-types": releaseTypes,
  });
  const releaseClone = await loadTsModule("../lib/mcdev-release-clone.ts", {
    "./mcdev-release-payload": releasePayload,
    "./mcdev-release-types": releaseTypes,
    "./mcdev-lobby-goods": lobbyGoods,
  });
  return { releaseClone, lobbyGoods };
}

test("buildClonedPeWorkPayload preserves exact Lobby work metadata, HTML info, tags, and fresh signed files", async () => {
  const { releaseClone } = await loadCloneHelpers();

  const rawSource = {
    item_id: "4687669218676829992",
    item_name: "起床战争_联机大厅（多地图）",
    pri_type: 6,
    sub_type: 999,
    mod_version: "3.8",
    price_type: "free",
    price: 0,
    price_rank: -4,
    is_original: true,
    sync_pc_flag: false,
    is_domain_server_item: 0,
    pe_is_add_play_plan: false,
    mount_call_enabled: false,
    lobby_commercialize: true,
    lobby_min_num: 2,
    lobby_max_num: 8,
    lobby_force_max_num: 10,
    lobby_tags: [1, 3, 4],
    is_lobby_competitive: false,
    lobby_normal_mode: false,
    charge_type: "worlds",
    charge_desc: "起床战争_联机大厅（多地图）付费备注",
    info: '<p><strong style="color: purple;">完整HTML描述</strong></p>',
    author_info: "<p><strong>B站：落月_Luoyue</strong></p>",
    update_summary: "修复了严重的bug",
    tags: [
      { name: "起床战争", source: 0 },
      { name: "pvp", source: 0 },
      { name: "花雨庭", source: 0 },
    ],
    res: [{ res_name: "Cpp_Map_ClassicLobby_20261211_v30_MCStudio.zip", add_version: true }],
  };

  const payload = releaseClone.buildClonedPeWorkPayload({
    rawSource,
    newItemName: "花雨庭起床战争_联机大厅（多地图）",
    uploadedRes: {
      fileName: "Cpp_Map_ClassicLobby_20261211_v30_MCStudio.zip",
      fileInfo: { body: '{"url":"https://pfp/zip"}', file_type: "zip_package", sign: "sig-zip" },
    },
    uploadedChannels: [
      {
        channelId: 3,
        version: 2,
        fileInfo: { body: '{"url":"https://fp/ch3"}', file_type: "image", sign: "sig-ch3" },
      },
    ],
    uploadedVideos: [
      {
        fileInfo: { body: '{"url":"https://fp/vid"}', file_type: "video", sign: "sig-vid" },
        coverFileInfo: { body: '{"url":"https://fp/cov"}', file_type: "image", sign: "sig-cov" },
        size: 15320032,
      },
    ],
    uploadedBannerUrl: "https://x19.fp.ps.netease.com/file/fresh-banner",
  });

  assert.equal(payload.item_name, "花雨庭起床战争_联机大厅（多地图）");
  assert.equal(payload.item_id, "");
  assert.equal(payload.pri_type, 6);
  assert.equal(payload.sub_type, 999);
  assert.equal(payload.mod_version, "3.8");
  assert.equal(payload.lobby_commercialize, true);
  assert.equal(payload.lobby_min_num, 2);
  assert.equal(payload.lobby_max_num, 8);
  assert.equal(payload.lobby_force_max_num, 10);
  assert.deepEqual(Array.from(payload.lobby_tags), [1, 3, 4]);
  assert.equal(payload.charge_type, "worlds");
  assert.equal(payload.charge_desc, "花雨庭起床战争_联机大厅（多地图）付费备注");
  assert.equal(payload.info, rawSource.info);
  assert.equal(payload.author_info, rawSource.author_info);
  assert.equal(payload.update_summary, "修复了严重的bug");
  assert.equal(payload.banner_pic, "https://x19.fp.ps.netease.com/file/fresh-banner");
  assert.equal(payload.tag.length, 3);
  assert.equal(payload.tags.length, 3);
  assert.equal(payload.res.length, 1);
  assert.equal(payload.res[0].res_url.sign, "sig-zip");
  assert.equal(payload.channel.length, 1);
  assert.equal(payload.channel[0].channel_url.sign, "sig-ch3");
  assert.equal(payload.video_info_list.length, 1);
  assert.equal(payload.video_info_list[0].url.sign, "sig-vid");
  assert.equal(payload.video_info_list[0].cover.sign, "sig-cov");
});

test("planLobbyGroupCloneOps renames auto-created default group and creates remaining categories in exact order", async () => {
  const { releaseClone } = await loadCloneHelpers();

  const sourceGroups = [
    { groupId: "s1", name: "起床权益", deletable: false },
    { groupId: "s2", name: "店主皮肤", deletable: true },
    { groupId: "s3", name: "终杀特效", deletable: true },
    { groupId: "s4", name: "拆床特效", deletable: true },
  ];
  const targetExisting = [
    { groupId: "t_default", name: "默认分类", deletable: false },
  ];

  const ops = releaseClone.planLobbyGroupCloneOps(sourceGroups, targetExisting);
  assert.deepEqual(JSON.parse(JSON.stringify(ops)), [
    { kind: "rename", sourceGroupId: "s1", targetGroupId: "t_default", name: "起床权益" },
    { kind: "create", sourceGroupId: "s2", name: "店主皮肤" },
    { kind: "create", sourceGroupId: "s3", name: "终杀特效" },
    { kind: "create", sourceGroupId: "s4", name: "拆床特效" },
  ]);
});

test("orderGoodsForCreation reverses newest-first stockGoods and buildClonedLobbyGoodForm preserves all fields", async () => {
  const { releaseClone, lobbyGoods } = await loadCloneHelpers();

  const ordered = releaseClone.orderGoodsForCreation([{ id: "newest" }, { id: "mid" }, { id: "oldest" }]);
  assert.deepEqual(
    Array.from(ordered.map((x) => x.id)),
    ["oldest", "mid", "newest"],
  );

  const form = releaseClone.buildClonedLobbyGoodForm({
    sourceGood: {
      goodsId: "g1",
      name: "箱子UI商店使用权",
      brief: "箱子ui",
      price: 1000,
      priceType: "diamond",
      status: "accept",
      groupId: "s1",
      order: 0,
      purchaseLimit: 1,
      purchaseScene: [2],
      chargeType: "multiplayer world commodity",
      chargeDesc: "永久有效",
      command: "chest_ui",
      info: "想使用服务器同款箱子Ui商店？",
      rejectMsg: "",
      mallImage: null,
      slider1: null,
      slider2: null,
      slider3: null,
    },
    targetGroupId: "t_default",
    mallImage: {
      fileInfo: { body: '{"url":"https://fp/m"}', file_type: "image", sign: "sig-m" },
      title: "mall.png",
    },
  });

  const payload = lobbyGoods.buildLobbyGoodPayload(form);
  assert.equal(payload.name, "箱子UI商店使用权");
  assert.equal(payload.price, 1000);
  assert.equal(payload.price_type, "diamond");
  assert.equal(payload.purchase_limit, 1);
  assert.deepEqual(Array.from(payload.purchase_scene), [2]);
  assert.equal(payload.group_id, "t_default");
  assert.equal(payload.command, "chest_ui");
  assert.equal(payload.mall_image.sign, "sig-m");
});
