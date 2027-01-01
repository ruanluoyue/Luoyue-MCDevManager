"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { translateUiString } from "../../lib/i18n/runtime";
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Coins,
  Copy,
  Edit3,
  Eye,
  FileUp,
  FlaskConical,
  FolderKanban,
  Gauge,
  LayoutList,
  Loader2,
  Monitor,
  Package,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Send,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { Panel } from "./dashboard-widgets";
import { ReleaseWorkEditorModal } from "./release-work-editor-modal";
import {
  ResourceDetailModal,
  type ResourceDetailPreviewSeed,
} from "./resource-detail-modal";
import {
  defaultPriTypeForPackageKind,
  DIAMOND_PRICE_TIERS,
  findQuotaForPriType,
  formatReviewElapsed,
  formatSubmissionQuotaText,
  formatWorkPrice,
  getAvailableWorkActions,
  getPriTypeLabel,
  getSubmissionQuotaPoolLabel,
  getWorkStatusMeta,
  normalizeWorkStatus,
  PE_PRI_TYPE_FALLBACK,
  PE_PRI_TYPE_LOBBY,
  type NetEasePriceType,
  type ReleaseConstsData,
  type ReleaseFeedbackItem,
  type ReleaseResourceItem,
  type ReleaseSubmissionQuotaItem,
  type SelfTestUploadHandoff,
  type WorkItemStatus,
} from "../../lib/mcdev-release-types";
import { formatShanghaiDateTime, sanitizeMailHtml } from "../../lib/mcdev-mailbox-types";
import { formatByteSize } from "../../lib/chunker-types";
import type { ReleaseCloneJobState } from "../../lib/mcdev-release-clone";
import { SELF_TEST_KIND_META, type SelfTestBuildResult } from "../../lib/selftest-types";

interface ReleasePanelProps {
  active: boolean;
  authorName?: string;
  handoff?: SelfTestUploadHandoff | null;
  onClearHandoff?: () => void;
}

const STATUS_FILTER_PILLS: Array<{ key: "all" | WorkItemStatus; label: string }> = [
  { key: "all", label: "全部状态" },
  { key: "draft", label: "待提审" },
  { key: "testing", label: "自测中" },
  { key: "test_passed", label: "自测通过" },
  { key: "reviewing", label: "审核中" },
  { key: "rejected", label: "未通过" },
  { key: "approved", label: "待上架" },
  { key: "online_preparing", label: "定时上架中" },
  { key: "online", label: "已上架" },
  { key: "offline", label: "已下架" },
];

export function ReleasePanel({ active, authorName, handoff, onClearHandoff }: ReleasePanelProps) {
  const [items, setItems] = useState<ReleaseResourceItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [quotaList, setQuotaList] = useState<ReleaseSubmissionQuotaItem[]>([]);
  const [quotaLoading, setQuotaLoading] = useState(false);
  const [priFilter, setPriFilter] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useState<"all" | WorkItemStatus>("all");
  const [viewMode, setViewMode] = useState<"grouped" | "list">("grouped");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<number, boolean>>({});
  const [searchText, setSearchText] = useState("");
  const [previewMode, setPreviewMode] = useState(false);
  const [detailSeed, setDetailSeed] = useState<ResourceDetailPreviewSeed | null>(null);
  const closeDetailModal = useCallback(() => setDetailSeed(null), []);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [consts, setConsts] = useState<ReleaseConstsData | null>(null);
  const [constsLoading, setConstsLoading] = useState(false);

  const [editorState, setEditorState] = useState<{
    mode: "create" | "edit";
    itemId?: string;
    boundBuild?: SelfTestBuildResult | null;
    defaultPriType?: number;
  } | null>(null);

  const [feedbackModal, setFeedbackModal] = useState<{
    item: ReleaseResourceItem;
    loading: boolean;
    error: string;
    list: ReleaseFeedbackItem[];
  } | null>(null);

  const [reviewModal, setReviewModal] = useState<{
    item: ReleaseResourceItem;
    reviewText: string;
    submitting: boolean;
    error: string;
  } | null>(null);

  const [urgeModal, setUrgeModal] = useState<{
    item: ReleaseResourceItem;
    contact: string;
    note: string;
    submitting: boolean;
    error: string;
  } | null>(null);

  const [priceModal, setPriceModal] = useState<{
    item: ReleaseResourceItem;
    priceType: NetEasePriceType;
    priceRank: number;
    submitting: boolean;
    error: string;
  } | null>(null);

  const [appointModal, setAppointModal] = useState<{
    item: ReleaseResourceItem;
    appointTime: string;
    submitting: boolean;
    error: string;
  } | null>(null);

  const [cloneModal, setCloneModal] = useState<{
    item: ReleaseResourceItem;
    newItemName: string;
    cloneLobbyGoods: boolean;
    randomizeArchiveUuid: boolean;
    submitting: boolean;
    job: ReleaseCloneJobState | null;
    error: string;
  } | null>(null);
  const clonePollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [busyItemId, setBusyItemId] = useState("");
  const [toastMsg, setToastMsg] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedOnceRef = useRef(false);
  const lastHandoffNonceRef = useRef(0);

  const hasReviewingItems = useMemo(
    () => items.some((i) => i.status === "reviewing" || i.status === "updating"),
    [items],
  );

  useEffect(() => {
    if (!active || !hasReviewingItems) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [active, hasReviewingItems]);

  function showToast(msg: string) {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(""), 2800);
  }

  const ensureConstsLoaded = useCallback(async () => {
    if (consts || constsLoading) return;
    setConstsLoading(true);
    try {
      const res = await fetch("/api/mcdev/release?action=consts", {
        credentials: "same-origin",
      });
      const data = (await res.json()) as { ok?: boolean; consts?: ReleaseConstsData };
      if (data.ok && data.consts) {
        setConsts(data.consts);
      }
    } catch {
      // safe fallback
    } finally {
      setConstsLoading(false);
    }
  }, [consts, constsLoading]);

  const loadQuota = useCallback(async () => {
    setQuotaLoading(true);
    try {
      const res = await fetch("/api/mcdev/release?action=quota&category=pe", {
        credentials: "same-origin",
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        quotaList?: ReleaseSubmissionQuotaItem[];
      };
      if (res.ok && payload.ok && Array.isArray(payload.quotaList)) {
        setQuotaList(payload.quotaList);
      }
    } catch {
      // Non-fatal; keep existing quota snapshot
    } finally {
      setQuotaLoading(false);
    }
  }, []);

  const loadList = useCallback(async (fresh = false) => {
    setIsLoading(true);
    setErrorMsg("");
    try {
      const qs = fresh ? "?action=list&fresh=1" : "?action=list";
      const res = await fetch(`/api/mcdev/release${qs}`, {
        credentials: "same-origin",
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        items?: ReleaseResourceItem[];
        count?: number;
        quotaList?: ReleaseSubmissionQuotaItem[];
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || "获取 PE 资源列表失败");
      }
      setItems(payload.items || []);
      setTotalCount(payload.count || 0);
      if (Array.isArray(payload.quotaList)) {
        setQuotaList(payload.quotaList);
      }
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "加载 PE 资源列表失败");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    if (!loadedOnceRef.current) {
      loadedOnceRef.current = true;
      void loadList(false).then(() => ensureConstsLoaded());
    }
  }, [active, loadList, ensureConstsLoaded]);

  useEffect(() => {
    if (!active || !handoff || handoff.nonce === lastHandoffNonceRef.current) return;
    lastHandoffNonceRef.current = handoff.nonce;
    if (handoff.mode === "create") {
      void ensureConstsLoaded();
      setEditorState({
        mode: "create",
        boundBuild: handoff.build,
        defaultPriType: defaultPriTypeForPackageKind(handoff.build.packageKind),
      });
    }
  }, [active, handoff, ensureConstsLoaded]);

  // Resource type counts across ALL items
  const priTypeCounts = useMemo(() => {
    const map: Record<number, number> = { 0: items.length };
    for (const item of items) {
      const key = item.priType || 0;
      map[key] = (map[key] || 0) + 1;
    }
    return map;
  }, [items]);

  // Dynamic list of resource type tabs (official priTypes + any extra priType present in items)
  const priTypeTabs = useMemo(() => {
    const base = consts?.priTypes?.length ? consts.priTypes : PE_PRI_TYPE_FALLBACK;
    const seen = new Set<number>(base.map((b) => b.id));
    const extras: Array<{ id: number; title: string }> = [];
    for (const item of items) {
      if (item.priType > 0 && !seen.has(item.priType)) {
        seen.add(item.priType);
        extras.push({ id: item.priType, title: getPriTypeLabel(item.priType, consts) });
      }
    }
    const merged = [...base, ...extras].filter((opt) => (priTypeCounts[opt.id] || 0) > 0);
    return [{ id: 0, title: "全部类型" }, ...merged];
  }, [consts, items, priTypeCounts]);

  // Status counts scoped to currently selected resource type!
  const itemsInSelectedType = useMemo(
    () => (priFilter === 0 ? items : items.filter((i) => i.priType === priFilter)),
    [items, priFilter],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: itemsInSelectedType.length };
    for (const item of itemsInSelectedType) {
      counts[item.status] = (counts[item.status] || 0) + 1;
    }
    return counts;
  }, [itemsInSelectedType]);

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return itemsInSelectedType.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.itemName.toLowerCase().includes(q) ||
        item.itemId.toLowerCase().includes(q) ||
        item.modCode.toLowerCase().includes(q)
      );
    });
  }, [itemsInSelectedType, statusFilter, searchText]);

  // Grouped by PE resource type (priType)
  const groupedSections = useMemo(() => {
    const order = (consts?.priTypes?.length ? consts.priTypes : PE_PRI_TYPE_FALLBACK).map(
      (p) => p.id,
    );
    const buckets = new Map<number, ReleaseResourceItem[]>();
    for (const item of filteredItems) {
      const k = item.priType || 0;
      const arr = buckets.get(k);
      if (arr) arr.push(item);
      else buckets.set(k, [item]);
    }
    return Array.from(buckets.entries())
      .sort(([a], [b]) => {
        const ia = order.indexOf(a);
        const ib = order.indexOf(b);
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      })
      .map(([priType, list]) => ({
        priType,
        title: priType > 0 ? getPriTypeLabel(priType, consts) : "其他类型",
        items: list,
      }));
  }, [filteredItems, consts]);

  function openCreateEditor(boundBuild?: SelfTestBuildResult | null) {
    void ensureConstsLoaded();
    setEditorState({
      mode: "create",
      boundBuild: boundBuild || null,
      defaultPriType: boundBuild
        ? defaultPriTypeForPackageKind(boundBuild.packageKind)
        : priFilter > 0
          ? priFilter
          : 1,
    });
  }

  function openEditEditor(item: ReleaseResourceItem, boundBuild?: SelfTestBuildResult | null) {
    void ensureConstsLoaded();
    setEditorState({
      mode: "edit",
      itemId: item.itemId,
      boundBuild: boundBuild || null,
    });
  }

  async function runQuickAction(
    item: ReleaseResourceItem,
    action: "apply_self_test" | "cancel_self_test" | "cancel_review" | "online" | "delete",
    confirmText?: string,
  ) {
    if (confirmText && !window.confirm(translateUiString(confirmText))) return;
    setBusyItemId(item.itemId);
    try {
      const res = await fetch("/api/mcdev/release", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, itemId: item.itemId }),
        credentials: "same-origin",
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || "操作失败");
      }
      const successMap: Record<typeof action, string> = {
        apply_self_test: `已为「${item.itemName}」申请官方自测`,
        cancel_self_test: `已取消「${item.itemName}」的自测`,
        cancel_review: `已撤回「${item.itemName}」的审核`,
        online: `「${item.itemName}」已成功上架`,
        delete: `已删除草稿「${item.itemName}」`,
      };
      showToast(successMap[action]);
      await loadList(true);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "操作失败");
    } finally {
      setBusyItemId("");
    }
  }

  async function openFeedback(item: ReleaseResourceItem) {
    setFeedbackModal({ item, loading: true, error: "", list: [] });
    try {
      const res = await fetch(
        `/api/mcdev/release?action=feedback&itemId=${encodeURIComponent(item.itemId)}`,
        { credentials: "same-origin" },
      );
      const payload = (await res.json()) as {
        ok?: boolean;
        feedbacks?: ReleaseFeedbackItem[];
        error?: string;
      };
      if (!res.ok || !payload.ok) throw new Error(payload.error || "获取审核反馈失败");
      setFeedbackModal({
        item,
        loading: false,
        error: "",
        list: payload.feedbacks || [],
      });
    } catch (error) {
      setFeedbackModal({
        item,
        loading: false,
        error: error instanceof Error ? error.message : "获取审核反馈失败",
        list: [],
      });
    }
  }

  async function submitApplyReview() {
    if (!reviewModal || reviewModal.submitting) return;
    setReviewModal((prev) => (prev ? { ...prev, submitting: true, error: "" } : null));
    try {
      const res = await fetch("/api/mcdev/release", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "apply_review",
          itemId: reviewModal.item.itemId,
          reviewText: reviewModal.reviewText.trim(),
          isCheckApply: false,
        }),
        credentials: "same-origin",
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        quotaExceeded?: boolean;
        quotaUsed?: number;
        quotaLimit?: number;
      };
      if (!res.ok || !payload.ok) {
        if (payload.quotaExceeded) {
          void loadQuota();
        }
        throw new Error(payload.error || "提交审核失败");
      }
      const name = reviewModal.item.itemName;
      setReviewModal(null);
      showToast(`已将「${name}」提交官方审核`);
      await loadList(true);
    } catch (error) {
      setReviewModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: error instanceof Error ? error.message : "提交审核失败",
            }
          : null,
      );
    }
  }

  async function submitUrgeReview() {
    if (!urgeModal || urgeModal.submitting) return;
    setUrgeModal((prev) => (prev ? { ...prev, submitting: true, error: "" } : null));
    try {
      const res = await fetch("/api/mcdev/release", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "urge_review",
          itemId: urgeModal.item.itemId,
          itemName: urgeModal.item.itemName,
          contact: urgeModal.contact.trim(),
          note: urgeModal.note.trim(),
        }),
        credentials: "same-origin",
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.error || "催促审核提交失败");
      const name = urgeModal.item.itemName;
      setUrgeModal(null);
      showToast(`已向官方提交「${name}」的审核催促工单`);
    } catch (error) {
      setUrgeModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: error instanceof Error ? error.message : "催促审核提交失败",
            }
          : null,
      );
    }
  }

  async function submitPriceChange() {
    if (!priceModal || priceModal.submitting) return;
    setPriceModal((prev) => (prev ? { ...prev, submitting: true, error: "" } : null));
    try {
      const tier = DIAMOND_PRICE_TIERS.find((t) => t.rank === priceModal.priceRank);
      const price = priceModal.priceType === "diamond" ? (tier?.price ?? 300) : 0;
      const res = await fetch("/api/mcdev/release", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "change_price",
          itemId: priceModal.item.itemId,
          priceType: priceModal.priceType,
          priceRank: priceModal.priceType === "free" ? -4 : priceModal.priceRank,
          price,
        }),
        credentials: "same-origin",
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.error || "调价失败");
      const name = priceModal.item.itemName;
      setPriceModal(null);
      showToast(`已更新「${name}」的售价`);
      await loadList(true);
    } catch (error) {
      setPriceModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: error instanceof Error ? error.message : "调价失败",
            }
          : null,
      );
    }
  }

  async function submitAppointOnline() {
    if (!appointModal || appointModal.submitting) return;
    if (!appointModal.appointTime.trim()) {
      setAppointModal((prev) => (prev ? { ...prev, error: "请选择定时上架时间" } : null));
      return;
    }
    setAppointModal((prev) => (prev ? { ...prev, submitting: true, error: "" } : null));
    try {
      const normalized = appointModal.appointTime.replace("T", " ").slice(0, 16) + ":00";
      const res = await fetch("/api/mcdev/release", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "appoint_online",
          itemId: appointModal.item.itemId,
          appointOnlineTime: normalized,
        }),
        credentials: "same-origin",
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.error || "定时上架失败");
      const name = appointModal.item.itemName;
      setAppointModal(null);
      showToast(`已设置「${name}」于 ${normalized} 定时上架`);
      await loadList(true);
    } catch (error) {
      setAppointModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: error instanceof Error ? error.message : "定时上架失败",
            }
          : null,
      );
    }
  }

  useEffect(() => {
    return () => {
      if (clonePollTimerRef.current) {
        clearTimeout(clonePollTimerRef.current);
        clonePollTimerRef.current = null;
      }
    };
  }, []);

  function openCloneModal(item: ReleaseResourceItem) {
    if (clonePollTimerRef.current) {
      clearTimeout(clonePollTimerRef.current);
      clonePollTimerRef.current = null;
    }
    setCloneModal({
      item,
      newItemName: `${item.itemName}_副本`,
      cloneLobbyGoods: item.priType === PE_PRI_TYPE_LOBBY,
      randomizeArchiveUuid: true,
      submitting: false,
      job: null,
      error: "",
    });
  }

  function closeCloneModal() {
    if (cloneModal?.submitting || cloneModal?.job?.status === "running") return;
    if (clonePollTimerRef.current) {
      clearTimeout(clonePollTimerRef.current);
      clonePollTimerRef.current = null;
    }
    setCloneModal(null);
  }

  async function pollCloneJob(jobId: string) {
    try {
      const res = await fetch(`/api/mcdev/release/clone?jobId=${encodeURIComponent(jobId)}`, {
        credentials: "same-origin",
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        job?: ReleaseCloneJobState;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.job) {
        throw new Error(payload.error || "查询复制进度失败");
      }
      const nextJob = payload.job;
      setCloneModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: nextJob.status === "running",
              job: nextJob,
              error: nextJob.status === "error" ? nextJob.error || "复制作品失败" : "",
            }
          : null,
      );
      if (nextJob.status === "running") {
        clonePollTimerRef.current = setTimeout(() => {
          void pollCloneJob(jobId);
        }, 1200);
      } else if (nextJob.status === "done") {
        showToast(`已复制作品「${nextJob.newItemName}」（草稿 ID ${nextJob.newItemId}）`);
        void loadList(true);
      }
    } catch (error) {
      setCloneModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: error instanceof Error ? error.message : "查询复制进度失败",
            }
          : null,
      );
    }
  }

  async function submitCloneWork() {
    if (!cloneModal || cloneModal.submitting || cloneModal.job?.status === "running") return;
    const trimmedName = cloneModal.newItemName.trim();
    if (!trimmedName) {
      setCloneModal((prev) => (prev ? { ...prev, error: "请输入新作品的资源名称" } : null));
      return;
    }
    if (trimmedName.length > 64) {
      setCloneModal((prev) => (prev ? { ...prev, error: "新资源名称不能超过 64 个字符" } : null));
      return;
    }

    setCloneModal((prev) => (prev ? { ...prev, submitting: true, error: "", job: null } : null));
    try {
      const res = await fetch("/api/mcdev/release/clone", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sourceItemId: cloneModal.item.itemId,
          sourceItemName: cloneModal.item.itemName,
          newItemName: trimmedName,
          cloneLobbyGoods:
            cloneModal.item.priType === PE_PRI_TYPE_LOBBY && cloneModal.cloneLobbyGoods,
          randomizeArchiveUuid: cloneModal.randomizeArchiveUuid,
        }),
        credentials: "same-origin",
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        job?: ReleaseCloneJobState;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.job) {
        throw new Error(payload.error || "启动复制任务失败");
      }
      const startedJob = payload.job;
      setCloneModal((prev) => (prev ? { ...prev, job: startedJob } : null));
      clonePollTimerRef.current = setTimeout(() => {
        void pollCloneJob(startedJob.id);
      }, 900);
    } catch (error) {
      setCloneModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: error instanceof Error ? error.message : "启动复制任务失败",
            }
          : null,
      );
    }
  }

  function renderItemCard(item: ReleaseResourceItem) {
    const meta = getWorkStatusMeta(item.status, item.rawStatus);
    const actions = getAvailableWorkActions(item.status);
    const isBusy = busyItemId === item.itemId;
    const isReviewing = item.status === "reviewing" || item.status === "updating";
    const reviewElapsedText =
      isReviewing && item.applyReviewTimestampMs
        ? formatReviewElapsed(item.applyReviewTimestampMs, nowMs)
        : "";
    const reviewOverdue = Boolean(
      isReviewing &&
        item.applyReviewTimestampMs &&
        nowMs - item.applyReviewTimestampMs >= 48 * 3_600_000,
    );
    const pcSyncStatusMeta = item.syncItemStatus
      ? getWorkStatusMeta(normalizeWorkStatus(item.syncItemStatus), item.syncItemStatus)
      : null;
    const pcSyncLabel = item.isSync
      ? pcSyncStatusMeta
        ? `已同步 PC · ${pcSyncStatusMeta.label}`
        : "已同步 PC"
      : item.syncPcFlag
        ? "同步至 PC"
        : "仅 PE";
    const pcSyncClass = item.isSync
      ? "is-pc-sync"
      : item.syncPcFlag
        ? "is-pc-pending"
        : "is-pe-only";

    function openItemPreview() {
      setDetailSeed({
        itemId: item.itemId,
        itemName: item.itemName,
        platform: "pe",
        iconUrl: item.coverUrl || undefined,
        authorName,
        modCode: item.modCode || undefined,
        priceLabel: formatWorkPrice(item.priceType, item.price),
        itemVersion: item.itemVersion || undefined,
        isOwn: true,
      });
    }

    return (
      <article
        className={`release-item-card ${previewMode ? "is-preview-mode" : ""}`}
        key={item.itemId}
        role={previewMode ? "button" : undefined}
        tabIndex={previewMode ? 0 : undefined}
        title={previewMode ? `点击预览「${item.itemName}」详细信息` : undefined}
        onClick={
          previewMode
            ? (e) => {
                const target = e.target as HTMLElement | null;
                if (target?.closest(".release-item-actions, button, a, input")) return;
                openItemPreview();
              }
            : undefined
        }
        onKeyDown={
          previewMode
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  const target = e.target as HTMLElement | null;
                  if (target?.closest(".release-item-actions, button, a, input")) return;
                  e.preventDefault();
                  openItemPreview();
                }
              }
            : undefined
        }
      >
        <div className="release-item-main">
          {item.coverUrl ? (
            <img
              className="release-item-thumb"
              src={item.coverUrl}
              alt={item.itemName}
              loading="lazy"
            />
          ) : null}
          <div className="release-item-info">
            <div className="release-item-title-row">
              <strong data-no-i18n="true">{item.itemName}</strong>
              {previewMode ? (
                <span className="release-preview-hint-badge">
                  <Eye size={11} aria-hidden="true" />
                  点击查看详情
                </span>
              ) : null}
              <span className={`release-status-badge is-${meta.tone}`}>{meta.label}</span>
              {reviewElapsedText ? (
                <span
                  className={`release-review-elapsed ${reviewOverdue ? "is-overdue" : ""}`}
                  title={item.applyReviewTime ? `提审时间：${item.applyReviewTime}` : undefined}
                >
                  <Clock3 size={12} aria-hidden="true" />
                  {reviewElapsedText}
                </span>
              ) : null}
              <span className="release-meta-chip">{getPriTypeLabel(item.priType, consts)}</span>
              <span className="release-meta-chip is-price">
                {formatWorkPrice(item.priceType, item.price)}
              </span>
              <span
                className={`release-meta-chip ${pcSyncClass}`}
                title={
                  item.isSync
                    ? "该作品已同步生成 PC 端资源"
                    : item.syncPcFlag
                      ? "已开启同步至 PC 端（审核上架后自动同步）"
                      : "未开启同步至 PC 端"
                }
              >
                <Monitor size={11} aria-hidden="true" />
                {pcSyncLabel}
              </span>
              {item.weakOffline ? (
                <span className="release-status-badge is-danger">弱下架</span>
              ) : null}
            </div>
            <div className="release-item-sub">
              <span>ID {item.itemId}</span>
              {item.modCode ? <span>模组码 {item.modCode}</span> : null}
              {item.itemVersion ? <span>v{item.itemVersion}</span> : null}
              {item.createTime ? <span>创建 {formatShanghaiDateTime(item.createTime)}</span> : null}
              {item.applyReviewTime ? (
                <span>提审 {formatShanghaiDateTime(item.applyReviewTime)}</span>
              ) : null}
              {item.onlineTime ? <span>上架 {formatShanghaiDateTime(item.onlineTime)}</span> : null}
            </div>
          </div>
        </div>

        {!previewMode ? (
          <div className="release-item-actions">
          {handoff && handoff.mode === "update" ? (
            <button
              type="button"
              className="panel-tool primary-tool release-act-btn"
              disabled={isBusy}
              onClick={() => openEditEditor(item, handoff.build)}
            >
              <Upload size={13} />
              上传自测包到此资源
            </button>
          ) : null}

          {actions.includes("edit") ? (
            <button
              type="button"
              className="panel-tool release-act-btn"
              disabled={isBusy}
              onClick={() => openEditEditor(item, null)}
            >
              <Edit3 size={13} />
              编辑 / 换包
            </button>
          ) : null}

          <button
            type="button"
            className="panel-tool release-act-btn"
            disabled={isBusy}
            title={
              item.priType === PE_PRI_TYPE_LOBBY
                ? "复制为新作品草稿（支持同步复制全部联大商品）"
                : "复制为新作品草稿"
            }
            onClick={() => openCloneModal(item)}
          >
            <Copy size={13} />
            复制作品
          </button>

          {actions.includes("apply_self_test") ? (
            <button
              type="button"
              className="panel-tool release-act-btn"
              disabled={isBusy}
              onClick={() => void runQuickAction(item, "apply_self_test")}
            >
              <FlaskConical size={13} />
              申请自测
            </button>
          ) : null}

          {actions.includes("cancel_self_test") ? (
            <button
              type="button"
              className="panel-tool release-act-btn"
              disabled={isBusy}
              onClick={() =>
                void runQuickAction(
                  item,
                  "cancel_self_test",
                  `确认取消「${item.itemName}」的自测状态吗？`,
                )
              }
            >
              <Undo2 size={13} />
              取消自测
            </button>
          ) : null}

          {actions.includes("apply_review") ? (
            <button
              type="button"
              className="panel-tool release-act-btn is-accent"
              disabled={isBusy}
              onClick={() =>
                setReviewModal({ item, reviewText: "", submitting: false, error: "" })
              }
            >
              <Send size={13} />
              提交审核
            </button>
          ) : null}

          {actions.includes("urge_review") ? (
            <button
              type="button"
              className="panel-tool release-act-btn is-accent"
              disabled={isBusy}
              onClick={() =>
                setUrgeModal({
                  item,
                  contact: "",
                  note: `开发者申请催促审核 PE 作品「${item.itemName}」（ID：${item.itemId}），当前处于审核队列中，感谢审核老师协助！`,
                  submitting: false,
                  error: "",
                })
              }
            >
              <BellRing size={13} />
              催促审核
            </button>
          ) : null}

          {actions.includes("cancel_review") ? (
            <button
              type="button"
              className="panel-tool release-act-btn"
              disabled={isBusy}
              onClick={() =>
                void runQuickAction(
                  item,
                  "cancel_review",
                  `确认撤回「${item.itemName}」的当前审核申请吗？`,
                )
              }
            >
              <Undo2 size={13} />
              撤回审核
            </button>
          ) : null}

          {actions.includes("online") ? (
            <button
              type="button"
              className="panel-tool release-act-btn is-accent"
              disabled={isBusy}
              onClick={() =>
                void runQuickAction(item, "online", `确认立即上架「${item.itemName}」吗？`)
              }
            >
              <Rocket size={13} />
              立即上架
            </button>
          ) : null}

          {actions.includes("appoint_online") ? (
            <button
              type="button"
              className="panel-tool release-act-btn"
              disabled={isBusy}
              onClick={() =>
                setAppointModal({ item, appointTime: "", submitting: false, error: "" })
              }
            >
              <CalendarClock size={13} />
              定时上架
            </button>
          ) : null}

          {actions.includes("change_price") ? (
            <button
              type="button"
              className="panel-tool release-act-btn"
              disabled={isBusy}
              onClick={() =>
                setPriceModal({
                  item,
                  priceType: item.priceType === "diamond" ? "diamond" : "free",
                  priceRank: item.priceRank >= 0 ? item.priceRank : 0,
                  submitting: false,
                  error: "",
                })
              }
            >
              <Coins size={13} />
              调价
            </button>
          ) : null}

          {actions.includes("view_feedback") ? (
            <button
              type="button"
              className="panel-tool release-act-btn"
              disabled={isBusy}
              onClick={() => void openFeedback(item)}
            >
              <Eye size={13} />
              审核反馈
            </button>
          ) : null}

          {actions.includes("delete") ? (
            <button
              type="button"
              className="panel-tool release-act-btn is-danger"
              disabled={isBusy}
              onClick={() =>
                void runQuickAction(
                  item,
                  "delete",
                  `确认永久删除草稿「${item.itemName}」（ID ${item.itemId}）吗？此操作不可恢复。`,
                )
              }
            >
              <Trash2 size={13} />
              删除
            </button>
          ) : null}
        </div>
        ) : null}
      </article>
    );
  }

  return (
    <Panel
      className="release-panel"
      hidden={!active}
      eyebrow="PE Release"
      title="PE 资源发布管理"
      titleNote={`共 ${totalCount} 个基岩版作品`}
      action={
        <div className="release-head-tools">
          <button
            type="button"
            className={`panel-tool release-preview-toggle ${previewMode ? "is-active" : ""}`}
            aria-pressed={previewMode}
            title={
              previewMode
                ? "关闭预览模式（点击资源卡片将不再弹出详情）"
                : "开启预览模式：开启后点击下方任意资源卡片可查看详细图集、介绍与评论"
            }
            onClick={() => setPreviewMode((prev) => !prev)}
          >
            <Eye size={14} aria-hidden="true" />
            {previewMode ? "退出预览" : "预览"}
          </button>
          <button
            type="button"
            className="panel-tool"
            disabled={isLoading}
            onClick={() => void loadList(true)}
          >
            <RefreshCw size={14} className={isLoading ? "is-spinning" : ""} aria-hidden="true" />
            刷新列表
          </button>
          <button
            type="button"
            className="panel-tool primary-tool"
            onClick={() => openCreateEditor(null)}
          >
            <Plus size={15} aria-hidden="true" />
            发布新 PE 资源
          </button>
        </div>
      }
    >
      {/* Master Preview Mode Hint Banner */}
      {previewMode ? (
        <div className="release-preview-banner" role="status">
          <div className="release-preview-banner-copy">
            <Eye size={15} aria-hidden="true" />
            <span>
              <strong>预览模式已开启</strong>：点击下方任意资源卡片即可查看图集、组件码、下载/评分数据、资源介绍与评论；再次点击右上角“退出预览”关闭。
            </span>
          </div>
          <button
            type="button"
            className="panel-tool compact-action"
            onClick={() => setPreviewMode(false)}
          >
            退出预览
          </button>
        </div>
      ) : null}
      {/* SelfTest One-Click Handoff Banner */}
      {handoff && handoff.mode === "update" ? (
        <div className="release-handoff-banner">
          <div className="release-handoff-info">
            <FileUp size={18} aria-hidden="true" />
            <div>
              <strong>
                待上传「自测打包」产物：{handoff.build.outputName}（
                {SELF_TEST_KIND_META[handoff.build.packageKind].label} ·{" "}
                {formatByteSize(handoff.build.size)}）
              </strong>
              <small>
                点击下方任意 PE 资源的「上传自测包到此资源」按钮即可自动绑定并直传网易，或改为发布为新资源。
              </small>
            </div>
          </div>
          <div className="release-handoff-actions">
            <button
              type="button"
              className="panel-tool primary-tool"
              onClick={() => openCreateEditor(handoff.build)}
            >
              改为发布新资源
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="取消待上传产物"
              onClick={() => onClearHandoff?.()}
            >
              <X size={15} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Official Submission Quota Bar (NetEase items/submission-quota) */}
      {quotaList.length > 0 ? (
        <div className="release-quota-bar" role="status" aria-label="提审次数限制">
          <div className="release-quota-head">
            <Gauge size={14} aria-hidden="true" />
            <span>提审次数限制</span>
          </div>
          <div className="release-quota-chips">
            {quotaList.map((q) => {
              const pct = !q.unlimited && q.limit > 0 ? Math.min(100, (q.used / q.limit) * 100) : 0;
              const toneClass = q.unlimited
                ? "is-unlimited"
                : q.exhausted
                  ? "is-exhausted"
                  : pct >= 80
                    ? "is-warn"
                    : "is-normal";
              return (
                <div className={`release-quota-chip ${toneClass}`} key={`${q.platform}-${q.pool}`}>
                  <div className="release-quota-chip-top">
                    <strong>{getSubmissionQuotaPoolLabel(q.pool)}</strong>
                    <span className="release-quota-text">{formatSubmissionQuotaText(q)}</span>
                    {!q.unlimited ? (
                      q.exhausted ? (
                        <em className="release-quota-tag is-exhausted">已达上限</em>
                      ) : (
                        <em className="release-quota-tag">剩余 {q.remaining} 次</em>
                      )
                    ) : null}
                  </div>
                  {!q.unlimited ? (
                    <span className="release-quota-track" aria-hidden="true">
                      <span className="release-quota-fill" style={{ width: `${pct.toFixed(1)}%` }} />
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="release-quota-refresh"
            disabled={quotaLoading || isLoading}
            title="刷新提审配额"
            aria-label="刷新提审配额"
            onClick={() => void loadQuota()}
          >
            <RefreshCw size={12} className={quotaLoading ? "is-spinning" : ""} aria-hidden="true" />
            <span>刷新配额</span>
          </button>
        </div>
      ) : null}

      {/* Clean 3-Row Filter Bar: Top Search + View Switcher, Aligned Resource Type & Status Rows */}
      <div className="release-toolbar-stack">
        {/* Row 1: Search Box + View Switcher (stays crisp at any window width) */}
        <div className="release-toolbar-row is-search-row">
          <div className="release-search-box">
            <Search size={14} aria-hidden="true" />
            <input
              type="text"
              placeholder="搜索作品名称 / ID / 模组码…"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
            {searchText ? (
              <button type="button" aria-label="清空搜索" onClick={() => setSearchText("")}>
                <X size={13} />
              </button>
            ) : null}
          </div>

          <div className="release-seg-inline" role="group" aria-label="显示方式">
            <button
              type="button"
              className={viewMode === "grouped" ? "is-active" : ""}
              title="按资源类型分组展示"
              onClick={() => setViewMode("grouped")}
            >
              <FolderKanban size={13} />
              按类型分组
            </button>
            <button
              type="button"
              className={viewMode === "list" ? "is-active" : ""}
              title="平铺列表展示"
              onClick={() => setViewMode("list")}
            >
              <LayoutList size={13} />
              平铺列表
            </button>
          </div>
        </div>

        {/* Row 2: PE Resource Type Classification Pills */}
        <div className="release-toolbar-row is-filter-row is-secondary">
          <span className="release-filter-label">资源类型</span>
          <div className="release-type-bar" role="tablist" aria-label="按 PE 资源类型分类">
            {priTypeTabs.map((tab) => {
              const cnt = priTypeCounts[tab.id] || 0;
              const isActive = priFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`release-type-pill ${isActive ? "is-active" : ""}`}
                  onClick={() => setPriFilter(tab.id)}
                >
                  <span>{tab.title}</span>
                  <em>{cnt}</em>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 3: Status Filter Pills (counts dynamically follow selected resource type) */}
        <div className="release-toolbar-row is-filter-row is-secondary">
          <span className="release-filter-label">发布状态</span>
          <div className="release-status-pills" role="tablist" aria-label="状态筛选">
            {STATUS_FILTER_PILLS.map((pill) => {
              const cnt = statusCounts[pill.key] || 0;
              if (pill.key !== "all" && cnt === 0 && statusFilter !== pill.key) return null;
              return (
                <button
                  key={pill.key}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === pill.key}
                  className={`release-status-pill ${statusFilter === pill.key ? "is-active" : ""}`}
                  onClick={() => setStatusFilter(pill.key)}
                >
                  <span>{pill.label}</span>
                  <em>{cnt}</em>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Resource List / Type-Grouped Sections */}
      {errorMsg ? (
        <div className="release-error-box">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>加载 PE 资源列表失败</strong>
            <p>{errorMsg}</p>
          </div>
          <button type="button" className="panel-tool" onClick={() => void loadList(true)}>
            <RefreshCw size={13} />
            重试
          </button>
        </div>
      ) : isLoading && !items.length ? (
        <div className="release-loading-box">
          <Loader2 size={22} className="is-spinning" aria-hidden="true" />
          <span>正在同步网易 PE 资源列表…</span>
        </div>
      ) : !filteredItems.length ? (
        <div className="release-loading-box">
          <Package size={26} aria-hidden="true" />
          <span>{items.length ? "当前筛选条件下暂无 PE 资源" : "暂无 PE 资源"}</span>
        </div>
      ) : viewMode === "grouped" && priFilter === 0 ? (
        <div className="release-groups">
          {groupedSections.map((group) => {
            const collapsed = Boolean(collapsedGroups[group.priType]);
            return (
              <section className="release-group-block" key={group.priType}>
                <button
                  type="button"
                  className="release-group-head"
                  aria-expanded={!collapsed}
                  onClick={() =>
                    setCollapsedGroups((prev) => ({
                      ...prev,
                      [group.priType]: !prev[group.priType],
                    }))
                  }
                >
                  <div className="release-group-title">
                    {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                    <strong>{group.title}</strong>
                    <em>{group.items.length} 个作品</em>
                  </div>
                  <span className="release-group-toggle">
                    {collapsed ? "展开" : "收起"}
                  </span>
                </button>
                {!collapsed ? (
                  <div className="release-list">{group.items.map(renderItemCard)}</div>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="release-list">{filteredItems.map(renderItemCard)}</div>
      )}

      {/* Full Spacious PE Work Editor Workspace */}
      {editorState ? (
        <ReleaseWorkEditorModal
          mode={editorState.mode}
          itemId={editorState.itemId}
          consts={consts}
          constsLoading={constsLoading}
          boundBuild={editorState.boundBuild}
          defaultPriType={editorState.defaultPriType}
          quotaList={quotaList}
          onQuotaRefresh={() => void loadQuota()}
          onClose={() => setEditorState(null)}
          onSaved={(msg) => {
            setEditorState(null);
            if (handoff) onClearHandoff?.();
            showToast(msg);
            void loadList(true);
          }}
        />
      ) : null}

      {/* Feedback Modal */}
      {feedbackModal ? (
        <div
          className="mailbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFeedbackModal(null);
          }}
        >
          <div className="release-dialog is-feedback">
            <header className="release-dialog-head">
              <h3>审核反馈 · {feedbackModal.item.itemName}</h3>
              <button type="button" className="icon-button" onClick={() => setFeedbackModal(null)}>
                <X size={16} />
              </button>
            </header>
            <div className="release-dialog-body">
              {feedbackModal.loading ? (
                <div className="mailbox-empty">
                  <Loader2 size={20} className="is-spinning" />
                  <span>正在读取审核记录…</span>
                </div>
              ) : feedbackModal.error ? (
                <p className="release-form-error">{feedbackModal.error}</p>
              ) : !feedbackModal.list.length ? (
                <div className="mailbox-empty">
                  <CheckCircle2 size={24} />
                  <span>暂无审核驳回或反馈记录</span>
                </div>
              ) : (
                <div className="release-feedback-list">
                  {feedbackModal.list.map((fb, idx) => (
                    <div className="release-feedback-item" key={idx}>
                      {fb.opTime ? <time>{formatShanghaiDateTime(fb.opTime)}</time> : null}
                      {fb.richFeedback ? (
                        <div
                          className="mailbox-html-body"
                          dangerouslySetInnerHTML={{ __html: sanitizeMailHtml(fb.richFeedback) }}
                        />
                      ) : (
                        <p>{fb.feedback}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Apply Review Modal */}
      {reviewModal ? (
        <div
          className="mailbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !reviewModal.submitting) setReviewModal(null);
          }}
        >
          <div className="release-dialog">
            <header className="release-dialog-head">
              <h3>提交审核 · {reviewModal.item.itemName}</h3>
              <button
                type="button"
                className="icon-button"
                disabled={reviewModal.submitting}
                onClick={() => setReviewModal(null)}
              >
                <X size={16} />
              </button>
            </header>
            <div className="release-dialog-body">
              {(() => {
                const matchedQuota = findQuotaForPriType(quotaList, reviewModal.item.priType);
                if (!matchedQuota) return null;
                const poolLabel = getSubmissionQuotaPoolLabel(matchedQuota.pool);
                const quotaText = formatSubmissionQuotaText(matchedQuota);
                return (
                  <div
                    className={`release-review-quota-callout ${matchedQuota.exhausted ? "is-exhausted" : matchedQuota.unlimited ? "is-unlimited" : ""}`}
                    role="status"
                  >
                    {matchedQuota.exhausted ? (
                      <AlertTriangle size={14} aria-hidden="true" />
                    ) : (
                      <Gauge size={14} aria-hidden="true" />
                    )}
                    <span>
                      {matchedQuota.exhausted
                        ? `当前提审配额（${poolLabel}）已达上限（${matchedQuota.used} / ${matchedQuota.limit}），提交审核可能会被官方拦截。`
                        : matchedQuota.unlimited
                          ? `当前提审配额（${poolLabel}）：${quotaText}`
                          : `当前提审配额（${poolLabel}）：${quotaText}（剩余 ${matchedQuota.remaining} 次）`}
                    </span>
                  </div>
                );
              })()}
              <label className="release-field">
                <span>提审说明（给审核员查看，选填）</span>
                <textarea
                  rows={4}
                  value={reviewModal.reviewText}
                  onChange={(e) =>
                    setReviewModal((p) => (p ? { ...p, reviewText: e.target.value } : null))
                  }
                  placeholder="写给审核员的说明，例如测试指令（@debug ...）、玩法验收路径或注意事项…"
                />
              </label>
              {reviewModal.error ? <p className="release-form-error">{reviewModal.error}</p> : null}
              <div className="release-dialog-foot">
                <button
                  type="button"
                  className="panel-tool"
                  disabled={reviewModal.submitting}
                  onClick={() => setReviewModal(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="panel-tool primary-tool"
                  disabled={reviewModal.submitting}
                  onClick={() => void submitApplyReview()}
                >
                  {reviewModal.submitting ? <Loader2 size={14} className="is-spinning" /> : <Send size={14} />}
                  确认提审
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Urge Review Modal */}
      {urgeModal ? (
        <div
          className="mailbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !urgeModal.submitting) setUrgeModal(null);
          }}
        >
          <div className="release-dialog">
            <header className="release-dialog-head">
              <h3>催促审核 · {urgeModal.item.itemName}</h3>
              <button
                type="button"
                className="icon-button"
                disabled={urgeModal.submitting}
                onClick={() => setUrgeModal(null)}
              >
                <X size={16} />
              </button>
            </header>
            <div className="release-dialog-body">
              <label className="release-field">
                <span>催审说明</span>
                <textarea
                  rows={4}
                  value={urgeModal.note}
                  onChange={(e) =>
                    setUrgeModal((p) => (p ? { ...p, note: e.target.value } : null))
                  }
                />
              </label>
              <label className="release-field">
                <span>联系方式（QQ / 邮箱，选填）</span>
                <input
                  type="text"
                  value={urgeModal.contact}
                  onChange={(e) =>
                    setUrgeModal((p) => (p ? { ...p, contact: e.target.value } : null))
                  }
                  placeholder="方便官方审核人员联系"
                />
              </label>
              {urgeModal.error ? <p className="release-form-error">{urgeModal.error}</p> : null}
              <div className="release-dialog-foot">
                <button
                  type="button"
                  className="panel-tool"
                  disabled={urgeModal.submitting}
                  onClick={() => setUrgeModal(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="panel-tool primary-tool"
                  disabled={urgeModal.submitting}
                  onClick={() => void submitUrgeReview()}
                >
                  {urgeModal.submitting ? <Loader2 size={14} className="is-spinning" /> : <BellRing size={14} />}
                  发送催审工单
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Change Price Modal */}
      {priceModal ? (
        <div
          className="mailbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !priceModal.submitting) setPriceModal(null);
          }}
        >
          <div className="release-dialog">
            <header className="release-dialog-head">
              <h3>调整定价 · {priceModal.item.itemName}</h3>
              <button
                type="button"
                className="icon-button"
                disabled={priceModal.submitting}
                onClick={() => setPriceModal(null)}
              >
                <X size={16} />
              </button>
            </header>
            <div className="release-dialog-body">
              <div className="release-field">
                <span>定价类型</span>
                <div className="release-seg-inline">
                  <button
                    type="button"
                    className={priceModal.priceType === "free" ? "is-active" : ""}
                    onClick={() =>
                      setPriceModal((p) => (p ? { ...p, priceType: "free", priceRank: -4 } : null))
                    }
                  >
                    免费
                  </button>
                  <button
                    type="button"
                    className={priceModal.priceType === "diamond" ? "is-active" : ""}
                    onClick={() =>
                      setPriceModal((p) =>
                        p ? { ...p, priceType: "diamond", priceRank: Math.max(0, p.priceRank) } : null,
                      )
                    }
                  >
                    钻石
                  </button>
                </div>
              </div>
              {priceModal.priceType === "diamond" ? (
                <div className="release-field">
                  <span>钻石档位</span>
                  <div className="release-tier-grid">
                    {DIAMOND_PRICE_TIERS.map((t) => (
                      <button
                        key={t.rank}
                        type="button"
                        className={`release-tier-btn ${
                          priceModal.priceRank === t.rank ? "is-active" : ""
                        }`}
                        onClick={() =>
                          setPriceModal((p) => (p ? { ...p, priceRank: t.rank } : null))
                        }
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {priceModal.error ? <p className="release-form-error">{priceModal.error}</p> : null}
              <div className="release-dialog-foot">
                <button
                  type="button"
                  className="panel-tool"
                  disabled={priceModal.submitting}
                  onClick={() => setPriceModal(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="panel-tool primary-tool"
                  disabled={priceModal.submitting}
                  onClick={() => void submitPriceChange()}
                >
                  {priceModal.submitting ? <Loader2 size={14} className="is-spinning" /> : <Coins size={14} />}
                  确认调价
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Appoint Online Modal */}
      {appointModal ? (
        <div
          className="mailbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !appointModal.submitting) setAppointModal(null);
          }}
        >
          <div className="release-dialog">
            <header className="release-dialog-head">
              <h3>定时上架 · {appointModal.item.itemName}</h3>
              <button
                type="button"
                className="icon-button"
                disabled={appointModal.submitting}
                onClick={() => setAppointModal(null)}
              >
                <X size={16} />
              </button>
            </header>
            <div className="release-dialog-body">
              <label className="release-field">
                <span>预约上架时间（北京时间）</span>
                <input
                  type="datetime-local"
                  value={appointModal.appointTime}
                  onChange={(e) =>
                    setAppointModal((p) => (p ? { ...p, appointTime: e.target.value } : null))
                  }
                />
              </label>
              {appointModal.error ? <p className="release-form-error">{appointModal.error}</p> : null}
              <div className="release-dialog-foot">
                <button
                  type="button"
                  className="panel-tool"
                  disabled={appointModal.submitting}
                  onClick={() => setAppointModal(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="panel-tool primary-tool"
                  disabled={appointModal.submitting}
                  onClick={() => void submitAppointOnline()}
                >
                  {appointModal.submitting ? (
                    <Loader2 size={14} className="is-spinning" />
                  ) : (
                    <CalendarClock size={14} />
                  )}
                  确认定时上架
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Clone Work Modal (1:1 Work + Lobby Goods Cloner) */}
      {cloneModal ? (
        <div
          className="mailbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeCloneModal();
          }}
        >
          <div className="release-dialog is-clone">
            <header className="release-dialog-head">
              <h3>复制作品</h3>
              <button
                type="button"
                className="icon-button"
                aria-label="关闭复制弹窗"
                disabled={cloneModal.submitting || cloneModal.job?.status === "running"}
                onClick={() => closeCloneModal()}
              >
                <X size={16} />
              </button>
            </header>
            <div className="release-dialog-body">
              <div className="release-clone-source-card">
                <span className="release-clone-source-label">源作品</span>
                <strong data-no-i18n="true">{cloneModal.item.itemName}</strong>
                <small>
                  ID {cloneModal.item.itemId} · {getPriTypeLabel(cloneModal.item.priType, consts)}
                </small>
              </div>

              {!cloneModal.job ? (
                <>
                  <label className="release-field">
                    <span>新资源名称</span>
                    <input
                      type="text"
                      maxLength={64}
                      value={cloneModal.newItemName}
                      disabled={cloneModal.submitting}
                      onChange={(e) =>
                        setCloneModal((p) =>
                          p ? { ...p, newItemName: e.target.value, error: "" } : null,
                        )
                      }
                      placeholder="输入复制后的新作品名称…"
                    />
                  </label>

                  <label className="release-clone-checkbox">
                    <input
                      type="checkbox"
                      checked={cloneModal.randomizeArchiveUuid}
                      disabled={cloneModal.submitting}
                      onChange={(e) =>
                        setCloneModal((p) =>
                          p ? { ...p, randomizeArchiveUuid: e.target.checked } : null,
                        )
                      }
                    />
                    <span>随机化存档工程 UUID（同步更新顶层目录、studio.json 与 work.mcscfg）</span>
                  </label>

                  {cloneModal.item.priType === PE_PRI_TYPE_LOBBY ? (
                    <label className="release-clone-checkbox">
                      <input
                        type="checkbox"
                        checked={cloneModal.cloneLobbyGoods}
                        disabled={cloneModal.submitting}
                        onChange={(e) =>
                          setCloneModal((p) =>
                            p ? { ...p, cloneLobbyGoods: e.target.checked } : null,
                          )
                        }
                      />
                      <span>同步复制全部联大商品分类与商品（均保存为草稿，不自动提审）</span>
                    </label>
                  ) : null}

                  <p className="release-clone-hint">
                    将自动转存原作品的资源包、展示图、宣传视频及全部配置，创建为「待提交审核」草稿，不会消耗提审配额。
                  </p>
                </>
              ) : (
                <div className="release-clone-progress-box">
                  <div className="release-clone-progress-head">
                    <strong data-no-i18n="true">{cloneModal.job.newItemName}</strong>
                    <span>{cloneModal.job.progressPct}%</span>
                  </div>
                  <div className="release-clone-progress-track" aria-hidden="true">
                    <div
                      className={`release-clone-progress-fill ${
                        cloneModal.job.status === "done"
                          ? "is-done"
                          : cloneModal.job.status === "error"
                            ? "is-error"
                            : ""
                      }`}
                      style={{ width: `${Math.max(2, cloneModal.job.progressPct)}%` }}
                    />
                  </div>
                  <p className="release-clone-stage-text">
                    {cloneModal.job.status === "running" ? (
                      <Loader2 size={14} className="is-spinning" aria-hidden="true" />
                    ) : cloneModal.job.status === "done" ? (
                      <CheckCircle2 size={14} aria-hidden="true" />
                    ) : (
                      <AlertTriangle size={14} aria-hidden="true" />
                    )}
                    <span>{cloneModal.job.detail}</span>
                  </p>
                  <div className="release-clone-stats">
                    {cloneModal.job.newItemId ? (
                      <span>新作品 ID {cloneModal.job.newItemId}</span>
                    ) : null}
                    {cloneModal.job.packageCopied ? <span>资源包已转存</span> : null}
                    {cloneModal.job.newProjectId ? (
                      <span data-no-i18n="true">UUID {cloneModal.job.newProjectId}</span>
                    ) : null}
                    {cloneModal.job.channelsCopied > 0 ? (
                      <span>展示图 {cloneModal.job.channelsCopied} 张</span>
                    ) : null}
                    {cloneModal.job.videosCopied > 0 ? (
                      <span>视频 {cloneModal.job.videosCopied} 个</span>
                    ) : null}
                    {cloneModal.job.totalGroupsCount > 0 ? (
                      <span>
                        商品分类 {cloneModal.job.clonedGroupsCount}/{cloneModal.job.totalGroupsCount}
                      </span>
                    ) : null}
                    {cloneModal.job.totalGoodsCount > 0 ? (
                      <span>
                        联大商品 {cloneModal.job.clonedGoodsCount}/{cloneModal.job.totalGoodsCount}
                      </span>
                    ) : null}
                  </div>
                  {cloneModal.job.failedGoods.length > 0 ? (
                    <div className="release-clone-failed-list">
                      <strong>以下 {cloneModal.job.failedGoods.length} 件商品复制失败：</strong>
                      <ul>
                        {cloneModal.job.failedGoods.map((fg) => (
                          <li key={fg.sourceGoodsId || fg.name}>
                            <span data-no-i18n="true">{fg.name}</span>：{fg.error}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )}

              {cloneModal.error ? <p className="release-form-error">{cloneModal.error}</p> : null}

              <div className="release-dialog-foot">
                {cloneModal.job?.status === "done" ? (
                  <button
                    type="button"
                    className="panel-tool primary-tool"
                    onClick={() => closeCloneModal()}
                  >
                    <CheckCircle2 size={14} />
                    完成
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="panel-tool"
                      disabled={cloneModal.submitting || cloneModal.job?.status === "running"}
                      onClick={() => closeCloneModal()}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="panel-tool primary-tool"
                      disabled={cloneModal.submitting || cloneModal.job?.status === "running"}
                      onClick={() => void submitCloneWork()}
                    >
                      {cloneModal.submitting || cloneModal.job?.status === "running" ? (
                        <Loader2 size={14} className="is-spinning" />
                      ) : (
                        <Copy size={14} />
                      )}
                      {cloneModal.job?.status === "error" ? "重新复制" : "开始复制"}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Resource Detail Preview Modal (opened when master preview mode is active) */}
      <ResourceDetailModal
        seed={detailSeed}
        onClose={closeDetailModal}
      />

      {toastMsg ? (
        <div className="selftest-toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      ) : null}
    </Panel>
  );
}
