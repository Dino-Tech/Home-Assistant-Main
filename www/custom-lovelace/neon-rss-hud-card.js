/**
 * neon-rss-hud-card.js v1.0.1
 * Unified Neon Cyberpunk HUD for RSS / Feedparser sensors
 * Features: Multi-feed tabs + merged chronological ALL tab + localStorage SAVED bookmarks,
 * publisher pill extraction, live headline filter, touch-swipe tab switching, accordion preview,
 * zero flicker on HA hass ticks.
 */

const BOOKMARKS_KEY = "neon_rss_hud_bookmarks_v1";

class NeonRssHudCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._hass = null;
    this._activeTab = "all";
    this._query = "";
    this._expandedKeys = new Set();
    this._expandAll = false;
    this._lastSig = "";
    this._touchStart = null;
    this._rendered = false;
    this._bookmarks = this._loadBookmarks();
  }

  setConfig(config) {
    if (!config || !Array.isArray(config.feeds) || config.feeds.length === 0) {
      throw new Error("neon-rss-hud-card: 'feeds' array is required");
    }
    this._config = {
      title: config.title || "NEWS & FEEDS · NEON HUD",
      default_tab: config.default_tab || "all",
      new_hours: Number.isFinite(config.new_hours) ? config.new_hours : 48,
      max_all_items: Number.isFinite(config.max_all_items) ? config.max_all_items : 20,
      feeds: config.feeds.map((f, idx) => ({
        id: f.id || `feed_${idx}`,
        label: (f.label || f.id || `FEED ${idx + 1}`).toUpperCase(),
        short: (f.short || f.label || f.id || `FEED ${idx + 1}`).toUpperCase(),
        entity: f.entity,
        icon: f.icon || "mdi:rss",
        accent: f.accent || (idx === 0 ? "#00e5ff" : "#39ff14"),
        max_items: Number.isFinite(f.max_items) ? f.max_items : 12,
        split_publisher: Boolean(f.split_publisher),
      })),
    };
    this._activeTab = this._config.default_tab;
    this._lastSig = "";
    this._renderFull();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const sig = this._computeSig(hass);
    if (sig !== this._lastSig) {
      this._lastSig = sig;
      this._updateView();
    }
  }

  getCardSize() {
    return 10;
  }

  _computeSig(hass) {
    return this._config.feeds
      .map((f) => {
        const s = hass?.states?.[f.entity];
        if (!s) return `${f.entity}:missing`;
        const entries = s.attributes?.entries || s.attributes?.items || [];
        return `${f.entity}:${s.state}:${s.last_updated}:${entries.length}`;
      })
      .join("|");
  }

  _loadBookmarks() {
    try {
      const raw = localStorage.getItem(BOOKMARKS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  _saveBookmarks() {
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(this._bookmarks));
    } catch {
      // ignore quota errors
    }
  }

  _esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  _stripHtml(html) {
    if (!html) return "";
    const tmp = document.createElement("div");
    tmp.innerHTML = String(html);
    return (tmp.textContent || tmp.innerText || "").replace(/\s+/g, " ").trim();
  }

  _parseDate(entry) {
    const raw =
      entry.published_iso ||
      entry.published ||
      entry.updated_iso ||
      entry.updated ||
      "";
    if (!raw) return null;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  _relativeAge(date) {
    if (!date) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))}M AGO`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}H AGO`;
    const days = Math.floor(diffSec / 86400);
    if (days <= 14) return `${days}D AGO`;
    const mons = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
    return `${mons[date.getMonth()]} ${date.getDate()}`;
  }

  _formatFullDate(date) {
    if (!date) return "";
    try {
      return date.toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
    } catch {
      return date.toDateString();
    }
  }

  _isSafeUrl(url) {
    if (!url || typeof url !== "string") return false;
    return /^https?:\/\//i.test(url.trim());
  }

  _itemKey(item) {
    return item.link || `${item.feedId}::${item.title}`;
  }

  _extractItems() {
    const byFeed = {};
    const all = [];
    const now = Date.now();
    const newMs = this._config.new_hours * 3600 * 1000;

    for (const feed of this._config.feeds) {
      const st = this._hass?.states?.[feed.entity];
      const rawEntries = st?.attributes?.entries || st?.attributes?.items || [];
      const list = [];

      for (const e of rawEntries.slice(0, feed.max_items)) {
        let rawTitle = (e.title || "Untitled Story").trim();
        let sourceLabel = feed.short;

        if (feed.split_publisher) {
          const idx = rawTitle.lastIndexOf(" - ");
          if (idx > 14 && idx < rawTitle.length - 3) {
            const pub = rawTitle.slice(idx + 3).trim();
            if (pub.length <= 28) {
              sourceLabel = pub.replace(/\.com$/i, "").toUpperCase();
              rawTitle = rawTitle.slice(0, idx).trim();
            }
          }
        }

        const dt = this._parseDate(e);
        const ts = dt ? dt.getTime() : 0;
        const summary = this._stripHtml(e.summary || e.description || "");
        const image = this._isSafeUrl(e.image) ? e.image.trim() : "";
        const link = this._isSafeUrl(e.link) ? e.link.trim() : "";

        const item = {
          feedId: feed.id,
          feedLabel: feed.label,
          feedIcon: feed.icon,
          accent: feed.accent,
          sourceLabel,
          title: rawTitle,
          summary: summary && summary.toLowerCase() !== rawTitle.toLowerCase() ? summary : "",
          image,
          link,
          date: dt,
          ts,
          age: this._relativeAge(dt),
          fullDate: this._formatFullDate(dt),
          isNew: ts > 0 && now - ts <= newMs,
        };
        item.key = this._itemKey(item);
        list.push(item);
        all.push(item);
      }

      list.sort((a, b) => b.ts - a.ts);
      byFeed[feed.id] = list;
    }

    all.sort((a, b) => b.ts - a.ts);
    const saved = Object.values(this._bookmarks)
      .map((b) => ({
        ...b,
        date: b.ts ? new Date(b.ts) : null,
        age: b.ts ? this._relativeAge(new Date(b.ts)) : b.age || "",
        fullDate: b.ts ? this._formatFullDate(new Date(b.ts)) : b.fullDate || "",
        isNew: b.ts > 0 && now - b.ts <= newMs,
      }))
      .sort((a, b) => (b.savedAt || b.ts || 0) - (a.savedAt || a.ts || 0));

    return {
      byFeed,
      all: all.slice(0, this._config.max_all_items),
      saved,
    };
  }

  _tabOrder() {
    return ["all", ...this._config.feeds.map((f) => f.id), "saved"];
  }

  _switchTab(tabId) {
    if (this._activeTab === tabId) return;
    this._activeTab = tabId;
    this._updateView();
    const listEl = this.shadowRoot?.querySelector(".feed-scroll");
    if (listEl) listEl.scrollTop = 0;
  }

  _stepTab(dir) {
    const order = this._tabOrder();
    const idx = order.indexOf(this._activeTab);
    const next = (idx + dir + order.length) % order.length;
    this._switchTab(order[next]);
  }

  _toggleBookmark(item) {
    if (this._bookmarks[item.key]) {
      delete this._bookmarks[item.key];
    } else {
      this._bookmarks[item.key] = {
        key: item.key,
        feedId: item.feedId,
        feedLabel: item.feedLabel,
        feedIcon: item.feedIcon,
        accent: item.accent,
        sourceLabel: item.sourceLabel,
        title: item.title,
        summary: item.summary,
        image: item.image,
        link: item.link,
        ts: item.ts,
        age: item.age,
        fullDate: item.fullDate,
        savedAt: Date.now(),
      };
    }
    this._saveBookmarks();
    this._updateView();
  }

  _renderFull() {
    if (!this.shadowRoot || !this._config) return;
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          width: 100%;
          box-sizing: border-box;
          font-family: var(--ha-font-family-body, Roboto, system-ui, sans-serif);
        }
        * {
          box-sizing: border-box;
        }
        .shell {
          width: 100%;
          padding: 16px 12px 14px 12px;
          border-radius: 24px;
          background:
            radial-gradient(circle at 16% 4%, rgba(0, 229, 255, 0.20), transparent 48%),
            radial-gradient(circle at 86% 12%, rgba(57, 255, 20, 0.12), transparent 46%),
            radial-gradient(circle at 50% 96%, rgba(192, 132, 252, 0.12), rgba(6, 10, 20, 0.98) 70%);
          border: 1.5px solid rgba(0, 229, 255, 0.50);
          box-shadow: 0 0 26px rgba(0, 229, 255, 0.22), inset 0 0 28px rgba(0, 229, 255, 0.06);
          display: flex;
          flex-direction: column;
          gap: 11px;
          overflow: hidden;
        }
        .hdr {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 9px;
          width: 100%;
        }
        .title-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          width: 100%;
        }
        .title-ico {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 22px;
          height: 22px;
          color: #00e5ff;
          filter: drop-shadow(0 0 8px rgba(0, 229, 255, 0.85));
          --mdc-icon-size: 22px;
        }
        .title-txt {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 15px;
          font-weight: 800;
          letter-spacing: 1.5px;
          color: #e0f2fe;
          text-shadow: 0 0 12px rgba(0, 229, 255, 0.65);
          white-space: nowrap;
        }
        .pills {
          display: flex;
          align-items: center;
          justify-content: center;
          flex-wrap: nowrap;
          gap: 5px;
          width: 100%;
        }
        .pill {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 4px 9px;
          border-radius: 999px;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.4px;
          white-space: nowrap;
          flex-shrink: 0;
        }
        .pill-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .tabs {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 6px;
          width: 100%;
          padding: 2px;
        }
        .tab-btn {
          appearance: none;
          cursor: pointer;
          border-radius: 13px;
          padding: 9px 4px 8px 4px;
          background: linear-gradient(145deg, rgba(12, 20, 38, 0.90), rgba(7, 12, 24, 0.96));
          border: 1.5px solid rgba(125, 211, 252, 0.22);
          color: #cbd5e1;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 3px;
          transition: transform 0.12s ease, border-color 0.16s ease, box-shadow 0.16s ease;
          -webkit-tap-highlight-color: transparent;
          min-width: 0;
        }
        .tab-btn:active {
          transform: scale(0.97);
        }
        .tab-btn .t-lbl {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.5px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 100%;
        }
        .tab-btn .t-cnt {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 8.5px;
          font-weight: 700;
          opacity: 0.85;
          white-space: nowrap;
        }
        .toolbar {
          display: flex;
          align-items: center;
          gap: 7px;
          width: 100%;
        }
        .search-wrap {
          flex: 1;
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 0 10px;
          height: 36px;
          border-radius: 12px;
          background: rgba(8, 16, 32, 0.92);
          border: 1.5px solid rgba(0, 229, 255, 0.30);
        }
        .search-wrap:focus-within {
          border-color: rgba(0, 229, 255, 0.78);
          box-shadow: 0 0 12px rgba(0, 229, 255, 0.22);
        }
        .search-ico {
          color: #38bdf8;
          --mdc-icon-size: 17px;
          flex-shrink: 0;
        }
        .search-in {
          flex: 1;
          min-width: 0;
          border: none;
          outline: none;
          background: transparent;
          color: #f8fafc;
          font-size: 13px;
          font-weight: 500;
        }
        .search-in::placeholder {
          color: #64748b;
        }
        .clear-btn {
          appearance: none;
          border: none;
          background: rgba(148, 163, 184, 0.18);
          color: #e2e8f0;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          font-size: 13px;
          line-height: 1;
          cursor: pointer;
          display: none;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .clear-btn.vis {
          display: inline-flex;
        }
        .exp-btn {
          appearance: none;
          cursor: pointer;
          height: 36px;
          padding: 0 11px;
          border-radius: 12px;
          background: rgba(0, 229, 255, 0.12);
          border: 1.5px solid rgba(0, 229, 255, 0.42);
          color: #7dd3fc;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 9px;
          font-weight: 800;
          letter-spacing: 0.5px;
          white-space: nowrap;
          flex-shrink: 0;
          -webkit-tap-highlight-color: transparent;
        }
        .exp-btn.on {
          background: rgba(57, 255, 20, 0.16);
          border-color: rgba(57, 255, 20, 0.62);
          color: #39ff14;
        }
        .feed-scroll {
          display: flex;
          flex-direction: column;
          gap: 10px;
          max-height: 60dvh;
          min-height: 220px;
          overflow-y: auto;
          overflow-x: hidden;
          padding: 2px 2px 4px 2px;
          scrollbar-width: none;
          touch-action: pan-y;
        }
        .feed-scroll::-webkit-scrollbar {
          display: none;
          width: 0;
          height: 0;
        }
        .story {
          position: relative;
          flex: 0 0 auto;
          flex-shrink: 0;
          border-radius: 16px;
          background: linear-gradient(145deg, rgba(11, 20, 38, 0.94), rgba(6, 11, 24, 0.98));
          border: 1.5px solid var(--st-bdr, rgba(0, 229, 255, 0.34));
          box-shadow: 0 0 14px var(--st-glow, rgba(0, 229, 255, 0.10)), inset 0 0 16px rgba(255, 255, 255, 0.02);
          overflow: hidden;
          transition: border-color 0.16s ease, box-shadow 0.16s ease;
        }
        .story.open {
          border-color: var(--st-bdr-open, rgba(0, 229, 255, 0.72));
          box-shadow: 0 0 18px var(--st-glow-open, rgba(0, 229, 255, 0.24));
        }
        .story-accent {
          position: absolute;
          left: 0;
          top: 0;
          bottom: 0;
          width: 3.5px;
          background: var(--st-accent, #00e5ff);
          box-shadow: 0 0 10px var(--st-accent, #00e5ff);
        }
        .story-head {
          padding: 11px 12px 11px 15px;
          cursor: pointer;
          display: flex;
          flex-direction: column;
          gap: 8px;
          -webkit-tap-highlight-color: transparent;
        }
        .meta-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
        }
        .meta-left {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
          flex-wrap: nowrap;
        }
        .src-pill {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 2.5px 7.5px;
          border-radius: 999px;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 8.5px;
          font-weight: 800;
          letter-spacing: 0.5px;
          white-space: nowrap;
          max-width: 145px;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .new-pill {
          padding: 2.5px 6px;
          border-radius: 999px;
          background: rgba(57, 255, 20, 0.18);
          border: 1px solid rgba(57, 255, 20, 0.72);
          color: #39ff14;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 8px;
          font-weight: 800;
          letter-spacing: 0.6px;
          box-shadow: 0 0 8px rgba(57, 255, 20, 0.30);
          white-space: nowrap;
        }
        .meta-right {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
        .age {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 8.5px;
          font-weight: 700;
          color: #94a3b8;
          white-space: nowrap;
        }
        .icon-btn {
          appearance: none;
          border: none;
          background: rgba(255, 255, 255, 0.05);
          color: #94a3b8;
          width: 28px;
          height: 28px;
          border-radius: 9px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          --mdc-icon-size: 17px;
          padding: 0;
          text-decoration: none;
        }
        .icon-btn.starred {
          color: #ffd60a;
          background: rgba(255, 214, 10, 0.15);
          filter: drop-shadow(0 0 5px rgba(255, 214, 10, 0.55));
        }
        .icon-btn.ext {
          color: #7dd3fc;
          background: rgba(0, 229, 255, 0.12);
        }
        .main-row {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 10px;
        }
        .headline {
          flex: 1;
          min-width: 0;
          font-size: 14.5px;
          font-weight: 700;
          line-height: 1.34;
          color: #f8fafc;
          word-break: break-word;
        }
        .thumb {
          width: 78px;
          height: 56px;
          border-radius: 10px;
          object-fit: cover;
          flex-shrink: 0;
          border: 1px solid rgba(0, 229, 255, 0.42);
          background: #020617;
        }
        .story-body {
          display: none;
          padding: 0 12px 12px 15px;
          flex-direction: column;
          gap: 10px;
        }
        .story.open .story-body {
          display: flex;
        }
        .story.open .thumb {
          display: none;
        }
        .hero-img {
          width: 100%;
          max-height: 210px;
          border-radius: 12px;
          object-fit: cover;
          border: 1px solid rgba(0, 229, 255, 0.42);
          background: #020617;
        }
        .summary {
          font-size: 13px;
          line-height: 1.45;
          color: #cbd5e1;
        }
        .full-ts {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 9px;
          font-weight: 700;
          color: #7dd3fc;
          letter-spacing: 0.4px;
        }
        .actions {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .cta {
          flex: 1;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          padding: 10px 12px;
          border-radius: 12px;
          text-decoration: none;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.8px;
          color: #04101f;
          background: linear-gradient(135deg, #00e5ff, #38bdf8);
          box-shadow: 0 0 14px rgba(0, 229, 255, 0.36);
          --mdc-icon-size: 16px;
        }
        .cta.green {
          background: linear-gradient(135deg, #39ff14, #22c55e);
          box-shadow: 0 0 14px rgba(57, 255, 20, 0.34);
        }
        .save-cta {
          appearance: none;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          padding: 10px 12px;
          border-radius: 12px;
          background: rgba(15, 23, 42, 0.90);
          border: 1.5px solid rgba(255, 214, 10, 0.45);
          color: #fde047;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.6px;
          --mdc-icon-size: 15px;
          white-space: nowrap;
        }
        .save-cta.saved {
          background: rgba(255, 214, 10, 0.18);
          border-color: rgba(255, 214, 10, 0.85);
          color: #ffd60a;
        }
        .empty {
          padding: 36px 16px;
          text-align: center;
          border-radius: 16px;
          background: rgba(8, 16, 32, 0.72);
          border: 1px dashed rgba(0, 229, 255, 0.30);
          color: #94a3b8;
          font-size: 13px;
        }
        .empty-t {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 11px;
          font-weight: 800;
          color: #7dd3fc;
          margin-bottom: 6px;
          letter-spacing: 0.8px;
        }
        .foot {
          padding: 8px 11px;
          border-radius: 12px;
          background: rgba(8, 18, 32, 0.84);
          border: 1px solid rgba(0, 229, 255, 0.24);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 8.8px;
          font-weight: 700;
        }
        .foot-l { color: #7dd3fc; }
        .foot-r { color: #39ff14; }
      </style>
      <div class="shell">
        <div class="hdr">
          <div class="title-row">
            <ha-icon class="title-ico" icon="mdi:rss-box"></ha-icon>
            <span class="title-txt">${this._esc(this._config.title)}</span>
          </div>
          <div class="pills" id="pills"></div>
        </div>
        <div class="tabs" id="tabs"></div>
        <div class="toolbar">
          <div class="search-wrap">
            <ha-icon class="search-ico" icon="mdi:magnify"></ha-icon>
            <input class="search-in" id="search" type="text" placeholder="Filter headlines or sources..." autocomplete="off" />
            <button class="clear-btn" id="clear-btn" type="button" aria-label="Clear filter">&times;</button>
          </div>
          <button class="exp-btn" id="exp-btn" type="button">EXPAND</button>
        </div>
        <div class="feed-scroll" id="feed-scroll"></div>
        <div class="foot">
          <span class="foot-l">SWIPE TABS &middot; TAP STORY TO EXPAND</span>
          <span class="foot-r">HACKADAY &bull; NORTHSHORE</span>
        </div>
      </div>
    `;

    const searchIn = this.shadowRoot.getElementById("search");
    const clearBtn = this.shadowRoot.getElementById("clear-btn");
    const expBtn = this.shadowRoot.getElementById("exp-btn");
    const scrollEl = this.shadowRoot.getElementById("feed-scroll");

    searchIn.addEventListener("input", (e) => {
      this._query = (e.target.value || "").trim().toLowerCase();
      clearBtn.classList.toggle("vis", this._query.length > 0);
      this._updateView();
    });

    clearBtn.addEventListener("click", () => {
      this._query = "";
      searchIn.value = "";
      clearBtn.classList.remove("vis");
      this._updateView();
    });

    expBtn.addEventListener("click", () => {
      this._expandAll = !this._expandAll;
      if (!this._expandAll) this._expandedKeys.clear();
      expBtn.textContent = this._expandAll ? "COMPACT" : "EXPAND";
      expBtn.classList.toggle("on", this._expandAll);
      this._updateView();
    });

    scrollEl.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) return;
      this._touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
    }, { passive: true });

    scrollEl.addEventListener("touchend", (e) => {
      if (!this._touchStart || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - this._touchStart.x;
      const dy = e.changedTouches[0].clientY - this._touchStart.y;
      const dt = Date.now() - this._touchStart.t;
      this._touchStart = null;
      if (dt < 550 && Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy) * 1.45) {
        this._stepTab(dx < 0 ? 1 : -1);
      }
    }, { passive: true });

    this._rendered = true;
    this._updateView();
  }

  _updateView() {
    if (!this._rendered || !this.shadowRoot || !this._config) return;
    const { byFeed, all, saved } = this._extractItems();

    let activeItems = all;
    let activeLabel = "ALL FEEDS";
    let activeAccent = "#00e5ff";

    if (this._activeTab === "saved") {
      activeItems = saved;
      activeLabel = "SAVED";
      activeAccent = "#ffd60a";
    } else if (this._activeTab !== "all") {
      const f = this._config.feeds.find((x) => x.id === this._activeTab);
      if (f) {
        activeItems = byFeed[f.id] || [];
        activeLabel = f.label;
        activeAccent = f.accent;
      }
    }

    const filtered = this._query
      ? activeItems.filter(
          (i) =>
            i.title.toLowerCase().includes(this._query) ||
            i.sourceLabel.toLowerCase().includes(this._query) ||
            i.feedLabel.toLowerCase().includes(this._query)
        )
      : activeItems;

    const newest = filtered[0] || activeItems[0];
    const latestTxt = newest?.age ? `LATEST ${newest.age}` : "LIVE FEED";
    const latestCol = newest?.isNew ? "#ffd60a" : "#7dd3fc";

    const pill = (col, text) => `
      <span class="pill" style="background:${col}1c; border:1.5px solid ${col}78; color:${col}; box-shadow:0 0 10px ${col}24;">
        <span class="pill-dot" style="background:${col}; box-shadow:0 0 6px ${col};"></span>
        ${this._esc(text)}
      </span>
    `;

    this.shadowRoot.getElementById("pills").innerHTML =
      pill(activeAccent, activeLabel) +
      pill("#39ff14", `${filtered.length} ${filtered.length === 1 ? "STORY" : "STORIES"}`) +
      pill(latestCol, latestTxt);

    const tabDefs = [
      { id: "all", label: "ALL", count: all.length, accent: "#00e5ff" },
      ...this._config.feeds.map((f) => ({
        id: f.id,
        label: f.short,
        count: (byFeed[f.id] || []).length,
        accent: f.accent,
      })),
      { id: "saved", label: "SAVED", count: saved.length, accent: "#ffd60a" },
    ];

    const tabsEl = this.shadowRoot.getElementById("tabs");
    tabsEl.style.gridTemplateColumns = `repeat(${tabDefs.length}, minmax(0, 1fr))`;
    tabsEl.innerHTML = tabDefs
      .map((t) => {
        const on = t.id === this._activeTab;
        const st = on
          ? `background:linear-gradient(145deg, ${t.accent}2e, rgba(7,14,28,0.96)); border-color:${t.accent}cc; color:#ffffff; box-shadow:0 0 14px ${t.accent}3a, inset 0 0 12px ${t.accent}18;`
          : `border-color:${t.accent}38; color:#cbd5e1;`;
        return `
          <button class="tab-btn" type="button" data-tab="${this._esc(t.id)}" style="${st}">
            <span class="t-lbl" style="color:${on ? t.accent : "#e2e8f0"};">${this._esc(t.label)}</span>
            <span class="t-cnt" style="color:${on ? "#ffffff" : "#94a3b8"};">${on ? "• " : ""}${t.count}</span>
          </button>
        `;
      })
      .join("");

    tabsEl.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => this._switchTab(btn.dataset.tab));
    });

    const scrollEl = this.shadowRoot.getElementById("feed-scroll");
    if (filtered.length === 0) {
      scrollEl.innerHTML = `
        <div class="empty">
          <div class="empty-t">${this._activeTab === "saved" ? "NO SAVED STORIES YET" : "NO MATCHING STORIES"}</div>
          <div>${this._activeTab === "saved" ? "Tap the star on any story to bookmark it here." : "Try clearing your search filter or switching tabs."}</div>
        </div>
      `;
      return;
    }

    scrollEl.innerHTML = filtered
      .map((item, idx) => {
        const isOpen = this._expandAll || this._expandedKeys.has(item.key);
        const isStarred = Boolean(this._bookmarks[item.key]);
        const col = item.accent || "#00e5ff";
        const ctaGreen = col.toLowerCase() === "#39ff14";
        return `
          <article class="story ${isOpen ? "open" : ""}" data-idx="${idx}"
            style="--st-accent:${col}; --st-bdr:${col}44; --st-bdr-open:${col}b8; --st-glow:${col}18; --st-glow-open:${col}33;">
            <div class="story-accent"></div>
            <div class="story-head" data-toggle="${idx}">
              <div class="meta-row">
                <div class="meta-left">
                  <span class="src-pill" style="background:${col}1c; border:1px solid ${col}70; color:${col};">
                    ${this._esc(item.sourceLabel)}
                  </span>
                  ${item.isNew ? `<span class="new-pill">NEW</span>` : ""}
                </div>
                <div class="meta-right">
                  ${item.age ? `<span class="age">${this._esc(item.age)}</span>` : ""}
                  <button class="icon-btn ${isStarred ? "starred" : ""}" type="button" data-star="${idx}" aria-label="Bookmark">
                    <ha-icon icon="${isStarred ? "mdi:star" : "mdi:star-outline"}"></ha-icon>
                  </button>
                  ${
                    item.link
                      ? `<a class="icon-btn ext" href="${this._esc(item.link)}" target="_blank" rel="noopener noreferrer" data-ext="1" aria-label="Open article">
                           <ha-icon icon="mdi:open-in-new"></ha-icon>
                         </a>`
                      : ""
                  }
                </div>
              </div>
              <div class="main-row">
                <div class="headline">${this._esc(item.title)}</div>
                ${
                  item.image
                    ? `<img class="thumb" src="${this._esc(item.image)}" loading="lazy" alt="" onerror="this.style.display='none'" />`
                    : ""
                }
              </div>
            </div>
            <div class="story-body">
              ${
                item.image
                  ? `<img class="hero-img" src="${this._esc(item.image)}" loading="lazy" alt="" onerror="this.style.display='none'" />`
                  : ""
              }
              ${item.summary ? `<div class="summary">${this._esc(item.summary)}</div>` : ""}
              ${item.fullDate ? `<div class="full-ts">PUBLISHED &middot; ${this._esc(item.fullDate.toUpperCase())}</div>` : ""}
              <div class="actions">
                ${
                  item.link
                    ? `<a class="cta ${ctaGreen ? "green" : ""}" href="${this._esc(item.link)}" target="_blank" rel="noopener noreferrer">
                         <ha-icon icon="mdi:open-in-new"></ha-icon>
                         OPEN ARTICLE
                       </a>`
                    : ""
                }
                <button class="save-cta ${isStarred ? "saved" : ""}" type="button" data-star="${idx}">
                  <ha-icon icon="${isStarred ? "mdi:star" : "mdi:star-outline"}"></ha-icon>
                  ${isStarred ? "SAVED" : "SAVE"}
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    scrollEl.querySelectorAll("[data-ext]").forEach((a) => {
      a.addEventListener("click", (e) => e.stopPropagation());
    });

    scrollEl.querySelectorAll("[data-star]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const item = filtered[Number(btn.dataset.star)];
        if (item) this._toggleBookmark(item);
      });
    });

    scrollEl.querySelectorAll("[data-toggle]").forEach((hdr) => {
      hdr.addEventListener("click", () => {
        const idx = Number(hdr.dataset.toggle);
        const item = filtered[idx];
        if (!item) return;
        const card = scrollEl.querySelector(`.story[data-idx="${idx}"]`);
        if (this._expandedKeys.has(item.key)) {
          this._expandedKeys.delete(item.key);
          if (card) card.classList.remove("open");
        } else {
          this._expandedKeys.add(item.key);
          if (card) card.classList.add("open");
        }
      });
    });
  }
}

if (!customElements.get("neon-rss-hud-card")) {
  customElements.define("neon-rss-hud-card", NeonRssHudCard);
}
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "neon-rss-hud-card")) {
  window.customCards.push({
    type: "neon-rss-hud-card",
    name: "Neon RSS HUD Card",
    description: "Unified Neon Cyberpunk RSS feed HUD with multi-feed tabs, search, and bookmarks.",
  });
}
