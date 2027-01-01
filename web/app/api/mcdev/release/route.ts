import {
  asRecord,
  extractData,
  getItems,
  getSessionToken,
  invalidateCatalogCache,
  json,
  mcDevDelete,
  mcDevGet,
  mcDevGetPaged,
  mcDevPost,
  mcDevPut,
  readNumber,
  readString,
  unauthorized,
} from "../_lib";
import { formatShanghaiDateTime } from "../../../../lib/mcdev-mailbox-types";
import {
  buildApplyReviewPayload,
  buildDiscountPayload,
  buildNewPeWorkPayload,
  buildUpdatePeWorkPayload,
  parseDiscountsFromRaw,
  resolvePriceFields,
  type PeWorkSavePayloadInput,
} from "../../../../lib/mcdev-release-payload";
import {
  extractQuotaExceededFromError,
  extractRecommendTagIds,
  normalizeWorkStatus,
  parseShanghaiTimestampMs,
  parseSubmissionQuotaList,
  PE_PRI_TYPE_FALLBACK,
  PE_VIDEO_COVER_CHANNEL_ID,
  type NetEasePriceType,
  type PeChannelDef,
  type PeCommonOption,
  type PeModSecondTypeOption,
  type ReleaseConstsData,
  type ReleaseDiscountConfig,
  type ReleaseFeedbackItem,
  type ReleaseLobbySettings,
  type ReleaseModOption,
  type ReleaseResourceChannel,
  type ReleaseResourceDetail,
  type ReleaseResourceFile,
  type ReleaseResourceItem,
  type ReleaseSubmissionQuotaItem,
  type ReleaseSyncItemInfo,
  type ReleaseVideoItem,
} from "../../../../lib/mcdev-release-types";

export const dynamic = "force-dynamic";

// 30-minute shared server-side cache for global static NetEase PE constants
const CONSTS_CACHE_TTL_MS = 30 * 60 * 1000;
let constsCache: { expiresAt: number; data: ReleaseConstsData } | null = null;

function extractCoverUrlFromRecord(rec: Record<string, unknown>): string {
  const direct = readString(rec, ["cover", "cover_url", "icon_url", "banner_pic"]);
  if (direct && /^https?:\/\//i.test(direct)) return direct;
  const channels = Array.isArray(rec.channel) ? rec.channel : [];
  for (const ch of channels) {
    const cRec = asRecord(ch);
    const url = readString(cRec, ["channel_url", "url"]);
    if (url && /^https?:\/\//i.test(url)) return url;
  }
  return "";
}

function parseResourceItem(entry: unknown): ReleaseResourceItem {
  const rec = asRecord(entry);
  const rawStatus = readString(rec, ["status"]);
  const rawApplyTime = rec.apply_review_time ?? rec.review_time ?? rec.submit_time;
  const syncInfo = asRecord(rec.sync_item_info);
  const syncItemStatus = readString(syncInfo, ["status"]);
  return {
    itemId: readString(rec, ["item_id", "id"]),
    itemName: readString(rec, ["item_name", "name"], "未命名资源"),
    status: normalizeWorkStatus(rawStatus),
    rawStatus,
    itemRealStatus: readNumber(rec, ["item_real_status"]),
    priType: readNumber(rec, ["pri_type"]),
    subType: readNumber(rec, ["sub_type"]),
    priceType: readString(rec, ["price_type"], "free"),
    price: readNumber(rec, ["price"]),
    priceRank: readNumber(rec, ["price_rank"]),
    createTime: formatShanghaiDateTime(rec.create_time),
    applyReviewTime: formatShanghaiDateTime(rawApplyTime),
    applyReviewTimestampMs: parseShanghaiTimestampMs(rawApplyTime),
    onlineTime: formatShanghaiDateTime(rec.online_time),
    weakOffline: Boolean(rec.weak_offline),
    weakOfflineReason: readString(rec, ["weak_offline_reason"]),
    isOriginal: rec.is_original === undefined ? true : Boolean(rec.is_original),
    syncPcFlag: Boolean(rec.sync_pc_flag),
    isSync: Boolean(rec.is_sync) || Boolean(readString(syncInfo, ["item_id"])),
    syncItemStatus,
    modCode: readString(rec, ["vanity_number", "normal_number"]),
    itemVersion: readString(rec, ["item_version"]),
    coverUrl: extractCoverUrlFromRecord(rec),
  };
}

function extractUrlField(val: unknown): string {
  if (typeof val === "string") return val.trim();
  const rec = asRecord(val);
  const body = typeof rec.body === "string" ? rec.body : "";
  if (body) {
    try {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      if (typeof parsed.url === "string") return parsed.url.trim();
    } catch {
      const m = /"url"\s*:\s*"([^"]+)"/.exec(body);
      if (m) return m[1];
    }
  }
  return readString(rec, ["url", "cdn_url", "channel_url"]);
}

function parsePrerequisiteItems(raw: Record<string, unknown>): ReleaseModOption[] {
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

function parseSyncItemInfo(raw: Record<string, unknown>): ReleaseSyncItemInfo | null {
  const info = asRecord(raw.sync_item_info);
  const keys = Object.keys(info);
  if (!keys.length) return null;
  const itemId = readString(info, ["item_id", "id"]);
  const rawStatus = readString(info, ["status"]);
  const itemName = readString(info, ["item_name", "name"]);
  const brief = readString(info, ["brief"]);
  const detailInfo = readString(info, ["info"]);
  const priType = readNumber(info, ["pri_type"]);
  const subType = readNumber(info, ["sub_type"]);
  const availableScope = readString(info, ["available_scope"]);
  const includeMap = Boolean(info.include_map);
  const rawTags = Array.isArray(info.tag) ? info.tag : Array.isArray(info.tags) ? info.tags : [];
  const tags = rawTags
    .map((t) => (typeof t === "number" ? t : typeof t === "string" ? Number(t) : readNumber(asRecord(t), ["id", "value"])))
    .filter((n) => Number.isFinite(n) && n > 0);
  const rawChannels = Array.isArray(info.channel) ? info.channel : [];
  const channels: ReleaseResourceChannel[] = rawChannels.map((entry) => {
    const rec = asRecord(entry);
    return {
      channelId: readNumber(rec, ["channel_id", "id"]),
      channelUrl: extractUrlField(rec.channel_url ?? rec.url),
      version: readNumber(rec, ["version"]),
    };
  });
  if (!itemId && !rawStatus && !itemName && !brief && !detailInfo && !priType && !channels.length) {
    return null;
  }
  return {
    itemId,
    itemName,
    status: normalizeWorkStatus(rawStatus),
    rawStatus,
    priType,
    subType,
    availableScope,
    includeMap,
    brief,
    info: detailInfo,
    tags,
    channels,
    weakOffline: Boolean(info.weak_offline),
    weakOfflineReason: readString(info, ["weak_offline_reason"]),
  };
}

function parseResourceDetail(
  itemId: string,
  rawPayload: unknown,
  consts?: ReleaseConstsData | null,
): ReleaseResourceDetail {
  const raw = asRecord(extractData(rawPayload));
  const rawStatus = readString(raw, ["status"]);
  const rawApplyTime = raw.apply_review_time ?? raw.review_time ?? raw.submit_time;
  const rawRes = Array.isArray(raw.res) ? raw.res : [];
  const resList: ReleaseResourceFile[] = rawRes.map((entry) => {
    const rec = asRecord(entry);
    const resInfo = asRecord(rec.res_info);
    return {
      resId: readString(rec, ["res_id", "id"]),
      resName: readString(rec, ["res_name"], "resource.zip"),
      resUrl: extractUrlField(rec.res_url),
      cdnUrl: readString(rec, ["cdn_url"]),
      resSize: readNumber(resInfo, ["res_size", "size"]),
      resMd5: readString(resInfo, ["res_md5", "md5"]),
      resTime: formatShanghaiDateTime(resInfo.res_time ?? resInfo.time),
      addVersion: Boolean(rec.add_version),
    };
  });

  const rawChannels = Array.isArray(raw.channel) ? raw.channel : [];
  const channels: ReleaseResourceChannel[] = rawChannels.map((entry) => {
    const rec = asRecord(entry);
    return {
      channelId: readNumber(rec, ["channel_id"]),
      channelUrl: extractUrlField(rec.channel_url),
      version: readNumber(rec, ["version"]),
    };
  });

  const rawVideos = Array.isArray(raw.video_info_list) ? raw.video_info_list : [];
  const videos: ReleaseVideoItem[] = rawVideos
    .map((entry) => {
      const rec = asRecord(entry);
      return {
        url: extractUrlField(rec.url),
        cover: extractUrlField(rec.cover),
        size: readNumber(rec, ["size"]),
      };
    })
    .filter((v) => Boolean(v.url));

  const rawTagSources = [
    ...(Array.isArray(raw.tags) ? raw.tags : []),
    ...(Array.isArray(raw.tag) ? raw.tag : []),
  ];
  const tags = Array.from(
    new Set(
      rawTagSources
        .map((t) =>
          typeof t === "string"
            ? t.trim()
            : readString(asRecord(t), ["name", "tag_name", "tag", "title", "id"]),
        )
        .filter(Boolean),
    ),
  );

  const recommendTags = extractRecommendTagIds(raw, consts);
  const syncItemInfo = parseSyncItemInfo(raw);

  const rawProofs = Array.isArray(raw.corp_proof_image)
    ? raw.corp_proof_image
    : typeof raw.corp_proof_image === "string" && raw.corp_proof_image.trim()
      ? [raw.corp_proof_image]
      : [];
  const corpProofImages = rawProofs.map(extractUrlField).filter(Boolean);

  const ptRaw = readString(raw, ["price_type"], "free").toLowerCase();
  const priceType: NetEasePriceType =
    ptRaw === "diamond" ? "diamond" : ptRaw === "point" || ptRaw === "emerald" ? "point" : "free";

  const dlcInfo = asRecord(raw.dlc_info);
  const isRelatedMod = Boolean(dlcInfo.dlc_switch ?? dlcInfo.is_dlc);
  const dlcStatus = readString(dlcInfo, ["dlc_type", "status"], "off").toLowerCase();
  const relatedIsMaster = dlcStatus !== "slave" && dlcStatus !== "sub";
  const rawRelateId = readString(raw, ["relate_item_id"]);
  const relatedItemId = rawRelateId === "0" ? "" : rawRelateId;

  const rawLobbyTags = Array.isArray(raw.lobby_tags) ? raw.lobby_tags : [];
  const lobbyTags = rawLobbyTags
    .map((n) => (typeof n === "number" ? n : Number(n)))
    .filter((n) => Number.isFinite(n) && n > 0);
  const rawLobbyCamps = Array.isArray(raw.lobby_camps) ? raw.lobby_camps : [];
  const lobbyCamps = rawLobbyCamps
    .map((c) => (typeof c === "string" ? c.trim() : readString(asRecord(c), ["name", "title"])))
    .filter(Boolean);

  const lobby: ReleaseLobbySettings = {
    lobbyMinNum: readNumber(raw, ["lobby_min_num"]),
    lobbyMaxNum: readNumber(raw, ["lobby_max_num"]),
    lobbyForceMaxNum: readNumber(raw, ["lobby_force_max_num"]) || 10,
    lobbyTags,
    isLobbyCompetitive: Boolean(raw.is_lobby_competitive),
    isAsymmetric: Boolean(raw.is_asymmetric),
    lobbyCamps,
    lobbyPlayerNum: readNumber(raw, ["lobby_player_num"]) || 2,
    lobbyNormalMode: raw.lobby_normal_mode === undefined ? true : Boolean(raw.lobby_normal_mode),
    lobbyReconnectTime: readNumber(raw, ["lobby_reconnect_time"]) || 5,
  };

  return {
    itemId: readString(raw, ["item_id"], itemId),
    itemName: readString(raw, ["item_name"]),
    modCode: readString(raw, ["vanity_number", "normal_number"]),
    itemVersion: readString(raw, ["item_version"]),
    status: normalizeWorkStatus(rawStatus),
    rawStatus,
    applyReviewTime: formatShanghaiDateTime(rawApplyTime),
    applyReviewTimestampMs: parseShanghaiTimestampMs(rawApplyTime),
    priType: readNumber(raw, ["pri_type"]) || 1,
    subType: readNumber(raw, ["sub_type"]),
    modSecondType: readNumber(raw, ["mod_second_type"]),
    modVersion: readString(raw, ["mod_version"]),
    recommendTags,
    tags,
    brief: readString(raw, ["brief"]),
    info: readString(raw, ["info"]),
    peGameIntroduction: readString(raw, ["pe_game_introduction"]),
    updateSummary: readString(raw, ["update_summary"]),
    currentChangeLog: readString(raw, ["current_change_log"]),
    activityDesc: readString(raw, ["activity_desc"]),
    isOriginal: raw.is_original === undefined ? true : Boolean(raw.is_original),
    corpProofImages,
    isDomainServerItem:
      raw.is_domain_server_item === true ||
      Number(raw.is_domain_server_item) === 1,
    syncPcFlag: Boolean(raw.sync_pc_flag),
    isSync: Boolean(raw.is_sync) || Boolean(syncItemInfo?.itemId),
    isSuitablePc: Boolean(raw.is_suitable_pc),
    canSynchronizePcOld: Boolean(raw.can_synchronize_pc_old),
    syncItemInfo,
    peIsAddPlayPlan: Boolean(raw.pe_is_add_play_plan),
    mountCallEnabled: Boolean(raw.mount_call_enabled),
    weakOffline: Boolean(raw.weak_offline),
    weakOfflineReason: readString(raw, ["weak_offline_reason"]),
    priceType,
    price: readNumber(raw, ["price"]),
    priceRank: readNumber(raw, ["price_rank"]),
    discounts: parseDiscountsFromRaw(raw.discount),
    isRelatedMod,
    relatedIsMaster,
    relatedItemId,
    relatedItemName: "",
    prerequisiteItems: parsePrerequisiteItems(raw),
    lobby,
    resList,
    channels,
    videos,
    raw,
  };
}

function parseCommonTitleList(raw: unknown): PeCommonOption[] {
  if (!Array.isArray(raw)) return [];
  const out: PeCommonOption[] = [];
  for (const entry of raw) {
    const rec = asRecord(entry);
    const hasExplicitId = "id" in rec || "value" in rec;
    const id = readNumber(rec, ["id", "value"]);
    const title = readString(rec, ["title", "name", "label"]);
    if ((id > 0 || (hasExplicitId && id === 0)) && title) out.push({ id, title });
  }
  return out;
}

function parseConsts(mcConstsRaw: unknown, itemTagRaw: unknown): ReleaseConstsData {
  const cData = asRecord(extractData(mcConstsRaw));

  // 1. PE pri_type
  const priTypeObj = asRecord(cData.pri_type);
  const parsedPriTypes = parseCommonTitleList(priTypeObj.pe);
  const priTypes = parsedPriTypes.length ? parsedPriTypes : PE_PRI_TYPE_FALLBACK;

  // 2. PE sub_type map: sub_type.pe -> { "1": [{id, title}, ...], "2": [...] }
  const subTypeObj = asRecord(cData.sub_type);
  const subTypePe = asRecord(subTypeObj.pe);
  const subTypesByPriType: Record<number, PeCommonOption[]> = {};
  for (const [k, val] of Object.entries(subTypePe)) {
    const priId = Number.parseInt(k, 10);
    if (!Number.isFinite(priId) || priId <= 0) continue;
    const list = parseCommonTitleList(val);
    if (list.length) subTypesByPriType[priId] = list;
  }

  // 3. PE mod_second_type["2"]
  const modSecondObj = asRecord(cData.mod_second_type);
  const rawSecond = Array.isArray(modSecondObj["2"]) ? modSecondObj["2"] : [];
  const modSecondTypes: PeModSecondTypeOption[] = rawSecond
    .map((entry) => {
      const rec = asRecord(entry);
      return {
        id: readNumber(rec, ["id"]),
        title: readString(rec, ["title", "name"]),
        fileType: readString(rec, ["file_type"]),
        fpType: readString(rec, ["fp_type"]),
        modVersion: Boolean(rec.mod_version),
      };
    })
    .filter((item) => item.id > 0 && Boolean(item.title));

  // 4. modAPI versions (cData.mod_version — NOT MC game versions!)
  const modVersions: string[] = Array.isArray(cData.mod_version)
    ? cData.mod_version.map((v) => String(v ?? "").trim()).filter(Boolean)
    : [];

  // 5. Recommend tags: label_type["1"] (玩法) & label_type["2"] (主题)
  const labelTypeObj = asRecord(cData.label_type);
  const recommendTags = {
    gameplay: parseCommonTitleList(labelTypeObj["1"]),
    theme: parseCommonTitleList(labelTypeObj["2"]),
  };

  // 6. Lobby tags
  const lobbyTags = parseCommonTitleList(cData.lobby_tags);

  // 7. Required PE image channels: channel.pe + channel.pe_multi excluding channel id === 7 (video cover)
  const channelObj = asRecord(cData.channel);
  const rawPeChannels = [
    ...(Array.isArray(channelObj.pe) ? channelObj.pe : []),
    ...(Array.isArray(channelObj.pe_multi) ? channelObj.pe_multi : []),
  ];
  const seenChannelIds = new Set<number>();
  const peImageChannels: PeChannelDef[] = [];
  for (const ch of rawPeChannels) {
    const rec = asRecord(ch);
    const id = readNumber(rec, ["id", "channel_id"]);
    if (id <= 0 || id === PE_VIDEO_COVER_CHANNEL_ID || seenChannelIds.has(id)) continue;
    seenChannelIds.add(id);
    peImageChannels.push({
      id,
      title: readString(rec, ["title", "name", "desc"], `展示图 #${id}`),
      width: readNumber(rec, ["width"]),
      height: readNumber(rec, ["height"]),
      version: readNumber(rec, ["version"]),
      vipOnly: Boolean(rec.vip_only),
    });
  }

  // 8. Official searchable item tags (from /item-tag -> ItemTagVO.tag_list)
  const itemTagLimit = readNumber(cData, ["item_tag_limit"]) || 10;
  const tags: Array<{ id: string; name: string }> = [];
  const seenTagNames = new Set<string>();
  const tData = asRecord(extractData(itemTagRaw));
  const rawTags =
    tData.tag_list ||
    tData.tags ||
    tData.item ||
    tData.list ||
    tData.pe ||
    (Array.isArray(extractData(itemTagRaw)) ? extractData(itemTagRaw) : []);
  if (Array.isArray(rawTags)) {
    for (const t of rawTags) {
      const rec = asRecord(t);
      const name = typeof t === "string" ? t.trim() : readString(rec, ["name", "tag_name", "title", "label"]);
      const id = typeof t === "string" ? t.trim() : readString(rec, ["id", "tag_id", "name"], name);
      if (name && !seenTagNames.has(name)) {
        seenTagNames.add(name);
        tags.push({ id, name });
      }
    }
  }

  // 9. PC Sync constants (pri_type.comp, sub_type.pc, available_scope, tag.comp, channel.comp)
  const pcPriTypes = parseCommonTitleList(priTypeObj.comp);
  const subTypePc = asRecord(subTypeObj.pc);
  const pcSubTypesByPriType: Record<number, PeCommonOption[]> = {};
  for (const [k, val] of Object.entries(subTypePc)) {
    const priId = Number.parseInt(k, 10);
    if (!Number.isFinite(priId) || priId <= 0) continue;
    const list = parseCommonTitleList(val);
    if (list.length) pcSubTypesByPriType[priId] = list;
  }
  const pcAvailableScopes = Array.isArray(cData.available_scope)
    ? cData.available_scope
        .map((entry) => {
          const rec = asRecord(entry);
          return {
            id: readString(rec, ["id", "value"]),
            title: readString(rec, ["title", "name", "label"]),
          };
        })
        .filter((item) => Boolean(item.id && item.title))
    : [];
  const tagConstsObj = asRecord(cData.tag);
  const pcTags = parseCommonTitleList(tagConstsObj.comp);
  const rawPcChannels = Array.isArray(channelObj.comp) ? channelObj.comp : [];
  const seenPcChannelIds = new Set<number>();
  const pcImageChannels: PeChannelDef[] = [];
  for (const ch of rawPcChannels) {
    const rec = asRecord(ch);
    const id = readNumber(rec, ["id", "channel_id"]);
    if (id <= 0 || id === PE_VIDEO_COVER_CHANNEL_ID || seenPcChannelIds.has(id)) continue;
    seenPcChannelIds.add(id);
    pcImageChannels.push({
      id,
      title: readString(rec, ["title", "name", "desc"], `PC 展示图 #${id}`),
      width: readNumber(rec, ["width"]),
      height: readNumber(rec, ["height"]),
      version: readNumber(rec, ["version"]),
      vipOnly: Boolean(rec.vip_only),
    });
  }

  return {
    priTypes,
    subTypesByPriType,
    modSecondTypes,
    modVersions,
    recommendTags,
    lobbyTags,
    peImageChannels,
    itemTagLimit,
    tags,
    pcPriTypes,
    pcSubTypesByPriType,
    pcAvailableScopes,
    pcTags,
    pcImageChannels,
  };
}

async function getOrFetchConsts(token: string, fresh = false): Promise<ReleaseConstsData> {
  if (!fresh && constsCache && constsCache.expiresAt > Date.now()) {
    return constsCache.data;
  }
  const [constsRes, tagsRes] = await Promise.all([
    mcDevGet(token, "items/mc_consts/"),
    mcDevGet(token, "item-tag/"),
  ]);
  const parsed = parseConsts(constsRes.ok ? constsRes.data : {}, tagsRes.ok ? tagsRes.data : {});
  if (
    constsRes.ok &&
    (parsed.peImageChannels.length > 0 ||
      parsed.recommendTags.gameplay.length > 0 ||
      Object.keys(parsed.subTypesByPriType).length > 0)
  ) {
    constsCache = { expiresAt: Date.now() + CONSTS_CACHE_TTL_MS, data: parsed };
  }
  return parsed;
}

export async function GET(request: Request) {
  const token = getSessionToken(request);
  if (!token) return unauthorized();

  const url = new URL(request.url);
  const action = (url.searchParams.get("action") || "list").trim();

  if (action === "quota") {
    const rawCat = (url.searchParams.get("category") || "pe").trim().toLowerCase();
    const category = rawCat === "comp" || rawCat === "pc" ? "comp" : "pe";
    const res = await mcDevGet(token, "items/submission-quota", { category });
    if (!res.ok) {
      return json(
        { ok: false, error: res.error || "获取提审次数配额失败" },
        { status: res.status === 401 ? 401 : 502 },
      );
    }
    const quotaList: ReleaseSubmissionQuotaItem[] = parseSubmissionQuotaList(res.data);
    return json({ ok: true, category, quotaList });
  }

  if (action === "consts") {
    const fresh = url.searchParams.get("fresh") === "1";
    const cached = !fresh && Boolean(constsCache && constsCache.expiresAt > Date.now());
    const data = await getOrFetchConsts(token, fresh);
    return json({ ok: true, consts: data, cached });
  }

  if (action === "search_mods") {
    const q = (url.searchParams.get("q") || "").trim();
    const mode = (url.searchParams.get("mode") || "related").trim();
    if (mode === "prerequisite") {
      const res = await mcDevGet(token, "items/categories/pe/", {
        pri_type: 9,
        item_name: q || undefined,
        start: 0,
        span: 30,
      });
      if (!res.ok) {
        return json({ ok: true, mods: [] });
      }
      const items = getItems(res).map((rec) => ({
        itemId: readString(rec, ["item_id", "id"]),
        itemName: readString(rec, ["item_name", "name"]),
        priType: readNumber(rec, ["pri_type"]),
        status: readString(rec, ["status"]),
      }));
      return json({ ok: true, mods: items.filter((m) => m.itemId) });
    }

    // Search user's own PE works from shared catalog cache
    const listRes = await mcDevGetPaged(token, "items/categories/pe", {}, 3000);
    if (!listRes.ok) {
      return json({ ok: true, mods: [] });
    }
    const lowerQ = q.toLowerCase();
    const mods = getItems(listRes)
      .map((rec) => ({
        itemId: readString(rec, ["item_id", "id"]),
        itemName: readString(rec, ["item_name", "name"]),
        priType: readNumber(rec, ["pri_type"]),
        status: readString(rec, ["status"]),
      }))
      .filter((m) => m.itemId && (!lowerQ || m.itemName.toLowerCase().includes(lowerQ) || m.itemId.includes(lowerQ)))
      .slice(0, 30);
    return json({ ok: true, mods });
  }

  if (action === "detail") {
    const itemId = (url.searchParams.get("itemId") || "").trim();
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const [res, consts] = await Promise.all([
      mcDevGet(token, `items/categories/pe/${encodeURIComponent(itemId)}`),
      getOrFetchConsts(token, false).catch(() => null),
    ]);
    if (!res.ok) {
      return json(
        { ok: false, error: res.error || "获取资源详情失败" },
        { status: res.status === 401 ? 401 : 502 },
      );
    }
    const detail = parseResourceDetail(itemId, res.data, consts);
    return json({ ok: true, detail });
  }

  if (action === "feedback") {
    const itemId = (url.searchParams.get("itemId") || "").trim();
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const res = await mcDevGet(token, `items/categories/pe/${encodeURIComponent(itemId)}/feedback`);
    if (!res.ok) {
      return json(
        { ok: false, error: res.error || "获取审核反馈失败" },
        { status: res.status === 401 ? 401 : 502 },
      );
    }
    const raw = extractData(res.data);
    const rows = Array.isArray(raw) ? raw : [raw];
    const items: ReleaseFeedbackItem[] = rows
      .map((r) => {
        const rec = asRecord(r);
        return {
          feedback: readString(rec, ["feedback", "reason", "msg"]),
          richFeedback: readString(rec, ["rich_feedback", "richFeedback"]),
          opTime: formatShanghaiDateTime(rec.op_time ?? rec.opTime ?? rec.time),
        };
      })
      .filter((r) => Boolean(r.feedback || r.richFeedback || r.opTime));
    return json({ ok: true, feedbacks: items });
  }

  // Default: PE-only full resource list reusing shared catalogPageCache + automatic retry
  const fresh = url.searchParams.get("fresh") === "1";
  if (fresh) {
    invalidateCatalogCache(token, "items/categories/pe");
  }

  const [res, quotaRes] = await Promise.all([
    mcDevGetPaged(token, "items/categories/pe", {}, 3000),
    mcDevGet(token, "items/submission-quota", { category: "pe" }).catch(() => null),
  ]);
  if (!res.ok) {
    return json(
      { ok: false, error: res.error || "获取 PE 资源列表失败，请重试" },
      { status: res.status === 401 ? 401 : 502 },
    );
  }
  const items = getItems(res).map(parseResourceItem);
  const data = asRecord(extractData(res.data));
  const count = readNumber(data, ["count", "total"]) || items.length;
  const quotaList: ReleaseSubmissionQuotaItem[] =
    quotaRes && quotaRes.ok ? parseSubmissionQuotaList(quotaRes.data) : [];

  return json({ ok: true, items, count, quotaList });
}

export async function POST(request: Request) {
  const token = getSessionToken(request);
  if (!token) return unauthorized();

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "请求体格式无效" }, { status: 400 });
  }

  const action = String(body.action || "").trim();
  const itemId = String(body.itemId || "").trim();

  if (action === "apply_review") {
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const reviewText = String(body.reviewText || "").trim();
    const conflictNotifyType = Array.isArray(body.conflictNotifyType)
      ? body.conflictNotifyType.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : undefined;
    const applyPath = `items/categories/pe/${encodeURIComponent(itemId)}/apply_review`;
    let res = await mcDevPut(
      token,
      applyPath,
      buildApplyReviewPayload({
        reviewText,
        isCheckApply: body.isCheckApply === true,
        conflictNotifyType,
      }),
    );
    // If NetEase replies with queue-too-long precheck confirmation (`need_check_apply: true`),
    // automatically re-submit with `is_check_apply: true` so the user's explicit submission completes.
    if (res.ok && body.isCheckApply !== true) {
      const resData = asRecord(extractData(res.data));
      if (resData.need_check_apply === true) {
        res = await mcDevPut(
          token,
          applyPath,
          buildApplyReviewPayload({
            reviewText,
            isCheckApply: true,
            conflictNotifyType,
          }),
        );
      }
    }
    if (!res.ok) {
      const quotaErr = extractQuotaExceededFromError(res.data);
      console.error(
        "[mcdev release apply_review]",
        JSON.stringify({
          itemId,
          status: res.status,
          error: res.error,
          upstreamData: res.data,
        }),
      );
      return json(
        {
          ok: false,
          error: res.error || "提交审核失败",
          ...(quotaErr
            ? {
                quotaExceeded: true,
                quotaUsed: quotaErr.used,
                quotaLimit: quotaErr.limit,
              }
            : {}),
        },
        { status: res.status === 401 ? 401 : quotaErr ? 409 : 502 },
      );
    }
    invalidateCatalogCache(token, "items/categories/pe");
    return json({ ok: true, data: extractData(res.data) });
  }

  if (action === "cancel_review") {
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const res = await mcDevPut(token, `items/categories/pe/${encodeURIComponent(itemId)}/cancel_review`, {});
    if (!res.ok) {
      return json({ ok: false, error: res.error || "撤回审核失败" }, { status: res.status === 401 ? 401 : 502 });
    }
    invalidateCatalogCache(token, "items/categories/pe");
    return json({ ok: true });
  }

  if (action === "apply_self_test") {
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const res = await mcDevPut(token, `items/categories/pe/${encodeURIComponent(itemId)}/self-test-apply`, {
      self_test_pass_check: body.selfTestPassCheck === true,
    });
    if (!res.ok) {
      return json({ ok: false, error: res.error || "提交自测失败" }, { status: res.status === 401 ? 401 : 502 });
    }
    invalidateCatalogCache(token, "items/categories/pe");
    return json({ ok: true });
  }

  if (action === "cancel_self_test") {
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const res = await mcDevPut(token, `items/categories/pe/${encodeURIComponent(itemId)}/cancel_self_test`, {});
    if (!res.ok) {
      return json({ ok: false, error: res.error || "取消自测失败" }, { status: res.status === 401 ? 401 : 502 });
    }
    invalidateCatalogCache(token, "items/categories/pe");
    return json({ ok: true });
  }

  if (action === "online") {
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const res = await mcDevPut(token, `items/categories/pe/${encodeURIComponent(itemId)}/online`, {
      op_platform: String(body.opPlatform || "all"),
    });
    if (!res.ok) {
      return json({ ok: false, error: res.error || "上架失败" }, { status: res.status === 401 ? 401 : 502 });
    }
    invalidateCatalogCache(token, "items/categories/pe");
    return json({ ok: true });
  }

  if (action === "appoint_online") {
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const appointTime = String(body.appointOnlineTime || "").trim();
    if (!appointTime) return json({ ok: false, error: "请填写定时上架时间" }, { status: 400 });
    const res = await mcDevPut(token, `items/categories/pe/${encodeURIComponent(itemId)}/appoint_online`, {
      appoint_online_time: appointTime,
      op_platform: String(body.opPlatform || "all"),
    });
    if (!res.ok) {
      return json({ ok: false, error: res.error || "定时上架设置失败" }, { status: res.status === 401 ? 401 : 502 });
    }
    invalidateCatalogCache(token, "items/categories/pe");
    return json({ ok: true });
  }

  if (action === "change_price") {
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const priceType = (String(body.priceType || "free").trim().toLowerCase()) as NetEasePriceType;
    const price = Math.max(0, Math.round(Number(body.price) || 0));
    const resolved = resolvePriceFields({
      priType: 1,
      priceType,
      priceRank: typeof body.priceRank === "number" ? body.priceRank : 0,
      price,
    });

    const res = await mcDevPost(token, `items/categories/pe/${encodeURIComponent(itemId)}/change_price`, {
      price_type: resolved.priceType,
      price: resolved.price,
      price_rank: resolved.priceRank,
      android_price_type: resolved.priceType,
      android_price: resolved.price,
      ios_price_type: resolved.priceType,
      ios_price: resolved.price,
      ios_jelly_id: "",
      discount: Array.isArray(body.discounts)
        ? buildDiscountPayload(body.discounts as ReleaseDiscountConfig[])
        : [],
    });
    if (!res.ok) {
      return json({ ok: false, error: res.error || "调价失败" }, { status: res.status === 401 ? 401 : 502 });
    }
    invalidateCatalogCache(token, "items/categories/pe");
    return json({ ok: true });
  }

  if (action === "delete") {
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const res = await mcDevDelete(token, `items/categories/pe/${encodeURIComponent(itemId)}`);
    if (!res.ok) {
      return json({ ok: false, error: res.error || "删除资源失败" }, { status: res.status === 401 ? 401 : 502 });
    }
    invalidateCatalogCache(token, "items/categories/pe");
    return json({ ok: true });
  }

  if (action === "urge_review") {
    const itemName = String(body.itemName || "").trim();
    const contact = String(body.contact || "").trim();
    const extraNote = String(body.note || "").trim();
    const desc =
      extraNote ||
      `开发者申请催促审核 PE 作品「${itemName || itemId}」（资源ID：${itemId}），当前处于审核排队中，恳请审核老师协助加快审核进度，感谢！`;
    const res = await mcDevPost(token, "developer/feedback/add_feedback/", {
      feedback_type: "审核催促",
      function_type: "资源审核",
      desc,
      contact,
      extra_list: [],
    });
    if (!res.ok) {
      return json({ ok: false, error: res.error || "提交催促审核工单失败" }, { status: res.status === 401 ? 401 : 502 });
    }
    return json({ ok: true });
  }

  if (action === "update_item") {
    if (!itemId) return json({ ok: false, error: "缺少 itemId" }, { status: 400 });
    const [detailRes, consts] = await Promise.all([
      mcDevGet(token, `items/categories/pe/${encodeURIComponent(itemId)}`),
      getOrFetchConsts(token, false).catch(() => null),
    ]);
    if (!detailRes.ok) {
      return json(
        { ok: false, error: detailRes.error || "读取原资源详情失败，无法安全更新" },
        { status: detailRes.status === 401 ? 401 : 502 },
      );
    }

    const rawDetail = asRecord(extractData(detailRes.data));
    const form = asRecord(body.form) as unknown as PeWorkSavePayloadInput;
    const payload = buildUpdatePeWorkPayload({
      itemId,
      rawDetail,
      form,
      consts,
    });

    const updateRes = await mcDevPost(
      token,
      `items/categories/pe/${encodeURIComponent(itemId)}/update`,
      payload,
    );
    if (!updateRes.ok) {
      const syncInfo = asRecord(payload.sync_item_info);
      const nullKeys = Object.entries(payload)
        .filter(([, v]) => v === null)
        .map(([k]) => k);
      console.error(
        "[mcdev release update_item]",
        JSON.stringify({
          itemId,
          status: updateRes.status,
          error: updateRes.error,
          upstreamData: updateRes.data,
          priType: payload.pri_type,
          subType: payload.sub_type,
          priceType: payload.price_type,
          priceRank: payload.price_rank,
          price: payload.price,
          syncPcFlag: payload.sync_pc_flag,
          syncPriType: syncInfo.pri_type,
          syncSubType: syncInfo.sub_type,
          syncScope: syncInfo.available_scope,
          syncTag: syncInfo.tag,
          constsPcChannels: consts?.pcImageChannels?.map((c) => ({ id: c.id, v: c.version })) || [],
          nullKeys,
          peChannels: Array.isArray(payload.channel)
            ? payload.channel.map((c) => {
                const r = asRecord(c);
                return { id: r.channel_id, v: r.version, isObj: typeof r.channel_url === "object" };
              })
            : [],
          pcChannels: Array.isArray(syncInfo.channel)
            ? syncInfo.channel.map((c) => {
                const r = asRecord(c);
                return { id: r.channel_id, v: r.version, isObj: typeof r.channel_url === "object" };
              })
            : [],
          resCount: Array.isArray(payload.res) ? payload.res.length : 0,
          resFirstKeys: Array.isArray(payload.res) && payload.res[0] ? Object.keys(asRecord(payload.res[0])) : [],
          videoCount: Array.isArray(payload.video_info_list) ? payload.video_info_list.length : 0,
          discountCount: Array.isArray(payload.discount) ? payload.discount.length : 0,
        }),
      );
      return json(
        { ok: false, error: updateRes.error || "更新 PE 资源失败" },
        { status: updateRes.status === 401 ? 401 : 502 },
      );
    }
    invalidateCatalogCache(token, "items/categories/pe");
    return json({ ok: true, data: extractData(updateRes.data) });
  }

  if (action === "create_item") {
    const form = asRecord(body.form) as unknown as PeWorkSavePayloadInput;
    if (!form.itemName?.trim()) {
      return json({ ok: false, error: "请输入资源名称" }, { status: 400 });
    }
    const consts = await getOrFetchConsts(token, false).catch(() => null);
    const payload = buildNewPeWorkPayload(form, consts);
    const createRes = await mcDevPost(token, "items/categories/pe/upload", payload);
    if (!createRes.ok) {
      console.error(
        "[mcdev release create_item]",
        JSON.stringify({
          status: createRes.status,
          error: createRes.error,
          priType: payload.pri_type,
          subType: payload.sub_type,
          priceType: payload.price_type,
          syncPcFlag: payload.sync_pc_flag,
        }),
      );
      return json(
        { ok: false, error: createRes.error || "创建新 PE 资源失败" },
        { status: createRes.status === 401 ? 401 : 502 },
      );
    }
    invalidateCatalogCache(token, "items/categories/pe");
    const createdData = asRecord(extractData(createRes.data));
    const newItemId = readString(createdData, ["item_id", "id"]);
    return json({ ok: true, itemId: newItemId, data: createdData });
  }

  return json({ ok: false, error: "不支持的操作类型" }, { status: 400 });
}
