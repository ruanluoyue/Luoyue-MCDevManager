import { readFile } from "node:fs/promises";
import {
  asRecord,
  extractData,
  getSessionToken,
  invalidateCatalogCache,
  json,
  mcDevGet,
  mcDevPost,
  mcDevPut,
  readNumber,
  readString,
  unauthorized,
} from "../../_lib";
import {
  getSelfTestDownloadInfo,
  runSelfTestPackage,
} from "../../../selftest/_engine";
import {
  downloadNetEaseAsset,
  isAllowedNetEaseAssetUrl,
  uploadToNetEaseFilePicker,
} from "../_filepicker";
import {
  buildClonedLobbyGoodForm,
  buildClonedPeWorkPayload,
  orderGoodsForCreation,
  planLobbyGroupCloneOps,
  type ReleaseCloneJobState,
} from "../../../../../lib/mcdev-release-clone";
import {
  buildLobbyGoodPayload,
  normalizeLobbyGoodStatus,
  type LobbyGoodGroup,
  type LobbyGoodImageRef,
  type LobbyGoodImageUploadInput,
  type LobbyGoodItem,
  type LobbyGoodPriceType,
} from "../../../../../lib/mcdev-lobby-goods";
import {
  PE_PRI_TYPE_LOBBY,
  PE_VIDEO_COVER_CHANNEL_ID,
  type NetEaseFileInfoDTO,
  type PeChannelDef,
  type ReleaseConstsData,
} from "../../../../../lib/mcdev-release-types";

export const dynamic = "force-dynamic";

const JOB_TTL_MS = 30 * 60 * 1000;
const cloneJobs = new Map<string, { tokenHash: string; state: ReleaseCloneJobState }>();

function hashToken(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

function pruneExpiredJobs() {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, entry] of cloneJobs.entries()) {
    if (entry.state.status !== "running" && entry.state.updatedAt < cutoff) {
      cloneJobs.delete(id);
    }
  }
}

function makeJobId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `clone_${Date.now().toString(36)}_${rand}`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const count = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        results[idx] = await worker(items[idx], idx);
      }
    }),
  );
  return results;
}

function isValidId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,80}$/.test(value);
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

function parsePeChannelsFromConsts(mcConstsRaw: unknown): ReleaseConstsData {
  const cData = asRecord(extractData(mcConstsRaw));
  const channelObj = asRecord(cData.channel);
  const rawPeChannels = [
    ...(Array.isArray(channelObj.pe) ? channelObj.pe : []),
    ...(Array.isArray(channelObj.pe_multi) ? channelObj.pe_multi : []),
  ];
  const seen = new Set<number>();
  const peImageChannels: PeChannelDef[] = [];
  for (const ch of rawPeChannels) {
    const rec = asRecord(ch);
    const id = readNumber(rec, ["id", "channel_id"]);
    if (id <= 0 || id === PE_VIDEO_COVER_CHANNEL_ID || seen.has(id)) continue;
    seen.add(id);
    peImageChannels.push({
      id,
      title: readString(rec, ["title", "name", "desc"], `展示图 #${id}`),
      width: readNumber(rec, ["width"]),
      height: readNumber(rec, ["height"]),
      version: readNumber(rec, ["version"]),
      vipOnly: Boolean(rec.vip_only),
    });
  }
  return {
    priTypes: [],
    subTypesByPriType: {},
    modSecondTypes: [],
    modVersions: [],
    recommendTags: { gameplay: [], theme: [] },
    lobbyTags: [],
    peImageChannels,
    itemTagLimit: 10,
    tags: [],
    pcPriTypes: [],
    pcSubTypesByPriType: {},
    pcAvailableScopes: [],
    pcTags: [],
    pcImageChannels: [],
  };
}

function parseGroupItem(entry: unknown): LobbyGoodGroup | null {
  const rec = asRecord(entry);
  const groupId = readString(rec, ["group_id", "id"]);
  const name = readString(rec, ["name"]);
  if (!groupId) return null;
  return {
    groupId,
    name: name || groupId,
    deletable: rec.deletable === undefined ? true : Boolean(rec.deletable),
  };
}

function parseImageRef(val: unknown): LobbyGoodImageRef | null {
  if (!val) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed ? { url: trimmed, title: "" } : null;
  }
  const rec = asRecord(val);
  const url = readString(rec, ["url", "cdn_url"]);
  const title = readString(rec, ["title", "name"]);
  if (!url) return null;
  return { url, title };
}

function parsePurchaseScene(val: unknown): number[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n > 0);
}

function parsePriceType(val: string): LobbyGoodPriceType {
  if (val === "diamond" || val === "free" || val === "nosale" || val === "point" || val === "gift") {
    return val;
  }
  return "diamond";
}

function parseGoodItem(entry: unknown): LobbyGoodItem {
  const rec = asRecord(entry);
  const rawPriceType = readString(rec, ["price_type"], "diamond");
  const purchaseLimitRaw = rec.purchase_limit;
  const purchaseLimit =
    purchaseLimitRaw === undefined || purchaseLimitRaw === null || purchaseLimitRaw === ""
      ? -1
      : Number(purchaseLimitRaw);
  const groupRec = asRecord(rec.group);
  const groupId =
    readString(rec, ["group_id", "groupId"]) || readString(groupRec, ["group_id", "id"]);
  const rawStatus = readString(rec, ["status", "goods_status", "audit_status", "state"], "");

  return {
    goodsId: readString(rec, ["goods_id", "gid", "id"]),
    name: readString(rec, ["name"], "未命名商品"),
    brief: readString(rec, ["brief"]),
    price: readNumber(rec, ["price"]),
    priceType: parsePriceType(rawPriceType),
    status: rawStatus ? normalizeLobbyGoodStatus(rawStatus) : "",
    groupId,
    order: readNumber(rec, ["order"]),
    purchaseLimit: Number.isFinite(purchaseLimit) ? Math.trunc(purchaseLimit) : -1,
    purchaseScene: parsePurchaseScene(rec.purchase_scene),
    chargeType: readString(rec, ["charge_type"]),
    chargeDesc: readString(rec, ["charge_desc"]),
    command: readString(rec, ["command"]),
    info: readString(rec, ["info"]),
    rejectMsg: readString(rec, ["reject_msg"]),
    mallImage: parseImageRef(rec.mall_image),
    slider1: parseImageRef(rec.slider1),
    slider2: parseImageRef(rec.slider2),
    slider3: parseImageRef(rec.slider3),
  };
}

function mergeGoodDetails(base: LobbyGoodItem, extra: Partial<LobbyGoodItem>): LobbyGoodItem {
  return {
    ...base,
    groupId: extra.groupId || base.groupId,
    order: extra.order && extra.order > 0 ? extra.order : base.order,
    brief: extra.brief || base.brief,
    command: extra.command || base.command,
    info: extra.info || base.info,
    chargeType: extra.chargeType || base.chargeType,
    chargeDesc: extra.chargeDesc || base.chargeDesc,
    purchaseLimit:
      extra.purchaseLimit !== undefined ? extra.purchaseLimit : base.purchaseLimit,
    purchaseScene:
      extra.purchaseScene && extra.purchaseScene.length > 0
        ? extra.purchaseScene
        : base.purchaseScene,
    mallImage: extra.mallImage || base.mallImage || null,
    slider1: extra.slider1 || base.slider1 || null,
    slider2: extra.slider2 || base.slider2 || null,
    slider3: extra.slider3 || base.slider3 || null,
  };
}

async function reuploadGoodImage(
  token: string,
  ref: LobbyGoodImageRef | null,
  fallbackName: string,
): Promise<LobbyGoodImageUploadInput | null> {
  if (!ref?.url || !isAllowedNetEaseAssetUrl(ref.url)) return null;
  const title = ref.title.trim() || fallbackName;
  const downloaded = await downloadNetEaseAsset({
    url: ref.url,
    expectedKind: "image",
    fallbackFileName: title,
    timeoutMs: 25_000,
    retries: 2,
  });
  const uploaded = await uploadToNetEaseFilePicker({
    sessionToken: token,
    fileType: "image",
    secure: false,
    bytes: downloaded.bytes,
    fileName: downloaded.fileName,
    mimeType: downloaded.mimeType,
    retries: 2,
  });
  return {
    fileInfo: uploaded.fileInfo,
    title: ref.title.trim() || downloaded.fileName,
  };
}

function updateJob(job: ReleaseCloneJobState, patch: Partial<ReleaseCloneJobState>) {
  Object.assign(job, patch, { updatedAt: Date.now() });
}

async function runCloneJob(job: ReleaseCloneJobState, token: string) {
  try {
    // 1. Read source PE work detail & PE constants
    updateJob(job, {
      stage: "reading_source",
      progressPct: 4,
      detail: "正在读取原作品配置与资源信息…",
    });

    const [detailRes, constsRes] = await Promise.all([
      mcDevGet(token, `items/categories/pe/${encodeURIComponent(job.sourceItemId)}`),
      mcDevGet(token, "items/mc_consts/").catch(() => null),
    ]);
    if (!detailRes.ok) {
      throw new Error(detailRes.error || "读取原作品详情失败");
    }

    const rawSource = asRecord(extractData(detailRes.data));
    const sourceName = readString(rawSource, ["item_name", "name"], job.sourceItemId);
    const priType = readNumber(rawSource, ["pri_type"]) || 1;
    const isLobby = priType === PE_PRI_TYPE_LOBBY;
    const consts = constsRes && constsRes.ok ? parsePeChannelsFromConsts(constsRes.data) : null;

    updateJob(job, {
      sourceItemName: sourceName,
      cloneLobbyGoods: isLobby && job.cloneLobbyGoods,
      progressPct: 8,
    });

    // 2. Download & re-upload resource .zip package
    let uploadedRes: { fileInfo: NetEaseFileInfoDTO; fileName: string } | null = null;
    const rawResList = Array.isArray(rawSource.res) ? rawSource.res.map(asRecord) : [];
    const firstRes = rawResList[0];
    if (firstRes) {
      const cdnUrl = readString(firstRes, ["cdn_url"]);
      const resUrl = extractUrlField(firstRes.res_url);
      const downloadUrl = isAllowedNetEaseAssetUrl(cdnUrl)
        ? cdnUrl
        : isAllowedNetEaseAssetUrl(resUrl)
          ? resUrl
          : "";
      const resName = readString(firstRes, ["res_name"], "resource.zip");

      if (downloadUrl) {
        updateJob(job, {
          stage: "uploading_package",
          progressPct: 12,
          detail: `正在下载源资源包：${resName}…`,
        });
        const downloadedZip = await downloadNetEaseAsset({
          url: downloadUrl,
          expectedKind: "zip_package",
          fallbackFileName: resName,
          timeoutMs: 120_000,
          retries: 2,
        });

        let finalZipBytes: Uint8Array = downloadedZip.bytes;
        let finalZipName = resName;

        if (job.randomizeArchiveUuid) {
          updateJob(job, {
            progressPct: 15,
            detail: `正在随机化存档 UUID 并重新校验打包：${resName}…`,
          });
          const repack = await runSelfTestPackage({
            sourceBuffer: Buffer.from(downloadedZip.bytes),
            sourceFileName: resName,
            packageKind: "auto",
            uuidMode: "random",
            randomizeBp: false,
            randomizeRp: false,
          });
          const repackInfo = getSelfTestDownloadInfo(repack.buildId);
          if (!repackInfo) {
            throw new Error("随机化存档 UUID 后未找到打包产物");
          }
          const repackBuf = await readFile(repackInfo.outputPath);
          finalZipBytes = new Uint8Array(repackBuf);
          finalZipName = repack.outputName || resName;
          updateJob(job, {
            originalProjectId: repack.originalProjectId || "",
            newProjectId: repack.projectId || "",
            progressPct: 18,
            detail: `存档 UUID 已随机为 ${repack.projectId}，正在上传资源包到网易服务器…`,
          });
        } else {
          updateJob(job, {
            progressPct: 18,
            detail: `正在上传资源包到网易服务器：${finalZipName}…`,
          });
        }

        const upZip = await uploadToNetEaseFilePicker({
          sessionToken: token,
          fileType: "zip_package",
          secure: true,
          bytes: finalZipBytes,
          fileName: finalZipName,
          mimeType: "application/zip",
          retries: 2,
        });
        uploadedRes = { fileInfo: upZip.fileInfo, fileName: finalZipName };
        updateJob(job, { packageCopied: true, progressPct: 24 });
      }
    }

    // 3. Download & re-upload showcase images, banner_pic, corp_proof_image, and promo videos
    updateJob(job, {
      stage: "uploading_media",
      progressPct: 26,
      detail: "正在转存原作品展示图与宣传视频…",
    });

    const rawChannels = Array.isArray(rawSource.channel) ? rawSource.channel.map(asRecord) : [];
    const validChannelSpecs = rawChannels
      .map((rec) => ({
        channelId: readNumber(rec, ["channel_id", "id"]),
        version: readNumber(rec, ["version"]),
        url: extractUrlField(rec.channel_url ?? rec.url),
      }))
      .filter(
        (c) =>
          c.channelId > 0 &&
          c.channelId !== PE_VIDEO_COVER_CHANNEL_ID &&
          isAllowedNetEaseAssetUrl(c.url),
      );

    const uploadedChannels = await mapLimit(validChannelSpecs, 4, async (spec) => {
      const dl = await downloadNetEaseAsset({
        url: spec.url,
        expectedKind: "image",
        fallbackFileName: `channel_${spec.channelId}.png`,
        timeoutMs: 30_000,
        retries: 2,
      });
      const up = await uploadToNetEaseFilePicker({
        sessionToken: token,
        fileType: "image",
        secure: false,
        bytes: dl.bytes,
        fileName: dl.fileName,
        mimeType: dl.mimeType,
        retries: 2,
      });
      return {
        channelId: spec.channelId,
        version: spec.version,
        fileInfo: up.fileInfo,
      };
    });

    updateJob(job, {
      channelsCopied: uploadedChannels.length,
      progressPct: 34,
      detail: `已转存 ${uploadedChannels.length} 张展示图，正在处理封面与宣传视频…`,
    });

    let uploadedBannerUrl = "";
    const rawBanner = readString(rawSource, ["banner_pic"]);
    if (rawBanner && isAllowedNetEaseAssetUrl(rawBanner)) {
      try {
        const dlBanner = await downloadNetEaseAsset({
          url: rawBanner,
          expectedKind: "image",
          fallbackFileName: "banner.png",
          timeoutMs: 25_000,
          retries: 1,
        });
        const upBanner = await uploadToNetEaseFilePicker({
          sessionToken: token,
          fileType: "image",
          secure: false,
          bytes: dlBanner.bytes,
          fileName: dlBanner.fileName,
          mimeType: dlBanner.mimeType,
          retries: 1,
        });
        uploadedBannerUrl = upBanner.url;
      } catch {
        // Banner pic is optional; do not abort work clone if CDN copy fails
      }
    }

    let uploadedCorpProofUrl = "";
    const isOriginal = rawSource.is_original === undefined ? true : Boolean(rawSource.is_original);
    if (!isOriginal) {
      const rawProof = Array.isArray(rawSource.corp_proof_image)
        ? extractUrlField(rawSource.corp_proof_image[0])
        : extractUrlField(rawSource.corp_proof_image);
      if (rawProof && isAllowedNetEaseAssetUrl(rawProof)) {
        const dlProof = await downloadNetEaseAsset({
          url: rawProof,
          expectedKind: "image",
          fallbackFileName: "corp_proof.png",
          timeoutMs: 25_000,
          retries: 1,
        });
        const upProof = await uploadToNetEaseFilePicker({
          sessionToken: token,
          fileType: "image",
          secure: false,
          bytes: dlProof.bytes,
          fileName: dlProof.fileName,
          mimeType: dlProof.mimeType,
          retries: 1,
        });
        uploadedCorpProofUrl = upProof.url;
      }
    }

    const rawVideos = Array.isArray(rawSource.video_info_list)
      ? rawSource.video_info_list.map(asRecord)
      : [];
    const uploadedVideos: Array<{
      fileInfo: NetEaseFileInfoDTO;
      coverFileInfo?: NetEaseFileInfoDTO;
      size: number;
    }> = [];

    for (let i = 0; i < rawVideos.length; i += 1) {
      const vRec = rawVideos[i];
      const videoUrl = extractUrlField(vRec.url);
      if (!videoUrl || !isAllowedNetEaseAssetUrl(videoUrl)) continue;
      const coverUrl = extractUrlField(vRec.cover);

      updateJob(job, {
        detail: `正在下载并转存宣传视频 (${i + 1}/${rawVideos.length})…`,
      });

      const [dlVideo, dlCover] = await Promise.all([
        downloadNetEaseAsset({
          url: videoUrl,
          expectedKind: "video",
          fallbackFileName: `promo_video_${i + 1}.mp4`,
          timeoutMs: 120_000,
          retries: 2,
        }),
        coverUrl && isAllowedNetEaseAssetUrl(coverUrl)
          ? downloadNetEaseAsset({
              url: coverUrl,
              expectedKind: "image",
              fallbackFileName: `promo_cover_${i + 1}.png`,
              timeoutMs: 30_000,
              retries: 2,
            })
          : Promise.resolve(null),
      ]);

      const [upVideo, upCover] = await Promise.all([
        uploadToNetEaseFilePicker({
          sessionToken: token,
          fileType: "video",
          secure: false,
          bytes: dlVideo.bytes,
          fileName: dlVideo.fileName,
          mimeType: dlVideo.mimeType,
          retries: 2,
        }),
        dlCover
          ? uploadToNetEaseFilePicker({
              sessionToken: token,
              fileType: "image",
              secure: false,
              bytes: dlCover.bytes,
              fileName: dlCover.fileName,
              mimeType: dlCover.mimeType,
              retries: 2,
            })
          : Promise.resolve(null),
      ]);

      uploadedVideos.push({
        fileInfo: upVideo.fileInfo,
        coverFileInfo: upCover?.fileInfo,
        size: upVideo.size,
      });
    }

    updateJob(job, {
      videosCopied: uploadedVideos.length,
      stage: "creating_work",
      progressPct: 44,
      detail: `正在创建新作品草稿「${job.newItemName}」…`,
    });

    // 4. Create the new PE work draft (NEVER auto-submits for review!)
    const createPayload = buildClonedPeWorkPayload({
      rawSource,
      newItemName: job.newItemName,
      consts,
      uploadedRes,
      uploadedChannels,
      uploadedVideos,
      uploadedBannerUrl,
      uploadedCorpProofUrl,
    });

    let createRes = await mcDevPost(token, "items/categories/pe/upload", createPayload);
    // Fallback if NetEase rejects lobby_commercialize=true or extra optional fields on brand-new drafts
    if (!createRes.ok && createRes.status !== 401) {
      console.warn(
        "[mcdev release clone] initial upload failed, retrying with conservative create fields:",
        JSON.stringify({ status: createRes.status, error: createRes.error, data: createRes.data }),
      );
      const fallbackPayload: Record<string, unknown> = {
        ...createPayload,
        lobby_commercialize: false,
      };
      delete fallbackPayload.author_info;
      createRes = await mcDevPost(token, "items/categories/pe/upload", fallbackPayload);
    }

    if (!createRes.ok) {
      throw new Error(createRes.error || "创建复制作品草稿失败");
    }

    const createdData = asRecord(extractData(createRes.data));
    const newItemId = readString(createdData, ["item_id", "id"]);
    if (!newItemId) {
      throw new Error("网易接口创建作品成功，但未返回新作品 ID");
    }

    invalidateCatalogCache(token, "items/categories/pe");
    updateJob(job, {
      newItemId,
      progressPct: job.cloneLobbyGoods ? 50 : 100,
    });

    // 5. Optionally clone ALL Lobby Goods categories & goods (all saved as drafts!)
    if (isLobby && job.cloneLobbyGoods) {
      updateJob(job, {
        stage: "cloning_groups",
        progressPct: 52,
        detail: "正在读取原作品的全部联大商品分类与商品详情…",
      });

      const [srcGroupsRes, srcStockRes, srcShowRes] = await Promise.all([
        mcDevGet(token, `goods/pe/${job.sourceItemId}/groups/`),
        mcDevGet(token, `goods/pe/${job.sourceItemId}/`, { span: 0 }),
        mcDevGet(token, `goods/pe/${job.sourceItemId}/show-window`, { span: 0 }),
      ]);

      if (!srcStockRes.ok) {
        throw new Error(srcStockRes.error || "读取原作品联大商品列表失败");
      }

      const srcGroupsData = asRecord(extractData(srcGroupsRes.data));
      const sourceGroups = (Array.isArray(srcGroupsData.groups) ? srcGroupsData.groups : [])
        .map(parseGroupItem)
        .filter((g): g is LobbyGoodGroup => Boolean(g));

      const srcStockData = asRecord(extractData(srcStockRes.data));
      const baseStockGoods = (Array.isArray(srcStockData.goods) ? srcStockData.goods : []).map(
        parseGoodItem,
      );

      const srcShowData = asRecord(extractData(srcShowRes.data));
      const showById = new Map<string, LobbyGoodItem>();
      for (const entry of Array.isArray(srcShowData.goods) ? srcShowData.goods : []) {
        const parsed = parseGoodItem(entry);
        if (parsed.goodsId) showById.set(parsed.goodsId, parsed);
      }

      updateJob(job, {
        totalGroupsCount: sourceGroups.length,
        totalGoodsCount: baseStockGoods.length,
        progressPct: 54,
        detail: `正在拉取全部 ${baseStockGoods.length} 件商品的完整详情与图片…`,
      });

      // CRITICAL: Hydrate EVERY SINGLE good (NO 40-item cap!) so zero fields or sliders are omitted.
      const hydratedGoods = await mapLimit(baseStockGoods, 6, async (baseGood) => {
        const showHit = showById.get(baseGood.goodsId);
        let merged = showHit ? mergeGoodDetails(baseGood, showHit) : baseGood;
        if (!baseGood.goodsId) return merged;

        let detailHit: LobbyGoodItem | null = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const dRes = await mcDevGet(
            token,
            `goods/pe/${job.sourceItemId}/gid/${baseGood.goodsId}`,
            {},
            { timeoutMs: 15_000, noRetry: true },
          );
          if (dRes.ok) {
            const dData = asRecord(extractData(dRes.data));
            detailHit = parseGoodItem({ goods_id: baseGood.goodsId, ...dData });
            break;
          }
          await sleep(300);
        }
        if (detailHit) {
          merged = mergeGoodDetails(merged, detailHit);
        }
        return merged;
      });

      // Mirror groups onto the newly created work
      updateJob(job, {
        progressPct: 57,
        detail: `正在复制 ${sourceGroups.length} 个商品分类…`,
      });

      let targetExistingGroups: LobbyGoodGroup[] = [];
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const tgRes = await mcDevGet(token, `goods/pe/${newItemId}/groups/`);
        if (tgRes.ok) {
          const tgData = asRecord(extractData(tgRes.data));
          targetExistingGroups = (Array.isArray(tgData.groups) ? tgData.groups : [])
            .map(parseGroupItem)
            .filter((g): g is LobbyGoodGroup => Boolean(g));
          if (targetExistingGroups.length > 0 || attempt === 2) break;
        }
        await sleep(800);
      }

      const groupOps = planLobbyGroupCloneOps(sourceGroups, targetExistingGroups);
      const groupIdMap = new Map<string, string>();
      const orderedTargetGroupIds: string[] = [];

      for (const op of groupOps) {
        if (op.kind === "keep") {
          groupIdMap.set(op.sourceGroupId, op.targetGroupId);
          orderedTargetGroupIds.push(op.targetGroupId);
        } else if (op.kind === "rename") {
          const putRes = await mcDevPut(
            token,
            `goods/pe/${newItemId}/groups/${op.targetGroupId}`,
            { name: op.name },
          );
          if (!putRes.ok) {
            throw new Error(putRes.error || `重命名默认分类「${op.name}」失败`);
          }
          groupIdMap.set(op.sourceGroupId, op.targetGroupId);
          orderedTargetGroupIds.push(op.targetGroupId);
        } else {
          const addRes = await mcDevPost(token, `goods/pe/${newItemId}/groups/`, {
            name: op.name,
          });
          if (!addRes.ok) {
            throw new Error(addRes.error || `创建商品分类「${op.name}」失败`);
          }
          const addData = asRecord(extractData(addRes.data));
          const createdGroupId = readString(addData, ["group_id", "id"]);
          if (!createdGroupId) {
            throw new Error(`创建商品分类「${op.name}」未返回分类 ID`);
          }
          groupIdMap.set(op.sourceGroupId, createdGroupId);
          orderedTargetGroupIds.push(createdGroupId);
        }
      }

      if (orderedTargetGroupIds.length > 0) {
        await mcDevPut(token, `goods/pe/${newItemId}/groups/`, {
          groups: orderedTargetGroupIds,
        });
      }

      const fallbackGroupId =
        orderedTargetGroupIds[0] || targetExistingGroups[0]?.groupId || "";

      updateJob(job, {
        clonedGroupsCount: orderedTargetGroupIds.length,
        stage: "cloning_goods",
        progressPct: 60,
        detail: `已复制 ${orderedTargetGroupIds.length} 个商品分类，开始逐一复制 ${hydratedGoods.length} 件商品…`,
      });

      // Create goods in reverse order of stockGoods so the cloned list order matches source exactly!
      const goodsToCreate = orderGoodsForCreation(hydratedGoods);
      const total = goodsToCreate.length;

      // Track expected count of each good name created so far to prevent duplicate inserts
      // when NetEase commits a good on POST but returns an eventual-consistency "商品不存在" error.
      const createdCountByName = new Map<string, number>();

      for (let idx = 0; idx < total; idx += 1) {
        const srcGood = goodsToCreate[idx];
        const stepPct = total > 0 ? 60 + Math.round(((idx + 0.5) / total) * 38) : 98;
        updateJob(job, {
          progressPct: Math.min(98, stepPct),
          detail: `正在复制商品 (${idx + 1}/${total})：${srcGood.name}`,
        });

        try {
          const targetGroupId = groupIdMap.get(srcGood.groupId) || fallbackGroupId;
          if (!targetGroupId) {
            throw new Error("未找到对应的目标商品分类 ID");
          }

          const [mallImage, slider1, slider2, slider3] = await Promise.all([
            reuploadGoodImage(token, srcGood.mallImage, "mall_image.png"),
            reuploadGoodImage(token, srcGood.slider1, "slider1.png"),
            reuploadGoodImage(token, srcGood.slider2, "slider2.png"),
            reuploadGoodImage(token, srcGood.slider3, "slider3.png"),
          ]);

          const form = buildClonedLobbyGoodForm({
            sourceGood: srcGood,
            targetGroupId,
            mallImage,
            slider1,
            slider2,
            slider3,
          });
          const goodPayload = buildLobbyGoodPayload(form);
          const expectedBefore = createdCountByName.get(form.name) ?? 0;

          let createdOk = false;
          let lastGoodError = "创建商品失败";
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const gRes = await mcDevPost(token, `goods/pe/${newItemId}/`, goodPayload);
            if (gRes.ok) {
              createdOk = true;
              break;
            }
            lastGoodError = gRes.error || `创建商品失败 (HTTP ${gRes.status})`;
            if (gRes.status === 401) {
              throw new Error(lastGoodError);
            }
            // Verify whether NetEase actually persisted the good despite returning an error
            // (NetEase frequently returns eventual-consistency "商品不存在" after a successful INSERT).
            await sleep(700);
            const verifyRes = await mcDevGet(
              token,
              `goods/pe/${newItemId}/`,
              { span: 0 },
              { timeoutMs: 12_000, noRetry: true },
            );
            if (verifyRes.ok) {
              const vData = asRecord(extractData(verifyRes.data));
              const vGoods = Array.isArray(vData.goods) ? vData.goods : [];
              const actualCount = vGoods.filter(
                (entry) => readString(asRecord(entry), ["name"]) === form.name,
              ).length;
              if (actualCount > expectedBefore) {
                createdOk = true;
                break;
              }
            }
          }

          if (!createdOk) {
            job.failedGoods.push({
              sourceGoodsId: srcGood.goodsId,
              name: srcGood.name,
              error: lastGoodError,
            });
          } else {
            createdCountByName.set(form.name, expectedBefore + 1);
            job.clonedGoodsCount += 1;
          }
        } catch (goodErr) {
          const msg = goodErr instanceof Error ? goodErr.message : "复制商品失败";
          job.failedGoods.push({
            sourceGoodsId: srcGood.goodsId,
            name: srcGood.name,
            error: msg,
          });
        }

        updateJob(job, {
          progressPct: total > 0 ? Math.min(99, 60 + Math.round(((idx + 1) / total) * 38)) : 99,
        });
      }

      invalidateCatalogCache(token, "goods/pe/summary", false);
      invalidateCatalogCache(token, "items/categories/pe", false);
    }

    const failCount = job.failedGoods.length;
    const summaryDetail = job.cloneLobbyGoods
      ? failCount > 0
        ? `作品已创建（ID ${newItemId}），已复制 ${job.clonedGroupsCount} 个分类、${job.clonedGoodsCount}/${job.totalGoodsCount} 件商品（${failCount} 件失败），均保存为草稿。`
        : `复制完成！新作品 ID ${newItemId}，已完整复制资源包、${job.channelsCopied} 张展示图、${job.videosCopied} 个视频、${job.clonedGroupsCount} 个分类与全部 ${job.clonedGoodsCount} 件联大商品（均为草稿，未提交审核）。`
      : `复制完成！新作品 ID ${newItemId}，已复制资源包、${job.channelsCopied} 张展示图、${job.videosCopied} 个视频（保存为草稿，未提交审核）。`;

    updateJob(job, {
      status: "done",
      stage: "done",
      progressPct: 100,
      detail: summaryDetail,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "复制作品失败";
    console.error("[mcdev release clone]", message);
    updateJob(job, {
      status: "error",
      stage: "error",
      error: message,
      detail: message,
    });
  }
}

export async function GET(request: Request) {
  const token = getSessionToken(request);
  if (!token) return unauthorized();

  pruneExpiredJobs();
  const url = new URL(request.url);
  const jobId = (url.searchParams.get("jobId") || "").trim();
  if (!jobId) {
    return json({ ok: false, error: "缺少 jobId 参数" }, { status: 400 });
  }

  const entry = cloneJobs.get(jobId);
  if (!entry || entry.tokenHash !== hashToken(token)) {
    return json({ ok: false, error: "未找到对应的复制任务（可能已过期）" }, { status: 404 });
  }

  return json({ ok: true, job: entry.state });
}

export async function POST(request: Request) {
  const token = getSessionToken(request);
  if (!token) return unauthorized();

  pruneExpiredJobs();

  let body: Record<string, unknown>;
  try {
    body = asRecord(await request.json());
  } catch {
    return json({ ok: false, error: "请求体格式无效" }, { status: 400 });
  }

  const sourceItemId = String(body.sourceItemId || "").trim();
  const newItemName = String(body.newItemName || "").trim();
  const cloneLobbyGoods = body.cloneLobbyGoods !== false;
  const randomizeArchiveUuid = body.randomizeArchiveUuid !== false;

  if (!sourceItemId || !isValidId(sourceItemId)) {
    return json({ ok: false, error: "缺少有效的源作品 ID (sourceItemId)" }, { status: 400 });
  }
  if (!newItemName) {
    return json({ ok: false, error: "请输入新作品的资源名称" }, { status: 400 });
  }
  if (newItemName.length > 64) {
    return json({ ok: false, error: "新资源名称不能超过 64 个字符" }, { status: 400 });
  }

  const now = Date.now();
  const state: ReleaseCloneJobState = {
    id: makeJobId(),
    status: "running",
    stage: "init",
    progressPct: 1,
    detail: "正在初始化作品复制任务…",
    sourceItemId,
    sourceItemName: String(body.sourceItemName || sourceItemId).trim(),
    newItemName,
    cloneLobbyGoods,
    randomizeArchiveUuid,
    originalProjectId: "",
    newProjectId: "",
    newItemId: "",
    packageCopied: false,
    channelsCopied: 0,
    videosCopied: 0,
    clonedGroupsCount: 0,
    totalGroupsCount: 0,
    clonedGoodsCount: 0,
    totalGoodsCount: 0,
    failedGoods: [],
    error: "",
    startedAt: now,
    updatedAt: now,
  };

  cloneJobs.set(state.id, { tokenHash: hashToken(token), state });
  void runCloneJob(state, token);

  return json({ ok: true, job: state });
}
