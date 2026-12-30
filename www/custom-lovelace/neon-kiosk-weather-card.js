/**
 * neon-kiosk-weather-card.js (v1.0.0)
 * Fullscreen 1280x800 zero-scroll landscape Neon HUD Weather & RainViewer Radar dashboard.
 * - Matches mobile weather_chart_popup telemetry (8-tile atmospheric matrix + weather-forecast-card + outlook)
 * - Built-in FORECAST | RADAR top-bar toggle (on-demand RainViewer radar mount/teardown to protect 2GB tablet RAM)
 * - Automatic per-kiosk HOME return via sessionStorage ('neon_kiosk_home_path')
 */

const WEATHER_CARD_VERSION = "1.0.1";

class NeonKioskWeatherCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._hass = null;
    this._built = false;
    this._mode = "forecast"; // 'forecast' | 'radar'
    this._forecastCard = null;
    this._radarCard = null;
    this._helpersPromise = null;
    this._lastSig = "";
  }

  static getStubConfig() {
    return {
      weather_entity: "weather.msn_weather",
      home_path: "/dashboard-test/kiosk-den",
    };
  }

  setConfig(config) {
    if (!config) throw new Error("Missing configuration");
    this._config = {
      title: config.title || "WEATHER · NEON HUD",
      home_path: config.home_path || "/dashboard-test/kiosk-den",
      calendar_path: config.calendar_path || "/dashboard-test/kiosk-calendar",
      weather_entity: config.weather_entity || "weather.msn_weather",
      temperature_entity: config.temperature_entity || "sensor.outside_recent_temperature",
      msn_temp_entity: config.msn_temp_entity || "sensor.msn_weather_temperature",
      dew_point_entity: config.dew_point_entity || "sensor.msn_weather_dew_point",
      wind_speed_entity: config.wind_speed_entity || "sensor.msn_weather_wind_speed",
      uv_entity: config.uv_entity || "sensor.msn_weather_uv_index",
      humidity_entity: config.humidity_entity || "sensor.msn_weather_humidity",
      feels_like_entity: config.feels_like_entity || "sensor.msn_weather_apparent_temperature",
      rain_24h_entity: config.rain_24h_entity || "sensor.home_precipitation_last_24_hours",
      rain_avg_entity: config.rain_avg_entity || "sensor.msn_weather_climate_avg_precipitation",
      pressure_entity: config.pressure_entity || "sensor.msn_weather_pressure",
      sun_entity: config.sun_entity || "sun.sun",
      daylight_entity: config.daylight_entity || "sensor.msn_weather_daylight",
      alerts_entity: config.alerts_entity || "sensor.nws_alerts_alerts",
      aqi_entity: config.aqi_entity || "sensor.aqi_today",
      pollen_entity: config.pollen_entity || "sensor.pollen_today",
      radar: config.radar || {
        center_latitude: 30.7749,
        center_longitude: -89.7693,
        zoom_level: 7,
        data_source: "RainViewer",
      },
    };
    this._built = false;
    this._lastSig = "";
    if (this._hass) this._renderShell();
  }

  disconnectedCallback() {
    this._teardownRadar();
  }

  getCardSize() {
    return 12;
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!this._built) {
      this._renderShell();
      return;
    }
    if (this._forecastCard) this._forecastCard.hass = hass;
    if (this._radarCard) this._radarCard.hass = hass;

    const sig = this._computeSig();
    if (sig !== this._lastSig) {
      this._lastSig = sig;
      this._updateLiveDOM();
    }
  }

  _st(id) {
    return id && this._hass && this._hass.states ? this._hass.states[id] : null;
  }

  _computeSig() {
    const c = this._config;
    const ids = [
      c.weather_entity,
      c.temperature_entity,
      c.msn_temp_entity,
      c.dew_point_entity,
      c.wind_speed_entity,
      c.uv_entity,
      c.humidity_entity,
      c.feels_like_entity,
      c.rain_24h_entity,
      c.rain_avg_entity,
      c.pressure_entity,
      c.sun_entity,
      c.daylight_entity,
      c.alerts_entity,
      c.aqi_entity,
      c.pollen_entity,
    ];
    let sig = `${this._mode}|`;
    ids.forEach((id) => {
      const s = this._st(id);
      if (!s) sig += `${id}:?;`;
      else sig += `${id}:${s.state}/${s.last_updated};`;
    });
    return sig;
  }

  _navigate(path) {
    if (!path) return;
    this._teardownRadar();
    window.history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { bubbles: true, composed: true }));
  }

  _goHome() {
    let dest = this._config.home_path;
    try {
      dest = sessionStorage.getItem("neon_kiosk_home_path") || this._config.home_path;
    } catch (_) {}
    this._navigate(dest);
  }

  _openMoreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", {
        bubbles: true,
        composed: true,
        detail: { entityId },
      })
    );
  }

  async _getHelpers() {
    if (!this._helpersPromise) this._helpersPromise = window.loadCardHelpers();
    return this._helpersPromise;
  }

  async _mountForecastCard() {
    const slot = this.shadowRoot.getElementById("forecast-slot");
    if (!slot || this._forecastCard) return;
    try {
      const helpers = await this._getHelpers();
      const c = this._config;
      const el = await helpers.createCardElement({
        type: "custom:weather-forecast-card",
        entity: c.weather_entity,
        temperature_entity: c.temperature_entity,
        show_current: true,
        show_forecast: true,
        default_forecast: "daily",
        show_condition_effects: true,
        icons_path: "/local/weather_icons/animated/",
        tap_action: { action: "more-info" },
        forecast: {
          mode: "chart",
          show_sun_times: true,
          default_chart_attribute: "temperature_and_precipitation",
          extra_attribute: "precipitation_probability",
          scroll_to_selected: false,
          use_color_thresholds: true,
          show_attribute_selector: true,
          temperature_precision: 0,
        },
        forecast_action: {
          tap_action: { action: "toggle-forecast" },
          hold_action: { action: "select-forecast-attribute" },
        },
        current: {
          secondary_info_attribute: "humidity",
        },
      });
      el.style.display = "block";
      el.style.width = "100%";
      el.style.height = "100%";
      el.hass = this._hass;
      slot.innerHTML = "";
      slot.appendChild(el);
      this._forecastCard = el;
    } catch (err) {
      console.error("[neon-kiosk-weather-card] Forecast mount error:", err);
    }
  }

  async _mountRadarCard() {
    const slot = this.shadowRoot.getElementById("radar-slot");
    if (!slot || this._radarCard) return;
    try {
      const helpers = await this._getHelpers();
      const rCfg = this._config.radar || {};
      const el = await helpers.createCardElement({
        type: "custom:weather-radar-card",
        show_range: true,
        show_recenter: true,
        square_map: false,
        theme_mode: "dark",
        zoom_level: rCfg.zoom_level || 7,
        data_source: rCfg.data_source || "RainViewer",
        center_latitude: rCfg.center_latitude || 30.7749,
        center_longitude: rCfg.center_longitude || -89.7693,
        markers: [
          {
            entity: "person.darren",
            icon: "entity_picture",
            track: "entity",
          },
        ],
      });
      el.style.display = "block";
      el.style.width = "100%";
      el.style.height = "100%";
      el.hass = this._hass;
      slot.innerHTML = "";
      slot.appendChild(el);
      this._radarCard = el;
    } catch (err) {
      console.error("[neon-kiosk-weather-card] Radar mount error:", err);
    }
  }

  _teardownRadar() {
    if (this._radarCard) {
      try {
        this._radarCard.remove();
      } catch (_) {}
      this._radarCard = null;
    }
    const slot = this.shadowRoot && this.shadowRoot.getElementById("radar-slot");
    if (slot) slot.innerHTML = "";
  }

  _setMode(mode) {
    if (this._mode === mode) return;
    this._mode = mode;
    if (mode === "radar") {
      this._mountRadarCard();
    } else {
      this._teardownRadar();
    }
    this._lastSig = "";
    this._updateLiveDOM();
  }

  _renderShell() {
    const c = this._config;
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          width: 100%;
          height: 100dvh;
          max-height: 100dvh;
          overflow: hidden;
          background: #060a14;
          color: #e2e8f0;
          font-family: 'Orbitron', var(--ha-font-family-body, system-ui), sans-serif;
          user-select: none;
          -webkit-user-select: none;
          -webkit-tap-highlight-color: transparent;
          box-sizing: border-box;
        }
        *, *::before, *::after { box-sizing: border-box; }

        .shell {
          display: flex;
          flex-direction: column;
          width: 100%;
          height: 100%;
          background:
            radial-gradient(circle at 12% 8%, rgba(0, 229, 255, 0.14), transparent 44%),
            radial-gradient(circle at 88% 92%, rgba(168, 85, 247, 0.12), #060a14 62%);
          overflow: hidden;
        }

        /* ── TOP BAR (56px) ── */
        .topbar {
          flex: 0 0 56px;
          height: 56px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 12px;
          background: rgba(8, 13, 24, 0.96);
          border-bottom: 1.5px solid rgba(0, 229, 255, 0.28);
          gap: 10px;
          z-index: 10;
        }
        .left-grp, .right-grp {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .nav-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 13px;
          border-radius: 11px;
          background: rgba(0, 229, 255, 0.14);
          border: 1.5px solid rgba(0, 229, 255, 0.72);
          color: #e0f2fe;
          font-family: inherit;
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.8px;
          cursor: pointer;
          white-space: nowrap;
        }
        .nav-btn:active { transform: scale(0.96); }
        .nav-btn ha-icon { --mdc-icon-size: 17px; color: #00e5ff; }
        .nav-btn.sub {
          background: rgba(15, 23, 42, 0.92);
          border-color: rgba(148, 163, 184, 0.34);
          color: #cbd5e1;
        }
        .nav-btn.sub ha-icon { color: #f472b6; }

        .title-row {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          margin: 0 4px;
        }
        .title-row ha-icon { --mdc-icon-size: 20px; color: #00e5ff; filter: drop-shadow(0 0 7px #00e5ff); }
        .title-txt {
          font-size: 13px;
          font-weight: 800;
          letter-spacing: 1.3px;
          color: #e0f2fe;
          text-shadow: 0 0 10px rgba(0, 229, 255, 0.5);
          white-space: nowrap;
        }

        .mode-switch {
          display: inline-flex;
          background: rgba(15, 23, 42, 0.92);
          border: 1px solid rgba(0, 229, 255, 0.36);
          border-radius: 999px;
          padding: 3px;
          gap: 2px;
        }
        .mode-btn {
          border: none;
          background: transparent;
          color: #94a3b8;
          font-family: inherit;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.8px;
          padding: 6px 13px;
          border-radius: 999px;
          cursor: pointer;
          white-space: nowrap;
        }
        .mode-btn.active {
          background: rgba(0, 229, 255, 0.22);
          color: #ffffff;
          box-shadow: 0 0 12px rgba(0, 229, 255, 0.35), inset 0 0 0 1px rgba(0, 229, 255, 0.65);
        }

        .meta-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 11px;
          border-radius: 999px;
          background: rgba(0, 229, 255, 0.12);
          border: 1.5px solid rgba(0, 229, 255, 0.5);
          color: #7eeeff;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.5px;
          white-space: nowrap;
          cursor: pointer;
        }
        .meta-pill.purple { background: rgba(192, 132, 252, 0.12); border-color: rgba(192, 132, 252, 0.55); color: #e9d5ff; }
        .meta-pill.green  { background: rgba(57, 255, 20, 0.12); border-color: rgba(57, 255, 20, 0.55); color: #86ff6b; }
        .meta-pill.amber  { background: rgba(255, 159, 28, 0.16); border-color: rgba(255, 159, 28, 0.72); color: #ffcf70; }
        .meta-pill.red    { background: rgba(255, 59, 92, 0.22); border-color: #ff3b5c; color: #ff9cb0; box-shadow: 0 0 14px rgba(255, 59, 92, 0.45); }
        .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; box-shadow: 0 0 7px currentColor; }

        /* ── STAGE (744px) ── */
        .stage {
          position: relative;
          flex: 1 1 auto;
          min-height: 0;
          width: 100%;
          overflow: hidden;
        }
        .pane {
          position: absolute;
          inset: 0;
          display: none;
          width: 100%;
          height: 100%;
        }
        .pane.active { display: flex; }

        /* ── FORECAST 2-COLUMN LANDSCAPE GRID ── */
        .forecast-grid {
          display: grid;
          grid-template-columns: 1.38fr 1fr;
          gap: 14px;
          width: 100%;
          height: 100%;
          padding: 12px 14px;
          overflow: hidden;
        }
        .col-left, .col-right {
          display: flex;
          flex-direction: column;
          gap: 12px;
          min-height: 0;
          min-width: 0;
          height: 100%;
        }
        .chart-frame {
          flex: 1 1 auto;
          min-height: 0;
          border-radius: 18px;
          background: linear-gradient(160deg, rgba(8, 22, 42, 0.90), rgba(5, 9, 22, 0.96));
          border: 1.5px solid rgba(0, 229, 255, 0.44);
          box-shadow: 0 0 20px rgba(0, 229, 255, 0.14), inset 0 0 24px rgba(168, 85, 247, 0.07);
          padding: 10px 12px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          --primary-color: #00e5ff;
          --accent-color: #00e5ff;
          --ha-card-background: transparent;
          --ha-card-border-width: 0px;
          --ha-card-box-shadow: none;
          --primary-text-color: #f0f9ff;
          --secondary-text-color: #94a3b8;
        }
        #forecast-slot {
          flex: 1 1 auto;
          min-height: 0;
          width: 100%;
          height: 100%;
          overflow: hidden;
        }
        .outlook-card {
          flex: 0 0 auto;
          border-radius: 16px;
          background: linear-gradient(145deg, rgba(10, 22, 40, 0.92), rgba(7, 11, 24, 0.96));
          border: 1.5px solid rgba(0, 229, 255, 0.34);
          padding: 12px 15px;
          display: flex;
          flex-direction: column;
          gap: 6px;
          cursor: pointer;
        }
        .outlook-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .outlook-lbl {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.8px;
          color: #7dd3fc;
        }
        .outlook-lbl ha-icon { --mdc-icon-size: 18px; color: #00e5ff; }
        .outlook-baro { font-size: 10px; font-weight: 700; color: #c084fc; white-space: nowrap; }
        .outlook-body {
          font-family: var(--ha-font-family-body, system-ui), sans-serif;
          font-size: 13.5px;
          line-height: 1.42;
          color: #e2e8f0;
          display: -webkit-box;
          -webkit-line-clamp: 3;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .outlook-foot {
          display: flex;
          justify-content: space-between;
          padding-top: 6px;
          border-top: 1px solid rgba(0, 229, 255, 0.16);
          font-size: 9px;
          font-weight: 700;
          letter-spacing: 0.5px;
          color: #64748b;
        }

        /* ── RIGHT COLUMN: 2x4 ATMOSPHERIC TELEMETRY MATRIX ── */
        .matrix {
          flex: 1 1 auto;
          min-height: 0;
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          grid-template-rows: repeat(4, minmax(0, 1fr));
          gap: 10px;
        }
        .tile {
          border-radius: 16px;
          background: rgba(8, 16, 32, 0.92);
          border: 1.5px solid rgba(0, 229, 255, 0.35);
          padding: 10px 14px;
          display: flex;
          align-items: center;
          gap: 12px;
          cursor: pointer;
          transition: transform 0.1s, border-color 0.2s;
          min-width: 0;
        }
        .tile:active { transform: scale(0.97); }
        .tile-ico {
          width: 44px;
          height: 44px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex: 0 0 44px;
          background: rgba(0, 229, 255, 0.12);
          border: 1px solid rgba(0, 229, 255, 0.45);
        }
        .tile-ico ha-icon { --mdc-icon-size: 24px; }
        .tile-text { min-width: 0; flex: 1; }
        .tile-val {
          font-size: 21px;
          font-weight: 900;
          color: #f8fafc;
          line-height: 1.1;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }
        .tile-sub {
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.6px;
          margin-top: 4px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .env-strip {
          flex: 0 0 auto;
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
        }
        .env-chip {
          border-radius: 13px;
          background: rgba(8, 16, 32, 0.92);
          border: 1.5px solid rgba(148, 163, 184, 0.3);
          padding: 9px 10px;
          text-align: center;
          cursor: pointer;
        }
        .env-chip:active { transform: scale(0.97); }
        .env-k { font-size: 8.5px; font-weight: 800; letter-spacing: 0.7px; color: #94a3b8; }
        .env-v { font-size: 12.5px; font-weight: 900; color: #f8fafc; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        /* ── RADAR FULL-BLEED PANE ── */
        .radar-wrap {
          width: 100%;
          height: 100%;
          padding: 10px 12px;
          display: flex;
        }
        #radar-slot {
          flex: 1 1 auto;
          width: 100%;
          height: 100%;
          border-radius: 16px;
          overflow: hidden;
          border: 1.5px solid rgba(0, 229, 255, 0.45);
          background: #080d18;
        }

        @media (max-width: 1150px) {
          .topbar { padding: 0 8px; gap: 6px; }
          .title-txt { font-size: 11px; letter-spacing: 0.7px; }
          .meta-pill { padding: 5px 8px; font-size: 8.5px; }
          .nav-btn { padding: 0 9px; font-size: 9.5px; height: 34px; }
          .tile-val { font-size: 17px; }
          .tile-ico { width: 36px; height: 36px; flex: 0 0 36px; }
        }
      </style>

      <div class="shell">
        <div class="topbar">
          <div class="left-grp">
            <button class="nav-btn" id="btn-home"><ha-icon icon="mdi:home-floor-a"></ha-icon><span>← HOME</span></button>
            <div class="title-row">
              <ha-icon icon="mdi:weather-lightning-rainy"></ha-icon>
              <span class="title-txt">${c.title}</span>
            </div>
            <div class="mode-switch">
              <button class="mode-btn active" id="btn-forecast">FORECAST</button>
              <button class="mode-btn" id="btn-radar">RADAR</button>
            </div>
          </div>
          <div class="right-grp">
            <div class="meta-pill" id="pill-cond"><span class="dot"></span><span id="txt-cond">--</span></div>
            <div class="meta-pill purple" id="pill-baro"><span class="dot"></span><span id="txt-baro">-- inHg</span></div>
            <div class="meta-pill green" id="pill-alerts"><span class="dot"></span><span id="txt-alerts">NWS CLEAR</span></div>
            <button class="nav-btn sub" id="btn-cal"><ha-icon icon="mdi:calendar-month"></ha-icon><span>CALENDAR</span></button>
          </div>
        </div>

        <div class="stage">
          <!-- FORECAST PANE -->
          <div class="pane active" id="pane-forecast">
            <div class="forecast-grid">
              <div class="col-left">
                <div class="chart-frame">
                  <div id="forecast-slot"></div>
                </div>
                <div class="outlook-card" id="card-outlook">
                  <div class="outlook-head">
                    <span class="outlook-lbl"><ha-icon icon="mdi:chart-timeline-variant-shimmer"></ha-icon><span id="out-head">OUTLOOK</span></span>
                    <span class="outlook-baro" id="out-baro"></span>
                  </div>
                  <div class="outlook-body" id="out-body">Loading local forecast briefing...</div>
                  <div class="outlook-foot">
                    <span>TAP CHART: DAILY &#8644; HOURLY</span>
                    <span>HOLD CHART: SWITCH METRIC</span>
                  </div>
                </div>
              </div>

              <div class="col-right">
                <div class="matrix" id="matrix-grid"></div>
                <div class="env-strip" id="env-strip"></div>
              </div>
            </div>
          </div>

          <!-- RADAR PANE -->
          <div class="pane" id="pane-radar">
            <div class="radar-wrap">
              <div id="radar-slot"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    const r = this.shadowRoot;
    r.getElementById("btn-home").addEventListener("click", () => this._goHome());
    r.getElementById("btn-cal").addEventListener("click", () => this._navigate(c.calendar_path));
    r.getElementById("btn-forecast").addEventListener("click", () => this._setMode("forecast"));
    r.getElementById("btn-radar").addEventListener("click", () => this._setMode("radar"));
    r.getElementById("pill-cond").addEventListener("click", () => this._openMoreInfo(c.weather_entity));
    r.getElementById("pill-baro").addEventListener("click", () => this._openMoreInfo(c.pressure_entity));
    r.getElementById("pill-alerts").addEventListener("click", () => this._openMoreInfo(c.alerts_entity));
    r.getElementById("card-outlook").addEventListener("click", () => this._openMoreInfo(c.msn_temp_entity));

    this._built = true;
    this._mountForecastCard();
    this._lastSig = this._computeSig();
    this._updateLiveDOM();
  }

  _updateLiveDOM() {
    if (!this._built || !this._hass) return;
    const r = this.shadowRoot;
    const c = this._config;

    const isFc = this._mode === "forecast";
    r.getElementById("btn-forecast").classList.toggle("active", isFc);
    r.getElementById("btn-radar").classList.toggle("active", !isFc);
    r.getElementById("pane-forecast").classList.toggle("active", isFc);
    r.getElementById("pane-radar").classList.toggle("active", !isFc);

    const wEnt = this._st(c.weather_entity);
    const w = (wEnt && wEnt.attributes) || {};
    const pEnt = this._st(c.pressure_entity);
    const tEnt = this._st(c.msn_temp_entity);
    const alertsEnt = this._st(c.alerts_entity);

    // Top pills
    const rawCond = (w.condition_text || (wEnt && wEnt.state) || "CLEAR").toUpperCase();
    const flRaw = parseFloat(w.apparent_temperature);
    r.getElementById("txt-cond").textContent = Number.isFinite(flRaw) ? `${rawCond} · ${Math.round(flRaw)}°` : rawCond;

    const pVal = pEnt ? parseFloat(pEnt.state) : NaN;
    const pTrend = ((pEnt && pEnt.attributes && pEnt.attributes.trend) || "").toLowerCase();
    const pArrow = pTrend.includes("increas") ? "↗" : pTrend.includes("decreas") ? "↘" : "→";
    r.getElementById("txt-baro").textContent = Number.isFinite(pVal) ? `${pVal.toFixed(2)} inHg ${pArrow}` : "-- inHg";

    const alertCnt = alertsEnt ? parseInt(alertsEnt.state, 10) || 0 : 0;
    const pAlerts = r.getElementById("pill-alerts");
    pAlerts.className = `meta-pill ${alertCnt > 0 ? "red" : "green"}`;
    r.getElementById("txt-alerts").textContent = alertCnt > 0 ? `NWS · ${alertCnt} ALERT${alertCnt > 1 ? "S" : ""}` : "NWS CLEAR";

    // Outlook briefing
    const tAttr = (tEnt && tEnt.attributes) || {};
    const pAttr = (pEnt && pEnt.attributes) || {};
    r.getElementById("out-head").textContent = `OUTLOOK · ${(tAttr.headline || "FORECAST").toUpperCase()}`;
    r.getElementById("out-baro").textContent = pAttr.headline ? `BARO ${String(pAttr.headline).toUpperCase()}` : "";
    r.getElementById("out-body").textContent =
      tAttr.details || tAttr.summary || "Tap the chart above to switch between Daily and Hourly forecast.";

    // 8 Atmospheric Telemetry Tiles
    const dp = parseFloat(this._st(c.dew_point_entity)?.state);
    const dpCol = !Number.isFinite(dp) ? "#94a3b8" : dp < 55 ? "#00e5ff" : dp < 65 ? "#39ff14" : dp < 72 ? "#ff9f1c" : "#ff3b5c";
    const dpTag = !Number.isFinite(dp) ? "DEW POINT" : dp < 55 ? "DEW · CRISP" : dp < 65 ? "DEW · COMFY" : dp < 72 ? "DEW · HUMID" : "DEW · MUGGY";

    const spd = Math.round(parseFloat(this._st(c.wind_speed_entity)?.state) || parseFloat(w.wind_speed) || 0);
    const gst = Math.round(parseFloat(w.wind_gust_speed) || 0);
    const brg = parseFloat(w.wind_bearing);
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const dir = Number.isFinite(brg) ? dirs[Math.round(brg / 45) % 8] : "";
    const wCol = spd >= 20 ? "#ff3b5c" : spd >= 12 ? "#ff9f1c" : "#38bdf8";

    const uv = Math.round(parseFloat(this._st(c.uv_entity)?.state) || 0);
    const vis = parseFloat(w.visibility);
    const visTxt = Number.isFinite(vis) ? `VIS ${vis.toFixed(1)} mi` : "UV INDEX";
    const uvCol = uv >= 8 ? "#ff3b5c" : uv >= 6 ? "#ff9f1c" : uv >= 3 ? "#ffd60a" : "#39ff14";

    const hum = Math.round(parseFloat(this._st(c.humidity_entity)?.state) || parseFloat(w.humidity) || 0);
    const cld = Math.round(parseFloat(w.cloud_coverage) || 0);

    const fl = parseFloat(this._st(c.feels_like_entity)?.state);
    const act = parseFloat(tEnt?.state);
    const diff = Number.isFinite(fl) && Number.isFinite(act) ? Math.round(fl - act) : 0;
    const flCol = !Number.isFinite(fl) ? "#94a3b8" : fl <= 45 ? "#38bdf8" : fl >= 88 ? "#ff3b5c" : fl >= 78 ? "#ff9f1c" : "#39ff14";
    const flTag = diff <= -2 ? "WIND CHILL" : diff >= 2 ? "HEAT INDEX" : "FEELS LIKE";

    const rain = parseFloat(this._st(c.rain_24h_entity)?.state);
    const rainAvg = parseFloat(this._st(c.rain_avg_entity)?.state);
    const rainCol = Number.isFinite(rain) && rain > 0 ? "#00e5ff" : "#38bdf8";

    const pSub = pTrend.includes("increas") ? "BARO · RISING ↗" : pTrend.includes("decreas") ? "BARO · FALLING ↘" : "BARO · STEADY →";
    const pCol = pTrend.includes("decreas") ? "#ff9f1c" : "#a78bfa";

    const sunEnt = this._st(c.sun_entity);
    const sunUp = sunEnt && sunEnt.state === "above_horizon";
    const iso = sunUp ? sunEnt?.attributes?.next_setting : sunEnt?.attributes?.next_rising;
    const sdt = iso ? new Date(iso) : null;
    const sunStr =
      sdt && !isNaN(sdt.getTime())
        ? sdt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : "--";
    const dayM = Math.round(parseFloat(this._st(c.daylight_entity)?.state) || 0);
    const dayTxt = dayM > 0 ? `${sunUp ? "SUNSET" : "SUNRISE"} · ${Math.floor(dayM / 60)}h ${dayM % 60}m` : sunUp ? "SUNSET" : "SUNRISE";

    const tiles = [
      { id: c.dew_point_entity, icon: "mdi:water-thermometer", val: Number.isFinite(dp) ? `${Math.round(dp)}°F` : "--", sub: dpTag, col: dpCol },
      { id: c.wind_speed_entity, icon: "mdi:weather-windy", val: `${spd} mph`, sub: `WIND ${dir ? dir + " · " : ""}GUST ${gst}`, col: wCol },
      { id: c.uv_entity, icon: "mdi:white-balance-sunny", val: `UV ${uv}`, sub: visTxt, col: uvCol },
      { id: c.humidity_entity, icon: "mdi:cloud-percent-outline", val: `${hum}%`, sub: `HUMIDITY · CLD ${cld}%`, col: "#c084fc" },
      { id: c.feels_like_entity, icon: "mdi:thermometer-lines", val: Number.isFinite(fl) ? `${Math.round(fl)}°F` : "--", sub: flTag, col: flCol },
      { id: c.rain_24h_entity, icon: "mdi:weather-rainy", val: Number.isFinite(rain) ? `${rain.toFixed(2)}"` : '0.00"', sub: Number.isFinite(rainAvg) ? `24H RAIN · AVG ${rainAvg.toFixed(2)}"` : "24H RAINFALL", col: rainCol },
      { id: c.pressure_entity, icon: "mdi:gauge", val: Number.isFinite(pVal) ? `${pVal.toFixed(2)}` : "--", sub: pSub, col: pCol },
      { id: c.sun_entity, icon: sunUp ? "mdi:weather-sunset-down" : "mdi:weather-sunset-up", val: sunStr, sub: dayTxt, col: "#ffd60a" },
    ];

    const grid = r.getElementById("matrix-grid");
    grid.innerHTML = tiles
      .map(
        (t) => `
      <div class="tile" data-mi="${t.id}" style="border-color:${t.col}55;">
        <div class="tile-ico" style="background:${t.col}1a;border-color:${t.col}66;">
          <ha-icon icon="${t.icon}" style="color:${t.col};filter:drop-shadow(0 0 6px ${t.col});"></ha-icon>
        </div>
        <div class="tile-text">
          <div class="tile-val">${t.val}</div>
          <div class="tile-sub" style="color:${t.col};">${t.sub}</div>
        </div>
      </div>`
      )
      .join("");
    grid.querySelectorAll("[data-mi]").forEach((el) => {
      el.addEventListener("click", () => this._openMoreInfo(el.getAttribute("data-mi")));
    });

    // Bottom Environment Strip: AQI, Pollen, NWS Alert Status
    const aqiEnt = this._st(c.aqi_entity);
    const aqiNum = parseFloat(aqiEnt?.state ?? w.aqi);
    const aqiCol = !Number.isFinite(aqiNum) ? "#94a3b8" : aqiNum <= 50 ? "#39ff14" : aqiNum <= 100 ? "#ffd60a" : "#ff3b5c";
    const aqiTxt = Number.isFinite(aqiNum) ? `AQI ${Math.round(aqiNum)}` : (aqiEnt?.state || "--");

    const polEnt = this._st(c.pollen_entity);
    const polTxt = polEnt && polEnt.state && polEnt.state !== "unknown" && polEnt.state !== "unavailable" ? String(polEnt.state).toUpperCase() : "LOW";
    const polCol = polTxt.includes("HIGH") ? "#ff9f1c" : polTxt.includes("MOD") ? "#ffd60a" : "#39ff14";

    const alertCol = alertCnt > 0 ? "#ff3b5c" : "#39ff14";
    const alertTitle =
      alertCnt > 0 && alertsEnt?.attributes?.Alerts?.[0]?.Event
        ? alertsEnt.attributes.Alerts[0].Event
        : alertCnt > 0
        ? `${alertCnt} ACTIVE`
        : "ALL CLEAR";

    const strip = r.getElementById("env-strip");
    strip.innerHTML = `
      <div class="env-chip" data-mi="${c.aqi_entity}" style="border-color:${aqiCol}55;">
        <div class="env-k">AIR QUALITY</div>
        <div class="env-v" style="color:${aqiCol};">${aqiTxt}</div>
      </div>
      <div class="env-chip" data-mi="${c.pollen_entity}" style="border-color:${polCol}55;">
        <div class="env-k">POLLEN</div>
        <div class="env-v" style="color:${polCol};">${polTxt}</div>
      </div>
      <div class="env-chip" data-mi="${c.alerts_entity}" style="border-color:${alertCol}55;">
        <div class="env-k">NWS ALERTS</div>
        <div class="env-v" style="color:${alertCol};">${alertTitle}</div>
      </div>
    `;
    strip.querySelectorAll("[data-mi]").forEach((el) => {
      el.addEventListener("click", () => this._openMoreInfo(el.getAttribute("data-mi")));
    });
  }
}

if (!customElements.get("neon-kiosk-weather-card")) {
  customElements.define("neon-kiosk-weather-card", NeonKioskWeatherCard);
}
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "neon-kiosk-weather-card")) {
  window.customCards.push({
    type: "neon-kiosk-weather-card",
    name: "Neon Kiosk Weather Card",
    description: "Fullscreen 1280x800 zero-scroll landscape Neon HUD Weather & RainViewer Radar dashboard.",
  });
}
console.info(`%c NEON-KIOSK-WEATHER-CARD %c v${WEATHER_CARD_VERSION} `, "background:#00e5ff;color:#060a14;font-weight:700", "background:#0f172a;color:#00e5ff;font-weight:700");
