"use client";

import { useEffect, useState } from "react";
import { BarChart3, Clock, LayoutGrid, MapPin, Menu, MessageSquare, X } from "lucide-react";

/**
 * Adaptive mobile/portrait-tablet navigation chrome for Web & iOS/iPadOS Safari PWA.
 * Hidden completely on desktop / landscape tablets (>= 900px) via CSS.
 */
export function MobileNavOverlay() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hasDashboard, setHasDashboard] = useState(false);
  const [activeNavId, setActiveNavId] = useState("overview");
  const [activeTitle, setActiveTitle] = useState("收益概览");
  const [weatherText, setWeatherText] = useState("");

  useEffect(() => {
    const syncDom = () => {
      const shell = document.querySelector(".app-shell");
      setHasDashboard(Boolean(shell));
      const activeBtn = document.querySelector<HTMLButtonElement>(".sidebar .nav-button.is-active");
      const navId = activeBtn?.getAttribute("data-nav-id") || "";
      if (navId) setActiveNavId(navId);
      const label = activeBtn?.getAttribute("aria-label") || activeBtn?.getAttribute("title") || "";
      if (label) setActiveTitle(label);
      const weatherSpan = document.querySelector<HTMLElement>(".utility-weather span");
      const wText = weatherSpan?.textContent?.trim() || "";
      if (wText) setWeatherText(wText);
    };

    syncDom();
    const mo = new MutationObserver(syncDom);
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "aria-current"],
    });

    const onDocClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest(".sidebar .nav-button, .sidebar .account-card, .sidebar .sidebar-preferences button")) {
        setDrawerOpen(false);
      }
    };
    document.addEventListener("click", onDocClick, true);

    return () => {
      mo.disconnect();
      document.removeEventListener("click", onDocClick, true);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("android-drawer-open", drawerOpen);
    return () => {
      document.documentElement.classList.remove("android-drawer-open");
    };
  }, [drawerOpen]);

  if (!hasDashboard) return null;

  function clickSidebarNav(navKey: string, labels: string[]) {
    const byId = document.querySelector<HTMLButtonElement>(
      `.sidebar .nav-button[data-nav-id="${navKey}"]`,
    );
    if (byId) {
      byId.click();
      setDrawerOpen(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    for (const label of labels) {
      const btn = document.querySelector<HTMLButtonElement>(
        `.sidebar .nav-button[aria-label="${label}"], .sidebar .nav-button[title="${label}"]`,
      );
      if (btn) {
        btn.click();
        setDrawerOpen(false);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
    }
  }

  const tabs = [
    { key: "overview", label: "工作台", match: ["工作台", "收益概览", "周期收益"], icon: LayoutGrid },
    { key: "realtime", label: "实时收益", match: ["实时收益"], icon: Clock },
    { key: "analysis", label: "模组分析", match: ["模组分析"], icon: BarChart3 },
    { key: "community", label: "评论反馈", match: ["评论反馈"], icon: MessageSquare },
  ];

  return (
    <>
      <button
        type="button"
        className="android-drawer-trigger"
        aria-label={drawerOpen ? "关闭导航菜单" : "打开导航菜单"}
        onClick={() => setDrawerOpen((v) => !v)}
      >
        {drawerOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
      </button>

      {drawerOpen && weatherText ? (
        <div className="android-drawer-weather" title={weatherText}>
          <MapPin size={13} aria-hidden="true" />
          <span>{weatherText}</span>
        </div>
      ) : null}

      {drawerOpen ? (
        <div
          className="android-drawer-backdrop"
          aria-hidden="true"
          onClick={() => setDrawerOpen(false)}
        />
      ) : null}

      <nav className="android-mobile-bottom-nav" aria-label="移动端快捷导航">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive =
            !drawerOpen &&
            (activeNavId === tab.key || tab.match.includes(activeTitle));
          return (
            <button
              key={tab.key}
              type="button"
              className={isActive ? "is-active" : ""}
              onClick={() => clickSidebarNav(tab.key, tab.match)}
            >
              <Icon size={19} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          className={drawerOpen ? "is-active" : ""}
          onClick={() => setDrawerOpen((v) => !v)}
        >
          <Menu size={19} aria-hidden="true" />
          <span>全部</span>
        </button>
      </nav>
    </>
  );
}
