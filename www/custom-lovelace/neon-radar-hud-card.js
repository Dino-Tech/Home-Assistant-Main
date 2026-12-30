/**
 * neon-radar-hud-card.js v1.0.2
 * Unified Neon Cyberpunk Weather Radar & Aurora Space Weather Command HUD
 * Features: Strictly 1 mounted feed at a time, maximized mobile viewport + Expand (73dvh) toggle,
 * Fit/Fill toggle & cache-busting Refresh on image/GIF loops, live NWS alert or NOAA Aurora
 * telemetry pill & drawer, touch-swipe on image loops + stepper & 3x2 neon button grid without
 * hijacking interactive map pan/zoom.
 */

class NeonRadarHudCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._hass = null;
    this._activeId = null;
    this._mountedId = null;
    this._mountedEl = null;
    this._expanded = false;
    this._coverFit = false;
    this._showAlerts = false;
    this._refreshNonce = Date.now();
    this._helpersPromise = null;
    this._lastHeaderSig = "";
    this._touchStart = null;
    this._rendered = false;
  }

  setConfig(config) {
    if (!config || !Array.isArray(config.modes) || config.modes.length === 0) {
      throw new Error("neon-radar-hud-card: 'modes' array is required");
    }
    this._config = {
      title: config.title || "RADAR · NEON HUD",
      title_icon: config.title_icon || "mdi:radar",
      section_label: config.section_label || "RADAR & SATELLITE LAYERS",
      loading_text: config.loading_text || "LOADING RADAR FEED...",
      theme: config.theme || "radar",
      header_mode: config.header_mode || "radar",
      default_mode: config.default_mode || config.modes[0].id,
      alerts_entity: config.alerts_entity || "sensor.nws_alerts_alerts",
      weather_entity: config.weather_entity || "weather.msn_weather",
      aurora_entity: config.aurora_entity || "sensor.aurora_30_90",
      aurora_alert_entity: config.aurora_alert_entity || "binary_sensor.aurora_30_90",
      aurora_lat_label: config.aurora_lat_label || "30°N",
      modes: config.modes.map((m, idx) => ({
        id: m.id || `mode_${idx}`,
        label: (m.label || m.id || `MODE ${idx + 1}`).toUpperCase(),
        short: (m.short || "LIVE").toUpperCase(),
        subtitle: (m.subtitle || m.label || "").toUpperCase(),
        icon: m.icon || "mdi:radar",
        accent: m.accent || "#00e5ff",
        kind: m.kind || "image",
        url: m.url || "",
        card_config: m.card_config || null,
      })),
    };
    this._activeId = this._config.modes.some((m) => m.id === this._config.default_mode)
      ? this._config.default_mode
      : this._config.modes[0].id;
    this._mountedId = null;
    this._mountedEl = null;
    this._lastHeaderSig = "";
    this._renderFull();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (this._mountedEl && "hass" in this._mountedEl) {
      try {
        this._mountedEl.hass = hass;
      } catch {
        // ignore transient child card errors
      }
    }
    const sig = this._headerSig(hass);
    if (sig !== this._lastHeaderSig) {
      this._lastHeaderSig = sig;
      this._updateHeader();
    }
  }

  connectedCallback() {
    if (this._rendered && this._activeId && !this._mountedId) {
      this._mountActiveMode();
    }
  }

  disconnectedCallback() {
    this._unmountActiveMode();
  }

  getCardSize() {
    return 12;
  }

  _getHelpers() {
    if (!this._helpersPromise && window.loadCardHelpers) {
      this._helpersPromise = window.loadCardHelpers();
    }
    return this._helpersPromise;
  }

  _esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  _activeMode() {
    return this._config.modes.find((m) => m.id === this._activeId) || this._config.modes[0];
  }

  _activeIndex() {
    const idx = this._config.modes.findIndex((m) => m.id === this._activeId);
    return idx >= 0 ? idx : 0;
  }

  _headerSig(hass) {
    if (this._config.header_mode === "aurora") {
      const p = hass?.states?.[this._config.aurora_entity];
      const b = hass?.states?.[this._config.aurora_alert_entity];
      return `aurora|${this._activeId}|${this._showAlerts}|${p?.state ?? ""}|${b?.state ?? ""}`;
    }
    const a = hass?.states?.[this._config.alerts_entity];
    const w = hass?.states?.[this._config.weather_entity];
    return `${this._activeId}|${this._showAlerts}|${a?.state || "0"}|${a?.last_updated || ""}|${w?.attributes?.temperature ?? ""}`;
  }

  _selectMode(id) {
    if (!id || id === this._activeId) return;
    this._activeId = id;
    this._coverFit = false;
    this._lastHeaderSig = "";
    this._updateHeader();
    this._updateNav();
    this._mountActiveMode();
  }

  _stepMode(dir) {
    const modes = this._config.modes;
    const next = (this._activeIndex() + dir + modes.length) % modes.length;
    this._selectMode(modes[next].id);
  }

  _unmountActiveMode() {
    const stage = this.shadowRoot?.getElementById("stage-inner");
    if (stage) stage.innerHTML = "";
    this._mountedEl = null;
    this._mountedId = null;
  }

  async _mountActiveMode(forceReload = false) {
    if (!this.shadowRoot || !this._config) return;
    const mode = this._activeMode();
    const stage = this.shadowRoot.getElementById("stage-inner");
    const loader = this.shadowRoot.getElementById("loader");
    const tagEl = this.shadowRoot.getElementById("stage-tag");
    const fitBtn = this.shadowRoot.getElementById("fit-btn");
    if (!stage) return;

    if (!forceReload && this._mountedId === mode.id) return;

    this._unmountActiveMode();
    this._mountedId = mode.id;

    if (tagEl) {
      tagEl.innerHTML = `<span class="tag-dot" style="background:${mode.accent}; box-shadow:0 0 7px ${mode.accent};"></span>${this._esc(mode.subtitle)}`;
      tagEl.style.borderColor = `${mode.accent}88`;
      tagEl.classList.toggle("top-mode", mode.kind === "weather_radar_card");
    }
    if (fitBtn) {
      fitBtn.style.display = mode.kind === "image" ? "inline-flex" : "none";
      fitBtn.classList.toggle("on", this._coverFit);
      fitBtn.title = this._coverFit ? "Switch to Full Fit" : "Switch to Zoom Fill";
    }
    if (loader) loader.classList.add("vis");

    const mountId = mode.id;

    if (mode.kind === "image") {
      const sep = mode.url.includes("?") ? "&" : "?";
      const src = `${mode.url}${sep}_ts=${this._refreshNonce}`;
      const img = document.createElement("img");
      img.className = `radar-img ${this._coverFit ? "cover" : "contain"}`;
      img.alt = mode.label;
      img.decoding = "async";
      img.addEventListener("load", () => {
        if (this._mountedId === mountId && loader) loader.classList.remove("vis");
      });
      img.addEventListener("error", () => {
        if (this._mountedId === mountId && loader) {
          loader.classList.remove("vis");
          stage.innerHTML = `<div class="err-box">FEED TEMPORARILY UNAVAILABLE<br/><span>Tap Refresh to retry ${this._esc(mode.label)}</span></div>`;
        }
      });
      img.src = src;
      stage.appendChild(img);
      this._mountedEl = img;
      return;
    }

    if (mode.kind === "iframe") {
      const iframe = document.createElement("iframe");
      iframe.className = "radar-iframe";
      iframe.setAttribute("frameborder", "0");
      iframe.setAttribute("allowfullscreen", "true");
      iframe.setAttribute("loading", "eager");
      iframe.addEventListener("load", () => {
        if (this._mountedId === mountId && loader) loader.classList.remove("vis");
      });
      iframe.src = mode.url;
      stage.appendChild(iframe);
      this._mountedEl = iframe;
      setTimeout(() => {
        if (this._mountedId === mountId && loader) loader.classList.remove("vis");
      }, 2800);
      return;
    }

    if (mode.kind === "weather_radar_card" && mode.card_config) {
      try {
        const helpers = await this._getHelpers();
        if (this._mountedId !== mountId) return;
        const cfg = JSON.parse(JSON.stringify(mode.card_config));
        const el = await helpers.createCardElement(cfg);
        if (this._mountedId !== mountId) return;
        el.className = "radar-child-card";
        el.style.width = "100%";
        el.style.height = "100%";
        el.style.display = "block";
        if (this._hass) el.hass = this._hass;
        stage.appendChild(el);
        this._mountedEl = el;
        // Ensure Leaflet / weather-radar-card sizes to full viewport while preserving Play/Pause timeline bar
        const fixSizing = () => {
          if (this._mountedId !== mountId || !el.shadowRoot) return;
          const card = el.shadowRoot.querySelector("ha-card");
          if (card) {
            card.style.height = "100%";
            card.style.borderRadius = "0";
            card.style.border = "none";
            card.style.background = "#02060f";
            card.style.display = "flex";
            card.style.flexDirection = "column";
          }
          const mapWrap = el.shadowRoot.querySelector("#map, .map-container, .leaflet-container");
          if (mapWrap) {
            mapWrap.style.flex = "1 1 auto";
            mapWrap.style.minHeight = "0";
            mapWrap.style.height = "auto";
          }
          window.dispatchEvent(new Event("resize"));
        };
        setTimeout(fixSizing, 180);
        setTimeout(() => {
          fixSizing();
          if (this._mountedId === mountId && loader) loader.classList.remove("vis");
        }, 750);
      } catch (err) {
        if (loader) loader.classList.remove("vis");
        stage.innerHTML = `<div class="err-box">UNABLE TO LOAD RADAR MAP<br/><span>${this._esc(err?.message || "Check weather-radar-card resource")}</span></div>`;
      }
    }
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
          padding: 13px 10px 12px 10px;
          border-radius: 22px;
          background:
            radial-gradient(circle at 50% 3%, rgba(0, 229, 255, 0.20), transparent 48%),
            radial-gradient(circle at 88% 94%, rgba(57, 255, 20, 0.10), rgba(6, 10, 20, 0.98) 68%);
          border: 1.5px solid rgba(0, 229, 255, 0.50);
          box-shadow: 0 0 26px rgba(0, 229, 255, 0.24), inset 0 0 28px rgba(0, 229, 255, 0.06);
          display: flex;
          flex-direction: column;
          gap: 9px;
          overflow: hidden;
        }
        .hdr {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 7px;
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
          color: #00e5ff;
          --mdc-icon-size: 21px;
          filter: drop-shadow(0 0 8px rgba(0, 229, 255, 0.85));
        }
        .title-txt {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 14.5px;
          font-weight: 800;
          letter-spacing: 1.5px;
          color: #e0f2fe;
          text-shadow: 0 0 12px rgba(0, 229, 255, 0.68);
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
        .pill.clickable {
          cursor: pointer;
        }
        .pill-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .alert-box {
          display: none;
          padding: 9px 11px;
          border-radius: 13px;
          background: rgba(56, 10, 22, 0.92);
          border: 1.5px solid rgba(255, 59, 92, 0.78);
          color: #ffe4e6;
          font-size: 12px;
          line-height: 1.38;
        }
        .alert-box.vis {
          display: block;
        }
        .alert-t {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 9.5px;
          font-weight: 800;
          color: #ff3b5c;
          letter-spacing: 0.7px;
          margin-bottom: 4px;
        }
        .stage {
          position: relative;
          width: 100%;
          height: clamp(370px, 54dvh, 620px);
          border-radius: 16px;
          background: #02060f;
          border: 1.5px solid rgba(0, 229, 255, 0.62);
          box-shadow: 0 0 22px rgba(0, 229, 255, 0.24), inset 0 0 18px rgba(0, 229, 255, 0.08);
          overflow: hidden;
          transition: height 0.2s ease;
        }
        .shell.expanded .stage {
          height: clamp(490px, 73dvh, 800px);
        }
        .stage-inner {
          width: 100%;
          height: 100%;
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .radar-img {
          width: 100%;
          height: 100%;
          display: block;
          user-select: none;
          -webkit-user-drag: none;
        }
        .radar-img.contain {
          object-fit: contain;
        }
        .radar-img.cover {
          object-fit: cover;
        }
        .radar-iframe {
          width: 100%;
          height: 100%;
          border: 0;
          display: block;
          background: #02060f;
        }
        .radar-child-card {
          width: 100%;
          height: 100%;
        }
        .loader {
          position: absolute;
          inset: 0;
          background: rgba(2, 6, 15, 0.78);
          display: none;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 10px;
          z-index: 6;
          pointer-events: none;
        }
        .loader.vis {
          display: flex;
        }
        .spinner {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: 2.5px solid rgba(0, 229, 255, 0.20);
          border-top-color: #00e5ff;
          animation: spin 0.8s linear infinite;
          box-shadow: 0 0 12px rgba(0, 229, 255, 0.45);
        }
        .loader-txt {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 1px;
          color: #7dd3fc;
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        .stage-ctrls {
          position: absolute;
          top: 8px;
          right: 8px;
          display: flex;
          align-items: center;
          gap: 6px;
          z-index: 8;
        }
        .hud-btn {
          appearance: none;
          cursor: pointer;
          height: 30px;
          padding: 0 9px;
          border-radius: 10px;
          background: rgba(4, 10, 22, 0.82);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          border: 1.5px solid rgba(0, 229, 255, 0.52);
          color: #e0f2fe;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 4px;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 8.5px;
          font-weight: 800;
          letter-spacing: 0.5px;
          --mdc-icon-size: 15px;
          -webkit-tap-highlight-color: transparent;
        }
        .hud-btn.on {
          border-color: rgba(57, 255, 20, 0.80);
          color: #39ff14;
          box-shadow: 0 0 10px rgba(57, 255, 20, 0.28);
        }
        .stage-tag {
          position: absolute;
          left: 8px;
          bottom: 8px;
          z-index: 7;
          pointer-events: none;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          border-radius: 999px;
          background: rgba(4, 10, 22, 0.80);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          border: 1px solid rgba(0, 229, 255, 0.55);
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 8.8px;
          font-weight: 800;
          letter-spacing: 0.6px;
          color: #e0f2fe;
          max-width: calc(100% - 140px);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .stage-tag.top-mode {
          bottom: auto;
          top: 14px;
        }
        .tag-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .err-box {
          padding: 24px 16px;
          text-align: center;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 11px;
          font-weight: 800;
          color: #ff9f1c;
          letter-spacing: 0.7px;
        }
        .err-box span {
          display: inline-block;
          margin-top: 6px;
          font-family: var(--ha-font-family-body), sans-serif;
          font-size: 12px;
          font-weight: 500;
          color: #94a3b8;
        }
        .stepper {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          width: 100%;
          padding: 1px;
        }
        .step-btn {
          appearance: none;
          cursor: pointer;
          padding: 9px 13px;
          border-radius: 12px;
          background: linear-gradient(145deg, rgba(10, 24, 44, 0.94), rgba(6, 12, 24, 0.98));
          border: 1.5px solid rgba(0, 229, 255, 0.55);
          box-shadow: 0 0 12px rgba(0, 229, 255, 0.16);
          color: #00e5ff;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.8px;
          white-space: nowrap;
          -webkit-tap-highlight-color: transparent;
        }
        .step-btn:active {
          transform: scale(0.96);
        }
        .dots-wrap {
          flex: 1;
          min-width: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          padding: 8px 6px;
          border-radius: 12px;
          background: rgba(8, 16, 32, 0.85);
          border: 1px solid rgba(0, 229, 255, 0.24);
        }
        .dot-btn {
          appearance: none;
          border: none;
          cursor: pointer;
          width: 9px;
          height: 9px;
          border-radius: 999px;
          padding: 0;
          background: rgba(148, 163, 184, 0.35);
          transition: width 0.16s ease, background 0.16s ease, box-shadow 0.16s ease;
        }
        .dot-btn.on {
          width: 24px;
        }
        .grid-wrap {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .shell.expanded .grid-wrap {
          display: none;
        }
        .sec-lbl {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 3px;
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 1px;
        }
        .sec-l { color: #00e5ff; }
        .sec-r { color: #7dd3fc; opacity: 0.85; }
        .mode-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 7px;
          padding: 2px;
        }
        .mode-btn {
          appearance: none;
          cursor: pointer;
          border-radius: 14px;
          padding: 10px 6px 9px 6px;
          background: linear-gradient(145deg, rgba(11, 20, 38, 0.92), rgba(6, 11, 22, 0.98));
          border: 1.5px solid rgba(148, 163, 184, 0.22);
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
          transition: transform 0.12s ease, border-color 0.16s ease, box-shadow 0.16s ease;
          -webkit-tap-highlight-color: transparent;
          min-width: 0;
        }
        .mode-btn:active {
          transform: scale(0.97);
        }
        .m-ico {
          --mdc-icon-size: 20px;
          color: #94a3b8;
        }
        .m-lbl {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 9.8px;
          font-weight: 800;
          letter-spacing: 0.4px;
          color: #f8fafc;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 100%;
        }
        .m-sub {
          font-family: 'Orbitron', var(--ha-font-family-body), sans-serif;
          font-size: 8.2px;
          font-weight: 700;
          letter-spacing: 0.4px;
          color: #94a3b8;
          white-space: nowrap;
        }
        .shell.aurora-theme {
          background:
            radial-gradient(circle at 22% 4%, rgba(57, 255, 20, 0.22), transparent 46%),
            radial-gradient(circle at 82% 10%, rgba(192, 132, 252, 0.22), transparent 48%),
            radial-gradient(circle at 50% 96%, rgba(0, 229, 255, 0.14), rgba(5, 9, 19, 0.98) 68%);
          border-color: rgba(57, 255, 20, 0.52);
          box-shadow: 0 0 28px rgba(57, 255, 20, 0.22), 0 0 18px rgba(192, 132, 252, 0.16), inset 0 0 28px rgba(57, 255, 20, 0.06);
        }
        .shell.aurora-theme .title-ico {
          color: #39ff14;
          filter: drop-shadow(0 0 9px rgba(57, 255, 20, 0.85));
        }
        .shell.aurora-theme .title-txt {
          color: #ecfdf5;
          text-shadow: 0 0 12px rgba(57, 255, 20, 0.65), 0 0 20px rgba(0, 229, 255, 0.40);
        }
        .shell.aurora-theme .stage {
          border-color: rgba(57, 255, 20, 0.55);
          box-shadow: 0 0 22px rgba(57, 255, 20, 0.20), inset 0 0 18px rgba(192, 132, 252, 0.10);
        }
        .shell.aurora-theme .alert-box {
          background: rgba(8, 22, 34, 0.94);
          border-color: rgba(57, 255, 20, 0.62);
          color: #e2e8f0;
        }
        .shell.aurora-theme .alert-t {
          color: #39ff14;
        }
      </style>
      <div class="shell ${this._config.theme === "aurora" ? "aurora-theme" : ""}" id="shell">
        <div class="hdr" id="hdr">
          <div class="title-row">
            <ha-icon class="title-ico" icon="${this._esc(this._config.title_icon)}"></ha-icon>
            <span class="title-txt">${this._esc(this._config.title)}</span>
          </div>
          <div class="pills" id="pills"></div>
        </div>
        <div class="alert-box" id="alert-box"></div>
        <div class="stage" id="stage">
          <div class="stage-inner" id="stage-inner"></div>
          <div class="loader" id="loader">
            <div class="spinner"></div>
            <div class="loader-txt">${this._esc(this._config.loading_text)}</div>
          </div>
          <div class="stage-ctrls">
            <button class="hud-btn" id="fit-btn" type="button" title="Toggle Fit / Fill">
              <ha-icon icon="mdi:fit-to-screen-outline"></ha-icon>
              <span>FILL</span>
            </button>
            <button class="hud-btn" id="refresh-btn" type="button" title="Refresh Feed">
              <ha-icon icon="mdi:refresh"></ha-icon>
            </button>
            <button class="hud-btn" id="expand-btn" type="button" title="Expand Viewport">
              <ha-icon icon="mdi:arrow-expand"></ha-icon>
              <span id="expand-lbl">MAX</span>
            </button>
          </div>
          <div class="stage-tag" id="stage-tag"></div>
        </div>
        <div class="stepper" id="stepper">
          <button class="step-btn" id="prev-btn" type="button">&lsaquo; PREV</button>
          <div class="dots-wrap" id="dots"></div>
          <button class="step-btn" id="next-btn" type="button">NEXT &rsaquo;</button>
        </div>
        <div class="grid-wrap">
          <div class="sec-lbl">
            <span class="sec-l">${this._esc(this._config.section_label)}</span>
            <span class="sec-r">${this._config.modes.length} SOURCES</span>
          </div>
          <div class="mode-grid" id="mode-grid"></div>
        </div>
      </div>
    `;

    const shell = this.shadowRoot.getElementById("shell");
    const stage = this.shadowRoot.getElementById("stage");
    const hdr = this.shadowRoot.getElementById("hdr");
    const stepper = this.shadowRoot.getElementById("stepper");

    this.shadowRoot.getElementById("prev-btn").addEventListener("click", () => this._stepMode(-1));
    this.shadowRoot.getElementById("next-btn").addEventListener("click", () => this._stepMode(1));

    this.shadowRoot.getElementById("refresh-btn").addEventListener("click", () => {
      this._refreshNonce = Date.now();
      this._mountActiveMode(true);
    });

    this.shadowRoot.getElementById("fit-btn").addEventListener("click", () => {
      const mode = this._activeMode();
      if (mode.kind !== "image") return;
      this._coverFit = !this._coverFit;
      const fitBtn = this.shadowRoot.getElementById("fit-btn");
      fitBtn.classList.toggle("on", this._coverFit);
      fitBtn.querySelector("span").textContent = this._coverFit ? "FIT" : "FILL";
      if (this._mountedEl && this._mountedEl.tagName === "IMG") {
        this._mountedEl.className = `radar-img ${this._coverFit ? "cover" : "contain"}`;
      }
    });

    this.shadowRoot.getElementById("expand-btn").addEventListener("click", () => {
      this._expanded = !this._expanded;
      shell.classList.toggle("expanded", this._expanded);
      const expBtn = this.shadowRoot.getElementById("expand-btn");
      expBtn.classList.toggle("on", this._expanded);
      this.shadowRoot.getElementById("expand-lbl").textContent = this._expanded ? "GRID" : "MAX";
      setTimeout(() => window.dispatchEvent(new Event("resize")), 220);
    });

    // Swipe handler: active on stage ONLY for image loops (never hijacks Leaflet/Windy pan),
    // and always active on header + stepper strip for all 6 modes!
    const bindSwipe = (el, allowInteractive) => {
      el.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1) return;
        if (!allowInteractive && this._activeMode().kind !== "image") return;
        this._touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
      }, { passive: true });
      el.addEventListener("touchend", (e) => {
        if (!this._touchStart || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - this._touchStart.x;
        const dy = e.changedTouches[0].clientY - this._touchStart.y;
        const dt = Date.now() - this._touchStart.t;
        this._touchStart = null;
        if (dt < 550 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
          this._stepMode(dx < 0 ? 1 : -1);
        }
      }, { passive: true });
    };

    bindSwipe(stage, false);
    bindSwipe(hdr, true);
    bindSwipe(stepper, true);

    this._rendered = true;
    this._updateHeader();
    this._updateNav();
    this._mountActiveMode();
  }

  _updateHeader() {
    if (!this._rendered || !this.shadowRoot || !this._config) return;
    const mode = this._activeMode();
    const idx = this._activeIndex() + 1;
    const total = this._config.modes.length;

    const pill = (col, text, extraAttr = "") => `
      <span class="pill ${extraAttr ? "clickable" : ""}" ${extraAttr}
        style="background:${col}1c; border:1.5px solid ${col}78; color:${col}; box-shadow:0 0 10px ${col}24;">
        <span class="pill-dot" style="background:${col}; box-shadow:0 0 6px ${col};"></span>
        ${this._esc(text)}
      </span>
    `;

    const pillsEl = this.shadowRoot.getElementById("pills");
    const alertBox = this.shadowRoot.getElementById("alert-box");

    if (this._config.header_mode === "aurora") {
      const pState = this._hass?.states?.[this._config.aurora_entity];
      const bState = this._hass?.states?.[this._config.aurora_alert_entity];
      const pctNum = Number.parseFloat(pState?.state);
      const hasPct = Number.isFinite(pctNum);
      const pct = hasPct ? Math.round(pctNum) : null;
      const isAlert = bState?.state === "on" || (hasPct && pctNum >= 20);
      const isWatch = !isAlert && hasPct && pctNum >= 5;
      const statusCol = isAlert ? "#39ff14" : isWatch ? "#ff9f1c" : "#00e5ff";
      const statusTxt = isAlert
        ? `ALERT · ${pct ?? 0}%`
        : isWatch
          ? `WATCH · ${pct}%`
          : `VIS ${pct !== null ? `${pct}%` : "--"}`;
      const rightTxt = `${this._config.aurora_lat_label} · ${idx}/${total}`;

      pillsEl.innerHTML =
        pill(mode.accent, mode.label) +
        pill(statusCol, statusTxt, 'id="alert-pill"') +
        pill("#c084fc", rightTxt);

      const infoPill = this.shadowRoot.getElementById("alert-pill");
      if (infoPill) {
        infoPill.addEventListener("click", () => {
          this._showAlerts = !this._showAlerts;
          this._updateHeader();
        });
      }

      if (this._showAlerts) {
        const stateLbl = isAlert ? "ACTIVE AURORA ALERT" : isWatch ? "ELEVATED GEOMAGNETIC WATCH" : "QUIET GEOMAGNETIC CONDITIONS";
        alertBox.innerHTML =
          `<div class="alert-t">NOAA OVATION · ${this._esc(this._config.aurora_lat_label)} VISIBILITY</div>` +
          `<div><strong>${stateLbl}</strong> — Local visibility probability: <strong>${pct !== null ? `${pct}%` : "Unavailable"}</strong></div>` +
          `<div style="margin-top:4px; color:#94a3b8; font-size:11px;">Gulf Coast (~30°N) typically requires G4–G5 severe geomagnetic storms (Kp 8–9) with strong southward Bz for low-horizon aurora glow.</div>`;
        alertBox.classList.add("vis");
      } else {
        alertBox.classList.remove("vis");
      }
      return;
    }

    const aState = this._hass?.states?.[this._config.alerts_entity];
    const alertCount = Number.parseInt(aState?.state, 10) || 0;
    const alertsArr = Array.isArray(aState?.attributes?.Alerts) ? aState.attributes.Alerts : [];
    const alertCol = alertCount > 0 ? "#ff3b5c" : "#39ff14";
    const alertTxt = alertCount > 0 ? `${alertCount} NWS ALERT${alertCount > 1 ? "S" : ""}` : "ALL CLEAR";

    const wState = this._hass?.states?.[this._config.weather_entity];
    const temp = wState?.attributes?.temperature;
    const rightTxt = Number.isFinite(Number(temp)) ? `${Math.round(Number(temp))}°F · ${idx}/${total}` : `RADAR ${idx}/${total}`;

    pillsEl.innerHTML =
      pill(mode.accent, mode.label) +
      pill(alertCol, alertTxt, alertCount > 0 ? 'id="alert-pill"' : "") +
      pill("#7dd3fc", rightTxt);

    const alertPill = this.shadowRoot.getElementById("alert-pill");
    if (alertPill) {
      alertPill.addEventListener("click", () => {
        this._showAlerts = !this._showAlerts;
        this._updateHeader();
      });
    }

    if (alertCount > 0 && this._showAlerts) {
      const lines = alertsArr.slice(0, 3).map((al) => {
        const ev = al.Event || al.event || "Weather Advisory";
        const hl = al.Headline || al.headline || "";
        return `<div><strong>${this._esc(ev)}</strong>${hl ? ` — ${this._esc(hl)}` : ""}</div>`;
      });
      alertBox.innerHTML = `<div class="alert-t">ACTIVE NWS ALERTS (${alertCount})</div>${lines.join("") || "Active advisory in area."}`;
      alertBox.classList.add("vis");
    } else {
      alertBox.classList.remove("vis");
    }
  }

  _updateNav() {
    if (!this._rendered || !this.shadowRoot || !this._config) return;
    const active = this._activeId;

    const dotsEl = this.shadowRoot.getElementById("dots");
    dotsEl.innerHTML = this._config.modes
      .map((m) => {
        const on = m.id === active;
        const st = on ? `background:${m.accent}; box-shadow:0 0 8px ${m.accent};` : "";
        return `<button class="dot-btn ${on ? "on" : ""}" type="button" data-mode="${this._esc(m.id)}" aria-label="${this._esc(m.label)}" style="${st}"></button>`;
      })
      .join("");

    dotsEl.querySelectorAll(".dot-btn").forEach((b) => {
      b.addEventListener("click", () => this._selectMode(b.dataset.mode));
    });

    const gridEl = this.shadowRoot.getElementById("mode-grid");
    gridEl.innerHTML = this._config.modes
      .map((m) => {
        const on = m.id === active;
        const st = on
          ? `background:linear-gradient(145deg, ${m.accent}30, rgba(7,14,28,0.96)); border-color:${m.accent}d0; box-shadow:0 0 16px ${m.accent}3a, inset 0 0 14px ${m.accent}18;`
          : `border-color:${m.accent}36;`;
        return `
          <button class="mode-btn" type="button" data-mode="${this._esc(m.id)}" style="${st}">
            <ha-icon class="m-ico" icon="${this._esc(m.icon)}" style="color:${on ? m.accent : "#cbd5e1"}; ${on ? `filter:drop-shadow(0 0 6px ${m.accent});` : ""}"></ha-icon>
            <span class="m-lbl">${this._esc(m.label)}</span>
            <span class="m-sub" style="color:${on ? m.accent : "#94a3b8"};">${on ? "• LIVE" : this._esc(m.short)}</span>
          </button>
        `;
      })
      .join("");

    gridEl.querySelectorAll(".mode-btn").forEach((b) => {
      b.addEventListener("click", () => this._selectMode(b.dataset.mode));
    });
  }
}

if (!customElements.get("neon-radar-hud-card")) {
  customElements.define("neon-radar-hud-card", NeonRadarHudCard);
}
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "neon-radar-hud-card")) {
  window.customCards.push({
    type: "neon-radar-hud-card",
    name: "Neon Radar HUD Card",
    description: "Unified Neon Cyberpunk multi-source weather radar & satellite HUD with maximized viewport.",
  });
}
