/* ================================================================
   M APP BUILDER STORE — Frontend Logic
   Zero-cost static store powered by GitHub Pages & GitHub Releases
   ================================================================ */

(function () {
  "use strict";

  const REPO = "mustfaarish39-creator/mbuilderappstore";
  const RELEASES_CACHE_KEY = "m_store_releases_cache_v1";
  const RELEASES_TTL_MS = 5 * 60 * 1000;
  const THEME_KEY = "m_store_theme";
  const MISSION_SUPPORT_KEY = "m_store_mission_vr_supported";

  const state = {
    store: null,
    categories: ["All"],
    apps: [],
    activeTab: "all",
    activeCategory: "All",
    search: "",
    sort: "featured",
    selectedAppId: null,
    selectedPlatformIdx: 0,
    deferredInstallPrompt: null,
    toastTimer: null,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const el = {
    categoryChips: $("category-chips"),
    featuredSection: $("featured-section"),
    featuredGrid: $("featured-grid"),
    missionSection: $("mission-vr"),
    topSection: $("top-apps-section"),
    topList: $("top-apps-list"),
    catalogHeading: $("catalog-heading"),
    catalogCount: $("catalog-count"),
    appsGrid: $("apps-grid"),
    emptyState: $("empty-state"),
    readyShelf: $("ready-shelf"),
    statApps: $("stat-apps"),
    statDownloads: $("stat-downloads"),
    heroSection: $("hero-section"),
    searchInput: $("search-input"),
    searchClear: $("search-clear"),
    searchWrap: document.querySelector(".search-wrap"),
    sortSelect: $("sort-select"),
    themeToggle: $("theme-toggle"),
    appModal: $("app-modal"),
    appModalBody: $("app-modal-body"),
    appModalClose: $("app-modal-close"),
    infoModal: $("info-modal"),
    infoModalClose: $("info-modal-close"),
    lightbox: $("lightbox"),
    lightboxImg: $("lightbox-img"),
    lightboxClose: $("lightbox-close"),
    toast: $("toast"),
  };

  /* -------------------- Utilities -------------------- */
  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    if (!url) return "#";
    const s = String(url).trim();
    if (/^(https?:\/\/|assets\/|\.\/)/i.test(s)) return s;
    return "#";
  }

  function formatNumber(n) {
    const num = Number(n) || 0;
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
    return num.toLocaleString();
  }

  function formatBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b <= 0) return "";
    if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
    if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
  }

  function formatDate(dateStr) {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 3000);
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        showToast(successMsg);
      } catch {
        showToast("Could not copy link");
      }
      ta.remove();
    }
  }

  function primaryPlatform(app) {
    return (app.platforms && app.platforms[0]) || { type: "web", label: "Open", url: "#" };
  }

  function platformShortLabel(type) {
    const map = {
      android: "Android",
      windows: "Windows",
      macos: "macOS",
      linux: "Linux",
      ios: "iOS",
      web: "Web App",
      project: "Project",
      upcoming: "Upcoming",
      zip: "Archive",
    };
    return map[String(type || "").toLowerCase()] || "App";
  }

  function isLaunchedFromUpcoming(app) {
    if (!app) return false;
    return (
      app.launched === true ||
      String(app.status || "").toLowerCase() === "launched"
    );
  }

  function isUpcoming(app) {
    if (!app || isLaunchedFromUpcoming(app)) return false;
    const plat = primaryPlatform(app);
    return (
      String(app.status || "").toLowerCase() === "upcoming" ||
      app.category === "Upcoming" ||
      String(plat.type || "").toLowerCase() === "upcoming"
    );
  }

  function isInProgress(app) {
    if (!app || isLaunchedFromUpcoming(app) || isUpcoming(app)) return false;
    const status = String(app.status || "").toLowerCase();
    return status === "in-progress" || status === "in_progress";
  }

  /* -------------------- Theme -------------------- */
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const theme = saved === "dark" || saved === "light" ? saved : "light";
    document.documentElement.setAttribute("data-theme", theme);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(THEME_KEY, next);
  }

  /* -------------------- Data Loading -------------------- */
  async function fetchReleasesMap() {
    try {
      const cachedRaw = sessionStorage.getItem(RELEASES_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && Date.now() - cached.ts < RELEASES_TTL_MS && cached.data) {
          return cached.data;
        }
      }
    } catch {
      // Ignore cache read issues
    }

    try {
      const repoName = (state.store && state.store.repo) || REPO;
      const res = await fetch(
        `https://api.github.com/repos/${repoName}/releases?per_page=100`,
        { headers: { Accept: "application/vnd.github+json" } }
      );
      if (!res.ok) return {};
      const releases = await res.json();
      const map = {};
      if (Array.isArray(releases)) {
        for (const rel of releases) {
          const assets = {};
          let totalDownloads = 0;
          for (const asset of rel.assets || []) {
            totalDownloads += Number(asset.download_count) || 0;
            assets[asset.name] = {
              downloadCount: Number(asset.download_count) || 0,
              size: formatBytes(asset.size),
              url: asset.browser_download_url,
            };
          }
          map[rel.tag_name] = {
            totalDownloads,
            publishedAt: rel.published_at,
            htmlUrl: rel.html_url,
            assets,
          };
        }
      }
      try {
        sessionStorage.setItem(
          RELEASES_CACHE_KEY,
          JSON.stringify({ ts: Date.now(), data: map })
        );
      } catch {
        // Ignore quota errors
      }
      return map;
    } catch {
      return {};
    }
  }

  function mergeReleasesIntoApps(apps, releasesMap) {
    return apps.map((app) => {
      const copy = { ...app };
      let liveDownloads = Number(app.downloads) || 0;

      if (app.releaseTag && releasesMap[app.releaseTag]) {
        const rel = releasesMap[app.releaseTag];
        liveDownloads = rel.totalDownloads;
        copy.releaseUrl = rel.htmlUrl;
        if (Array.isArray(app.platforms)) {
          copy.platforms = app.platforms.map((p) => {
            const match = p.assetName && rel.assets[p.assetName];
            if (!match) return p;
            return {
              ...p,
              url: p.url || match.url,
              size: p.size || match.size,
              downloads: match.downloadCount,
            };
          });
        }
      }

      // Also sum across any release tags attached directly to individual platforms
      if (!app.releaseTag && Array.isArray(app.platforms)) {
        let summed = 0;
        let foundLive = false;
        copy.platforms = app.platforms.map((p) => {
          if (p.releaseTag && releasesMap[p.releaseTag]) {
            const rel = releasesMap[p.releaseTag];
            const asset = p.assetName && rel.assets[p.assetName];
            if (asset) {
              foundLive = true;
              summed += asset.downloadCount;
              return { ...p, downloads: asset.downloadCount, size: p.size || asset.size };
            }
          }
          return p;
        });
        if (foundLive) liveDownloads = summed;
      }

      copy.downloads = liveDownloads;
      return copy;
    });
  }

  async function loadCatalog() {
    try {
      const res = await fetch(`data/apps.json?t=${Date.now()}`, { cache: "no-cache" });
      if (!res.ok) throw new Error("Failed to load apps.json");
      const data = await res.json();
      state.store = data.store || {};
      state.categories = Array.isArray(data.categories) && data.categories.length
        ? data.categories
        : ["All", "Apps", "Communication", "Games", "Tools", "Productivity", "AI & Media", "Utilities", "Web Apps", "Projects", "Upcoming"];
      state.apps = Array.isArray(data.apps) ? data.apps : [];
      render();

      // Hydrate live GitHub Releases download counts asynchronously
      const releasesMap = await fetchReleasesMap();
      if (Object.keys(releasesMap).length > 0) {
        state.apps = mergeReleasesIntoApps(state.apps, releasesMap);
        render();
        if (state.selectedAppId) openAppModal(state.selectedAppId, false);
      }

      handleHashRoute();
    } catch {
      showToast("Unable to load app catalog right now.");
    }
  }

  /* -------------------- Filtering & Sorting -------------------- */
  function getFilteredApps() {
    const q = state.search.trim().toLowerCase();
    let list = [...state.apps];

    if (state.activeCategory !== "All") {
      if (state.activeCategory === "Upcoming") {
        list = list.filter(
          (a) => a.category === "Upcoming" || a.keepInUpcoming === true || isLaunchedFromUpcoming(a)
        );
      } else {
        list = list.filter((a) => a.category === state.activeCategory);
      }
    }

    if (q) {
      list = list.filter((a) => {
        const haystack = [
          a.name,
          a.tagline,
          a.description,
          a.developer,
          a.category,
          ...(a.tags || []),
          ...(a.platforms || []).map((p) => `${p.type} ${p.label}`),
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      });
    }

    const mode = state.activeTab === "top" ? "downloads" : state.sort;
    list.sort((a, b) => {
      if (mode === "downloads") return (b.downloads || 0) - (a.downloads || 0);
      if (mode === "updated") return String(b.releaseDate || "").localeCompare(String(a.releaseDate || ""));
      if (mode === "name") return String(a.name || "").localeCompare(String(b.name || ""));
      // Featured default
      const fa = a.featured ? 0 : 1;
      const fb = b.featured ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return (a.featuredOrder || 999) - (b.featuredOrder || 999);
    });

    return list;
  }

  /* -------------------- Rendering -------------------- */
  function renderStats() {
    const totalDownloads = state.apps.reduce((sum, a) => sum + (Number(a.downloads) || 0), 0);
    el.statApps.textContent = formatNumber(state.apps.length);
    el.statDownloads.textContent = formatNumber(totalDownloads);
  }

  function renderCategoryChips() {
    el.categoryChips.innerHTML = state.categories
      .map(
        (cat) => `
          <button
            type="button"
            class="chip ${state.activeCategory === cat ? "active" : ""}"
            data-cat="${escapeHtml(cat)}"
          >${escapeHtml(cat)}</button>
        `
      )
      .join("");
  }

  function renderFeatured() {
    const isFiltering = Boolean(state.search.trim()) || state.activeCategory !== "All" || state.activeTab === "top";
    const featured = state.apps
      .filter((a) => a.featured)
      .sort((a, b) => (a.featuredOrder || 999) - (b.featuredOrder || 999));

    if (isFiltering || featured.length === 0) {
      el.featuredSection.hidden = true;
      return;
    }
    el.featuredSection.hidden = false;
    el.featuredGrid.innerHTML = featured
      .map((app) => {
        const plat = primaryPlatform(app);
        const upcoming = isUpcoming(app);
        const launched = isLaunchedFromUpcoming(app);
        const inProgress = isInProgress(app);
        const cover = app.banner || (app.screenshots && app.screenshots[0]) || "assets/hero-banner.webp";
        const badgeText = launched ? "Launched" : (upcoming ? "Upcoming" : (inProgress ? "In Progress" : (app.category || "Featured")));
        const badgeClass = inProgress ? "featured-badge featured-badge-amber" : "featured-badge";
        const subText = upcoming
          ? "Coming soon"
          : (launched
            ? "This app is launched"
            : (inProgress
              ? `In Progress • v${app.version || "1.0.0"}`
              : `${platformShortLabel(plat.type)} • v${app.version || "1.0.0"}`));
        const actionLabel = upcoming ? "Soon" : (plat.type === "project" ? "View" : (plat.type === "web" ? "Open" : "Install"));
        return `
          <article class="featured-card" data-open-app="${escapeHtml(app.id)}">
            <div class="featured-cover">
              <img src="${escapeHtml(safeUrl(cover))}" alt="${escapeHtml(app.name)} banner" loading="lazy" />
              <span class="${badgeClass}">${escapeHtml(badgeText)}</span>
            </div>
            <div class="featured-body">
              <img src="${escapeHtml(safeUrl(app.icon || "assets/logo-192.png"))}" alt="${escapeHtml(app.name)} icon" class="app-icon-md" loading="lazy" />
              <div class="featured-info">
                <h3 class="featured-name"><button type="button" class="card-title-btn" data-open-app="${escapeHtml(app.id)}">${escapeHtml(app.name)}</button></h3>
                <p class="featured-sub">${escapeHtml(subText)}</p>
              </div>
              <button
                type="button"
                class="btn-install ${upcoming ? "btn-soon" : ""}"
                data-install-app="${escapeHtml(app.id)}"
              >${actionLabel}</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderTopApps() {
    const isSearching = Boolean(state.search.trim());
    const show = !isSearching && (state.activeTab === "all" || state.activeTab === "top") && state.activeCategory === "All";
    if (!show || state.apps.length === 0) {
      el.topSection.hidden = true;
      return;
    }
    const ranked = [...state.apps]
      .filter((a) => !isUpcoming(a))
      .sort((a, b) => (b.downloads || 0) - (a.downloads || 0))
      .slice(0, 9);

    if (ranked.length === 0) {
      el.topSection.hidden = true;
      return;
    }

    el.topSection.hidden = false;
    el.topList.innerHTML = ranked
      .map((app, i) => {
        const plat = primaryPlatform(app);
        const catLine = app.category === "Web Apps" && plat.type === "web"
          ? "Web App • PWA"
          : `${app.category || "App"} • ${platformShortLabel(plat.type)}`;
        const sizeLabel = app.size && app.size !== "Web App" ? app.size : (plat.size && plat.size !== "Web App" ? plat.size : "Free");
        return `
          <div class="top-row" data-open-app="${escapeHtml(app.id)}">
            <span class="top-rank">${i + 1}</span>
            <img src="${escapeHtml(safeUrl(app.icon || "assets/logo-192.png"))}" alt="${escapeHtml(app.name)} icon" class="app-icon-sm" loading="lazy" />
            <div class="top-meta">
              <h3 class="top-name"><button type="button" class="card-title-btn" data-open-app="${escapeHtml(app.id)}">${escapeHtml(app.name)}</button></h3>
              <p class="top-cat">${escapeHtml(catLine)}</p>
              <p class="top-stats">${escapeHtml(sizeLabel)} &bull; ${formatNumber(app.downloads || 0)} downloads</p>
            </div>
            <button
              type="button"
              class="btn-install"
              data-install-app="${escapeHtml(app.id)}"
            >${plat.type === "project" ? "View" : (plat.type === "web" ? "Open" : "Install")}</button>
          </div>
        `;
      })
      .join("");
  }

  function renderCatalog() {
    const list = getFilteredApps();
    const isFiltered = Boolean(state.search.trim()) || state.activeCategory !== "All";

    el.catalogHeading.textContent = state.search.trim()
      ? `Results for "${state.search.trim()}"`
      : state.activeCategory !== "All"
        ? state.activeCategory
        : state.activeTab === "top"
          ? "Top apps & downloads"
          : "All apps & downloads";

    el.catalogCount.textContent = state.activeCategory === "Projects"
      ? `Showing ${list.length} ${list.length === 1 ? "project" : "projects"}`
      : state.activeCategory === "Upcoming"
        ? `Showing ${list.length} upcoming`
        : `Showing ${list.length} ${list.length === 1 ? "app" : "apps"}`;

    if (list.length === 0) {
      el.appsGrid.innerHTML = "";
      const emptyTitle = el.emptyState.querySelector(".empty-title");
      const emptyDesc = el.emptyState.querySelector(".empty-desc");
      if (state.activeCategory === "Projects" && !state.search.trim()) {
        if (emptyTitle) emptyTitle.textContent = "No projects published yet";
        if (emptyDesc) emptyDesc.textContent = "Source code, prototypes, and builds from M NETWORKS GLOBAL-M APP PRODUCTIONS will appear here.";
      } else if (state.activeCategory === "Upcoming" && !state.search.trim()) {
        if (emptyTitle) emptyTitle.textContent = "No upcoming releases yet";
        if (emptyDesc) emptyDesc.textContent = "Future apps and projects from M NETWORKS GLOBAL-M APP PRODUCTIONS will appear here before launch.";
      } else {
        if (emptyTitle) emptyTitle.textContent = "No matching apps found";
        if (emptyDesc) emptyDesc.textContent = "Try another search term or clear your category filter.";
      }
      el.emptyState.hidden = false;
    } else {
      el.emptyState.hidden = true;
      el.appsGrid.innerHTML = list
        .map((app) => {
          const plat = primaryPlatform(app);
          const upcoming = isUpcoming(app);
          const launched = isLaunchedFromUpcoming(app);
          const inProgress = isInProgress(app);
          const devName = app.developer || "M NETWORKS GLOBAL-M APP PRODUCTIONS";
          const isJoint = devName.toUpperCase().includes("JOINT");
          const uniquePlatforms = [...new Set((app.platforms || []).map((p) => platformShortLabel(p.type)))];
          const actionLabel = upcoming ? "Soon" : (plat.type === "project" ? "View" : (plat.type === "web" ? "Open" : "Install"));
          const metaLabel = upcoming
            ? (app.releaseDate ? `Target ${formatDate(app.releaseDate)}` : "Coming soon")
            : (launched
              ? "This app is launched"
              : (inProgress
                ? `In Progress • ${app.size || plat.size || "Free"}`
                : `${app.size || plat.size || "Free"} • ${formatNumber(app.downloads || 0)} dl`));
          return `
            <article class="app-card" data-open-app="${escapeHtml(app.id)}">
              <div class="app-card-top">
                <img src="${escapeHtml(safeUrl(app.icon || "assets/logo-192.png"))}" alt="${escapeHtml(app.name)} icon" class="app-card-icon" loading="lazy" />
                <div class="app-card-head">
                  <h3 class="app-card-name"><button type="button" class="card-title-btn" data-open-app="${escapeHtml(app.id)}">${escapeHtml(app.name)}</button></h3>
                  <p class="app-card-dev">${escapeHtml(devName)}</p>
                </div>
              </div>
              <p class="app-card-tagline">${escapeHtml(app.tagline || "")}</p>
              <div class="app-card-badges">
                ${launched ? `<span class="pill pill-launched">Launched</span>` : ""}
                ${inProgress ? `<span class="pill pill-in-progress">In Progress</span>` : ""}
                ${isJoint ? `<span class="pill pill-joint">Edited by Owner</span>` : ""}
                ${uniquePlatforms.map((l) => `<span class="pill pill-platform">${escapeHtml(l)}</span>`).join("")}
                <span class="pill pill-version">${upcoming ? "Upcoming" : `v${escapeHtml(app.version || "1.0.0")}`}</span>
              </div>
              <div class="app-card-footer">
                <span class="app-card-meta">${escapeHtml(metaLabel)}</span>
                <button
                  type="button"
                  class="btn-install ${upcoming ? "btn-soon" : ""}"
                  data-install-app="${escapeHtml(app.id)}"
                >${actionLabel}</button>
              </div>
            </article>
          `;
        })
        .join("");
    }

    // Show subtle "Ready for releases" shelf only on initial storefront with <=1 app
    el.readyShelf.hidden = isFiltered || state.apps.length > 1;
    // Keep hero visible on default home view, hide when actively searching
    el.heroSection.hidden = Boolean(state.search.trim()) || state.activeCategory !== "All" || state.activeTab === "top";
    if (el.missionSection) {
      const q = state.search.trim().toLowerCase();
      const matchesMissionSearch = q && (
        "mission virtual reality for everyone vitual 2035 pdf tron grid".includes(q) ||
        q.includes("virtual") ||
        q.includes("mission") ||
        q.includes("vr") ||
        q.includes("2035")
      );
      el.missionSection.hidden = q
        ? !matchesMissionSearch
        : (state.activeCategory !== "All" || state.activeTab === "top");
    }
  }

  function syncNavTabs() {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === state.activeTab);
    });
    document.querySelectorAll(".bottom-nav-item[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === state.activeTab);
    });
  }

  function render() {
    renderStats();
    renderCategoryChips();
    renderFeatured();
    renderTopApps();
    renderCatalog();
    syncNavTabs();
  }

  /* -------------------- Install / Download Action -------------------- */
  function triggerPlatformAction(app, platform) {
    if (!platform) return;

    if (platform.isStorePwa) {
      if (state.deferredInstallPrompt) {
        state.deferredInstallPrompt.prompt();
        state.deferredInstallPrompt.userChoice.finally(() => {
          state.deferredInstallPrompt = null;
        });
      } else {
        showToast("Use your browser menu → Add to Home Screen / Install app");
      }
      return;
    }

    const url = safeUrl(platform.url);
    if (isUpcoming(app) && url === "#") {
      showToast(`${app.name} is coming soon — check back for the release!`);
      return;
    }
    if (url === "#") {
      if (isLaunchedFromUpcoming(app)) {
        showToast(`${app.name} is launched!`);
      } else {
        showToast("Download link coming soon.");
      }
      return;
    }

    if (platform.type === "web" || platform.type === "project" || platform.type === "upcoming") {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }

    const a = document.createElement("a");
    a.href = url;
    if (platform.filename) a.download = platform.filename;
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`Downloading ${app.name} (${platform.label || platformShortLabel(platform.type)})…`);
  }

  /* -------------------- App Detail Modal -------------------- */
  function openAppModal(appId, updateHash = true) {
    const app = state.apps.find((a) => a.id === appId);
    if (!app) return;

    const isSwitchingApp = state.selectedAppId !== appId;
    state.selectedAppId = appId;
    if (isSwitchingApp) state.selectedPlatformIdx = 0;

    const platforms = Array.isArray(app.platforms) && app.platforms.length
      ? app.platforms
      : [{ type: "web", label: "Open App", url: app.sourceUrl || "#" }];
    const activeIdx = Math.min(state.selectedPlatformIdx, platforms.length - 1);
    const activePlat = platforms[activeIdx];
    const screenshots = Array.isArray(app.screenshots) ? app.screenshots : [];

    const upcoming = isUpcoming(app);
    const launched = isLaunchedFromUpcoming(app);
    const inProgress = isInProgress(app);
    const shareUrl = `${location.origin}${location.pathname}#app/${encodeURIComponent(app.id)}`;
    const primaryLabel = activePlat.isStorePwa
      ? "Install Store App"
      : upcoming
        ? (safeUrl(activePlat.url) !== "#" ? "Preview Upcoming" : "Coming Soon")
        : activePlat.type === "project"
          ? (activePlat.label || "View Project")
          : activePlat.type === "web"
            ? `Open ${activePlat.label || "Web App"}`
            : `Download ${activePlat.label || platformShortLabel(activePlat.type)}`;

    const devName = app.developer || "M NETWORKS GLOBAL-M APP PRODUCTIONS";
    const isJoint = devName.toUpperCase().includes("JOINT");

    el.appModalBody.innerHTML = `
      ${launched
        ? `<div class="launched-banner" role="status">
            <strong>This app is launched!</strong>
            <span>${escapeHtml(app.launchNote || "Available now — download or open using the button below.")}</span>
          </div>`
        : ""}
      ${inProgress
        ? `<div class="in-progress-banner" role="status">
            <strong>In Progress — Under Active Development</strong>
            <span>${escapeHtml(app.statusNote || "This app is currently being built and is not finished yet — many features will not work properly right now.")}</span>
          </div>`
        : ""}
      <div class="detail-header">
        <img src="${escapeHtml(safeUrl(app.icon || "assets/logo-192.png"))}" alt="${escapeHtml(app.name)} icon" class="detail-icon" />
        <div class="detail-head-info">
          <h2 class="detail-title" id="modal-app-name">${escapeHtml(app.name)}</h2>
          <div class="detail-dev">
            <span>${escapeHtml(devName)}</span>
            ${isJoint
              ? `<span class="pill pill-joint">Edited by Owner</span>`
              : `<svg class="verified-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 2 9.19 4.26 5.66 4.44 4.86 7.88 2.2 10.22 3.3 13.6 2.2 16.98l2.66 2.34.8 3.44 3.53.18L12 25.2l2.81-2.26 3.53-.18.8-3.44 2.66-2.34-1.1-3.38 1.1-3.38-2.66-2.34-.8-3.44-3.53-.18L12 2zm-1.1 14.3-3.2-3.2 1.4-1.4 1.8 1.8 4.6-4.6 1.4 1.4-6 6z" transform="scale(0.86) translate(2 0.2)" />
                </svg>`}
          </div>
          ${isJoint
            ? `<div class="joint-notice"><strong>M NETWORK GLOBAL-M APP PRODUCTIONS-JOINT:</strong> Built or edited on top of an existing third-party app. This is not an original M NETWORKS GLOBAL-M APP PRODUCTIONS app; this app was only edited by the owner.</div>`
            : ""}
          <p class="detail-tagline">${escapeHtml(app.tagline || "")}</p>
        </div>
      </div>

      ${platforms.length > 1
        ? `
        <div class="platform-tabs" role="tablist" aria-label="Choose platform build">
          ${platforms
            .map(
              (p, idx) => `
                <button
                  type="button"
                  class="platform-tab ${idx === activeIdx ? "active" : ""}"
                  data-platform-idx="${idx}"
                >${escapeHtml(p.label || platformShortLabel(p.type))}</button>
              `
            )
            .join("")}
        </div>`
        : ""}

      <div class="detail-actions">
        <button type="button" class="btn-primary" id="modal-primary-action">${escapeHtml(primaryLabel)}</button>
        <button type="button" class="btn-tonal" id="modal-share-btn">Share link</button>
        ${app.sourceUrl
          ? `<a href="${escapeHtml(safeUrl(app.sourceUrl))}" target="_blank" rel="noopener noreferrer" class="btn-text">Source / Releases</a>`
          : ""}
      </div>

      <div class="detail-stats">
        <div class="stat-cell">
          <div class="stat-value">v${escapeHtml(app.version || "1.0.0")}</div>
          <div class="stat-label">Version</div>
        </div>
        <div class="stat-cell">
          <div class="stat-value">${escapeHtml(activePlat.size || app.size || "Free")}</div>
          <div class="stat-label">Size</div>
        </div>
        <div class="stat-cell">
          <div class="stat-value">${formatNumber(app.downloads || 0)}</div>
          <div class="stat-label">Downloads</div>
        </div>
        <div class="stat-cell">
          <div class="stat-value">${escapeHtml(platformShortLabel(activePlat.type))}</div>
          <div class="stat-label">Platform</div>
        </div>
        <div class="stat-cell">
          <div class="stat-value">${escapeHtml(formatDate(app.releaseDate))}</div>
          <div class="stat-label">Updated</div>
        </div>
      </div>

      ${screenshots.length
        ? `
        <div class="detail-section">
          <h3>Preview</h3>
          <div class="screenshots-row">
            ${screenshots
              .map(
                (src) => `
                  <button type="button" class="screenshot-thumb" data-zoom="${escapeHtml(safeUrl(src))}" aria-label="Zoom screenshot">
                    <img src="${escapeHtml(safeUrl(src))}" alt="${escapeHtml(app.name)} screenshot" loading="lazy" />
                  </button>
                `
              )
              .join("")}
          </div>
        </div>`
        : ""}

      ${app.whatsNew
        ? `
        <div class="detail-section">
          <h3>What's new</h3>
          <div class="whats-new-box">
            <div class="whats-new-meta">Version ${escapeHtml(app.version || "1.0.0")} &bull; ${escapeHtml(formatDate(app.releaseDate))}</div>
            <div>${escapeHtml(app.whatsNew)}</div>
          </div>
        </div>`
        : ""}

      <div class="detail-section">
        <h3>About this app</h3>
        <p class="detail-desc">${escapeHtml(app.description || app.tagline || "")}</p>
        ${Array.isArray(app.features) && app.features.length
          ? `<ul class="feature-list">${app.features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>`
          : ""}
      </div>

      <div class="detail-section">
        <h3>App details &amp; verification</h3>
        <div class="tech-grid">
          <div class="tech-item">
            <div class="tech-label">Category</div>
            <div class="tech-value">${escapeHtml(app.category || "Apps")}</div>
          </div>
          <div class="tech-item">
            <div class="tech-label">License</div>
            <div class="tech-value">${escapeHtml(app.license || "Free")}</div>
          </div>
          <div class="tech-item">
            <div class="tech-label">Requirements</div>
            <div class="tech-value">${escapeHtml(app.requirements || "—")}</div>
          </div>
          <div class="tech-item">
            <div class="tech-label">File</div>
            <div class="tech-value mono">${escapeHtml(activePlat.filename || platformShortLabel(activePlat.type))}</div>
          </div>
          ${activePlat.sha256
            ? `
            <div class="tech-item" style="grid-column: 1 / -1;">
              <div class="tech-label">SHA-256 Checksum</div>
              <div class="tech-value mono">
                ${escapeHtml(activePlat.sha256)}
                <button type="button" class="copy-inline" data-copy-sha="${escapeHtml(activePlat.sha256)}">Copy</button>
              </div>
            </div>`
            : ""}
          ${app.releaseUrl
            ? `
            <div class="tech-item">
              <div class="tech-label">GitHub Release</div>
              <div class="tech-value">
                <a href="${escapeHtml(safeUrl(app.releaseUrl))}" target="_blank" rel="noopener noreferrer" style="color: var(--accent-text); font-weight: 600;">
                  ${escapeHtml(app.releaseTag || "View release")} &nearr;
                </a>
              </div>
            </div>`
            : ""}
        </div>
      </div>
    `;

    el.appModal.hidden = false;
    document.body.style.overflow = "hidden";

    if (updateHash) {
      history.replaceState(null, "", `#app/${encodeURIComponent(app.id)}`);
    }

    // Bind dynamic buttons inside modal
    $("modal-primary-action")?.addEventListener("click", () => {
      triggerPlatformAction(app, activePlat);
    });

    $("modal-share-btn")?.addEventListener("click", () => {
      if (navigator.share) {
        navigator
          .share({ title: app.name, text: app.tagline || app.name, url: shareUrl })
          .catch(() => copyText(shareUrl, "App link copied!"));
      } else {
        copyText(shareUrl, "App link copied!");
      }
    });

    el.appModalBody.querySelectorAll("[data-platform-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedPlatformIdx = Number(btn.dataset.platformIdx) || 0;
        openAppModal(app.id, false);
      });
    });

    el.appModalBody.querySelectorAll("[data-zoom]").forEach((btn) => {
      btn.addEventListener("click", () => {
        el.lightboxImg.src = btn.dataset.zoom;
        el.lightbox.hidden = false;
      });
    });

    el.appModalBody.querySelectorAll("[data-copy-sha]").forEach((btn) => {
      btn.addEventListener("click", () => {
        copyText(btn.dataset.copySha, "SHA-256 checksum copied!");
      });
    });
  }

  function closeAppModal() {
    el.appModal.hidden = true;
    state.selectedAppId = null;
    if (el.infoModal.hidden) document.body.style.overflow = "";
    if (location.hash.startsWith("#app/")) {
      history.replaceState(null, "", location.pathname + location.search);
    }
  }

  function openInfoModal() {
    el.infoModal.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeInfoModal() {
    el.infoModal.hidden = true;
    if (el.appModal.hidden) document.body.style.overflow = "";
  }

  function closeLightbox() {
    el.lightbox.hidden = true;
    el.lightboxImg.src = "";
  }

  function handleHashRoute() {
    const hash = location.hash || "";
    if (hash === "#mission-vr") {
      if (state.activeCategory !== "All" || state.activeTab !== "all" || state.search) {
        clearFilters();
      }
      el.missionSection?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (hash.startsWith("#app/")) {
      const id = decodeURIComponent(hash.slice(5));
      if (state.apps.some((a) => a.id === id)) {
        openAppModal(id, false);
      }
    }
  }

  /* -------------------- Events -------------------- */
  function selectTab(tab) {
    state.activeTab = tab;
    if (tab === "all" || tab === "top") {
      state.activeCategory = "All";
    } else {
      state.activeCategory = tab;
    }
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function clearFilters() {
    state.search = "";
    state.activeTab = "all";
    state.activeCategory = "All";
    el.searchInput.value = "";
    el.searchClear.hidden = true;
    el.searchWrap?.classList.remove("has-value");
    render();
  }

  function bindEvents() {
    initTheme();
    el.themeToggle.addEventListener("click", toggleTheme);

    $("brand-home").addEventListener("click", (e) => {
      e.preventDefault();
      clearFilters();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    // Header & Bottom nav tabs
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => selectTab(btn.dataset.tab));
    });

    // Mobile quick search & info
    $("bnav-search").addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
      el.searchInput.focus();
    });
    $("bnav-info").addEventListener("click", openInfoModal);
    $("info-btn").addEventListener("click", openInfoModal);
    $("hero-install-guide-btn").addEventListener("click", openInfoModal);
    $("footer-about-btn").addEventListener("click", openInfoModal);
    $("footer-install-btn").addEventListener("click", openInfoModal);
    $("ready-info-btn").addEventListener("click", openInfoModal);

    $("hero-primary-btn").addEventListener("click", () => {
      $("catalog-section")?.scrollIntoView({ behavior: "smooth" });
    });

    // #mission virtual reality for everyone actions
    const missionSupportBtn = $("mission-support-btn");
    const missionSupportNote = $("mission-support-note");
    const syncMissionSupportUI = (supported) => {
      if (!missionSupportBtn) return;
      missionSupportBtn.classList.toggle("supported", supported);
      missionSupportBtn.textContent = supported ? "Supported ✓" : "Support This Idea";
      if (missionSupportNote) {
        missionSupportNote.innerHTML = supported
          ? "Thank you for supporting <strong>#mission virtual reality for everyone</strong>! Share the blueprint PDF to help bring free, open VR to 2035."
          : "Click <strong>Support This Idea</strong> or share the PDF to help grow community support for #mission virtual reality for everyone.";
      }
    };
    if (missionSupportBtn) {
      syncMissionSupportUI(localStorage.getItem(MISSION_SUPPORT_KEY) === "1");
      missionSupportBtn.addEventListener("click", () => {
        const next = localStorage.getItem(MISSION_SUPPORT_KEY) !== "1";
        localStorage.setItem(MISSION_SUPPORT_KEY, next ? "1" : "0");
        syncMissionSupportUI(next);
        showToast(
          next
            ? "Thank you for supporting #mission virtual reality for everyone!"
            : "Support pledge removed."
        );
      });
    }

    $("mission-download-pdf")?.addEventListener("click", () => {
      showToast("Downloading Vitual Reality — 2035 Master Vision PDF…");
    });

    $("mission-share-btn")?.addEventListener("click", () => {
      const missionUrl = `${location.origin}${location.pathname}#mission-vr`;
      const shareText = "Support #mission virtual reality for everyone — Free, Open & Decentralized Virtual Reality (2035) Master Vision PDF:";
      if (navigator.share) {
        navigator
          .share({ title: "#mission virtual reality for everyone", text: shareText, url: missionUrl })
          .catch(() => copyText(missionUrl, "Mission link copied!"));
      } else {
        copyText(missionUrl, "Mission link copied!");
      }
    });

    const cornerCard = $("publisher-corner");
    const cornerToggle = $("publisher-corner-toggle");
    if (cornerCard && cornerToggle) {
      cornerToggle.addEventListener("click", () => {
        const collapsed = cornerCard.classList.toggle("collapsed");
        cornerToggle.textContent = collapsed ? "+" : "−";
        cornerToggle.setAttribute("aria-expanded", String(!collapsed));
      });
    }

    // Category chips delegation
    el.categoryChips.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cat]");
      if (!btn) return;
      const cat = btn.dataset.cat;
      state.activeCategory = cat;
      state.activeTab = cat === "All" ? "all" : state.categories.includes(cat) && ["Games", "Tools", "Web Apps", "Projects", "Upcoming"].includes(cat) ? cat : "all";
      render();
    });

    // Search
    el.searchInput.addEventListener("input", () => {
      state.search = el.searchInput.value;
      const hasVal = state.search.length > 0;
      el.searchClear.hidden = !hasVal;
      el.searchWrap?.classList.toggle("has-value", hasVal);
      render();
    });

    el.searchClear.addEventListener("click", () => {
      state.search = "";
      el.searchInput.value = "";
      el.searchClear.hidden = true;
      el.searchWrap?.classList.remove("has-value");
      el.searchInput.focus();
      render();
    });

    el.sortSelect.addEventListener("change", () => {
      state.sort = el.sortSelect.value;
      render();
    });

    $("clear-filters-btn").addEventListener("click", clearFilters);

    // Delegated app card open & direct install clicks
    document.body.addEventListener("click", (e) => {
      const installBtn = e.target.closest("[data-install-app]");
      if (installBtn) {
        e.stopPropagation();
        const app = state.apps.find((a) => a.id === installBtn.dataset.installApp);
        if (app) triggerPlatformAction(app, primaryPlatform(app));
        return;
      }

      const card = e.target.closest("[data-open-app]");
      if (card) {
        openAppModal(card.dataset.openApp);
      }
    });

    // Modals & Lightbox close
    el.appModalClose.addEventListener("click", closeAppModal);
    el.appModal.addEventListener("click", (e) => {
      if (e.target === el.appModal) closeAppModal();
    });

    el.infoModalClose.addEventListener("click", closeInfoModal);
    el.infoModal.addEventListener("click", (e) => {
      if (e.target === el.infoModal) closeInfoModal();
    });

    el.lightboxClose.addEventListener("click", closeLightbox);
    el.lightbox.addEventListener("click", (e) => {
      if (e.target === el.lightbox) closeLightbox();
    });

    // Global shortcuts
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!el.lightbox.hidden) closeLightbox();
        else if (!el.appModal.hidden) closeAppModal();
        else if (!el.infoModal.hidden) closeInfoModal();
      } else if (
        e.key === "/" &&
        document.activeElement.tagName !== "INPUT" &&
        document.activeElement.tagName !== "TEXTAREA" &&
        el.appModal.hidden &&
        el.infoModal.hidden
      ) {
        e.preventDefault();
        el.searchInput.focus();
      }
    });

    window.addEventListener("hashchange", handleHashRoute);

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
    });
  }

  bindEvents();
  loadCatalog();
})();
