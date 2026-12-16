"use strict";

(() => {
  const storageKey = "pingmon-theme";

  function readSavedTheme() {
    try {
      const value = localStorage.getItem(storageKey);
      return value === "light" || value === "dark" ? value : null;
    } catch {
      return null;
    }
  }

  const colorSchemeQuery =
    window.matchMedia?.("(prefers-color-scheme: light)") ?? null;

  function resolveTheme() {
    return readSavedTheme() ?? (colorSchemeQuery?.matches ? "light" : "dark");
  }

  function applyDocumentTheme(theme, notify = false) {
    const normalizedTheme = theme === "light" ? "light" : "dark";
    const bgColor = normalizedTheme === "light" ? "#f7f7f5" : "#0a0a0b";
    document.documentElement.dataset.theme = normalizedTheme;

    const metaTheme = document.getElementById("meta-theme-color");
    if (metaTheme) {
      metaTheme.content = bgColor;
    }

    if (notify) {
      window.dispatchEvent(
        new CustomEvent("pingmon:themechange", { detail: { theme: normalizedTheme } })
      );
    }

    return normalizedTheme;
  }

  function preloadInitialChart(theme) {
    const params = new URLSearchParams(window.location.search);
    if ((params.get("view") || "").toLowerCase() === "networks") {
      return;
    }

    const validProtos = ["ipv4", "ipv6"];
    const reqProto = (params.get("proto") || "").toLowerCase();
    const proto = validProtos.includes(reqProto) ? reqProto : "ipv4";

    const validTargets = {
      ipv4: ["aws", "gc", "azure", "oc", "cdn", "arelion", "cogent", "colt", "he", "ntt", "retn", "tata"],
      ipv6: ["aws", "azure", "oc", "cdn", "arelion", "cogent", "colt", "he", "ntt", "retn", "tata"]
    };
    const reqTarget = params.get("target");
    const target = validTargets[proto].includes(reqTarget) ? reqTarget : "aws";

    const validPeriods = ["1d", "7d", "30d"];
    const reqPeriod = params.get("period");
    const period = validPeriods.includes(reqPeriod) ? reqPeriod : "1d";

    const d = new Date(Date.now() - 3 * 60_000);
    const cacheKey = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}-${d.getHours()}`;

    const link = document.createElement("link");
    link.rel = "preload";
    link.as = "image";
    link.fetchPriority = "high";
    link.href = `https://pingmon.pages.dev/charts/${proto}/${target}_${period}_${theme}.png?t=${cacheKey}`;
    document.head.appendChild(link);
  }

  const initialTheme = applyDocumentTheme(resolveTheme(), false);
  preloadInitialChart(initialTheme);

  colorSchemeQuery?.addEventListener?.("change", () => {
    if (!readSavedTheme()) {
      applyDocumentTheme(resolveTheme(), true);
    }
  });
})();