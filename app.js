/* ================================================================
   M APP BUILDER STORE — Frontend Logic
   Zero-cost static store powered by GitHub Pages & GitHub Releases
   ================================================================ */

(function () {
  "use strict";

  const REPO = "mustfaarish39-creator/mbuilderappstore";
  const OWNER_LOGIN = "mustfaarish39-creator";
  const OWNER_EMAIL = "mustfaarish39@gmail.com";
  const CREATOR_SESSION_KEY = "m_store_creator_session_v1";
  const RELEASES_CACHE_KEY = "m_store_releases_cache_v1";
  const RELEASES_TTL_MS = 5 * 60 * 1000;
  const THEME_KEY = "m_store_theme";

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
    creatorTab: "publish",
    creatorEditingId: null,
    creatorStatus: null,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const el = {
    categoryChips: $("category-chips"),
    featuredSection: $("featured-section"),
    featuredGrid: $("featured-grid"),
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
    creatorModal: $("creator-modal"),
    creatorModalBody: $("creator-modal-body"),
    creatorModalClose: $("creator-modal-close"),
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
      zip: "Archive",
    };
    return map[String(type || "").toLowerCase()] || "App";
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
        : ["All", "Apps", "Games", "Tools", "Productivity", "AI & Media", "Utilities", "Web Apps"];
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
      list = list.filter((a) => a.category === state.activeCategory);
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
        const cover = app.banner || (app.screenshots && app.screenshots[0]) || "assets/hero-banner.webp";
        return `
          <article class="featured-card" data-open-app="${escapeHtml(app.id)}">
            <div class="featured-cover">
              <img src="${escapeHtml(safeUrl(cover))}" alt="${escapeHtml(app.name)} banner" loading="lazy" />
              <span class="featured-badge">${escapeHtml(app.category || "Featured")}</span>
            </div>
            <div class="featured-body">
              <img src="${escapeHtml(safeUrl(app.icon || "assets/logo-192.png"))}" alt="${escapeHtml(app.name)} icon" class="app-icon-md" loading="lazy" />
              <div class="featured-info">
                <h3 class="featured-name"><button type="button" class="card-title-btn" data-open-app="${escapeHtml(app.id)}">${escapeHtml(app.name)}</button></h3>
                <p class="featured-sub">${escapeHtml(platformShortLabel(plat.type))} &bull; v${escapeHtml(app.version || "1.0.0")}</p>
              </div>
              <button
                type="button"
                class="btn-install"
                data-install-app="${escapeHtml(app.id)}"
              >${plat.type === "web" ? "Open" : "Install"}</button>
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
      .sort((a, b) => (b.downloads || 0) - (a.downloads || 0))
      .slice(0, 9);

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
            >${plat.type === "web" ? "Open" : "Install"}</button>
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

    el.catalogCount.textContent = `Showing ${list.length} ${list.length === 1 ? "app" : "apps"}`;

    if (list.length === 0) {
      el.appsGrid.innerHTML = "";
      el.emptyState.hidden = false;
    } else {
      el.emptyState.hidden = true;
      el.appsGrid.innerHTML = list
        .map((app) => {
          const plat = primaryPlatform(app);
          const uniquePlatforms = [...new Set((app.platforms || []).map((p) => platformShortLabel(p.type)))];
          return `
            <article class="app-card" data-open-app="${escapeHtml(app.id)}">
              <div class="app-card-top">
                <img src="${escapeHtml(safeUrl(app.icon || "assets/logo-192.png"))}" alt="${escapeHtml(app.name)} icon" class="app-card-icon" loading="lazy" />
                <div class="app-card-head">
                  <h3 class="app-card-name"><button type="button" class="card-title-btn" data-open-app="${escapeHtml(app.id)}">${escapeHtml(app.name)}</button></h3>
                  <p class="app-card-dev">${escapeHtml(app.developer || "M Networks Global")}</p>
                </div>
              </div>
              <p class="app-card-tagline">${escapeHtml(app.tagline || "")}</p>
              <div class="app-card-badges">
                ${uniquePlatforms.map((l) => `<span class="pill pill-platform">${escapeHtml(l)}</span>`).join("")}
                <span class="pill pill-version">v${escapeHtml(app.version || "1.0.0")}</span>
              </div>
              <div class="app-card-footer">
                <span class="app-card-meta">${escapeHtml(app.size || plat.size || "Free")} &bull; ${formatNumber(app.downloads || 0)} dl</span>
                <button
                  type="button"
                  class="btn-install"
                  data-install-app="${escapeHtml(app.id)}"
                >${plat.type === "web" ? "Open" : "Install"}</button>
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
    if (url === "#") {
      showToast("Download link coming soon.");
      return;
    }

    if (platform.type === "web") {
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

    const shareUrl = `${location.origin}${location.pathname}#app/${encodeURIComponent(app.id)}`;
    const primaryLabel = activePlat.isStorePwa
      ? "Install Store App"
      : activePlat.type === "web"
        ? `Open ${activePlat.label || "Web App"}`
        : `Download ${activePlat.label || platformShortLabel(activePlat.type)}`;

    el.appModalBody.innerHTML = `
      <div class="detail-header">
        <img src="${escapeHtml(safeUrl(app.icon || "assets/logo-192.png"))}" alt="${escapeHtml(app.name)} icon" class="detail-icon" />
        <div class="detail-head-info">
          <h2 class="detail-title" id="modal-app-name">${escapeHtml(app.name)}</h2>
          <div class="detail-dev">
            <span>${escapeHtml(app.developer || "M Networks Global")}</span>
            <svg class="verified-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2 9.19 4.26 5.66 4.44 4.86 7.88 2.2 10.22 3.3 13.6 2.2 16.98l2.66 2.34.8 3.44 3.53.18L12 25.2l2.81-2.26 3.53-.18.8-3.44 2.66-2.34-1.1-3.38 1.1-3.38-2.66-2.34-.8-3.44-3.53-.18L12 2zm-1.1 14.3-3.2-3.2 1.4-1.4 1.8 1.8 4.6-4.6 1.4 1.4-6 6z" transform="scale(0.86) translate(2 0.2)" />
            </svg>
          </div>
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
    if (el.infoModal.hidden && el.creatorModal.hidden) document.body.style.overflow = "";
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
    if (el.appModal.hidden && el.creatorModal.hidden) document.body.style.overflow = "";
  }

  function closeLightbox() {
    el.lightbox.hidden = true;
    el.lightboxImg.src = "";
  }

  function handleHashRoute() {
    const hash = location.hash || "";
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

    // Category chips delegation
    el.categoryChips.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cat]");
      if (!btn) return;
      const cat = btn.dataset.cat;
      state.activeCategory = cat;
      state.activeTab = cat === "All" ? "all" : state.categories.includes(cat) && ["Games", "Tools", "Web Apps"].includes(cat) ? cat : "all";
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

    $("creator-btn")?.addEventListener("click", openCreatorModal);
    $("footer-creator-btn")?.addEventListener("click", openCreatorModal);
    el.creatorModalClose?.addEventListener("click", closeCreatorModal);
    el.creatorModal?.addEventListener("click", (e) => {
      if (e.target === el.creatorModal) closeCreatorModal();
    });

    el.lightboxClose.addEventListener("click", closeLightbox);
    el.lightbox.addEventListener("click", (e) => {
      if (e.target === el.lightbox) closeLightbox();
    });

    // Global shortcuts
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!el.lightbox.hidden) closeLightbox();
        else if (!el.creatorModal.hidden) closeCreatorModal();
        else if (!el.appModal.hidden) closeAppModal();
        else if (!el.infoModal.hidden) closeInfoModal();
      } else if (
        e.key === "/" &&
        document.activeElement.tagName !== "INPUT" &&
        document.activeElement.tagName !== "TEXTAREA" &&
        el.appModal.hidden &&
        el.infoModal.hidden &&
        el.creatorModal.hidden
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

  /* -------------------- Owner-Only Creator Publish -------------------- */
  function getCreatorSession() {
    try {
      const raw = sessionStorage.getItem(CREATOR_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.token === "string" &&
        parsed.login &&
        parsed.login.toLowerCase() === OWNER_LOGIN &&
        parsed.email &&
        parsed.email.toLowerCase() === OWNER_EMAIL
      ) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  function setCreatorSession(session) {
    if (!session) sessionStorage.removeItem(CREATOR_SESSION_KEY);
    else sessionStorage.setItem(CREATOR_SESSION_KEY, JSON.stringify(session));
  }

  function slugify(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "app";
  }

  function detectPlatformFromName(filename) {
    const lower = String(filename || "").toLowerCase();
    if (lower.endsWith(".apk")) return { type: "android", label: "Android APK" };
    if (lower.endsWith(".aab")) return { type: "android", label: "Android Bundle" };
    if (lower.endsWith(".exe")) return { type: "windows", label: "Windows (.exe)" };
    if (lower.endsWith(".msi")) return { type: "windows", label: "Windows (.msi)" };
    if (lower.endsWith(".dmg")) return { type: "macos", label: "macOS (.dmg)" };
    if (lower.endsWith(".pkg")) return { type: "macos", label: "macOS (.pkg)" };
    if (lower.endsWith(".appimage")) return { type: "linux", label: "Linux AppImage" };
    if (lower.endsWith(".deb")) return { type: "linux", label: "Linux (.deb)" };
    if (lower.endsWith(".rpm")) return { type: "linux", label: "Linux (.rpm)" };
    return { type: "zip", label: "Download" };
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const bin = atob(String(b64 || "").replace(/\s/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  async function computeSha256Hex(file) {
    if (!window.crypto || !window.crypto.subtle) return null;
    const buf = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest("SHA-256", buf);
    return [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function setCreatorStatus(type, text) {
    state.creatorStatus = text ? { type, text } : null;
    const box = $("creator-status-box");
    if (!box) return;
    if (!state.creatorStatus) {
      box.hidden = true;
      box.textContent = "";
      box.className = "creator-status";
    } else {
      box.hidden = false;
      box.textContent = state.creatorStatus.text;
      box.className = `creator-status ${state.creatorStatus.type}`;
    }
  }

  function openCreatorModal() {
    state.creatorStatus = null;
    renderCreatorModal();
    el.creatorModal.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeCreatorModal() {
    el.creatorModal.hidden = true;
    if (el.appModal.hidden && el.infoModal.hidden) document.body.style.overflow = "";
  }

  async function ghRequest(path, token, options = {}) {
    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    };
    const res = await fetch(`https://api.github.com${path}`, { ...options, headers });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const msg = (json && json.message) || `GitHub API error (${res.status})`;
      throw new Error(msg);
    }
    return json;
  }

  async function verifyAndLoginOwner(email, token) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanToken = String(token || "").trim();

    if (cleanEmail !== OWNER_EMAIL) {
      throw new Error(`Access denied. Only ${OWNER_EMAIL} is authorized to publish.`);
    }
    if (!cleanToken) {
      throw new Error("Please enter your GitHub Fine-Grained Personal Access Token.");
    }

    const user = await ghRequest("/user", cleanToken);
    if (!user || String(user.login || "").toLowerCase() !== OWNER_LOGIN) {
      throw new Error(
        `Access denied. Signed-in GitHub account (${user?.login || "unknown"}) does not match owner ${OWNER_LOGIN}.`
      );
    }

    // If token includes user email scope, verify the authorized email matches GitHub
    try {
      const emails = await ghRequest("/user/emails", cleanToken);
      if (Array.isArray(emails)) {
        const matched = emails.some(
          (e) => String(e.email || "").toLowerCase() === OWNER_EMAIL && e.verified
        );
        if (!matched) {
          throw new Error(`GitHub account does not have verified email ${OWNER_EMAIL}.`);
        }
      }
    } catch (err) {
      // Fine-grained tokens scoped only to repository contents return 403 on /user/emails
      if (!/403|Resource not accessible/i.test(err.message)) throw err;
    }

    setCreatorSession({
      login: user.login,
      email: OWNER_EMAIL,
      token: cleanToken,
      verifiedAt: new Date().toISOString(),
    });
  }

  async function fetchRemoteCatalog(token) {
    const repoName = (state.store && state.store.repo) || REPO;
    const data = await ghRequest(`/repos/${repoName}/contents/data/apps.json?ref=main`, token);
    return {
      sha: data.sha,
      catalog: JSON.parse(base64ToUtf8(data.content)),
    };
  }

  async function saveRemoteCatalog(token, catalog, sha, message) {
    const repoName = (state.store && state.store.repo) || REPO;
    catalog.store = catalog.store || {};
    catalog.store.updatedAt = new Date().toISOString().slice(0, 10);
    const content = utf8ToBase64(JSON.stringify(catalog, null, 2) + "\n");
    await ghRequest(`/repos/${repoName}/contents/data/apps.json`, token, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, content, sha, branch: "main" }),
    });
  }

  async function uploadReleaseAssetFromBrowser(token, tag, appName, version, notes, file) {
    const repoName = (state.store && state.store.repo) || REPO;
    let release;
    try {
      release = await ghRequest(`/repos/${repoName}/releases/tags/${encodeURIComponent(tag)}`, token);
    } catch {
      release = await ghRequest(`/repos/${repoName}/releases`, token, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tag_name: tag,
          name: `${appName} v${version}`,
          body: notes || `Release ${appName} v${version} on M APP BUILDER STORE.`,
        }),
      });
    }

    // Delete existing asset with same filename so updates replace cleanly
    const existingAsset = (release.assets || []).find((a) => a.name === file.name);
    if (existingAsset) {
      await ghRequest(`/repos/${repoName}/releases/assets/${existingAsset.id}`, token, {
        method: "DELETE",
      });
    }

    const uploadUrl = `https://uploads.github.com/repos/${repoName}/releases/${release.id}/assets?name=${encodeURIComponent(file.name)}`;
    const res = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": file.type || "application/octet-stream",
      },
      body: file,
    });
    const uploaded = await res.json();
    if (!res.ok) {
      throw new Error(uploaded?.message || `Failed to upload ${file.name} (${res.status})`);
    }
    return uploaded.browser_download_url;
  }

  function renderCreatorModal() {
    const session = getCreatorSession();
    if (!session) {
      el.creatorModalBody.innerHTML = `
        <div class="creator-note">
          <strong>Strict Owner-Only Security:</strong> Only <code>${escapeHtml(OWNER_EMAIL)}</code> (GitHub owner <code>${escapeHtml(OWNER_LOGIN)}</code>) can publish or edit apps on this store. Verification runs directly against GitHub's API — nobody else can log in or spoof your email. Your token stays only in this tab's temporary memory (<code>sessionStorage</code>) and clears when you close the tab or sign out.
          <br /><br />
          Need a token? <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Create a Fine-Grained Token on GitHub &nearr;</a> scoped <strong>only</strong> to <code>mbuilderappstore</code> with <strong>Contents: Read and write</strong>.
        </div>

        <form class="creator-form" id="creator-login-form">
          <div class="field">
            <label for="creator-email">Owner Email</label>
            <input type="email" id="creator-email" placeholder="${escapeHtml(OWNER_EMAIL)}" autocomplete="username" required />
          </div>
          <div class="field">
            <label for="creator-token">GitHub Personal Access Token</label>
            <input type="password" id="creator-token" placeholder="github_pat_..." autocomplete="current-password" required />
            <span class="field-hint">You can also publish anytime directly from any project in Antigravity with zero token entry.</span>
          </div>
          <div id="creator-status-box" class="creator-status" hidden></div>
          <div class="creator-actions">
            <button type="submit" class="btn-primary" id="creator-login-submit">Verify &amp; Sign In</button>
          </div>
        </form>
      `;

      $("creator-login-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = $("creator-login-submit");
        btn.disabled = true;
        btn.textContent = "Verifying…";
        setCreatorStatus(null, "");
        try {
          await verifyAndLoginOwner($("creator-email").value, $("creator-token").value);
          showToast(`Verified as ${OWNER_LOGIN}`);
          renderCreatorModal();
        } catch (err) {
          setCreatorStatus("error", err.message || "Verification failed.");
          btn.disabled = false;
          btn.textContent = "Verify & Sign In";
        }
      });
      return;
    }

    const editing = state.creatorEditingId
      ? state.apps.find((a) => a.id === state.creatorEditingId)
      : null;
    const editingPlat = editing && editing.platforms && editing.platforms[0];
    const cats = state.categories.filter((c) => c !== "All");

    el.creatorModalBody.innerHTML = `
      <div class="creator-banner">
        <span>Verified owner: <strong>${escapeHtml(session.login)}</strong> (${escapeHtml(session.email)})</span>
        <button type="button" class="btn-danger-ghost" id="creator-logout-btn">Sign out</button>
      </div>

      <div class="creator-tabs" role="tablist">
        <button type="button" class="creator-tab ${state.creatorTab === "publish" ? "active" : ""}" data-creator-tab="publish">
          ${editing ? "Edit Listing" : "Publish App"}
        </button>
        <button type="button" class="creator-tab ${state.creatorTab === "manage" ? "active" : ""}" data-creator-tab="manage">
          Manage Apps (${state.apps.length})
        </button>
      </div>

      <div id="creator-status-box" class="creator-status" ${state.creatorStatus ? "" : "hidden"}>${state.creatorStatus ? escapeHtml(state.creatorStatus.text) : ""}</div>

      ${state.creatorTab === "publish"
        ? `
        <form class="creator-form" id="creator-publish-form">
          <div class="form-grid-2">
            <div class="field">
              <label for="pub-name">App Name *</label>
              <input type="text" id="pub-name" required value="${escapeHtml(editing?.name || "")}" placeholder="e.g. M Image Studio" />
            </div>
            <div class="field">
              <label for="pub-id">App ID (slug)</label>
              <input type="text" id="pub-id" value="${escapeHtml(editing?.id || "")}" placeholder="auto-generated" ${editing ? "readonly" : ""} />
            </div>
          </div>

          <div class="field">
            <label for="pub-tagline">Short Tagline *</label>
            <input type="text" id="pub-tagline" required value="${escapeHtml(editing?.tagline || "")}" placeholder="One-line summary shown on cards" />
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="pub-category">Category</label>
              <select id="pub-category">
                ${cats.map((c) => `<option value="${escapeHtml(c)}" ${(editing?.category || "Apps") === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="pub-version">Version *</label>
              <input type="text" id="pub-version" required value="${escapeHtml(editing?.version || "1.0.0")}" placeholder="1.0.0" />
            </div>
          </div>

          <div class="field">
            <label for="pub-desc">Full Description</label>
            <textarea id="pub-desc" placeholder="Describe features and how to use this app…">${escapeHtml(editing?.description || "")}</textarea>
          </div>

          <div class="field">
            <label for="pub-whatsnew">What's New (Changelog)</label>
            <input type="text" id="pub-whatsnew" value="${escapeHtml(editing?.whatsNew || "")}" placeholder="Initial public release on M APP BUILDER STORE." />
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="pub-file">Upload Build File (APK, EXE, ZIP, DMG…)</label>
              <input type="file" id="pub-file" accept=".apk,.aab,.exe,.msi,.dmg,.pkg,.AppImage,.deb,.rpm,.zip,.gz" />
              <span class="field-hint">Uploads directly to GitHub Releases &amp; computes SHA-256 automatically.</span>
            </div>
            <div class="field">
              <label for="pub-web-url">Or Web App / Download URL</label>
              <input type="url" id="pub-web-url" value="${escapeHtml(editingPlat?.url && !editingPlat.isStorePwa ? editingPlat.url : "")}" placeholder="https://…" />
            </div>
          </div>

          <div class="form-grid-2">
            <div class="field">
              <label for="pub-icon">Custom Icon URL (optional)</label>
              <input type="url" id="pub-icon" value="${escapeHtml(editing?.icon && /^https?:/i.test(editing.icon) ? editing.icon : "")}" placeholder="https://…" />
            </div>
            <div class="field">
              <label for="pub-tags">Tags (comma-separated)</label>
              <input type="text" id="pub-tags" value="${escapeHtml((editing?.tags || []).join(", "))}" placeholder="Free, Fast, Utility" />
            </div>
          </div>

          <div class="field">
            <label for="pub-requirements">Requirements (optional)</label>
            <input type="text" id="pub-requirements" value="${escapeHtml(editing?.requirements || "")}" placeholder="Android 9.0+ / Windows 10+ / Modern Browser" />
          </div>

          <label class="check-row">
            <input type="checkbox" id="pub-featured" ${editing?.featured ? "checked" : ""} />
            <span>Feature this app on the store homepage</span>
          </label>

          <div class="creator-actions">
            <button type="submit" class="btn-primary" id="pub-submit-btn">
              ${editing ? "Save & Update Store" : "Publish to Store"}
            </button>
            ${editing ? `<button type="button" class="btn-tonal" id="pub-cancel-edit">Cancel edit</button>` : ""}
          </div>
        </form>`
        : `
        <div class="manage-list">
          ${state.apps
            .map(
              (app) => `
              <div class="manage-row">
                <img src="${escapeHtml(safeUrl(app.icon || "assets/logo-192.png"))}" alt="" class="manage-icon" />
                <div class="manage-info">
                  <div class="manage-name">${escapeHtml(app.name)}</div>
                  <div class="manage-meta">${escapeHtml(app.category || "App")} &bull; v${escapeHtml(app.version || "1.0.0")}</div>
                </div>
                <div class="manage-btns">
                  <button type="button" class="btn-install" data-edit-app="${escapeHtml(app.id)}">Edit</button>
                  <button type="button" class="btn-danger-ghost" data-delete-app="${escapeHtml(app.id)}">Remove</button>
                </div>
              </div>
            `
            )
            .join("")}
        </div>`
      }
    `;

    $("creator-logout-btn")?.addEventListener("click", () => {
      setCreatorSession(null);
      state.creatorEditingId = null;
      state.creatorStatus = null;
      showToast("Signed out of Creator Publish");
      renderCreatorModal();
    });

    el.creatorModalBody.querySelectorAll("[data-creator-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.creatorTab = btn.dataset.creatorTab;
        if (state.creatorTab === "manage") state.creatorEditingId = null;
        state.creatorStatus = null;
        renderCreatorModal();
      });
    });

    $("pub-cancel-edit")?.addEventListener("click", () => {
      state.creatorEditingId = null;
      state.creatorStatus = null;
      renderCreatorModal();
    });

    $("creator-publish-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("pub-submit-btn");
      btn.disabled = true;
      btn.textContent = "Publishing…";
      setCreatorStatus(null, "");

      try {
        const name = $("pub-name").value.trim();
        const id = ($("pub-id").value.trim() || slugify(name));
        const tagline = $("pub-tagline").value.trim();
        const category = $("pub-category").value;
        const version = $("pub-version").value.trim() || "1.0.0";
        const description = $("pub-desc").value.trim() || tagline;
        const whatsNew = $("pub-whatsnew").value.trim() || "Updated release on M APP BUILDER STORE.";
        const fileInput = $("pub-file");
        const file = fileInput.files && fileInput.files[0];
        const webUrl = $("pub-web-url").value.trim();
        const iconUrl = $("pub-icon").value.trim();
        const tags = $("pub-tags").value
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
        const requirements = $("pub-requirements").value.trim();
        const featured = $("pub-featured").checked;

        const { sha, catalog } = await fetchRemoteCatalog(session.token);
        const apps = Array.isArray(catalog.apps) ? catalog.apps : [];
        const existing = apps.find((a) => a.id === id);

        let platforms = existing && Array.isArray(existing.platforms) ? [...existing.platforms] : [];
        let releaseTag = existing?.releaseTag || null;
        let sizeLabel = existing?.size || "Free";

        if (file) {
          btn.textContent = "Uploading file…";
          const detected = detectPlatformFromName(file.name);
          const tag = `${id}-v${version}`;
          const sha256 = await computeSha256Hex(file);
          const sizeStr = formatBytes(file.size) || "File";
          const dlUrl = await uploadReleaseAssetFromBrowser(
            session.token,
            tag,
            name,
            version,
            whatsNew,
            file
          );
          const newPlat = {
            type: detected.type,
            label: detected.label,
            filename: file.name,
            url: dlUrl,
            size: sizeStr,
            sha256,
            assetName: file.name,
            releaseTag: tag,
          };
          platforms = [newPlat, ...platforms.filter((p) => p.label !== newPlat.label)];
          releaseTag = tag;
          sizeLabel = sizeStr;
        } else if (webUrl) {
          const newPlat = {
            type: "web",
            label: "Web App",
            filename: "Web App",
            url: webUrl,
            size: "Web App",
            sha256: null,
            assetName: null,
          };
          if (!existing || !existing.platforms?.[0]?.isStorePwa) {
            platforms = [newPlat];
            sizeLabel = "Web App";
          }
        } else if (!existing) {
          throw new Error("Please upload a build file (APK/EXE/ZIP) or enter a Web App / Download URL.");
        }

        const entry = {
          id,
          name,
          tagline,
          description,
          developer: existing?.developer || "M Networks Global",
          category,
          tags,
          featured,
          featuredOrder: existing?.featuredOrder || apps.length + 1,
          icon: iconUrl || existing?.icon || "assets/logo-512.png",
          banner: existing?.banner || null,
          screenshots: existing?.screenshots || [],
          version,
          size: sizeLabel,
          releaseDate: new Date().toISOString().slice(0, 10),
          whatsNew,
          releaseTag,
          downloads: existing?.downloads || 0,
          features: existing?.features || [],
          requirements: requirements || existing?.requirements || "",
          license: existing?.license || "Free",
          sourceUrl: existing?.sourceUrl || "",
          platforms,
        };

        if (existing) {
          const idx = apps.indexOf(existing);
          apps[idx] = entry;
        } else {
          apps.unshift(entry);
        }
        catalog.apps = apps;

        btn.textContent = "Saving catalog…";
        await saveRemoteCatalog(
          session.token,
          catalog,
          sha,
          `release(${id}): ${existing ? "update" : "publish"} ${name} v${version} via web`
        );

        state.apps = catalog.apps;
        state.creatorEditingId = null;
        render();
        setCreatorStatus(
          "success",
          `Published ${name} v${version}! GitHub Pages will update live in ~30–60 seconds.`
        );
        btn.disabled = false;
        btn.textContent = "Publish to Store";
        showToast(`Published ${name} v${version}`);
      } catch (err) {
        setCreatorStatus("error", err.message || "Publishing failed.");
        btn.disabled = false;
        btn.textContent = editing ? "Save & Update Store" : "Publish to Store";
      }
    });

    el.creatorModalBody.querySelectorAll("[data-edit-app]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.creatorEditingId = btn.dataset.editApp;
        state.creatorTab = "publish";
        state.creatorStatus = null;
        renderCreatorModal();
      });
    });

    el.creatorModalBody.querySelectorAll("[data-delete-app]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.deleteApp;
        const app = state.apps.find((a) => a.id === id);
        if (!app) return;
        if (!confirm(`Remove "${app.name}" from M APP BUILDER STORE?`)) return;
        btn.disabled = true;
        try {
          const { sha, catalog } = await fetchRemoteCatalog(session.token);
          catalog.apps = (catalog.apps || []).filter((a) => a.id !== id);
          await saveRemoteCatalog(session.token, catalog, sha, `chore(store): remove ${id} via web`);
          state.apps = catalog.apps;
          render();
          setCreatorStatus("success", `Removed "${app.name}". GitHub Pages updates in ~30–60 seconds.`);
          renderCreatorModal();
        } catch (err) {
          setCreatorStatus("error", err.message || "Could not remove listing.");
          btn.disabled = false;
        }
      });
    });
  }

  bindEvents();
  loadCatalog();
})();

