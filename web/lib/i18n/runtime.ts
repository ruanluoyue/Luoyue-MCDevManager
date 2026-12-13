import {
  APP_LOCALE_CHANGE_EVENT,
  APP_LOCALE_KEY,
  DEFAULT_APP_LOCALE,
  getAppLocaleOption,
  readAppLocale,
  resolveAppLocale,
  type AppLocaleId,
  type LocaleDictionary,
  type NonDefaultLocaleId,
} from "./types";
import { SWITCHER_UI_OVERLAY } from "./ui-meta";

type DstToken =
  | { kind: "text"; text: string }
  | { kind: "slot"; index: number };

export type CompiledTemplate = {
  src: string;
  dst: string;
  regex: RegExp;
  slotOrder: number[];
  dstTokens: DstToken[];
  staticLen: number;
  bucketKey: string;
  noRecurseSlots: Set<number>;
};

export type CompiledLocale = {
  locale: NonDefaultLocaleId;
  cjkPunctuation: boolean;
  exact: Map<string, string>;
  buckets: Map<string, CompiledTemplate[]>;
};

const CJK_REGEX = /[\u3400-\u9fff\uf900-\ufaff]/;
const ALPHA_OR_CJK_REGEX = /[A-Za-z\u3400-\u9fff\uf900-\ufaff]/;
const PLACEHOLDER_REGEX = /\{(\d+)\}/g;
const PROTECTED_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "SVG",
  "TEXTAREA",
  "PRE",
]);
const TRANSLATED_ATTRS = [
  "placeholder",
  "title",
  "aria-label",
  "data-label",
  "data-placeholder",
] as const;

/** Context prefixes right before {n} indicating a user-supplied entity (resource name, player ID, account name, path). */
const NO_RECURSE_PREFIX_PATTERNS = [
  /[「“"《]$/,
  /玩家\s*ID\s*[:：]?\s*$/i,
  /开发者[:：]\s*$/,
  /账号[:：]?\s*$/,
  /切换到\s*$/,
  /登录\s*$/,
  /移除\s*$/,
  /编辑平台名称[:：]\s*$/,
  /已保存[到至][:：]\s*$/,
  /已载入本地字体[:：]\s*$/,
  /中定位[:：]\s*$/,
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseDstTokens(dst: string): DstToken[] {
  const tokens: DstToken[] = [];
  let cursor = 0;
  PLACEHOLDER_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PLACEHOLDER_REGEX.exec(dst)) !== null) {
    if (match.index > cursor) {
      tokens.push({ kind: "text", text: dst.slice(cursor, match.index) });
    }
    tokens.push({ kind: "slot", index: Number(match[1]) });
    cursor = match.index + match[0].length;
  }
  if (cursor < dst.length) {
    tokens.push({ kind: "text", text: dst.slice(cursor) });
  }
  return tokens;
}

export function compileLocaleDictionary(
  locale: NonDefaultLocaleId,
  dict: LocaleDictionary,
): CompiledLocale {
  const opt = getAppLocaleOption(locale);
  const exact = new Map<string, string>();

  const addExact = (src: string, dst: string) => {
    if (!src || typeof dst !== "string") return;
    const trimmedSrc = src.trim();
    if (!trimmedSrc) return;
    exact.set(trimmedSrc, dst);
    const collapsed = trimmedSrc.replace(/\s+/g, " ");
    if (collapsed !== trimmedSrc && !exact.has(collapsed)) {
      exact.set(collapsed, dst);
    }
  };

  for (const [k, v] of Object.entries(dict.exact)) {
    addExact(k, v);
  }
  const overlay = SWITCHER_UI_OVERLAY[locale];
  if (overlay) {
    for (const [k, v] of Object.entries(overlay.exact)) {
      addExact(k, v);
    }
  }

  const rawTemplates: Array<readonly [string, string]> = [];
  const seenSrc = new Set<string>();
  if (overlay) {
    for (const pair of overlay.templates) {
      if (!seenSrc.has(pair[0])) {
        seenSrc.add(pair[0]);
        rawTemplates.push(pair);
      }
    }
  }
  for (const pair of dict.templates) {
    if (!seenSrc.has(pair[0])) {
      seenSrc.add(pair[0]);
      rawTemplates.push(pair);
    }
  }

  const compiledTemplates: CompiledTemplate[] = [];
  for (const [rawSrc, rawDst] of rawTemplates) {
    if (!rawSrc || typeof rawDst !== "string") continue;
    const src = rawSrc.trim();
    const dst = rawDst.trim();
    if (!src || !dst) continue;

    // Skip malformed source fragments (e.g. non-numeric braces like `{isExactMatch ?`).
    const withoutValidPlaceholders = src.replace(/\{\d+\}/g, "");
    if (withoutValidPlaceholders.includes("{") || withoutValidPlaceholders.includes("}")) {
      continue;
    }

    // Skip templates with zero alphabetic/CJK static characters (e.g. "{0} · {1}") to avoid false positives on user content.
    if (!ALPHA_OR_CJK_REGEX.test(withoutValidPlaceholders)) {
      continue;
    }

    const slotOrder: number[] = [];
    const noRecurseSlots = new Set<number>();
    let regexStr = "^";
    let cursor = 0;
    const matches: Array<{ start: number; end: number; slot: number }> = [];
    PLACEHOLDER_REGEX.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PLACEHOLDER_REGEX.exec(src)) !== null) {
      matches.push({ start: m.index, end: m.index + m[0].length, slot: Number(m[1]) });
    }
    if (matches.length === 0) {
      addExact(src, dst);
      continue;
    }

    for (let i = 0; i < matches.length; i += 1) {
      const part = matches[i];
      const prefix = src.slice(cursor, part.start);
      regexStr += escapeRegex(prefix);
      slotOrder.push(part.slot);

      const contextPrefix = src.slice(0, part.start);
      if (NO_RECURSE_PREFIX_PATTERNS.some((re) => re.test(contextPrefix))) {
        noRecurseSlots.add(part.slot);
      }

      const isLastAtEnd = i === matches.length - 1 && part.end === src.length;
      regexStr += isLastAtEnd ? "(.+)" : "(.+?)";
      cursor = part.end;
    }
    regexStr += escapeRegex(src.slice(cursor)) + "$";

    let regex: RegExp;
    try {
      regex = new RegExp(regexStr);
    } catch {
      continue;
    }

    const staticLen = withoutValidPlaceholders.replace(/\s+/g, "").length;
    const bucketKey = src.startsWith("{") ? "*" : src[0];
    compiledTemplates.push({
      src,
      dst,
      regex,
      slotOrder,
      dstTokens: parseDstTokens(dst),
      staticLen,
      bucketKey,
      noRecurseSlots,
    });
  }

  // Sort most-specific templates first so longer patterns always win over shorter suffixes.
  compiledTemplates.sort((a, b) => {
    if (b.staticLen !== a.staticLen) return b.staticLen - a.staticLen;
    return b.src.length - a.src.length;
  });

  const buckets = new Map<string, CompiledTemplate[]>();
  for (const tpl of compiledTemplates) {
    const list = buckets.get(tpl.bucketKey);
    if (list) list.push(tpl);
    else buckets.set(tpl.bucketKey, [tpl]);
  }

  return {
    locale,
    cjkPunctuation: opt.cjkPunctuation,
    exact,
    buckets,
  };
}

export type TemplateMatchResult = {
  lead: string;
  trail: string;
  translated: string;
  /** Non-null when matched via a template (used to preserve React dynamic Text node slots). */
  parts: Array<
    | { kind: "text"; text: string }
    | { kind: "slot"; index: number; rawValue: string; renderedValue: string }
  > | null;
};

function resolveSlotValue(
  rawVal: string,
  slotIndex: number,
  tpl: CompiledTemplate,
  compiled: CompiledLocale,
  allowRecurse: boolean,
): string {
  if (!allowRecurse || tpl.noRecurseSlots.has(slotIndex)) return rawVal;
  const trimmed = rawVal.trim();
  if (!trimmed || trimmed.length > 24 || !CJK_REGEX.test(trimmed)) return rawVal;
  const hit = compiled.exact.get(trimmed);
  if (!hit) return rawVal;
  const lead = rawVal.slice(0, rawVal.indexOf(trimmed));
  const trail = rawVal.slice(rawVal.indexOf(trimmed) + trimmed.length);
  return lead + hit + trail;
}

export function matchTextWithCompiled(
  raw: string,
  compiled: CompiledLocale,
  options?: { allowRecurse?: boolean; trailingSpaceAfterColon?: boolean },
): TemplateMatchResult | null {
  if (!raw) return null;
  const leadLen = raw.length - raw.trimStart().length;
  const trimmedStart = raw.slice(leadLen);
  const core = trimmedStart.trimEnd();
  if (!core) return null;
  const lead = raw.slice(0, leadLen);
  const trail = raw.slice(leadLen + core.length);

  // 1. Exact lookup
  const exactHit = compiled.exact.get(core);
  if (exactHit !== undefined) {
    let out = exactHit;
    if (
      options?.trailingSpaceAfterColon &&
      !compiled.cjkPunctuation &&
      !trail &&
      core.endsWith("：") &&
      out.endsWith(":") &&
      !out.endsWith(": ")
    ) {
      out += " ";
    }
    return { lead, trail, translated: lead + out + trail, parts: null };
  }

  // 2. Normalized internal whitespace exact lookup (JSX line wraps)
  const normalized = core.replace(/\s+/g, " ");
  if (normalized !== core) {
    const normHit = compiled.exact.get(normalized);
    if (normHit !== undefined) {
      return { lead, trail, translated: lead + normHit + trail, parts: null };
    }
  }

  // 3. Trailing colon variation for CJK labels (e.g. "名称：" when exact has "名称")
  if (CJK_REGEX.test(core) && (core.endsWith("：") || core.endsWith(":"))) {
    const base = core.slice(0, -1).trimEnd();
    const baseHit = compiled.exact.get(base);
    if (baseHit !== undefined) {
      const colon = compiled.cjkPunctuation
        ? "："
        : options?.trailingSpaceAfterColon && !trail
          ? ": "
          : ":";
      const out = baseHit.endsWith(":") || baseHit.endsWith("：") ? baseHit : baseHit + colon;
      return { lead, trail, translated: lead + out + trail, parts: null };
    }
  }

  // 4. Template matching (bucketed by first char + wildcard "*")
  const target = normalized;
  const firstBucket = compiled.buckets.get(target[0]);
  const starBucket = compiled.buckets.get("*");
  const candidateLists: CompiledTemplate[][] = [];
  if (firstBucket) candidateLists.push(firstBucket);
  if (starBucket) candidateLists.push(starBucket);

  const allowRecurse = options?.allowRecurse !== false;
  for (const list of candidateLists) {
    for (const tpl of list) {
      const m = tpl.regex.exec(target);
      if (!m) continue;

      const capturedBySlot = new Map<number, string>();
      for (let i = 0; i < tpl.slotOrder.length; i += 1) {
        capturedBySlot.set(tpl.slotOrder[i], m[i + 1] ?? "");
      }

      const parts: NonNullable<TemplateMatchResult["parts"]> = [];
      let rendered = "";
      for (const token of tpl.dstTokens) {
        if (token.kind === "text") {
          parts.push(token);
          rendered += token.text;
        } else {
          const rawVal = capturedBySlot.get(token.index) ?? "";
          const outVal = resolveSlotValue(rawVal, token.index, tpl, compiled, allowRecurse);
          parts.push({
            kind: "slot",
            index: token.index,
            rawValue: rawVal,
            renderedValue: outVal,
          });
          rendered += outVal;
        }
      }

      return { lead, trail, translated: lead + rendered + trail, parts };
    }
  }

  return null;
}

export function translateTextWithCompiled(
  raw: string,
  compiled: CompiledLocale,
  options?: { allowRecurse?: boolean; trailingSpaceAfterColon?: boolean },
): string {
  const res = matchTextWithCompiled(raw, compiled, options);
  return res ? res.translated : raw;
}

/**
 * Distribute a matched template translation back onto an existing run of adjacent
 * React Text nodes without adding, removing, or re-parenting any DOM node.
 * Preserves dynamic React value nodes in-place whenever placeholder order is preserved.
 */
export function distributeRunTranslation(
  sources: string[],
  match: TemplateMatchResult,
): string[] {
  const n = sources.length;
  if (n === 0) return [];
  if (n === 1) return [match.translated];

  if (match.parts) {
    const slotParts = match.parts.filter(
      (p): p is { kind: "slot"; index: number; rawValue: string; renderedValue: string } =>
        p.kind === "slot",
    );

    // Check if slots map cleanly to distinct nodes in strictly increasing index order
    if (slotParts.length > 0) {
      const anchors: number[] = [];
      let searchFrom = 0;
      let allMatched = true;
      for (const sp of slotParts) {
        let found = -1;
        for (let i = searchFrom; i < n; i += 1) {
          if (sources[i] === sp.rawValue && sp.rawValue !== "") {
            found = i;
            break;
          }
        }
        if (found === -1) {
          allMatched = false;
          break;
        }
        anchors.push(found);
        searchFrom = found + 1;
      }

      if (allMatched) {
        // Group static text segments: before slot 0, between slot m and m+1, and after last slot
        const segments: string[] = new Array(slotParts.length + 1).fill("");
        let segIdx = 0;
        for (const p of match.parts) {
          if (p.kind === "text") {
            segments[segIdx] += p.text;
          } else {
            segIdx += 1;
          }
        }
        segments[0] = match.lead + segments[0];
        segments[segments.length - 1] = segments[segments.length - 1] + match.trail;

        // Verify every non-empty static segment has a dedicated static node slot
        let canPlaceAll = true;
        const result: string[] = new Array(n).fill("");
        for (let s = 0; s < slotParts.length; s += 1) {
          result[anchors[s]] = slotParts[s].renderedValue;
        }

        // Before first anchor: nodes [0 .. anchors[0] - 1]
        if (segments[0]) {
          if (anchors[0] > 0) {
            result[0] = segments[0];
          } else {
            canPlaceAll = false;
          }
        }
        // Between anchors[s] and anchors[s + 1]
        for (let s = 0; s < slotParts.length - 1 && canPlaceAll; s += 1) {
          const text = segments[s + 1];
          if (!text) continue;
          if (anchors[s + 1] - anchors[s] > 1) {
            result[anchors[s] + 1] = text;
          } else {
            canPlaceAll = false;
          }
        }
        // After last anchor: nodes [anchors[last] + 1 .. n - 1]
        const tailSeg = segments[segments.length - 1];
        if (tailSeg && canPlaceAll) {
          const lastAnchor = anchors[anchors.length - 1];
          if (lastAnchor < n - 1) {
            result[lastAnchor + 1] = tailSeg;
          } else {
            canPlaceAll = false;
          }
        }

        if (canPlaceAll) {
          return result;
        }
      }
    }
  }

  // Fallback: place full translated string in first node and empty string in rest.
  // Safe because WeakMap tracks each node's original source & applied value.
  const out = new Array(n).fill("");
  out[0] = match.translated;
  return out;
}

// ============================================================================
// Dynamic Locale Loader & State Bus
// ============================================================================

const compiledCache = new Map<NonDefaultLocaleId, CompiledLocale>();
const inflightLoads = new Map<NonDefaultLocaleId, Promise<CompiledLocale>>();

async function importRawDictionary(locale: NonDefaultLocaleId): Promise<LocaleDictionary> {
  switch (locale) {
    case "zh-TW":
      return (await import("./locales/zh-tw")).dictionary;
    case "zh-HK":
      return (await import("./locales/zh-hk")).dictionary;
    case "en":
      return (await import("./locales/en")).dictionary;
    case "ja":
      return (await import("./locales/ja")).dictionary;
    case "ko":
      return (await import("./locales/ko")).dictionary;
    case "de":
      return (await import("./locales/de")).dictionary;
    case "es":
      return (await import("./locales/es")).dictionary;
    case "fr":
      return (await import("./locales/fr")).dictionary;
    case "ru":
      return (await import("./locales/ru")).dictionary;
  }
}

export async function loadCompiledLocale(locale: AppLocaleId): Promise<CompiledLocale | null> {
  if (locale === "zh-CN") return null;
  const cached = compiledCache.get(locale);
  if (cached) return cached;
  const pending = inflightLoads.get(locale);
  if (pending) return pending;

  const task = importRawDictionary(locale)
    .then((raw) => {
      const compiled = compileLocaleDictionary(locale, raw);
      compiledCache.set(locale, compiled);
      inflightLoads.delete(locale);
      return compiled;
    })
    .catch((err) => {
      inflightLoads.delete(locale);
      throw err;
    });

  inflightLoads.set(locale, task);
  return task;
}

let activeLocaleState: AppLocaleId | null = null;
let activeCompiledState: CompiledLocale | null = null;

export function setActiveCompiledLocale(compiled: CompiledLocale | null): void {
  activeCompiledState = compiled;
}

/**
 * Synchronously translate a UI string (e.g. for native window.confirm/alert dialogs)
 * using the currently active locale dictionary.
 */
export function translateUiString(raw: string): string {
  if (!raw || !activeCompiledState) return raw;
  return translateTextWithCompiled(raw, activeCompiledState);
}

export function getActiveAppLocale(): AppLocaleId {
  if (activeLocaleState !== null) return activeLocaleState;
  if (typeof window !== "undefined") {
    activeLocaleState = readAppLocale(window.localStorage);
    return activeLocaleState;
  }
  return DEFAULT_APP_LOCALE;
}

export function applyDocumentLocale(locale: AppLocaleId): void {
  if (typeof document === "undefined") return;
  const opt = getAppLocaleOption(locale);
  document.documentElement.lang = opt.htmlLang;
  document.documentElement.dataset.locale = locale;
}

function broadcastLocale(locale: AppLocaleId, preview: boolean): void {
  activeLocaleState = locale;
  applyDocumentLocale(locale);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<{ locale: AppLocaleId; preview: boolean }>(APP_LOCALE_CHANGE_EVENT, {
        detail: { locale, preview },
      }),
    );
  }
}

export function previewAppLocale(locale: AppLocaleId): AppLocaleId {
  const resolved = resolveAppLocale(locale);
  broadcastLocale(resolved, true);
  return resolved;
}

export function saveAppLocale(
  locale: AppLocaleId,
  storage?: Pick<Storage, "setItem"> | null,
): AppLocaleId {
  const resolved = resolveAppLocale(locale);
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    store?.setItem(APP_LOCALE_KEY, resolved);
  } catch {
    // Storage unavailable; still apply in memory.
  }
  broadcastLocale(resolved, false);
  return resolved;
}

// ============================================================================
// React-19-Safe DOM Translation Bridge
// ============================================================================

type TrackedText = { source: string; applied: string };
type TrackedAttr = { source: string; applied: string };

export function createDomTranslator() {
  const textMap = new WeakMap<Text, TrackedText>();
  const attrMap = new WeakMap<Element, Map<string, TrackedAttr>>();
  let currentCompiled: CompiledLocale | null = null;

  function isElementProtected(el: Element | null): boolean {
    let cur: Element | null = el;
    while (cur) {
      if (PROTECTED_TAGS.has(cur.tagName)) return true;
      const flag = cur.getAttribute("data-no-i18n");
      if (flag !== null) {
        return flag !== "false";
      }
      if ((cur as HTMLElement).isContentEditable) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function syncTextSource(node: Text): string {
    const live = node.nodeValue ?? "";
    const rec = textMap.get(node);
    if (!rec) {
      textMap.set(node, { source: live, applied: live });
      return live;
    }
    if (live !== rec.applied) {
      // React or another script updated this node's text!
      rec.source = live;
      rec.applied = live;
      return live;
    }
    return rec.source;
  }

  function syncAttrSource(el: Element, attr: string): string | null {
    const live = el.getAttribute(attr);
    if (live === null) return null;
    let map = attrMap.get(el);
    if (!map) {
      map = new Map();
      attrMap.set(el, map);
    }
    const rec = map.get(attr);
    if (!rec) {
      map.set(attr, { source: live, applied: live });
      return live;
    }
    if (live !== rec.applied) {
      rec.source = live;
      rec.applied = live;
      return live;
    }
    return rec.source;
  }

  function translateAttributes(el: Element, compiled: CompiledLocale): void {
    for (const attr of TRANSLATED_ATTRS) {
      const src = syncAttrSource(el, attr);
      if (!src) continue;
      if (attr === "aria-label" && src.startsWith("关闭")) {
        el.setAttribute("data-i18n-aria", src);
      }
      const next = translateTextWithCompiled(src, compiled);
      const rec = attrMap.get(el)?.get(attr);
      if (rec) rec.applied = next;
      if (el.getAttribute(attr) !== next) {
        el.setAttribute(attr, next);
      }
    }
  }

  function translateTextRun(run: Text[], compiled: CompiledLocale): void {
    if (run.length === 0) return;

    if (run.length === 1) {
      const node = run[0];
      const src = syncTextSource(node);
      if (!src.trim()) return;
      const followedByElement =
        node.nextSibling !== null && node.nextSibling.nodeType === Node.ELEMENT_NODE;
      const next = translateTextWithCompiled(src, compiled, {
        trailingSpaceAfterColon: followedByElement,
      });
      const rec = textMap.get(node);
      if (rec) rec.applied = next;
      if (node.nodeValue !== next) {
        node.nodeValue = next;
      }
      return;
    }

    const sources = run.map(syncTextSource);
    const combined = sources.join("");
    if (!combined.trim()) return;

    const match = matchTextWithCompiled(combined, compiled);
    if (match) {
      const distributed = distributeRunTranslation(sources, match);
      for (let i = 0; i < run.length; i += 1) {
        const node = run[i];
        const next = distributed[i];
        const rec = textMap.get(node);
        if (rec) rec.applied = next;
        if (node.nodeValue !== next) {
          node.nodeValue = next;
        }
      }
      return;
    }

    // Fallback: translate each Text node individually
    for (const node of run) {
      const src = syncTextSource(node);
      if (!src.trim()) continue;
      const followedByElement =
        node.nextSibling !== null && node.nextSibling.nodeType === Node.ELEMENT_NODE;
      const next = translateTextWithCompiled(src, compiled, {
        trailingSpaceAfterColon: followedByElement,
      });
      const rec = textMap.get(node);
      if (rec) rec.applied = next;
      if (node.nodeValue !== next) {
        node.nodeValue = next;
      }
    }
  }

  function translateElement(el: Element, compiled: CompiledLocale): void {
    if (isElementProtected(el)) return;
    translateAttributes(el, compiled);

    let run: Text[] = [];
    const flushRun = () => {
      if (run.length > 0) {
        translateTextRun(run, compiled);
        run = [];
      }
    };

    const children = el.childNodes;
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      if (child.nodeType === Node.TEXT_NODE) {
        run.push(child as Text);
      } else {
        flushRun();
        if (child.nodeType === Node.ELEMENT_NODE) {
          translateElement(child as Element, compiled);
        }
      }
    }
    flushRun();
  }

  function restoreElement(el: Element): void {
    const aMap = attrMap.get(el);
    if (aMap) {
      for (const [attr, rec] of aMap.entries()) {
        if (el.getAttribute(attr) !== rec.source) {
          el.setAttribute(attr, rec.source);
        }
        rec.applied = rec.source;
      }
    }
    if (el.hasAttribute("data-i18n-aria")) {
      el.removeAttribute("data-i18n-aria");
    }

    const children = el.childNodes;
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      if (child.nodeType === Node.TEXT_NODE) {
        const t = child as Text;
        const rec = textMap.get(t);
        if (rec) {
          if (t.nodeValue !== rec.source) {
            t.nodeValue = rec.source;
          }
          rec.applied = rec.source;
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        restoreElement(child as Element);
      }
    }
  }

  function setCompiled(compiled: CompiledLocale | null, root: Element): void {
    currentCompiled = compiled;
    if (!compiled) {
      restoreElement(root);
    } else {
      translateElement(root, compiled);
    }
  }

  function handleMutations(records: MutationRecord[]): void {
    const compiled = currentCompiled;
    if (!compiled) return;

    const dirtyElements = new Set<Element>();
    for (const rec of records) {
      if (rec.type === "characterData") {
        const parent = rec.target.parentElement;
        if (parent) dirtyElements.add(parent);
      } else if (rec.type === "attributes") {
        if (rec.target.nodeType === Node.ELEMENT_NODE) {
          dirtyElements.add(rec.target as Element);
        }
      } else if (rec.type === "childList") {
        if (rec.target.nodeType === Node.ELEMENT_NODE) {
          dirtyElements.add(rec.target as Element);
        }
        for (let i = 0; i < rec.addedNodes.length; i += 1) {
          const added = rec.addedNodes[i];
          if (added.nodeType === Node.ELEMENT_NODE) {
            dirtyElements.add(added as Element);
          } else if (added.parentElement) {
            dirtyElements.add(added.parentElement);
          }
        }
      }
    }

    for (const el of dirtyElements) {
      if (!el.isConnected) continue;
      translateElement(el, compiled);
    }
  }

  return {
    setCompiled,
    handleMutations,
    translateElement: (el: Element) => {
      if (currentCompiled) translateElement(el, currentCompiled);
    },
    restoreElement,
  };
}
