import {
  buildNewPeWorkPayload,
  parseDiscountsFromRaw,
  type PeWorkSavePayloadInput,
} from "./mcdev-release-payload";
import {
  PE_PRI_TYPE_LOBBY,
  PE_PRI_TYPE_PREREQUISITE,
  type NetEaseFileInfoDTO,
  type NetEasePriceType,
  type ReleaseConstsData,
  type ReleaseLobbySettings,
  type ReleaseModOption,
} from "./mcdev-release-types";
import type {
  LobbyGoodFormInput,
  LobbyGoodGroup,
  LobbyGoodImageUploadInput,
  LobbyGoodItem,
} from "./mcdev-lobby-goods";

export type ReleaseCloneJobStatus = "running" | "done" | "error";

export type ReleaseCloneStage =
  | "init"
  | "reading_source"
  | "uploading_package"
  | "uploading_media"
  | "creating_work"
  | "cloning_groups"
  | "cloning_goods"
  | "done"
  | "error";

export interface ReleaseCloneFailedGood {
  sourceGoodsId: string;
  name: string;
  error: string;
}

export interface ReleaseCloneJobState {
  id: string;
  status: ReleaseCloneJobStatus;
  stage: ReleaseCloneStage;
  progressPct: number;
  detail: string;
  sourceItemId: string;
  sourceItemName: string;
  newItemName: string;
  cloneLobbyGoods: boolean;
  randomizeArchiveUuid: boolean;
  originalProjectId: string;
  newProjectId: string;
  newItemId: string;
  packageCopied: boolean;
  channelsCopied: number;
  videosCopied: number;
  clonedGroupsCount: number;
  totalGroupsCount: number;
  clonedGoodsCount: number;
  totalGoodsCount: number;
  failedGoods: ReleaseCloneFailedGood[];
  error: string;
  startedAt: number;
  updatedAt: number;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readString(rec: Record<string, unknown>, keys: string[], fallback = ""): string {
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return fallback;
}

function readNumber(rec: Record<string, unknown>, keys: string[], fallback = 0): number {
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === "number" && Number.isFinite(val)) return val;
    if (typeof val === "string" && val.trim().length > 0) {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function parseSourceTags(raw: Record<string, unknown>): Array<{ name: string; source: number }> {
  const rawSources = Array.isArray(raw.tags)
    ? raw.tags
    : Array.isArray(raw.tag)
      ? raw.tag
      : [];
  const seen = new Set<string>();
  const out: Array<{ name: string; source: number }> = [];
  for (const entry of rawSources) {
    if (typeof entry === "string") {
      const name = entry.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        out.push({ name, source: 0 });
      }
      continue;
    }
    const rec = asRecord(entry);
    const name = readString(rec, ["name", "tag_name", "tag", "title"]);
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push({ name, source: readNumber(rec, ["source"], 0) });
    }
  }
  return out;
}

function parseSourceNumberArray(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((n) => (typeof n === "number" ? n : Number(n)))
    .filter((n) => Number.isFinite(n) && n > 0);
}

function parseSourcePrereqItems(raw: Record<string, unknown>): ReleaseModOption[] {
  const out: ReleaseModOption[] = [];
  const seen = new Set<string>();
  const rawItems = Array.isArray(raw.prerequisite_items) ? raw.prerequisite_items : [];
  for (const entry of rawItems) {
    const rec = asRecord(entry);
    const itemId = readString(rec, ["item_id", "id"]);
    const itemName = readString(rec, ["item_name", "name"], itemId);
    if (itemId && !seen.has(itemId)) {
      seen.add(itemId);
      out.push({ itemId, itemName });
    }
  }
  const rawIds = Array.isArray(raw.prerequisite_item_ids) ? raw.prerequisite_item_ids : [];
  for (const entry of rawIds) {
    const id = typeof entry === "string" || typeof entry === "number" ? String(entry).trim() : "";
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push({ itemId: id, itemName: `前置模组 ${id}` });
    }
  }
  return out;
}

export interface ClonedPeWorkPayloadParams {
  rawSource: Record<string, unknown>;
  newItemName: string;
  consts?: ReleaseConstsData | null;
  uploadedRes?: { fileInfo: NetEaseFileInfoDTO; fileName: string } | null;
  uploadedChannels: Array<{
    channelId: number;
    version: number;
    fileInfo: NetEaseFileInfoDTO;
  }>;
  uploadedVideos: Array<{
    fileInfo: NetEaseFileInfoDTO;
    coverFileInfo?: NetEaseFileInfoDTO;
    size: number;
  }>;
  uploadedBannerUrl?: string;
  uploadedCorpProofUrl?: string;
}

/**
 * Construct an exact 1:1 `POST items/categories/pe/upload` payload cloned from a source PE work's
 * raw detail record, replacing only the work name, charge_desc reference, and freshly signed files.
 */
export function buildClonedPeWorkPayload(
  params: ClonedPeWorkPayloadParams,
): Record<string, unknown> {
  const raw = params.rawSource;
  const newItemName = params.newItemName.trim();
  const sourceItemName = readString(raw, ["item_name", "name"]);

  const priType = readNumber(raw, ["pri_type"]) || 1;
  const isPrerequisite = priType === PE_PRI_TYPE_PREREQUISITE;
  const isLobby = priType === PE_PRI_TYPE_LOBBY;

  const ptRaw = readString(raw, ["price_type"], "free").toLowerCase();
  const priceType: NetEasePriceType =
    ptRaw === "diamond" ? "diamond" : ptRaw === "point" || ptRaw === "emerald" ? "point" : "free";

  const dlcInfo = asRecord(raw.dlc_info);
  const isRelatedMod = Boolean(dlcInfo.dlc_switch ?? dlcInfo.is_dlc);
  const dlcStatus = readString(dlcInfo, ["dlc_type", "status"], "off").toLowerCase();
  const relatedIsMaster = dlcStatus !== "slave" && dlcStatus !== "sub";
  const rawRelateId = readString(raw, ["relate_item_id"]);
  const relatedItemId = rawRelateId === "0" ? "" : rawRelateId;

  const rawLobbyCamps = Array.isArray(raw.lobby_camps) ? raw.lobby_camps : [];
  const lobbyCamps = rawLobbyCamps
    .map((c) => (typeof c === "string" ? c.trim() : readString(asRecord(c), ["name", "title"])))
    .filter(Boolean);

  const lobby: ReleaseLobbySettings = {
    lobbyMinNum: readNumber(raw, ["lobby_min_num"]),
    lobbyMaxNum: readNumber(raw, ["lobby_max_num"]),
    lobbyForceMaxNum: readNumber(raw, ["lobby_force_max_num"]) || 10,
    lobbyTags: parseSourceNumberArray(raw.lobby_tags),
    isLobbyCompetitive: Boolean(raw.is_lobby_competitive),
    isAsymmetric: Boolean(raw.is_asymmetric),
    lobbyCamps,
    lobbyPlayerNum: readNumber(raw, ["lobby_player_num"]) || 0,
    lobbyNormalMode: Boolean(raw.lobby_normal_mode),
    lobbyReconnectTime: readNumber(raw, ["lobby_reconnect_time"]) || 0,
  };

  const sourceTags = parseSourceTags(raw);
  const sourceLabelTypeList = parseSourceNumberArray(raw.label_type_list);

  const rawFirstRes = Array.isArray(raw.res) && raw.res.length > 0 ? asRecord(raw.res[0]) : {};
  const addVersion = rawFirstRes.add_version === undefined ? true : Boolean(rawFirstRes.add_version);

  const constsVersionById = new Map<number, number>();
  for (const ch of params.consts?.peImageChannels || []) {
    if (ch.id > 0 && ch.version > 0) constsVersionById.set(ch.id, ch.version);
  }

  const input: PeWorkSavePayloadInput = {
    itemName: newItemName,
    priType,
    subType: readNumber(raw, ["sub_type"]),
    modSecondType: readNumber(raw, ["mod_second_type"]),
    modVersion: readString(raw, ["mod_version"]),
    recommendTags: sourceLabelTypeList,
    tags: sourceTags.map((t) => t.name),
    brief: readString(raw, ["brief"]),
    info: typeof raw.info === "string" ? raw.info : "",
    peGameIntroduction: readString(raw, ["pe_game_introduction"]),
    updateSummary: readString(raw, ["update_summary"]),
    currentChangeLog: readString(raw, ["current_change_log"]),
    activityDesc: readString(raw, ["activity_desc"]),
    isOriginal: raw.is_original === undefined ? true : Boolean(raw.is_original),
    corpProofUrls: params.uploadedCorpProofUrl ? [params.uploadedCorpProofUrl] : [],
    isDomainServerItem:
      raw.is_domain_server_item === true || Number(raw.is_domain_server_item) === 1,
    syncPcFlag: Boolean(raw.sync_pc_flag),
    peIsAddPlayPlan: Boolean(raw.pe_is_add_play_plan),
    mountCallEnabled: Boolean(raw.mount_call_enabled),
    addVersion,
    weakOffline: false,
    weakOfflineReason: "",
    priceType,
    priceRank: readNumber(raw, ["price_rank"], -4),
    price: readNumber(raw, ["price"]),
    discounts: parseDiscountsFromRaw(raw.discount),
    isRelatedMod,
    relatedIsMaster,
    relatedItemId,
    prerequisiteItems: parseSourcePrereqItems(raw),
    lobby,
    resFile: params.uploadedRes
      ? {
          fileInfo: params.uploadedRes.fileInfo,
          fileName: params.uploadedRes.fileName,
          addVersion,
        }
      : undefined,
    channels: params.uploadedChannels.map((c) => ({
      channelId: c.channelId,
      version: constsVersionById.get(c.channelId) || c.version || 1,
      fileInfo: c.fileInfo,
    })),
    videos: params.uploadedVideos.map((v) => ({
      fileInfo: v.fileInfo,
      coverFileInfo: v.coverFileInfo,
      size: v.size,
    })),
    isCheckApply: false,
  };

  const payload = buildNewPeWorkPayload(input, params.consts);

  // Preserve source-exact fields that NetEase keeps on existing Lobby / PE works
  const sourceModVersion = readString(raw, ["mod_version"]);
  if (sourceModVersion) {
    payload.mod_version = sourceModVersion;
  }

  if (!isPrerequisite && sourceTags.length > 0) {
    payload.tag = sourceTags;
    payload.tags = sourceTags;
  }
  if (!isPrerequisite && sourceLabelTypeList.length > 0) {
    payload.label_type_list = sourceLabelTypeList;
  }

  // Keep raw HTML info verbatim without mutating whitespace or inline styles
  if (typeof raw.info === "string" && raw.info.length > 0) {
    payload.info = raw.info;
  }

  const authorInfo = typeof raw.author_info === "string" ? raw.author_info : "";
  if (authorInfo.trim()) {
    payload.author_info = authorInfo;
  }

  if (params.uploadedBannerUrl) {
    payload.banner_pic = params.uploadedBannerUrl;
  }

  if (isLobby) {
    payload.lobby_commercialize = Boolean(raw.lobby_commercialize);
  }

  const sourceChargeType = readString(raw, ["charge_type"]);
  if (sourceChargeType) {
    payload.charge_type = sourceChargeType;
  }

  const sourceChargeDesc = readString(raw, ["charge_desc"]);
  if (sourceChargeDesc) {
    payload.charge_desc =
      sourceItemName && sourceChargeDesc.includes(sourceItemName)
        ? sourceChargeDesc.split(sourceItemName).join(newItemName)
        : sourceChargeDesc;
  } else {
    payload.charge_desc = `${newItemName}付费备注`;
  }

  payload.searchable = raw.searchable === undefined ? true : Boolean(raw.searchable);
  payload.item_update_push =
    raw.item_update_push === undefined ? true : Boolean(raw.item_update_push);
  payload.version_compatible_enable = Boolean(raw.version_compatible_enable);
  if (!isPrerequisite) {
    payload.anti_cheat_enable = readNumber(raw, ["anti_cheat_enable"]);
  }

  return payload;
}

export type LobbyGroupCloneOp =
  | { kind: "keep"; sourceGroupId: string; targetGroupId: string; name: string }
  | { kind: "rename"; sourceGroupId: string; targetGroupId: string; name: string }
  | { kind: "create"; sourceGroupId: string; name: string };

/**
 * Plan how to mirror `sourceGroups` onto a newly created target work's existing groups.
 * NetEase auto-creates 1 undeletable default group on every new Lobby work; we reuse & rename
 * that default group for `sourceGroups[0]` instead of leaving an extra orphan group behind.
 */
export function planLobbyGroupCloneOps(
  sourceGroups: LobbyGoodGroup[],
  targetExistingGroups: LobbyGoodGroup[],
): LobbyGroupCloneOp[] {
  if (sourceGroups.length === 0) return [];

  const ops: LobbyGroupCloneOp[] = [];
  const usedTargetIds = new Set<string>();

  const defaultTarget =
    targetExistingGroups.find((g) => !g.deletable) || targetExistingGroups[0] || null;

  for (let i = 0; i < sourceGroups.length; i += 1) {
    const src = sourceGroups[i];
    const name = src.name.trim() || `分类 ${i + 1}`;

    if (i === 0 && defaultTarget && !usedTargetIds.has(defaultTarget.groupId)) {
      usedTargetIds.add(defaultTarget.groupId);
      ops.push({
        kind: defaultTarget.name.trim() === name ? "keep" : "rename",
        sourceGroupId: src.groupId,
        targetGroupId: defaultTarget.groupId,
        name,
      });
      continue;
    }

    const nameMatch = targetExistingGroups.find(
      (g) => !usedTargetIds.has(g.groupId) && g.name.trim() === name,
    );
    if (nameMatch) {
      usedTargetIds.add(nameMatch.groupId);
      ops.push({
        kind: "keep",
        sourceGroupId: src.groupId,
        targetGroupId: nameMatch.groupId,
        name,
      });
      continue;
    }

    ops.push({
      kind: "create",
      sourceGroupId: src.groupId,
      name,
    });
  }

  return ops;
}

/**
 * NetEase's `goods/pe/{itemId}/` returns newest-created goods first.
 * Reversing `stockGoods` before creating them ensures the cloned list matches the source order.
 */
export function orderGoodsForCreation<T>(stockGoods: T[]): T[] {
  return [...stockGoods].reverse();
}

export function buildClonedLobbyGoodForm(params: {
  sourceGood: LobbyGoodItem;
  targetGroupId: string;
  mallImage?: LobbyGoodImageUploadInput | null;
  slider1?: LobbyGoodImageUploadInput | null;
  slider2?: LobbyGoodImageUploadInput | null;
  slider3?: LobbyGoodImageUploadInput | null;
}): LobbyGoodFormInput {
  const g = params.sourceGood;
  const name = g.name.trim() || "未命名商品";
  const brief = g.brief.trim() || name;
  const purchaseScene =
    Array.isArray(g.purchaseScene) && g.purchaseScene.length > 0 ? [...g.purchaseScene] : [2];

  return {
    name,
    brief,
    command: g.command.trim(),
    price: g.price,
    priceType: g.priceType || "diamond",
    purchaseLimit: Number.isFinite(g.purchaseLimit) ? Math.trunc(g.purchaseLimit) : -1,
    purchaseScene,
    groupId: params.targetGroupId,
    chargeType: g.chargeType.trim() || "multiplayer world commodity",
    chargeDesc: g.chargeDesc.trim() || brief,
    info: g.info.trim() || brief,
    mallImage: params.mallImage ?? null,
    slider1: params.slider1 ?? null,
    slider2: params.slider2 ?? null,
    slider3: params.slider3 ?? null,
  };
}
