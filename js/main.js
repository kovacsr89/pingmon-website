"use strict";

const CONFIG = Object.freeze({
  publicUrl: "https://pingmon.pages.dev",
  basePath: "charts",
  networksApiPath: "api/networks.json",
  enabledProtocols: ["ipv4", "ipv6"], // IPv6 aktiválásához: ["ipv4", "ipv6"]
  defaultProtocol: "ipv4",
  refreshMinute: 3,
  staleAfterSeconds: 2 * 3600,
  storageKeyTheme: "pingmon-theme"
});

const PROTOCOLS = Object.freeze({
  ipv4: { id: "ipv4", label: "IPv4" },
  ipv6: { id: "ipv6", label: "IPv6" }
});

const TARGET_GROUPS = Object.freeze([
  {
    containerId: "cloud-targets",
    items: [
      { id: "aws", label: "AWS" },
      { id: "gc", label: "Google Cloud", protocols: ["ipv4"] },
      { id: "azure", label: "Azure" },
      { id: "oc", label: "Oracle Cloud" },
      { id: "cdn", label: "CDN" }
    ]
  },
  {
    containerId: "backbone-targets",
    items: [
      { id: "arelion", label: "Arelion" },
      { id: "cogent", label: "Cogent" },
      { id: "colt", label: "Colt" },
      { id: "he", label: "Hurricane Electric" },
      { id: "ntt", label: "NTT" },
      { id: "retn", label: "RETN" },
      { id: "tata", label: "Tata" }
    ]
  }
]);

const NETWORK_GROUPS = Object.freeze([
  { id: "cloud", label: "Felhőszolgáltatók" },
  { id: "cdn", label: "CDN-szolgáltatók" },
  { id: "backbone", label: "Gerinchálózatok" }
]);

const PERIODS = Object.freeze({
  "1d": "Elmúlt 24 óra",
  "7d": "Elmúlt 7 nap",
  "30d": "Elmúlt 30 nap"
});

const BUDAPEST_TIME_FORMATTER = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Budapest",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false
});

const activeProtocols = CONFIG.enabledProtocols.filter((p) => Object.hasOwn(PROTOCOLS, p));
if (activeProtocols.length === 0) activeProtocols.push(CONFIG.defaultProtocol);

const EMPTY_TARGET_MAP = new Map();
const TARGET_MAPS = Object.freeze(
  Object.fromEntries(
    Object.keys(PROTOCOLS).map((protocol) => [
      protocol,
      new Map(
        TARGET_GROUPS.flatMap((group) =>
          group.items
            .filter((item) => !item.protocols || item.protocols.includes(protocol))
            .map((item) => [item.id, item])
        )
      )
    ])
  )
);

const getTargetMap = (protocol) => TARGET_MAPS[protocol] || EMPTY_TARGET_MAP;

/* ==========================================================================
   DOM és általános segédfüggvények
   ========================================================================== */

function el(tag, props, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, val] of Object.entries(props)) {
      if (val == null || val === false) continue;
      if (key === "className") node.className = val;
      else if (key === "text") node.textContent = val;
      else if (key === "dataset") Object.assign(node.dataset, val);
      else if (key === "style" && typeof val === "object") Object.assign(node.style, val);
      else if (key === "vars") {
        for (const [k, v] of Object.entries(val)) node.style.setProperty(k, String(v));
      } else if (key.startsWith("on") && typeof val === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else {
        node.setAttribute(key, val === true ? "" : String(val));
      }
    }
  }
  for (const child of children.flat()) {
    if (child != null && child !== false) node.append(child);
  }
  return node;
}

function createLineIcon(d, strokeWidth = "1.5") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", strokeWidth);
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

const isPlainLeftClick = (e) =>
  !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

const isFiniteNum = (v) => typeof v === "number" && Number.isFinite(v);
const formatMs = (v) => (isFiniteNum(v) ? `${v.toFixed(2)} ms` : "—");
const formatShortMs = (v) => (isFiniteNum(v) ? v.toFixed(2) : "—");
const formatPct = (v) => (isFiniteNum(v) ? `${v.toFixed(2)}%` : "—");
const formatTimestampBudapest = (sec) =>
  isFiniteNum(sec) ? BUDAPEST_TIME_FORMATTER.format(new Date(sec * 1000)) : "";

function getLossSeverity(lossPct) {
  if (!isFiniteNum(lossPct)) return "normal";
  if (lossPct === 0) return "ok";
  if (lossPct > 3) return "danger";
  return lossPct >= 1 ? "warn" : "normal";
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = el("textarea", {
    value: text,
    readonly: true,
    style: { position: "fixed", top: "-9999px", opacity: "0" }
  });
  document.body.append(textarea);
  textarea.select();
  try {
    if (!document.execCommand("copy")) throw new Error("A másolás nem sikerült");
  } finally {
    textarea.remove();
  }
}

/* ==========================================================================
   Állapotkezelés és útválasztás
   ========================================================================== */

function resolveTarget(proto, targetId) {
  const map = getTargetMap(proto);
  if (targetId && map.has(targetId)) return map.get(targetId);
  return map.values().next().value || { id: targetId || "aws", label: (targetId || "aws").toUpperCase() };
}

function readRouteState(search = window.location.search) {
  const params = new URLSearchParams(search);
  const reqProto = (params.get("proto") || "").toLowerCase();
  const reqPeriod = params.get("period");
  const view = (params.get("view") || "").toLowerCase() === "networks" ? "networks" : "measurements";
  const proto = activeProtocols.includes(reqProto) ? reqProto : activeProtocols[0];
  const period = Object.hasOwn(PERIODS, reqPeriod) ? reqPeriod : "1d";
  return { view, proto, target: resolveTarget(proto, params.get("target")).id, period };
}

const initialRoute = readRouteState();
let currentView = initialRoute.view;
let currentProto = initialRoute.proto;
let currentTarget = initialRoute.target;
let currentPeriod = initialRoute.period;
let currentTheme = document.documentElement.dataset.theme === "light" ? "light" : "dark";

let sortKey = "current_ms";
let sortDir = "asc";
let lastStatsData = null;
let lastStatsUrl = null;
let pendingStatsUrl = null;

let refreshTimerId = null;
let statsAbortController = null;
let chartRequestId = 0;

let directoryData = null;
let directoryCacheKey = null;
let directoryPromise = null;
let directoryRefreshPending = false;
let protocolToggleButton = null;

const scrollHintFrames = new WeakMap();

const $ = (id) => document.getElementById(id);
const themeToggleButton = $("theme-toggle");
const protocolSwitcher = $("protocol-switcher");
const metaThemeColor = $("meta-theme-color");
const viewPanels = { measurements: $("view-measurements"), networks: $("view-networks") };
const siteNavLinks = [...document.querySelectorAll(".site-nav-link[data-view-link]")];
const periodButtons = [...document.querySelectorAll(".period-button")];
const viewTriggerLinks = [...document.querySelectorAll("[data-view-link]")];
const targetListContainers = [...document.querySelectorAll(".target-list")];

const chartContainer = $("chart-container");
const chartStage = $("chart-stage");
const chartTargetTitle = $("chart-target-title");
const chartPeriodLabel = $("chart-period-label");
const retryButton = $("retry-button");

const summaryFastest = $("summary-fastest");
const summaryAvg = $("summary-avg");
const summaryLoss = $("summary-loss");
const regionsHeading = $("regions-heading");
const sortColNameLabel = document.querySelector("#sort-col-name .sort-label");
const sortButtons = [...document.querySelectorAll(".sort-button[data-sort-key]")];
const regionsCount = $("regions-count");
const updatedAtEl = $("updated-at");
const regionsList = $("regions-list");

const networkSections = $("network-sections");
const networksState = $("networks-state");
const summaryNetworkCount = $("summary-network-count");
const summaryTargetCount = $("summary-target-count");
const networksUpdatedAtEl = $("networks-updated-at");

const chartImage = $("chart-image");
chartContainer.append(chartImage);

function applyTheme(nextTheme, persist = true) {
  currentTheme = nextTheme === "light" ? "light" : "dark";
  const bgColor = currentTheme === "light" ? "#f7f7f5" : "#0a0a0b";

  document.documentElement.dataset.theme = currentTheme;
  if (metaThemeColor) metaThemeColor.content = bgColor;

  if (themeToggleButton) {
    const label = currentTheme === "dark" ? "Váltás világos témára" : "Váltás sötét témára";
    themeToggleButton.setAttribute("aria-label", label);
    themeToggleButton.title = label;
  }

  if (persist) {
    try {
      localStorage.setItem(CONFIG.storageKeyTheme, currentTheme);
    } catch {
      // Privát böngészésnél a tárolás tiltott lehet
    }
  }
}

function synchronizeUrl(pushHistory = false) {
  try {
    const url = new URL(window.location.href);
    url.search = "";
    if (activeProtocols.length > 1 || currentProto !== CONFIG.defaultProtocol) {
      url.searchParams.set("proto", currentProto);
    }
    if (currentView === "networks") {
      url.searchParams.set("view", "networks");
    } else {
      url.searchParams.set("target", currentTarget);
      url.searchParams.set("period", currentPeriod);
    }
    window.history[pushHistory ? "pushState" : "replaceState"](null, "", url);
  } catch {
    // Helyi file:// megnyitásnál egyes böngészők tilthatják a history módosítását
  }
}

function getCacheKey(forceRefresh = false) {
  if (forceRefresh) return String(Date.now());
  const d = new Date(Date.now() - CONFIG.refreshMinute * 60_000);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}-${d.getHours()}`;
}

function updateNavigationStates() {
  siteNavLinks.forEach((link) => {
    if (link.dataset.viewLink === currentView) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  Object.entries(viewPanels).forEach(([name, panel]) => {
    if (panel) panel.hidden = name !== currentView;
  });
}

function switchView(nextView, { pushHistory = true, forceRefresh = false } = {}) {
  const targetView = nextView === "networks" ? "networks" : "measurements";
  const viewChanged = currentView !== targetView;
  currentView = targetView;

  updateNavigationStates();
  synchronizeUrl(pushHistory && viewChanged);

  if (currentView === "networks") loadDirectory(forceRefresh);
  else updateView(forceRefresh);
}

function getNextProtocol() {
  const idx = activeProtocols.indexOf(currentProto);
  return activeProtocols[idx === -1 ? 0 : (idx + 1) % activeProtocols.length];
}

function updateProtocolToggleState() {
  if (!protocolToggleButton) return;
  const currentLabel = PROTOCOLS[currentProto]?.label || currentProto.toUpperCase();
  const nextLabel = PROTOCOLS[getNextProtocol()]?.label || "";
  const actionLabel = `Váltás ${nextLabel} protokollra`;

  protocolToggleButton.firstElementChild.textContent = currentLabel;
  protocolToggleButton.setAttribute("aria-label", actionLabel);
  protocolToggleButton.title = actionLabel;
}

function buildProtocolSwitcher() {
  protocolSwitcher.replaceChildren();
  protocolToggleButton = null;

  if (activeProtocols.length === 1) {
    protocolSwitcher.append(el("span", { className: "protocol-badge", text: PROTOCOLS[activeProtocols[0]].label }));
    return;
  }

  protocolToggleButton = el(
    "button",
    {
      type: "button",
      className: "protocol-toggle",
      onClick: () => {
        const nextProto = getNextProtocol();
        if (nextProto === currentProto) return;
        currentProto = nextProto;
        currentTarget = resolveTarget(currentProto, currentTarget).id;
        buildTargetButtons();
        updateControlStates();

        if (currentView === "networks") {
          renderDirectory();
          synchronizeUrl(false);
        } else {
          updateView(false);
        }
      }
    },
    el("span", { className: "protocol-toggle-label" }),
    createLineIcon("M2.5 5.5h11m0 0L10.5 2.5m3 3-3 3M13.5 10.5h-11m0 0 3-3m-3 3 3 3", "1.5")
  );

  updateProtocolToggleState();
  protocolSwitcher.append(protocolToggleButton);
}

/* ==========================================================================
   Válaszidők (Mérések) nézet
   ========================================================================== */

function updateTargetListScrollHints(container) {
  if (!container) return;
  const maxScroll = container.scrollWidth - container.clientWidth;
  if (maxScroll <= 2) {
    container.classList.remove("can-scroll-left", "can-scroll-right");
    return;
  }
  container.classList.toggle("can-scroll-left", container.scrollLeft > 4);
  container.classList.toggle("can-scroll-right", container.scrollLeft < maxScroll - 4);
}

function scheduleScrollHintUpdate(container) {
  if (!container || scrollHintFrames.has(container)) return;
  const frameId = window.requestAnimationFrame(() => {
    scrollHintFrames.delete(container);
    updateTargetListScrollHints(container);
  });
  scrollHintFrames.set(container, frameId);
}

const refreshAllScrollHints = () => targetListContainers.forEach(scheduleScrollHintUpdate);

function scrollActiveTargetIntoView(button) {
  const container = button.closest(".target-list");
  if (!container) return;
  window.requestAnimationFrame(() => {
    if (container.scrollWidth <= container.clientWidth) return;
    const buttonRect = button.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    if (buttonRect.left < containerRect.left || buttonRect.right > containerRect.right) {
      button.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    }
  });
}

function updateTableEntityLabels() {
  const isCdn = currentTarget === "cdn";
  if (regionsHeading?.firstChild?.nodeType === Node.TEXT_NODE) {
    regionsHeading.firstChild.nodeValue = isCdn ? "Szolgáltatók " : "Régiók ";
  }
  if (sortColNameLabel) sortColNameLabel.textContent = isCdn ? "Szolgáltató" : "Régió";
}

function updateSortButtonStates() {
  sortButtons.forEach((btn) => {
    const isActive = btn.dataset.sortKey === sortKey;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
    const indicator = btn.querySelector(".sort-indicator");
    if (indicator) indicator.textContent = isActive ? (sortDir === "asc" ? "↑" : "↓") : "";
  });
}

function sortTargets(targets) {
  const dir = sortDir === "asc" ? 1 : -1;
  return [...targets].sort((a, b) => {
    if (sortKey === "label") {
      return String(a.label || a.id || "").localeCompare(String(b.label || b.id || ""), "hu") * dir;
    }
    const aRaw = a[sortKey];
    const bRaw = b[sortKey];
    const aValid = isFiniteNum(aRaw);
    const bValid = isFiniteNum(bRaw);
    if (!aValid && !bValid) return 0;
    if (!aValid) return 1;
    if (!bValid) return -1;
    if (aRaw === bRaw) {
      const aCur = isFiniteNum(a.current_ms) ? a.current_ms : Number.POSITIVE_INFINITY;
      const bCur = isFiniteNum(b.current_ms) ? b.current_ms : Number.POSITIVE_INFINITY;
      return aCur - bCur;
    }
    return (aRaw - bRaw) * dir;
  });
}

function buildTargetButtons() {
  TARGET_GROUPS.forEach((group) => {
    const container = $(group.containerId);
    const buttons = group.items
      .filter((item) => !item.protocols || item.protocols.includes(currentProto))
      .map((item) =>
        el("button", {
          type: "button",
          className: "target-button",
          dataset: { target: item.id },
          text: item.label,
          "aria-pressed": "false",
          onClick: () => {
            if (currentTarget !== item.id) {
              currentTarget = item.id;
              updateView();
            }
          }
        })
      );
    container.replaceChildren(...buttons);
    scheduleScrollHintUpdate(container);
  });
}

function updateControlStates() {
  updateProtocolToggleState();

  document.querySelectorAll(".target-button").forEach((btn) => {
    const isActive = btn.dataset.target === currentTarget;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
    if (isActive && currentView === "measurements") scrollActiveTargetIntoView(btn);
  });

  periodButtons.forEach((btn) => {
    const isActive = btn.dataset.period === currentPeriod;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });

  refreshAllScrollHints();
}

function resetSummaryAndTable(message = "Adatok betöltése…") {
  summaryFastest.textContent = "—";
  summaryAvg.textContent = "—";
  summaryLoss.textContent = "—";
  regionsCount.textContent = "";
  updatedAtEl.textContent = "";
  updatedAtEl.classList.remove("is-stale");
  updatedAtEl.removeAttribute("title");
  regionsList.replaceChildren(el("div", { className: "regions-empty", text: message }));
}

function renderSummary(summary) {
  if (!summary) {
    summaryFastest.textContent = "—";
    summaryAvg.textContent = "—";
    summaryLoss.textContent = "—";
    return;
  }

  summaryFastest.textContent = summary.fastest?.label
    ? `${summary.fastest.label.split("(")[0].trim()} ${formatMs(summary.fastest.current_ms)}`
    : "—";
  summaryAvg.textContent = formatMs(summary.avg_ms);

  if (isFiniteNum(summary.min_loss_pct) && isFiniteNum(summary.max_loss_pct)) {
    summaryLoss.textContent =
      summary.min_loss_pct === summary.max_loss_pct
        ? formatPct(summary.min_loss_pct)
        : `${summary.min_loss_pct.toFixed(2)}–${summary.max_loss_pct.toFixed(2)}%`;
  } else {
    summaryLoss.textContent = "—";
  }
}

function renderRegions(data) {
  const rawTargets = Array.isArray(data?.targets) ? data.targets : [];
  regionsCount.textContent = rawTargets.length > 0 ? `(${rawTargets.length})` : "";
  const formattedTime = formatTimestampBudapest(data?.updated_at);
  const isStale =
    isFiniteNum(data?.updated_at) &&
    Date.now() / 1000 - data.updated_at > CONFIG.staleAfterSeconds;

  updatedAtEl.textContent = formattedTime
    ? `FRISSÍTVE: ${formattedTime}${isStale ? " · elavult" : ""}`
    : "";
  updatedAtEl.classList.toggle("is-stale", isStale);
  if (isStale) {
    updatedAtEl.title = "Az adatok több mint 2 órája frissültek utoljára.";
  } else {
    updatedAtEl.removeAttribute("title");
  }

  if (rawTargets.length === 0) {
    regionsList.replaceChildren(
      el("div", {
        className: "regions-empty",
        text: currentTarget === "cdn" ? "Nincs megjeleníthető szolgáltatóadat." : "Nincs megjeleníthető régióadat."
      })
    );
    return;
  }

  const targets = sortTargets(rawTargets);
  const maxRefMs = Math.max(1, ...targets.map((item) => (isFiniteNum(item.current_ms) ? item.current_ms : 0)));

  const rows = targets.map((item) => {
    const severity = getLossSeverity(item.loss_pct);
    const lossClass = severity !== "normal" ? `is-${severity}` : "";
    const ratio = isFiniteNum(item.current_ms) && item.current_ms > 0 ? Math.min(1, item.current_ms / maxRefMs) : 0;
    const hasMinMax = isFiniteNum(item.min_ms) && isFiniteNum(item.max_ms);

    return el(
      "div",
      {
        className: ["region-row", severity === "warn" || severity === "danger" ? lossClass : ""].filter(Boolean).join(" "),
        vars: { "--region-color": item.color || "#8a8a94" }
      },
      el(
        "div",
        { className: "region-name-cell" },
        el("span", { className: "region-swatch", "aria-hidden": "true" }),
        el("span", { className: "region-label", text: item.label || item.id, title: item.label || item.id })
      ),
      el("div", { className: "region-bar-track", "aria-hidden": "true", vars: { "--ratio": ratio.toFixed(4) } }, el("div", { className: "region-bar-fill" })),
      el("div", { className: "region-metric region-current", text: formatMs(item.current_ms) }),
      el("div", { className: "region-metric region-muted region-avg", text: formatMs(item.avg_ms) }),
      el("div", { className: "region-metric region-muted region-minmax", text: hasMinMax ? `${formatShortMs(item.min_ms)} / ${formatShortMs(item.max_ms)} ms` : "—" }),
      el("div", { className: "region-metric region-muted region-txrx", text: isFiniteNum(item.tx) && isFiniteNum(item.rx) ? `${item.tx}/${item.rx}` : "—" }),
      el("div", { className: ["region-metric region-loss region-loss-col", lossClass].filter(Boolean).join(" "), text: formatPct(item.loss_pct) }),
      el(
        "div",
        { className: "region-mobile-sub" },
        hasMinMax ? `${formatShortMs(item.min_ms)}/${formatShortMs(item.max_ms)} ms · ` : "",
        el("span", { className: lossClass || null, text: formatPct(item.loss_pct) })
      )
    );
  });

  regionsList.replaceChildren(...rows);
}

function loadChart(chartUrl, altText) {
  const requestId = ++chartRequestId;

  chartStage.classList.remove("error");
  chartStage.classList.add("loading");
  chartStage.setAttribute("aria-busy", "true");

  const loader = new Image();
  loader.decoding = "async";
  loader.onload = () => {
    if (requestId !== chartRequestId) return;
    chartImage.alt = altText;
    chartImage.src = chartUrl;
    chartStage.classList.remove("loading", "error");
    chartStage.setAttribute("aria-busy", "false");
  };
  loader.onerror = () => {
    if (requestId !== chartRequestId) return;
    chartImage.removeAttribute("src");
    chartImage.alt = "";
    chartStage.classList.remove("loading");
    chartStage.classList.add("error");
    chartStage.setAttribute("aria-busy", "false");
  };
  loader.src = chartUrl;
}

async function loadStats(statsUrl) {
  if (pendingStatsUrl === statsUrl && statsAbortController) {
    return;
  }

  const controller = new AbortController();
  statsAbortController?.abort();
  statsAbortController = controller;
  pendingStatsUrl = statsUrl;

  try {
    const response = await fetch(statsUrl, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (statsAbortController !== controller) return;

    lastStatsData = data;
    lastStatsUrl = statsUrl;
    renderSummary(data.summary);
    renderRegions(data);
  } catch (error) {
    if (error.name === "AbortError" || statsAbortController !== controller) return;
    lastStatsData = null;
    lastStatsUrl = null;
    resetSummaryAndTable(
      currentTarget === "cdn"
        ? "A részletes szolgáltatói statisztika jelenleg nem érhető el."
        : "A részletes régióstatisztika jelenleg nem érhető el."
    );
  } finally {
    if (statsAbortController === controller) {
      statsAbortController = null;
      pendingStatsUrl = null;
      if (currentView === "measurements") {
        document.querySelector(".page-footer")?.classList.add("is-ready");
      }
    }
  }
}

function loadDashboardData(forceRefresh = false) {
  const selectedTarget = resolveTarget(currentProto, currentTarget);
  const protoLabel = PROTOCOLS[currentProto]?.label || currentProto.toUpperCase();
  const cacheKey = getCacheKey(forceRefresh);
  const base = `${CONFIG.publicUrl}/${CONFIG.basePath}/${currentProto}/${currentTarget}_${currentPeriod}`;
  const chartUrl = `${base}_${currentTheme}.png?t=${cacheKey}`;
  const statsUrl = `${base}.json?t=${cacheKey}`;
  const chartAlreadyLoaded = !forceRefresh && chartImage.getAttribute("src") === chartUrl && !chartStage.classList.contains("error");

  if (!chartAlreadyLoaded) {
    loadChart(chartUrl, `${selectedTarget.label} ${protoLabel} pingstatisztika, ${PERIODS[currentPeriod]}`);
  }

  if (forceRefresh || lastStatsUrl !== statsUrl || !lastStatsData) {
    if (
      !forceRefresh &&
      (pendingStatsUrl || lastStatsUrl) !== statsUrl
    ) {
      lastStatsData = null;
      lastStatsUrl = null;
      resetSummaryAndTable();
    }
    loadStats(statsUrl);
  }
}

function updateView(forceRefresh = false) {
  const selected = resolveTarget(currentProto, currentTarget);
  currentTarget = selected.id;
  updateControlStates();
  updateTableEntityLabels();
  chartTargetTitle.textContent = selected.label;
  chartPeriodLabel.textContent = PERIODS[currentPeriod];
  if (currentView === "measurements") synchronizeUrl(false);
  loadDashboardData(forceRefresh);
}

/* ==========================================================================
   Végpontok (Hálózatok) nézet
   ========================================================================== */

const getNetworkProtocolTargets = (network, protocol) =>
  Array.isArray(network?.targets?.[protocol]) ? network.targets[protocol] : [];

function getNetworkProtocolTargetCount(network, protocol) {
  const count = network?.target_count?.[protocol];
  return isFiniteNum(count) ? count : getNetworkProtocolTargets(network, protocol).length;
}

function getChartHref(targetId) {
  const params = new URLSearchParams();
  if (activeProtocols.length > 1 || currentProto !== CONFIG.defaultProtocol) params.set("proto", currentProto);
  params.set("target", targetId);
  return `./?${params.toString()}`;
}

const createExternalLink = (label, url) =>
  el("a", { className: "network-link", href: url, target: "_blank", rel: "noopener noreferrer", text: `${label} ↗` });

function createChartActionLink(network, targetId) {
  return el(
    "a",
    {
      className: "network-link",
      href: getChartHref(targetId),
      title: `${network.name} ping grafikon megnyitása`,
      onClick: (event) => {
        if (isPlainLeftClick(event)) {
          event.preventDefault();
          currentTarget = targetId;
          switchView("measurements", { pushHistory: true });
        }
      }
    },
    createLineIcon("M1.5 9h2.6l1.7-4.5 2.4 7 1.8-4.5 1.3 2h3.2", "1.6"),
    el("span", { text: "Grafikon" })
  );
}

function createTargetRow(target, protocol) {
  const protoUpper = protocol.toUpperCase();
  let resetTimerId = null;
  const copyBtn = el("button", {
    className: "copy-host-button",
    type: "button",
    text: "Másolás",
    "aria-label": `${target.host} másolása`,
    onClick: async () => {
      if (resetTimerId !== null) {
        window.clearTimeout(resetTimerId);
      }
      try {
        await copyTextToClipboard(target.host);
        copyBtn.textContent = "Másolva";
        copyBtn.classList.add("is-copied");
      } catch {
        copyBtn.textContent = "Sikertelen";
      }
      resetTimerId = window.setTimeout(() => {
        copyBtn.textContent = "Másolás";
        copyBtn.classList.remove("is-copied");
        resetTimerId = null;
      }, 1400);
    }
  });

  return el(
    "li",
    { className: "network-target-row" },
    el("span", { className: "network-target-proto", text: protoUpper }),
    el("span", { className: "network-target-label", text: target.label }),
    el("code", { className: "network-target-host", text: target.host, title: `${target.host} (${protoUpper})` }),
    copyBtn
  );
}

function createNetworkCard(networkId, network, protocol, orderIndex) {
  const count = getNetworkProtocolTargetCount(network, protocol);
  const targets = getNetworkProtocolTargets(network, protocol);
  const candidateId = network.group === "cdn" ? "cdn" : networkId;
  const chartTargetId = getTargetMap(protocol).has(candidateId) ? candidateId : null;

  return el(
    "article",
    { className: "network-card", dataset: { networkId }, style: { order: String(orderIndex) } },
    el(
      "div",
      { className: "network-card-header" },
      el(
        "div",
        { className: "network-card-heading" },
        el("h4", { className: "network-card-title", text: network.name }),
        el(
          "div",
          { className: "network-card-meta" },
          el("span", { className: "network-card-asn", text: network.asn }),
          el("span", { className: `network-proto-pill${count === 0 ? " is-empty" : ""}`, text: `${protocol.toUpperCase()} · ${count}` })
        )
      ),
      el(
        "div",
        { className: "network-card-links" },
        chartTargetId && createChartActionLink(network, chartTargetId),
        createExternalLink("Weboldal", network.website),
        createExternalLink("PeeringDB", network.peeringdb),
        network.looking_glass && createExternalLink("Looking Glass", network.looking_glass)
      )
    ),
    targets.length > 0 &&
      el(
        "details",
        { className: "network-targets" },
        el(
          "summary",
          null,
          el(
            "span",
            { className: "network-target-summary" },
            el("strong", { text: "Mért végpontok" }),
            el("span", { className: "protocol-count", text: `${targets.length} célpont` })
          )
        ),
        el("ul", { className: "network-target-list" }, targets.map((t) => createTargetRow(t, protocol)))
      )
  );
}

function renderDirectory() {
  if (!directoryData) return;

  const entries = Object.entries(directoryData.networks || {});
  let totalNetworks = 0;
  let totalTargets = 0;

  const sections = NETWORK_GROUPS.map((group) => {
    const networks = entries
      .filter(([, net]) => net.group === group.id)
      .sort(([, a], [, b]) => a.name.localeCompare(b.name, "hu"));

    if (networks.length === 0) return null;

    totalNetworks += networks.length;
    const columns = [el("div", { className: "network-column" }), el("div", { className: "network-column" })];

    networks.forEach(([id, net], idx) => {
      totalTargets += getNetworkProtocolTargetCount(net, currentProto);
      columns[idx % 2].append(createNetworkCard(id, net, currentProto, idx));
    });

    return el(
      "section",
      { className: "regions-panel network-section", dataset: { group: group.id } },
      el("div", { className: "regions-header" }, el("h3", null, `${group.label} `, el("span", { text: `(${networks.length})` }))),
      el("div", { className: "network-grid" }, ...columns)
    );
  });

  networkSections.replaceChildren(...sections.filter(Boolean));
  summaryNetworkCount.textContent = String(totalNetworks);
  summaryTargetCount.textContent = String(totalTargets);
}

async function loadDirectory(forceRefresh = false) {
  const nextCacheKey = getCacheKey(forceRefresh);
  if (!forceRefresh && directoryData && directoryCacheKey === nextCacheKey) {
    networksState.setAttribute("aria-busy", "false");
    networksState.hidden = true;
    networkSections.hidden = false;
    return;
  }

  if (directoryPromise) {
    if (forceRefresh) {
      directoryRefreshPending = true;
    }
    return directoryPromise;
  }

  if (!directoryData) {
    networksState.hidden = false;
    networksState.classList.remove("error");
    networksState.setAttribute("aria-busy", "true");
    networkSections.hidden = true;
  }


  directoryPromise = (async () => {
    try {
      const response = await fetch(
        `${CONFIG.publicUrl}/${CONFIG.networksApiPath}?t=${nextCacheKey}`
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!data || typeof data.networks !== "object") throw new Error("Érvénytelen API-válasz");

      directoryData = data;
      directoryCacheKey = nextCacheKey;
      networksUpdatedAtEl.textContent = formatTimestampBudapest(data.generated_at) || "—";
      networksUpdatedAtEl.classList.remove("is-stale");
      networksUpdatedAtEl.removeAttribute("title");
      renderDirectory();
      networksState.setAttribute("aria-busy", "false");
      networksState.hidden = true;
      networkSections.hidden = false;
    } catch (error) {
      console.error("Network Directory betöltési hiba:", error);

      if (!directoryData) {
        summaryNetworkCount.textContent = "—";
        summaryTargetCount.textContent = "—";
        networksUpdatedAtEl.textContent = "—";
        networksState.hidden = false;
        networksState.classList.add("error");
        networksState.setAttribute("aria-busy", "false");
        networksState.replaceChildren(
          el("span", { text: "A hálózati jegyzék jelenleg nem tölthető be." }),
          el("button", { className: "retry-button", type: "button", text: "Újrapróbálás", onClick: () => loadDirectory(true) })
        );
      } else {
        const generatedAt = formatTimestampBudapest(directoryData.generated_at) || "—";
        networksUpdatedAtEl.textContent = `${generatedAt} · korábbi adat`;
        networksUpdatedAtEl.classList.add("is-stale");
        networksUpdatedAtEl.title =
          "Az új adatok betöltése nem sikerült; a korábbi lista látható.";
      }
    } finally {
      directoryPromise = null;
      if (currentView === "networks") {
        document.querySelector(".page-footer")?.classList.add("is-ready");
      }
      if (directoryRefreshPending) {
        directoryRefreshPending = false;
        loadDirectory(true);
      }
    }
  })();

  return directoryPromise;
}

/* ==========================================================================
   Időzítés és eseménykezelők
   ========================================================================== */

function scheduleHourlyRefresh() {
  if (refreshTimerId !== null) window.clearTimeout(refreshTimerId);
  const now = new Date();
  const next = new Date(now);
  next.setMinutes(CONFIG.refreshMinute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setHours(next.getHours() + 1);

  refreshTimerId = window.setTimeout(() => {
    if (currentView === "networks") loadDirectory(true);
    else loadDashboardData(true);
    scheduleHourlyRefresh();
  }, next.getTime() - now.getTime());
}

sortButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.sortKey;
    if (!key) return;
    if (sortKey === key) sortDir = sortDir === "asc" ? "desc" : "asc";
    else {
      sortKey = key;
      sortDir = key === "loss_pct" ? "desc" : "asc";
    }
    updateSortButtonStates();
    if (lastStatsData) renderRegions(lastStatsData);
  });
});

targetListContainers.forEach((c) =>
  c.addEventListener("scroll", () => scheduleScrollHintUpdate(c), { passive: true })
);

if (typeof ResizeObserver === "function") {
  const ro = new ResizeObserver((entries) => entries.forEach((e) => scheduleScrollHintUpdate(e.target)));
  targetListContainers.forEach((c) => ro.observe(c));
} else {
  window.addEventListener("resize", refreshAllScrollHints, { passive: true });
}

viewTriggerLinks.forEach((link) => {
  if (link.dataset.viewLink === "networks") {
    const prefetch = () => !directoryData && loadDirectory(false);
    link.addEventListener("pointerenter", prefetch, { once: true });
    link.addEventListener("focus", prefetch, { once: true });
  }
  link.addEventListener("click", (e) => {
    if (isPlainLeftClick(e)) {
      e.preventDefault();
      switchView(link.dataset.viewLink, { pushHistory: true });
    }
  });
});

window.addEventListener("popstate", () => {
  const route = readRouteState();
  const protoChanged = route.proto !== currentProto;
  currentProto = route.proto;
  currentTarget = route.target;
  currentPeriod = route.period;

  if (protoChanged) {
    buildTargetButtons();
    if (directoryData) renderDirectory();
  }
  switchView(route.view, { pushHistory: false });
});

periodButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    if (currentPeriod !== btn.dataset.period) {
      currentPeriod = btn.dataset.period;
      updateView();
    }
  });
});

themeToggleButton.addEventListener("click", () => {
  applyTheme(currentTheme === "dark" ? "light" : "dark", true);
  if (currentView === "measurements") loadDashboardData(false);
});

window.addEventListener("pingmon:themechange", (e) => {
  const nextTheme = e.detail?.theme;
  if (nextTheme && nextTheme !== currentTheme) {
    applyTheme(nextTheme, false);
    if (currentView === "measurements") loadDashboardData(false);
  }
});

retryButton.addEventListener("click", () => loadDashboardData(true));

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (currentView === "networks") loadDirectory(false);
  else loadDashboardData(false);
  scheduleHourlyRefresh();
});

applyTheme(currentTheme, false);
buildProtocolSwitcher();
buildTargetButtons();
updateNavigationStates();
updateTableEntityLabels();
updateSortButtonStates();
resetSummaryAndTable();

if (currentView === "networks") {
  updateControlStates();
  loadDirectory(false);
} else {
  updateView();
}

scheduleHourlyRefresh();