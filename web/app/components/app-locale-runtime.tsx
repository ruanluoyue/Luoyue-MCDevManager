"use client";

import { useEffect } from "react";
import {
  APP_LOCALE_CHANGE_EVENT,
  APP_LOCALE_KEY,
  readAppLocale,
  resolveAppLocale,
  type AppLocaleId,
} from "../../lib/i18n/types";
import {
  applyDocumentLocale,
  createDomTranslator,
  loadCompiledLocale,
  setActiveCompiledLocale,
} from "../../lib/i18n/runtime";

/**
 * Mounts the React-19-safe live localization bridge once at the application root.
 * Zero-cost when locale is the default Simplified Chinese (`zh-CN`).
 */
export function AppLocaleRuntime() {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const root = document.body;
    if (!root) return;

    const translator = createDomTranslator();
    let disposed = false;
    let loadSeq = 0;
    let observer: MutationObserver | null = null;

    const ensureObserver = () => {
      if (observer) return;
      observer = new MutationObserver((records) => {
        if (disposed || records.length === 0) return;
        translator.handleMutations(records);
        // Discard mutations caused by our own synchronous DOM updates.
        observer?.takeRecords();
      });
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["placeholder", "title", "aria-label", "data-label", "data-placeholder"],
      });
    };

    const stopObserver = () => {
      if (!observer) return;
      observer.disconnect();
      observer = null;
    };

    const applyLocale = async (locale: AppLocaleId) => {
      const seq = ++loadSeq;
      applyDocumentLocale(locale);
      if (locale === "zh-CN") {
        stopObserver();
        setActiveCompiledLocale(null);
        translator.setCompiled(null, root);
        return;
      }

      try {
        const compiled = await loadCompiledLocale(locale);
        if (disposed || seq !== loadSeq) return;
        setActiveCompiledLocale(compiled);
        ensureObserver();
        translator.setCompiled(compiled, root);
        observer?.takeRecords();
      } catch (err) {
        console.error("[i18n] Failed to load locale:", locale, err);
      }
    };

    void applyLocale(readAppLocale(window.localStorage));

    const onCustomChange = (event: Event) => {
      const detail = (event as CustomEvent<{ locale?: AppLocaleId }>).detail;
      const next = detail?.locale
        ? resolveAppLocale(detail.locale)
        : readAppLocale(window.localStorage);
      void applyLocale(next);
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === APP_LOCALE_KEY || event.key === null) {
        void applyLocale(readAppLocale(window.localStorage));
      }
    };

    window.addEventListener(APP_LOCALE_CHANGE_EVENT, onCustomChange);
    window.addEventListener("storage", onStorage);

    return () => {
      disposed = true;
      stopObserver();
      window.removeEventListener(APP_LOCALE_CHANGE_EVENT, onCustomChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
