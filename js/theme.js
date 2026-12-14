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
    document.documentElement.style.backgroundColor = bgColor;

    const metaTheme = document.getElementById("meta-theme-color");
    if (metaTheme) {
      metaTheme.content = bgColor;
    }

    if (notify) {
      window.dispatchEvent(
        new CustomEvent("pingmon:themechange", { detail: { theme: normalizedTheme } })
      );
    }
  }

  applyDocumentTheme(resolveTheme(), false);

  colorSchemeQuery?.addEventListener?.("change", () => {
    if (!readSavedTheme()) {
      applyDocumentTheme(resolveTheme(), true);
    }
  });
})();