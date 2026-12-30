/**
 * neon-home-twin-card.js (v1.0.0)
 * Zero-scroll 3-band Neon Cyberpunk Wall Tablet Dashboard Card
 * Built for 1280x800 Android 10 (2GB RAM) wall kiosks & tablets.
 * - Pixel-locked 3D Isometric Cutaway Floor Plan + Living Home 3/4 Exterior toggle
 * - SVG-feathered per-room illumination masks, presence radar rings, spinning fans, armed roofline glow
 * - 2-tap safety confirmation for locks, garage door, and alarm actions
 * - Self-contained Lights, Climate, Security, and Room Detail modal drawers
 * - Room-aware THIS ROOM bottom dock + live weather & tabular Orbitron clock
 */

const CARD_VERSION = "1.1.1";

const WEATHER_ICONS = {
  "clear-night": "mdi:weather-night",
  cloudy: "mdi:weather-cloudy",
  exceptional: "mdi:alert-circle-outline",
  fog: "mdi:weather-fog",
  hail: "mdi:weather-hail",
  lightning: "mdi:weather-lightning",
  "lightning-rainy": "mdi:weather-lightning-rainy",
  partlycloudy: "mdi:weather-partly-cloudy",
  pouring: "mdi:weather-pouring",
  rainy: "mdi:weather-rainy",
  snowy: "mdi:weather-snowy",
  "snowy-rainy": "mdi:weather-snowy-rainy",
  sunny: "mdi:weather-sunny",
  windy: "mdi:weather-windy",
  "windy-variant": "mdi:weather-windy-variant",
};

class NeonHomeTwinCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._hass = null;
    this._mode = "floorplan"; // 'floorplan' | 'exterior'
    this._drawer = null;      // null | { type: 'lights'|'climate'|'security'|'room', roomId?: string }
    this._honeycomb = null;   // null | { roomId, cx, cy }
    this._confirm = null;     // null | { title, subtitle, actionLabel, color, onConfirm }
    this._confirmTimer = null;
    this._clockTimer = null;
    this._longPressTimer = null;
    this._longPressFired = false;
    this._hexHoldTimer = null;
    this._hexHoldFired = false;
    this._lastSig = "";
    this._built = false;
  }

  static getStubConfig() {
    return { title: "NEW LIFE · NEON TWIN", default_mode: "floorplan" };
  }

  setConfig(config) {
    if (!config) throw new Error("Missing configuration");
    this._config = {
      title: config.title || "NEW LIFE · NEON TWIN",
      accent: config.accent || "#00e5ff",
      default_mode: config.default_mode || "floorplan",
      cameras_path: config.cameras_path || "/dashboard-test/kiosk-cams",
      music_path: config.music_path || "/dashboard-test/kiosk-music",
      weather_path: config.weather_path || "/dashboard-test/kiosk-weather",
      calendar_path: config.calendar_path || "/dashboard-test/kiosk-calendar",
      screensaver_path: config.screensaver_path || "/lovelace/screen",
      camera_select_entity: config.camera_select_entity || "input_select.camera_hud_view",
      alarm_entity: config.alarm_entity || "alarm_control_panel.alarmo",
      garage_entity: config.garage_entity || "cover.garage_door",
      garage_contact: config.garage_contact || "binary_sensor.garage_door_sensor_zb",
      weather_entity: config.weather_entity || "weather.bayou_gman_s",
      outdoor_temp_entity: config.outdoor_temp_entity || "sensor.outside_recent_temperature",
      climates: config.climates || [
        { entity: "climate.den", name: "Den Thermostat" },
        { entity: "climate.kitchen_minisplit", name: "Kitchen Mini-Split" },
      ],
      media_players: config.media_players || [
        "media_player.everywhere_music_assistant",
        "media_player.front_group",
        "media_player.kitchen_displays_music_assistant",
        "media_player.garage_speakers_5",
        "media_player.bedroom_stereo",
        "media_player.office_display_music_assistant",
        "media_player.den_ceiling_speakers",
      ],
      exterior_motion_entities: config.exterior_motion_entities || [
        "binary_sensor.side_motion_sensor",
        "binary_sensor.front_yard_motion",
        "binary_sensor.porch_motion_sensor",
        "binary_sensor.front_door_motion",
        "binary_sensor.back_motion",
      ],
      safety_sensors: config.safety_sensors || [],
      locks: config.locks || [],
      exterior_lights: config.exterior_lights || [],
      exterior_lights_group: config.exterior_lights_group || "light.outside_lights",
      interior_extra_lights: config.interior_extra_lights || [],
      honeycomb_size: Number(config.honeycomb_size) || 360,
      floorplan: config.floorplan || {},
      exterior: config.exterior || {},
      this_room: config.this_room || {},
    };
    this._mode = this._config.default_mode;
    this._built = false;
    this._lastSig = "";
    if (this._hass) this._renderShellAndUpdate();
  }

  connectedCallback() {
    this._startClock();
    try {
      if (window.location && window.location.pathname) {
        sessionStorage.setItem("neon_kiosk_home_path", window.location.pathname + (window.location.search || ""));
      }
    } catch (_) {}
  }

  disconnectedCallback() {
    if (this._clockTimer) {
      clearInterval(this._clockTimer);
      this._clockTimer = null;
    }
    if (this._confirmTimer) {
      clearTimeout(this._confirmTimer);
      this._confirmTimer = null;
    }
    if (this._longPressTimer) {
      clearTimeout(this._longPressTimer);
      this._longPressTimer = null;
    }
    if (this._hexHoldTimer) {
      clearTimeout(this._hexHoldTimer);
      this._hexHoldTimer = null;
    }
  }

  getCardSize() {
    return 12;
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!this._built) {
      this._renderShellAndUpdate();
      return;
    }
    const sig = this._computeStateSignature();
    if (sig !== this._lastSig) {
      this._lastSig = sig;
      this._updateLiveDOM();
    }
  }

  _st(entityId) {
    return entityId && this._hass && this._hass.states ? this._hass.states[entityId] : null;
  }

  _isOn(entityId) {
    const s = this._st(entityId);
    return !!s && s.state === "on";
  }

  _anyOn(list) {
    if (!list) return false;
    const arr = Array.isArray(list) ? list : [list];
    return arr.some((id) => this._isOn(id));
  }

  _fmtTemp(val) {
    const n = parseFloat(val);
    return Number.isFinite(n) ? `${Math.round(n)}°` : "--°";
  }

  _computeStateSignature() {
    const cfg = this._config;
    const ids = new Set();
    const add = (x) => {
      if (!x) return;
      if (Array.isArray(x)) x.forEach(add);
      else if (typeof x === "string") ids.add(x);
    };
    add(cfg.alarm_entity);
    add(cfg.garage_entity);
    add(cfg.garage_contact);
    add(cfg.weather_entity);
    add(cfg.outdoor_temp_entity);
    add(cfg.media_players);
    add(cfg.exterior_motion_entities);
    add(cfg.safety_sensors);
    (cfg.climates || []).forEach((c) => add(c.entity));
    (cfg.locks || []).forEach((l) => {
      add(l.entity);
      add(l.contact);
    });
    (cfg.exterior_lights || []).forEach((l) => add(l.entity));
    add(cfg.exterior_lights_group);
    (cfg.interior_extra_lights || []).forEach((l) => add(l.entity));
    ((cfg.floorplan && cfg.floorplan.rooms) || []).forEach((r) => {
      add(r.light);
      add(r.lights);
      add(r.extra_lights);
      add(r.temp);
      add(r.motion);
      add(r.bed);
      add(r.fan);
      (r.honeycomb || []).forEach((h) => {
        add(h.entity);
        add(h.secondary_entity);
        add(h.contact);
        add(h.motion);
      });
    });
    ((cfg.floorplan && cfg.floorplan.cameras) || []).forEach((c) => {
      add(c.entity);
      add(c.motion);
    });
    ((cfg.exterior && cfg.exterior.zones) || []).forEach((z) => add(z.lights));
    ((cfg.exterior && cfg.exterior.badges) || []).forEach((b) => {
      add(b.entity);
      add(b.contact);
      add(b.motion);
    });
    ((cfg.exterior && cfg.exterior.dock) || []).forEach((b) => {
      add(b.entity);
      add(b.contact);
      add(b.motion);
    });
    const tr = cfg.this_room || {};
    add(tr.light);
    add(tr.fan);
    add(tr.climate);
    add(tr.temp);
    add(tr.humidity);

    let sig = `${this._mode}|${this._drawer ? this._drawer.type + (this._drawer.roomId || "") : ""}|${this._honeycomb ? this._honeycomb.roomId : ""}|${this._confirm ? this._confirm.title : ""}|`;
    ids.forEach((id) => {
      const s = this._st(id);
      if (!s) {
        sig += `${id}:?;`;
      } else {
        const extra =
          s.attributes && s.attributes.temperature !== undefined
            ? `/${s.attributes.temperature}/${s.attributes.hvac_action || ""}/${s.attributes.current_temperature || ""}`
            : s.attributes && s.attributes.brightness !== undefined
            ? `/b${s.attributes.brightness}`
            : "";
        sig += `${id}:${s.state}${extra};`;
      }
    });
    return sig;
  }

  _navigate(path) {
    if (!path) return;
    window.history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { bubbles: true, composed: true }));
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

  _callService(domain, service, data) {
    if (!this._hass) return;
    this._hass.callService(domain, service, data || {});
  }

  _openConfirm({ title, subtitle, actionLabel, color, onConfirm }) {
    if (this._confirmTimer) clearTimeout(this._confirmTimer);
    this._confirm = { title, subtitle, actionLabel, color: color || "#ff9f1c", onConfirm };
    this._updateOverlay();
    this._confirmTimer = setTimeout(() => {
      this._confirm = null;
      this._updateOverlay();
    }, 9000);
  }

  _closeConfirm() {
    if (this._confirmTimer) clearTimeout(this._confirmTimer);
    this._confirmTimer = null;
    this._confirm = null;
    this._updateOverlay();
  }

  _openDrawer(type, roomId) {
    this._drawer = { type, roomId: roomId || null };
    this._updateOverlay();
  }

  _closeDrawer() {
    this._drawer = null;
    this._updateOverlay();
  }

  _toggleLockSafe(lockCfg) {
    const s = this._st(lockCfg.entity);
    const isLocked = s && s.state === "locked";
    const name = lockCfg.name || (s && s.attributes.friendly_name) || lockCfg.entity;
    this._openConfirm({
      title: isLocked ? `UNLOCK ${name.toUpperCase()}?` : `LOCK ${name.toUpperCase()}?`,
      subtitle: isLocked
        ? "Two-tap safety check prevents accidental unlocks."
        : `Securing ${name} now.`,
      actionLabel: isLocked ? "CONFIRM UNLOCK" : "CONFIRM LOCK",
      color: isLocked ? "#ff9f1c" : "#39ff14",
      onConfirm: () => {
        this._callService("lock", isLocked ? "unlock" : "lock", { entity_id: lockCfg.entity });
      },
    });
  }

  _toggleGarageSafe() {
    const cfg = this._config;
    const cov = this._st(cfg.garage_entity);
    const contactOpen = this._isOn(cfg.garage_contact);
    const isOpen = (cov && cov.state === "open") || contactOpen;
    this._openConfirm({
      title: isOpen ? "CLOSE GARAGE DOOR?" : "OPEN GARAGE DOOR?",
      subtitle: isOpen
        ? "Verify garage bay is clear before closing."
        : "Two-tap safety check prevents accidental opening.",
      actionLabel: isOpen ? "CLOSE GARAGE" : "OPEN GARAGE",
      color: isOpen ? "#39ff14" : "#ff9f1c",
      onConfirm: () => {
        this._callService("cover", isOpen ? "close_cover" : "open_cover", {
          entity_id: cfg.garage_entity,
        });
      },
    });
  }

  _setMode(mode) {
    if (this._mode === mode) return;
    if (this._honeycomb) this._closeHoneycomb();
    this._mode = mode;
    this._lastSig = "";
    this._updateLiveDOM();
  }

  _startClock() {
    if (this._clockTimer) clearInterval(this._clockTimer);
    const tick = () => {
      const root = this.shadowRoot;
      if (!root) return;
      const now = new Date();
      const timeEl = root.getElementById("clock-time");
      const ampmEl = root.getElementById("clock-ampm");
      const dateEl = root.getElementById("clock-date");
      if (timeEl) {
        let h = now.getHours();
        const ampm = h >= 12 ? "PM" : "AM";
        h = h % 12 || 12;
        const m = String(now.getMinutes()).padStart(2, "0");
        timeEl.textContent = `${h}:${m}`;
        if (ampmEl) ampmEl.textContent = ampm;
      }
      if (dateEl) {
        const days = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
        const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
        dateEl.textContent = `${days[now.getDay()]} · ${months[now.getMonth()]} ${now.getDate()}`;
      }
    };
    tick();
    this._clockTimer = setInterval(tick, 5000);
  }

  _renderShellAndUpdate() {
    const cfg = this._config;
    const accent = cfg.accent || "#00e5ff";
    const fp = cfg.floorplan || {};
    const ext = cfg.exterior || {};
    const fpRooms = fp.rooms || [];
    const extZones = ext.zones || [];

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
            radial-gradient(ellipse at 50% 0%, rgba(0, 229, 255, 0.08), transparent 55%),
            #060a14;
          overflow: hidden;
        }

        /* ── BAND 1: TOP BAR (56px) ── */
        .topbar {
          flex: 0 0 56px;
          height: 56px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 10px;
          background: rgba(8, 13, 24, 0.96);
          border-bottom: 1px solid rgba(0, 229, 255, 0.22);
          gap: 8px;
          z-index: 10;
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
        }
        .brand-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: ${accent};
          box-shadow: 0 0 10px ${accent};
          flex: 0 0 8px;
        }
        .brand-title {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 1.1px;
          color: #e0f2fe;
          text-shadow: 0 0 10px rgba(0, 229, 255, 0.45);
          white-space: nowrap;
        }
        .mode-switch {
          display: inline-flex;
          background: rgba(15, 23, 42, 0.9);
          border: 1px solid rgba(0, 229, 255, 0.35);
          border-radius: 999px;
          padding: 3px;
          gap: 2px;
          margin-left: 4px;
        }
        .mode-btn {
          border: none;
          background: transparent;
          color: #94a3b8;
          font-family: inherit;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.75px;
          padding: 6px 11px;
          border-radius: 999px;
          cursor: pointer;
          transition: background 0.2s, color 0.2s, box-shadow 0.2s;
          white-space: nowrap;
        }
        .mode-btn.active {
          background: rgba(0, 229, 255, 0.2);
          color: #ffffff;
          box-shadow: 0 0 12px rgba(0, 229, 255, 0.35), inset 0 0 0 1px rgba(0, 229, 255, 0.65);
        }

        .top-pills {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .pill-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 10px;
          border-radius: 11px;
          background: rgba(15, 23, 42, 0.88);
          border: 1.5px solid rgba(148, 163, 184, 0.25);
          color: #cbd5e1;
          font-family: inherit;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.55px;
          cursor: pointer;
          white-space: nowrap;
          transition: border-color 0.2s, color 0.2s, box-shadow 0.2s, transform 0.1s;
        }
        .pill-btn:active { transform: scale(0.96); }
        .pill-btn ha-icon { --mdc-icon-size: 16px; }
        .pill-btn.amber { border-color: rgba(255, 159, 28, 0.72); color: #ffcf70; background: rgba(255, 159, 28, 0.12); box-shadow: 0 0 12px rgba(255, 159, 28, 0.22); }
        .pill-btn.cyan  { border-color: rgba(0, 229, 255, 0.72); color: #7eeeff; background: rgba(0, 229, 255, 0.12); box-shadow: 0 0 12px rgba(0, 229, 255, 0.22); }
        .pill-btn.green { border-color: rgba(57, 255, 20, 0.65); color: #86ff6b; background: rgba(57, 255, 20, 0.10); box-shadow: 0 0 12px rgba(57, 255, 20, 0.20); }
        .pill-btn.red   { border-color: rgba(255, 59, 92, 0.88); color: #ff8ca0; background: rgba(255, 59, 92, 0.18); box-shadow: 0 0 14px rgba(255, 59, 92, 0.35); }
        .pill-btn.pulse { animation: pulseBorder 1.8s ease-in-out infinite; }
        @keyframes pulseBorder {
          0%, 100% { box-shadow: 0 0 8px rgba(255, 159, 28, 0.25); }
          50% { box-shadow: 0 0 18px rgba(255, 159, 28, 0.75); }
        }

        /* ── BAND 2: CENTER HERO STAGE (~620px) ── */
        .stage-wrap {
          flex: 1 1 auto;
          min-height: 0;
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #060a14;
          overflow: hidden;
          padding: 4px 10px;
        }
        .safety-banner {
          position: absolute;
          top: 8px;
          left: 50%;
          transform: translateX(-50%);
          z-index: 25;
          display: none;
          align-items: center;
          gap: 10px;
          padding: 8px 18px;
          border-radius: 999px;
          background: rgba(153, 27, 27, 0.94);
          border: 1.5px solid #ff3b5c;
          box-shadow: 0 0 22px rgba(255, 59, 92, 0.65);
          color: #ffffff;
          font-size: 11.5px;
          font-weight: 800;
          letter-spacing: 1px;
          cursor: pointer;
        }
        .safety-banner.show { display: inline-flex; animation: pulseRed 1.4s ease-in-out infinite; }
        @keyframes pulseRed {
          0%, 100% { box-shadow: 0 0 12px rgba(255, 59, 92, 0.45); }
          50% { box-shadow: 0 0 26px rgba(255, 59, 92, 0.95); }
        }

        .scene-box {
          position: relative;
          height: 100%;
          max-width: 100%;
          aspect-ratio: 16 / 9;
          overflow: hidden;
          border-radius: 14px;
        }
        .layer-view {
          position: absolute;
          inset: 0;
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.32s ease;
        }
        .layer-view.active {
          opacity: 1;
          pointer-events: auto;
        }
        .base-img {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
          pointer-events: none;
        }
        .mask-svg {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          display: block;
          pointer-events: none;
        }
        .mask-poly {
          fill: #ffffff;
          opacity: 0;
          transition: opacity 0.35s ease;
        }
        .mask-poly.lit { opacity: 1; }

        .room-hit {
          fill: transparent;
          stroke: transparent;
          stroke-width: 0.35;
          cursor: pointer;
          pointer-events: auto;
          transition: fill 0.18s ease, stroke 0.18s ease;
        }
        .room-hit:active {
          fill: rgba(0, 229, 255, 0.14);
          stroke: rgba(0, 229, 255, 0.75);
        }

        /* Presence Radar Ring */
        .radar-ring {
          fill: none;
          stroke: #ff9f1c;
          stroke-width: 0.45;
          opacity: 0;
          transform-box: fill-box;
          transform-origin: center;
        }
        .radar-ring.active {
          animation: radarPulse 2.4s ease-out infinite;
        }
        @keyframes radarPulse {
          0%   { opacity: 0.85; transform: scale(0.55); }
          100% { opacity: 0;    transform: scale(2.05); }
        }

        /* Armed Alarm Crimson Roofline Eave Glow */
        .alarm-eave {
          fill: none;
          stroke: #ff3b5c;
          stroke-width: 0.75;
          stroke-linecap: round;
          stroke-linejoin: round;
          opacity: 0;
          transition: opacity 0.4s ease;
        }
        .alarm-eave.armed {
          opacity: 0.95;
          animation: eaveGlow 2.2s ease-in-out infinite;
        }
        @keyframes eaveGlow {
          0%, 100% { stroke-opacity: 0.65; }
          50% { stroke-opacity: 1; }
        }

        /* Interactive Overlay Chips */
        .chip-layer {
          position: absolute;
          inset: 0;
          pointer-events: none;
        }
        .room-chip {
          position: absolute;
          transform: translate(-50%, -50%);
          pointer-events: auto;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 6px 10px;
          min-height: 36px;
          border-radius: 10px;
          background: rgba(6, 10, 20, 0.84);
          border: 1.5px solid rgba(148, 163, 184, 0.34);
          color: #e2e8f0;
          font-size: 9.5px;
          font-weight: 700;
          letter-spacing: 0.6px;
          cursor: pointer;
          white-space: nowrap;
          box-shadow: 0 3px 10px rgba(0, 0, 0, 0.55);
          transition: border-color 0.2s, box-shadow 0.2s, transform 0.1s;
        }
        /* Invisible padding hitbox >=48px for reliable wall finger taps */
        .room-chip::after, .sec-badge::after {
          content: "";
          position: absolute;
          inset: -7px;
        }
        .room-chip:active, .sec-badge:active { transform: translate(-50%, -50%) scale(0.95); }
        .room-chip.lit {
          border-color: rgba(255, 190, 60, 0.85);
          background: rgba(24, 18, 8, 0.88);
          box-shadow: 0 0 14px rgba(255, 159, 28, 0.35);
        }
        .room-chip.occupied {
          box-shadow: 0 0 16px rgba(0, 229, 255, 0.45);
          border-color: rgba(0, 229, 255, 0.85);
        }
        .chip-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #475569;
          flex: 0 0 7px;
        }
        .room-chip.lit .chip-dot {
          background: #ffbe3b;
          box-shadow: 0 0 8px #ffbe3b;
        }
        .chip-temp {
          color: #7eeeff;
          font-variant-numeric: tabular-nums;
        }
        .chip-fan {
          display: none;
          --mdc-icon-size: 13px;
          color: #00e5ff;
        }
        .chip-fan.spin {
          display: inline-flex;
          animation: spinFan 1.8s linear infinite;
        }
        .chip-bed {
          display: none;
          --mdc-icon-size: 13px;
          color: #c084fc;
        }
        .chip-bed.show { display: inline-flex; }
        @keyframes spinFan {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }

        .sec-badge {
          position: absolute;
          transform: translate(-50%, -50%);
          pointer-events: auto;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 6px 10px;
          min-height: 36px;
          border-radius: 999px;
          background: rgba(6, 10, 20, 0.90);
          border: 1.5px solid rgba(57, 255, 20, 0.65);
          color: #86ff6b;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.6px;
          cursor: pointer;
          white-space: nowrap;
          box-shadow: 0 3px 12px rgba(0, 0, 0, 0.65);
        }
        .sec-badge ha-icon { --mdc-icon-size: 15px; }
        .sec-badge.warn {
          border-color: rgba(255, 159, 28, 0.9);
          color: #ffcf70;
          background: rgba(45, 25, 4, 0.92);
          box-shadow: 0 0 14px rgba(255, 159, 28, 0.4);
        }
        .sec-badge.alert {
          border-color: rgba(255, 59, 92, 0.95);
          color: #ff9cb0;
          background: rgba(60, 10, 20, 0.94);
          box-shadow: 0 0 16px rgba(255, 59, 92, 0.55);
        }
        .sec-badge.cyan {
          border-color: rgba(0, 229, 255, 0.78);
          color: #7eeeff;
          background: rgba(6, 20, 34, 0.92);
        }
        .sec-badge.spin ha-icon {
          animation: spinFan 2s linear infinite;
        }
        .sec-badge.cam-circle {
          width: 40px;
          height: 40px;
          min-height: 40px;
          padding: 0;
          border-radius: 50%;
          justify-content: center;
          background: rgba(6, 16, 30, 0.88);
          border: 2px solid rgba(0, 229, 255, 0.88);
          color: #7eeeff;
          box-shadow: 0 0 14px rgba(0, 229, 255, 0.45), 0 3px 10px rgba(0, 0, 0, 0.72);
        }
        .sec-badge.cam-circle ha-icon { --mdc-icon-size: 20px; }
        .sec-badge.cam-circle.warn {
          border-color: #ff9f1c;
          color: #ffcf70;
          background: rgba(48, 26, 4, 0.92);
          box-shadow: 0 0 18px rgba(255, 159, 28, 0.78);
          animation: pulseBorder 1.5s ease-in-out infinite;
        }
        .sec-badge.fp-cam {
          width: 32px;
          height: 32px;
          min-height: 32px;
          padding: 0;
          border-radius: 50%;
          justify-content: center;
          background: rgba(6, 16, 30, 0.90);
          border: 1.8px solid rgba(0, 229, 255, 0.90);
          color: #7eeeff;
          box-shadow: 0 0 12px rgba(0, 229, 255, 0.48), 0 2px 8px rgba(0, 0, 0, 0.78);
          z-index: 4;
        }
        .sec-badge.fp-cam ha-icon { --mdc-icon-size: 16px; }
        .sec-badge.fp-cam::after { inset: -8px; }
        .sec-badge.fp-cam.warn {
          border-color: #ff9f1c;
          color: #ffcf70;
          background: rgba(48, 26, 4, 0.94);
          box-shadow: 0 0 16px rgba(255, 159, 28, 0.85);
          animation: pulseBorder 1.5s ease-in-out infinite;
        }
        .ext-dock {
          position: absolute;
          right: 12px;
          bottom: 10px;
          display: flex;
          flex-direction: column;
          gap: 5px;
          z-index: 6;
          pointer-events: none;
        }
        .ext-dock-pill {
          pointer-events: auto;
          display: inline-flex;
          align-items: center;
          justify-content: flex-start;
          gap: 7px;
          width: 148px;
          height: 30px;
          padding: 0 11px;
          border-radius: 999px;
          background: rgba(6, 10, 20, 0.90);
          border: 1.5px solid rgba(57, 255, 20, 0.68);
          color: #86ff6b;
          font-family: inherit;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.6px;
          cursor: pointer;
          white-space: nowrap;
          box-shadow: 0 3px 12px rgba(0, 0, 0, 0.72);
          transition: transform 0.1s, border-color 0.2s, box-shadow 0.2s, color 0.2s;
        }
        .ext-dock-pill:active { transform: scale(0.96); }
        .ext-dock-pill ha-icon { --mdc-icon-size: 15px; flex: 0 0 15px; }
        .ext-dock-pill.warn {
          border-color: rgba(255, 159, 28, 0.92);
          color: #ffcf70;
          background: rgba(45, 25, 4, 0.94);
          box-shadow: 0 0 14px rgba(255, 159, 28, 0.42);
        }
        .ext-dock-pill.alert {
          border-color: rgba(255, 59, 92, 0.95);
          color: #ff9cb0;
          background: rgba(60, 10, 20, 0.95);
          box-shadow: 0 0 16px rgba(255, 59, 92, 0.55);
        }
        .ext-dock-pill.cyan {
          border-color: rgba(0, 229, 255, 0.78);
          color: #7eeeff;
          background: rgba(6, 20, 34, 0.92);
          box-shadow: 0 0 12px rgba(0, 229, 255, 0.26);
        }

        /* ── NATIVE NEON HONEYCOMB RADIAL ROOM MENU ── */
        .hc-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(3, 6, 14, 0.64);
          z-index: 42;
          display: none;
        }
        .hc-backdrop.open {
          display: block;
          animation: hcFadeIn 0.16s ease-out both;
        }
        @keyframes hcFadeIn {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        .hc-cluster {
          position: fixed;
          width: 0;
          height: 0;
          z-index: 45;
          pointer-events: none;
          display: none;
        }
        .hc-cluster.open { display: block; }
        .hc-slot {
          position: absolute;
          transform: translate(-50%, -50%);
          pointer-events: auto;
          cursor: pointer;
          filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.78));
          -webkit-touch-callout: none;
        }
        .hc-slot.anim {
          animation: hcPop 0.24s cubic-bezier(0.22, 1.24, 0.36, 1) both;
        }
        @keyframes hcPop {
          from { opacity: 0; transform: translate(-50%, -50%) scale(0.35); }
          to   { opacity: 1; transform: translate(-50%, -50%) scale(1); }
        }
        .hc-slot:active .hc-hex { transform: scale(0.92); }
        .hc-slot.lit      { filter: drop-shadow(0 0 13px rgba(255, 175, 40, 0.62)); }
        .hc-slot.cyan-on  { filter: drop-shadow(0 0 12px rgba(0, 229, 255, 0.58)); }
        .hc-slot.green-on { filter: drop-shadow(0 0 11px rgba(57, 255, 20, 0.48)); }
        .hc-slot.purple-on{ filter: drop-shadow(0 0 11px rgba(192, 132, 252, 0.52)); }
        .hc-slot.red-on   { filter: drop-shadow(0 0 15px rgba(255, 59, 92, 0.74)); }
        .hc-slot.center-s { filter: drop-shadow(0 0 16px rgba(0, 229, 255, 0.52)); }

        .hc-hex {
          width: 100%;
          height: 100%;
          position: relative;
          clip-path: polygon(50% 0%, 93.3% 25%, 93.3% 75%, 50% 100%, 6.7% 75%, 6.7% 25%);
          background: linear-gradient(155deg, rgba(0, 229, 255, 0.65), rgba(56, 189, 248, 0.32));
          transition: transform 0.1s ease, background 0.2s ease;
        }
        .hc-slot.lit .hc-hex       { background: linear-gradient(155deg, #ffe082, #ff9f1c); }
        .hc-slot.cyan-on .hc-hex   { background: linear-gradient(155deg, #9bf6ff, #00e5ff); }
        .hc-slot.green-on .hc-hex  { background: linear-gradient(155deg, #a8ff96, #39ff14); }
        .hc-slot.purple-on .hc-hex { background: linear-gradient(155deg, #f0abfc, #a855f7); }
        .hc-slot.red-on .hc-hex    { background: linear-gradient(155deg, #ff8fa3, #ff3b5c); }
        .hc-slot.center-s .hc-hex  { background: linear-gradient(155deg, #00e5ff, #c084fc); }

        .hc-inner {
          position: absolute;
          inset: 2.5px;
          clip-path: polygon(50% 0%, 93.3% 25%, 93.3% 75%, 50% 100%, 6.7% 75%, 6.7% 25%);
          background: linear-gradient(160deg, rgba(10, 19, 36, 0.96), rgba(5, 10, 22, 0.98));
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 3px;
          padding: 14px 8px;
          text-align: center;
        }
        .hc-slot.lit .hc-inner       { background: linear-gradient(160deg, rgba(50, 30, 6, 0.96), rgba(18, 11, 4, 0.98)); }
        .hc-slot.cyan-on .hc-inner   { background: linear-gradient(160deg, rgba(6, 32, 48, 0.96), rgba(5, 14, 26, 0.98)); }
        .hc-slot.green-on .hc-inner  { background: linear-gradient(160deg, rgba(10, 36, 18, 0.96), rgba(5, 16, 10, 0.98)); }
        .hc-slot.purple-on .hc-inner { background: linear-gradient(160deg, rgba(36, 14, 52, 0.96), rgba(12, 7, 24, 0.98)); }
        .hc-slot.red-on .hc-inner    { background: linear-gradient(160deg, rgba(58, 10, 22, 0.96), rgba(20, 6, 12, 0.98)); }
        .hc-slot.center-s .hc-inner  { background: radial-gradient(circle at 50% 35%, rgba(18, 36, 64, 0.97), rgba(6, 10, 22, 0.99)); }

        .hc-ico {
          --mdc-icon-size: 30px;
          color: #94a3b8;
          line-height: 1;
          transition: color 0.2s;
        }
        .hc-slot.lit .hc-ico       { color: #ffd166; filter: drop-shadow(0 0 6px rgba(255, 190, 60, 0.7)); }
        .hc-slot.cyan-on .hc-ico   { color: #7eeeff; filter: drop-shadow(0 0 6px rgba(0, 229, 255, 0.7)); }
        .hc-slot.green-on .hc-ico  { color: #86ff6b; filter: drop-shadow(0 0 6px rgba(57, 255, 20, 0.65)); }
        .hc-slot.purple-on .hc-ico { color: #e879f9; filter: drop-shadow(0 0 6px rgba(232, 121, 249, 0.65)); }
        .hc-slot.red-on .hc-ico    { color: #ff8fa3; filter: drop-shadow(0 0 6px rgba(255, 59, 92, 0.75)); }
        .hc-ico.spin { animation: spinFan 1.8s linear infinite; }

        .hc-name {
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.45px;
          line-height: 1.15;
          color: #e2e8f0;
          max-width: 90%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .hc-val {
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.4px;
          color: #64748b;
          font-variant-numeric: tabular-nums;
          line-height: 1.1;
          white-space: nowrap;
        }
        .hc-slot.lit .hc-val       { color: #ffcf70; }
        .hc-slot.cyan-on .hc-val   { color: #7eeeff; }
        .hc-slot.green-on .hc-val  { color: #86ff6b; }
        .hc-slot.purple-on .hc-val { color: #f0abfc; }
        .hc-slot.red-on .hc-val    { color: #ff9cb0; }
        .hc-val.sensor-big {
          font-size: 13.5px;
          font-weight: 900;
          color: #ffffff;
          text-shadow: 0 0 8px rgba(0, 229, 255, 0.55);
        }
        .hc-center-title {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.9px;
          color: #e0f2fe;
          text-shadow: 0 0 10px rgba(0, 229, 255, 0.55);
          line-height: 1.15;
        }
        .hc-center-sub {
          font-size: 10.5px;
          font-weight: 800;
          color: #7eeeff;
          font-variant-numeric: tabular-nums;
          margin-top: 1px;
        }
        .hc-center-close {
          margin-top: 4px;
          font-size: 9px;
          font-weight: 800;
          letter-spacing: 0.8px;
          color: #94a3b8;
          padding: 2px 8px;
          border-radius: 999px;
          background: rgba(148, 163, 184, 0.14);
          border: 1px solid rgba(148, 163, 184, 0.32);
        }

        /* ── BAND 3: PERSISTENT THIS ROOM BOTTOM DOCK (124px) ── */
        .dock {
          flex: 0 0 124px;
          height: 124px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 18px;
          background: rgba(8, 13, 24, 0.97);
          border-top: 1.5px solid rgba(0, 229, 255, 0.26);
          gap: 14px;
          z-index: 10;
        }
        .dock-left {
          display: flex;
          align-items: center;
          gap: 16px;
          min-width: 0;
        }
        .room-id-block {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding-right: 12px;
          border-right: 1px solid rgba(148, 163, 184, 0.2);
          min-width: 148px;
        }
        .eyebrow {
          font-size: 9px;
          font-weight: 700;
          letter-spacing: 1.6px;
          color: ${accent};
          opacity: 0.88;
        }
        .room-heading {
          font-size: 20px;
          font-weight: 800;
          letter-spacing: 1.2px;
          color: #f8fafc;
          line-height: 1.1;
        }
        .room-meta {
          font-size: 11px;
          font-weight: 700;
          color: #94a3b8;
          font-variant-numeric: tabular-nums;
        }
        .dock-controls {
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .dock-btn {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
          min-width: 78px;
          height: 76px;
          padding: 6px 10px;
          border-radius: 16px;
          background: rgba(15, 23, 42, 0.9);
          border: 1.5px solid rgba(148, 163, 184, 0.28);
          color: #cbd5e1;
          font-family: inherit;
          font-size: 9.5px;
          font-weight: 700;
          letter-spacing: 0.7px;
          cursor: pointer;
          transition: all 0.18s;
        }
        .dock-btn:active { transform: scale(0.95); }
        .dock-btn ha-icon { --mdc-icon-size: 24px; }
        .dock-btn.on-amber {
          border-color: rgba(255, 190, 60, 0.85);
          background: rgba(255, 159, 28, 0.16);
          color: #ffdf8e;
          box-shadow: 0 0 16px rgba(255, 159, 28, 0.28);
        }
        .dock-btn.on-cyan {
          border-color: rgba(0, 229, 255, 0.85);
          background: rgba(0, 229, 255, 0.14);
          color: #7eeeff;
          box-shadow: 0 0 16px rgba(0, 229, 255, 0.28);
        }
        .dock-btn.spin ha-icon { animation: spinFan 1.8s linear infinite; }

        .stepper {
          display: flex;
          align-items: center;
          height: 76px;
          border-radius: 16px;
          background: rgba(15, 23, 42, 0.92);
          border: 1.5px solid rgba(0, 229, 255, 0.38);
          overflow: hidden;
        }
        .stepper.heat { border-color: rgba(255, 159, 28, 0.78); box-shadow: 0 0 14px rgba(255, 159, 28, 0.2); }
        .stepper.cool { border-color: rgba(0, 229, 255, 0.82); box-shadow: 0 0 14px rgba(0, 229, 255, 0.24); }
        .step-btn {
          width: 52px;
          height: 100%;
          border: none;
          background: rgba(255, 255, 255, 0.03);
          color: #e2e8f0;
          font-family: inherit;
          font-size: 24px;
          font-weight: 700;
          cursor: pointer;
        }
        .step-btn:active { background: rgba(0, 229, 255, 0.18); }
        .step-center {
          min-width: 92px;
          padding: 0 8px;
          text-align: center;
          cursor: pointer;
        }
        .step-val {
          font-size: 22px;
          font-weight: 800;
          color: #ffffff;
          font-variant-numeric: tabular-nums;
          line-height: 1.1;
        }
        .step-sub {
          font-size: 9px;
          font-weight: 700;
          letter-spacing: 0.8px;
          color: #94a3b8;
          margin-top: 2px;
        }

        .dock-right {
          display: flex;
          align-items: center;
          gap: 18px;
        }
        .weather-box {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 14px;
          border-radius: 14px;
          background: rgba(15, 23, 42, 0.78);
          border: 1px solid rgba(0, 229, 255, 0.24);
          cursor: pointer;
        }
        .weather-box ha-icon { --mdc-icon-size: 28px; color: #38bdf8; }
        .weather-temp {
          font-size: 20px;
          font-weight: 800;
          color: #f8fafc;
          font-variant-numeric: tabular-nums;
          line-height: 1.1;
        }
        .weather-cond {
          font-size: 9.5px;
          font-weight: 700;
          color: #94a3b8;
          letter-spacing: 0.6px;
          text-transform: uppercase;
        }
        .clock-box {
          text-align: right;
          min-width: 158px;
          padding: 6px 10px;
          border-radius: 14px;
          cursor: pointer;
          border: 1px solid transparent;
          transition: background 0.18s, border-color 0.18s, transform 0.1s;
        }
        .clock-box:active {
          transform: scale(0.96);
          background: rgba(0, 229, 255, 0.12);
          border-color: rgba(0, 229, 255, 0.45);
        }
        .clock-date {
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 1.4px;
          color: #94a3b8;
        }
        .clock-row {
          display: flex;
          align-items: baseline;
          justify-content: flex-end;
          gap: 5px;
        }
        .clock-time {
          font-size: 32px;
          font-weight: 800;
          color: #f8fafc;
          font-variant-numeric: tabular-nums;
          letter-spacing: 1px;
          text-shadow: 0 0 14px rgba(0, 229, 255, 0.35);
          line-height: 1.1;
        }
        .clock-ampm {
          font-size: 12px;
          font-weight: 800;
          color: ${accent};
        }

        /* ── MODAL OVERLAYS (DRAWERS + 2-TAP CONFIRM) ── */
        .modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(3, 6, 14, 0.78);
          display: none;
          align-items: center;
          justify-content: center;
          z-index: 50;
          padding: 20px;
        }
        .modal-backdrop.open { display: flex; }
        .modal-card {
          width: 100%;
          max-width: 680px;
          max-height: 86dvh;
          overflow-y: auto;
          background: #0a101f;
          border: 1.5px solid rgba(0, 229, 255, 0.55);
          border-radius: 20px;
          box-shadow: 0 0 36px rgba(0, 229, 255, 0.25);
          padding: 18px 20px;
        }
        .modal-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-bottom: 12px;
          margin-bottom: 14px;
          border-bottom: 1px solid rgba(148, 163, 184, 0.2);
        }
        .modal-title {
          font-size: 15px;
          font-weight: 800;
          letter-spacing: 1.3px;
          color: #e0f2fe;
        }
        .modal-close {
          height: 40px;
          padding: 0 16px;
          border-radius: 10px;
          background: rgba(30, 41, 59, 0.9);
          border: 1px solid rgba(148, 163, 184, 0.35);
          color: #f8fafc;
          font-family: inherit;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
        }
        .drawer-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }
        .drawer-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 12px 14px;
          border-radius: 14px;
          background: rgba(15, 23, 42, 0.9);
          border: 1.5px solid rgba(148, 163, 184, 0.24);
          cursor: pointer;
        }
        .drawer-item.on {
          border-color: rgba(255, 190, 60, 0.78);
          background: rgba(255, 159, 28, 0.12);
        }
        .drawer-item.cyan {
          border-color: rgba(0, 229, 255, 0.72);
          background: rgba(0, 229, 255, 0.10);
        }
        .drawer-item.red {
          border-color: rgba(255, 59, 92, 0.85);
          background: rgba(255, 59, 92, 0.14);
        }
        .drawer-item.green {
          border-color: rgba(57, 255, 20, 0.65);
          background: rgba(57, 255, 20, 0.10);
        }
        .d-name { font-size: 11.5px; font-weight: 800; color: #f8fafc; }
        .d-sub  { font-size: 10px; font-weight: 600; color: #94a3b8; margin-top: 2px; }
        .d-badge {
          font-size: 10px;
          font-weight: 800;
          padding: 4px 9px;
          border-radius: 999px;
          background: rgba(148, 163, 184, 0.16);
          color: #cbd5e1;
        }
        .mode-row {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          margin-top: 10px;
        }
        .action-chip {
          flex: 1 1 auto;
          min-height: 44px;
          padding: 8px 12px;
          border-radius: 12px;
          background: rgba(15, 23, 42, 0.92);
          border: 1.5px solid rgba(148, 163, 184, 0.3);
          color: #e2e8f0;
          font-family: inherit;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
        }
        .action-chip.active {
          border-color: #00e5ff;
          background: rgba(0, 229, 255, 0.18);
          color: #ffffff;
        }
        .action-chip.danger {
          border-color: rgba(255, 59, 92, 0.8);
          background: rgba(255, 59, 92, 0.16);
          color: #ff9cb0;
        }
        .slider-row {
          margin-top: 14px;
          padding: 12px 14px;
          border-radius: 14px;
          background: rgba(15, 23, 42, 0.88);
          border: 1px solid rgba(0, 229, 255, 0.3);
        }
        .slider-row input[type="range"] {
          width: 100%;
          height: 28px;
          accent-color: #ffbe3b;
          margin-top: 6px;
        }
        .confirm-box {
          max-width: 440px;
          text-align: center;
          padding: 24px;
        }
        .confirm-title { font-size: 16px; font-weight: 800; letter-spacing: 1.2px; color: #ffffff; }
        .confirm-sub { font-size: 12px; color: #94a3b8; margin: 10px 0 20px; line-height: 1.45; }
        .confirm-actions { display: flex; gap: 12px; }
        .confirm-actions button {
          flex: 1;
          height: 52px;
          border-radius: 14px;
          font-family: inherit;
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 1px;
          cursor: pointer;
        }
        .btn-cancel { background: #1e293b; border: 1.5px solid #475569; color: #cbd5e1; }
        .btn-go { border: 1.5px solid #ff9f1c; background: rgba(255, 159, 28, 0.22); color: #ffffff; }

        /* Compact scaling for 1280x800 tablets using 1.25x Android display zoom (~1024px CSS width) */
        @media (max-width: 1150px) {
          .topbar { padding: 0 6px; gap: 4px; }
          .brand { gap: 5px; }
          .brand-title { font-size: 10px; letter-spacing: 0.4px; }
          .mode-switch { margin-left: 1px; }
          .mode-btn { font-size: 8.5px; padding: 5px 7px; letter-spacing: 0.4px; }
          .top-pills { gap: 4px; }
          .pill-btn { padding: 0 7px; gap: 4px; font-size: 8.5px; height: 34px; letter-spacing: 0.3px; }
          .pill-btn ha-icon { --mdc-icon-size: 14px; }
          .dock { height: 112px; flex: 0 0 112px; padding: 8px 10px; gap: 8px; }
          .room-id-block { min-width: 116px; padding-right: 8px; }
          .room-heading { font-size: 17px; }
          .dock-controls { gap: 7px; }
          .dock-btn { min-width: 64px; height: 68px; font-size: 8.5px; padding: 4px 6px; }
          .stepper { height: 68px; }
          .step-btn { width: 42px; font-size: 20px; }
          .step-center { min-width: 76px; }
          .step-val { font-size: 19px; }
          .dock-right { gap: 10px; }
          .weather-box { padding: 8px 10px; gap: 7px; }
          .weather-temp { font-size: 17px; }
          .clock-box { min-width: 128px; }
          .clock-time { font-size: 26px; }
          .ext-dock { right: 8px; bottom: 8px; gap: 4px; }
          .ext-dock-pill { width: 132px; height: 26px; padding: 0 9px; gap: 5px; font-size: 8.5px; }
          .ext-dock-pill ha-icon { --mdc-icon-size: 14px; flex: 0 0 14px; }
        }
      </style>

      <div class="shell">
        <!-- BAND 1: TOP BAR -->
        <div class="topbar">
          <div class="brand">
            <span class="brand-dot"></span>
            <span class="brand-title">${cfg.title}</span>
            <div class="mode-switch">
              <button class="mode-btn" id="btn-mode-fp">3D FLOOR</button>
              <button class="mode-btn" id="btn-mode-ext">EXTERIOR</button>
            </div>
          </div>
          <div class="top-pills">
            <button class="pill-btn" id="pill-ext-lights"><ha-icon icon="mdi:outdoor-lamp"></ha-icon><span id="txt-ext-lights">EXTERIOR</span></button>
            <button class="pill-btn" id="pill-lights"><ha-icon icon="mdi:lightbulb-group"></ha-icon><span id="txt-lights">INTERIOR</span></button>
            <button class="pill-btn" id="pill-climate"><ha-icon icon="mdi:thermostat"></ha-icon><span id="txt-climate">CLIMATE</span></button>
            <button class="pill-btn" id="pill-security"><ha-icon icon="mdi:shield-home"></ha-icon><span id="txt-security">ALARM</span></button>
            <button class="pill-btn cyan" id="pill-cams"><ha-icon icon="mdi:cctv"></ha-icon><span id="txt-cams">CAMERAS</span></button>
            <button class="pill-btn" id="pill-music"><ha-icon icon="mdi:music-circle"></ha-icon><span id="txt-music">MUSIC</span></button>
          </div>
        </div>

        <!-- BAND 2: CENTER HERO STAGE -->
        <div class="stage-wrap">
          <div class="safety-banner" id="safety-banner">
            <ha-icon icon="mdi:alert-octagon"></ha-icon>
            <span id="safety-text">SAFETY ALERT</span>
          </div>

          <div class="scene-box">
            <!-- LAYER A: 3D ISOMETRIC FLOOR PLAN -->
            <div class="layer-view" id="view-floorplan">
              <img class="base-img" src="${fp.image_off || "/local/images-lovelace/tablet_twin/floorplan_off.jpg"}" alt="Floorplan Base"/>
              <svg class="mask-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
                <defs>
                  <filter id="fpBlur"><feGaussianBlur stdDeviation="0.55"/></filter>
                  <mask id="fpLightMask">
                    <rect x="0" y="0" width="100" height="100" fill="black"/>
                    ${fpRooms
                      .map(
                        (r) =>
                          `<polygon class="mask-poly" id="fp-mask-${r.id}" points="${r.polygon}" filter="url(#fpBlur)"/>`
                      )
                      .join("")}
                  </mask>
                </defs>
                <image href="${fp.image_on || "/local/images-lovelace/tablet_twin/floorplan_on.jpg"}" x="0" y="0" width="100" height="100" preserveAspectRatio="none" mask="url(#fpLightMask)"/>
                <!-- Presence Radar Rings -->
                ${fpRooms
                  .filter((r) => r.motion || r.bed)
                  .map(
                    (r) =>
                      `<circle class="radar-ring" id="fp-radar-${r.id}" cx="${r.x}" cy="${r.y}" r="3.4"/>`
                  )
                  .join("")}
                <!-- Direct Room Polygon Click Targets -->
                ${fpRooms
                  .map(
                    (r) =>
                      `<polygon class="room-hit" data-room-id="${r.id}" points="${r.polygon}"/>`
                  )
                  .join("")}
              </svg>
              <div class="chip-layer" id="fp-chips">
                ${fpRooms
                  .map(
                    (r) => `
                  <div class="room-chip" id="fp-chip-${r.id}" data-room-id="${r.id}" style="left:${r.x}%;top:${r.y}%;">
                    <span class="chip-dot"></span>
                    <span>${r.name}</span>
                    ${r.temp ? `<span class="chip-temp" id="fp-temp-${r.id}">--°</span>` : ""}
                    ${r.fan ? `<ha-icon class="chip-fan" id="fp-fan-${r.id}" icon="mdi:fan"></ha-icon>` : ""}
                    ${r.bed ? `<ha-icon class="chip-bed" id="fp-bed-${r.id}" icon="mdi:bed"></ha-icon>` : ""}
                  </div>`
                  )
                  .join("")}
                ${(cfg.locks || [])
                  .filter((l) => l.fp_x !== undefined)
                  .map(
                    (l) => `
                  <div class="sec-badge" id="fp-lock-${l.id}" data-lock-id="${l.id}" style="left:${l.fp_x}%;top:${l.fp_y}%;">
                    <ha-icon icon="mdi:lock"></ha-icon>
                    <span class="b-lbl">${l.short || l.name}</span>
                  </div>`
                  )
                  .join("")}
                ${fp.garage_badge
                  ? `<div class="sec-badge" id="fp-garage-badge" style="left:${fp.garage_badge.x}%;top:${fp.garage_badge.y}%;">
                      <ha-icon icon="mdi:garage"></ha-icon>
                      <span class="b-lbl">GARAGE</span>
                    </div>`
                  : ""}
                ${(fp.cameras || [])
                  .map(
                    (c) => `
                  <div class="sec-badge fp-cam cyan" id="fp-cam-${c.id}" data-fp-cam="${c.id}" style="left:${c.x}%;top:${c.y}%;" title="${c.name || ""}">
                    <ha-icon icon="${c.icon || "mdi:cctv"}"></ha-icon>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>

            <!-- LAYER B: LIVING HOME 3/4 EXTERIOR -->
            <div class="layer-view" id="view-exterior">
              <img class="base-img" src="${ext.image_off || "/local/images-lovelace/tablet_twin/exterior_off.jpg"}" alt="Exterior Base"/>
              <svg class="mask-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
                <defs>
                  <filter id="extBlur"><feGaussianBlur stdDeviation="0.55"/></filter>
                  <filter id="eaveGlowF">
                    <feGaussianBlur stdDeviation="0.6" result="b"/>
                    <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
                  </filter>
                  <mask id="extLightMask">
                    <rect x="0" y="0" width="100" height="100" fill="black"/>
                    ${extZones
                      .map(
                        (z) =>
                          `<polygon class="mask-poly" id="ext-mask-${z.id}" points="${z.polygon}" filter="url(#extBlur)"/>`
                      )
                      .join("")}
                  </mask>
                </defs>
                <image href="${ext.image_on || "/local/images-lovelace/tablet_twin/exterior_on.jpg"}" x="0" y="0" width="100" height="100" preserveAspectRatio="none" mask="url(#extLightMask)"/>
                <!-- Armed Alarm Crimson Roofline Eave Strip -->
                ${(ext.alarm_eaves || [])
                  .map(
                    (pts, idx) =>
                      `<polyline class="alarm-eave" id="ext-eave-${idx}" points="${pts}" filter="url(#eaveGlowF)"/>`
                  )
                  .join("")}
              </svg>
              <div class="chip-layer" id="ext-chips">
                ${(ext.badges || [])
                  .map((b) => {
                    const isCircle = b.icon_only || b.type === "camera";
                    return `
                  <div class="sec-badge ${isCircle ? "cam-circle " : ""}cyan" id="ext-badge-${b.id}" data-ext-badge="${b.id}" style="left:${b.x}%;top:${b.y}%;" title="${b.name || ""}">
                    <ha-icon icon="${b.icon || "mdi:home"}"></ha-icon>
                    ${isCircle ? "" : `<span class="b-lbl">${b.name}</span>`}
                  </div>`;
                  })
                  .join("")}
                ${Array.isArray(ext.dock) && ext.dock.length
                  ? `<div class="ext-dock" id="ext-dock">
                      ${ext.dock
                        .map(
                          (b) => `
                        <button class="ext-dock-pill" id="ext-dock-${b.id}" data-ext-dock="${b.id}" title="${b.name || ""}">
                          <ha-icon icon="${b.icon || "mdi:home"}"></ha-icon>
                          <span class="b-lbl">${b.name || ""}</span>
                        </button>`
                        )
                        .join("")}
                    </div>`
                  : ""}
              </div>
            </div>
          </div>
        </div>

        <!-- BAND 3: PERSISTENT THIS ROOM DOCK -->
        <div class="dock">
          <div class="dock-left">
            <div class="room-id-block">
              <div class="eyebrow">THIS ROOM</div>
              <div class="room-heading">${(cfg.this_room && cfg.this_room.name) || "DEN"}</div>
              <div class="room-meta" id="dock-room-meta">--°F</div>
            </div>
            <div class="dock-controls">
              <button class="dock-btn" id="dock-light">
                <ha-icon icon="mdi:lightbulb-outline"></ha-icon>
                <span id="dock-light-lbl">LIGHTS</span>
              </button>
              <button class="dock-btn" id="dock-fan">
                <ha-icon icon="mdi:fan"></ha-icon>
                <span id="dock-fan-lbl">FAN</span>
              </button>
              <div class="stepper" id="dock-stepper">
                <button class="step-btn" id="step-down">−</button>
                <div class="step-center" id="step-center">
                  <div class="step-val" id="step-val">--°</div>
                  <div class="step-sub" id="step-sub">CLIMATE</div>
                </div>
                <button class="step-btn" id="step-up">+</button>
              </div>
              <button class="dock-btn" id="dock-saver">
                <ha-icon icon="mdi:television-shimmer"></ha-icon>
                <span>SAVER</span>
              </button>
            </div>
          </div>

          <div class="dock-right">
            <div class="weather-box" id="dock-weather">
              <ha-icon id="w-icon" icon="mdi:weather-cloudy"></ha-icon>
              <div>
                <div class="weather-temp" id="w-temp">--°F</div>
                <div class="weather-cond" id="w-cond">OUTSIDE</div>
              </div>
            </div>
            <div class="clock-box" id="dock-clock" title="Open Fullscreen Calendar">
              <div class="clock-date" id="clock-date">---</div>
              <div class="clock-row">
                <span class="clock-time" id="clock-time">--:--</span>
                <span class="clock-ampm" id="clock-ampm"></span>
              </div>
            </div>
          </div>
        </div>

        <!-- NATIVE NEON HONEYCOMB OVERLAY -->
        <div class="hc-backdrop" id="hc-backdrop"></div>
        <div class="hc-cluster" id="hc-cluster"></div>

        <!-- MODAL OVERLAY -->
        <div class="modal-backdrop" id="modal-backdrop">
          <div class="modal-card" id="modal-card"></div>
        </div>
      </div>
    `;

    this._bindEvents();
    this._built = true;
    this._startClock();
    this._lastSig = this._computeStateSignature();
    this._updateLiveDOM();
  }

  _bindEvents() {
    const r = this.shadowRoot;
    const cfg = this._config;

    r.getElementById("btn-mode-fp").addEventListener("click", () => this._setMode("floorplan"));
    r.getElementById("btn-mode-ext").addEventListener("click", () => this._setMode("exterior"));

    r.getElementById("pill-ext-lights").addEventListener("click", () => this._openDrawer("exterior_lights"));
    r.getElementById("pill-lights").addEventListener("click", () => this._openDrawer("lights"));
    r.getElementById("pill-climate").addEventListener("click", () => this._openDrawer("climate"));
    r.getElementById("pill-security").addEventListener("click", () => this._openDrawer("security"));
    r.getElementById("pill-cams").addEventListener("click", () => this._navigate(cfg.cameras_path));
    r.getElementById("pill-music").addEventListener("click", () => this._navigate(cfg.music_path));
    r.getElementById("safety-banner").addEventListener("click", () => this._openDrawer("security"));

    // Room tap (toggle light) vs long-press (Neon Honeycomb radial menu or room detail drawer)
    const roomsById = {};
    ((cfg.floorplan && cfg.floorplan.rooms) || []).forEach((rm) => (roomsById[rm.id] = rm));

    const bindRoomInteractive = (el) => {
      const roomId = el.getAttribute("data-room-id");
      const rm = roomsById[roomId];
      if (!rm) return;
      const startPress = (ev) => {
        this._longPressFired = false;
        if (this._longPressTimer) clearTimeout(this._longPressTimer);
        const cx = ev.clientX;
        const cy = ev.clientY;
        this._longPressTimer = setTimeout(() => {
          this._longPressFired = true;
          if (Array.isArray(rm.honeycomb) && rm.honeycomb.length > 0) {
            this._openHoneycomb(roomId, cx, cy);
          } else {
            this._openDrawer("room", roomId);
          }
        }, 440);
      };
      const cancelPress = () => {
        if (this._longPressTimer) {
          clearTimeout(this._longPressTimer);
          this._longPressTimer = null;
        }
      };
      el.addEventListener("contextmenu", (ev) => ev.preventDefault());
      el.addEventListener("pointerdown", startPress);
      el.addEventListener("pointerup", () => {
        cancelPress();
        if (!this._longPressFired) {
          const targetLight = rm.light || (Array.isArray(rm.lights) ? rm.lights[0] : null);
          if (targetLight) this._callService("light", "toggle", { entity_id: targetLight });
          else if (Array.isArray(rm.honeycomb) && rm.honeycomb.length > 0) this._openHoneycomb(roomId);
          else this._openDrawer("room", roomId);
        }
      });
      el.addEventListener("pointerleave", cancelPress);
      el.addEventListener("pointercancel", cancelPress);
    };

    r.querySelectorAll("[data-room-id]").forEach(bindRoomInteractive);

    // Floorplan locks, garage & cameras
    const locksById = {};
    (cfg.locks || []).forEach((l) => (locksById[l.id] = l));
    r.querySelectorAll("[data-lock-id]").forEach((el) => {
      const l = locksById[el.getAttribute("data-lock-id")];
      if (l) el.addEventListener("click", () => this._toggleLockSafe(l));
    });
    const fpGar = r.getElementById("fp-garage-badge");
    if (fpGar) fpGar.addEventListener("click", () => this._toggleGarageSafe());

    const fpCamsById = {};
    ((cfg.floorplan && cfg.floorplan.cameras) || []).forEach((c) => (fpCamsById[c.id] = c));
    r.querySelectorAll("[data-fp-cam]").forEach((el) => {
      const c = fpCamsById[el.getAttribute("data-fp-cam")];
      if (!c) return;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (c.action === "more-info" || (!c.camera_option && c.entity)) {
          this._openMoreInfo(c.entity);
        } else {
          if (c.camera_option && cfg.camera_select_entity) {
            this._callService("input_select", "select_option", {
              entity_id: cfg.camera_select_entity,
              option: c.camera_option,
            });
          }
          this._navigate(cfg.cameras_path);
        }
      });
    });

    // Close honeycomb on backdrop tap
    const hcBackdrop = r.getElementById("hc-backdrop");
    if (hcBackdrop) {
      hcBackdrop.addEventListener("click", () => this._closeHoneycomb());
    }

    // Exterior badges
    const extById = {};
    ((cfg.exterior && cfg.exterior.badges) || []).forEach((b) => (extById[b.id] = b));
    r.querySelectorAll("[data-ext-badge]").forEach((el) => {
      const b = extById[el.getAttribute("data-ext-badge")];
      if (!b) return;
      el.addEventListener("click", () => {
        if (b.type === "garage") {
          this._toggleGarageSafe();
        } else if (b.type === "lock") {
          this._toggleLockSafe(b);
        } else if (b.type === "camera") {
          if (b.action === "more-info" || (!b.camera_option && b.entity)) {
            this._openMoreInfo(b.entity);
          } else {
            if (b.camera_option && cfg.camera_select_entity) {
              this._callService("input_select", "select_option", {
                entity_id: cfg.camera_select_entity,
                option: b.camera_option,
              });
            }
            this._navigate(cfg.cameras_path);
          }
        } else if (b.type === "climate") {
          this._openDrawer("climate");
        } else if (b.type === "light" && b.entity) {
          this._callService("light", "toggle", { entity_id: b.entity });
        }
      });
    });

    // Exterior dock pills (bottom-right stacked floating pills)
    const extDockById = {};
    ((cfg.exterior && cfg.exterior.dock) || []).forEach((b) => (extDockById[b.id] = b));
    r.querySelectorAll("[data-ext-dock]").forEach((el) => {
      const b = extDockById[el.getAttribute("data-ext-dock")];
      if (!b) return;
      el.addEventListener("click", () => {
        if (b.type === "garage") {
          this._toggleGarageSafe();
        } else if (b.type === "lock") {
          this._toggleLockSafe(b);
        } else if (b.type === "light" && b.entity) {
          this._callService("light", "toggle", { entity_id: b.entity });
        } else if (b.type === "climate") {
          this._openDrawer("climate");
        }
      });
    });

    // Bottom Dock Controls
    const tr = cfg.this_room || {};
    r.getElementById("dock-light").addEventListener("click", () => {
      if (tr.light) this._callService("light", "toggle", { entity_id: tr.light });
    });
    r.getElementById("dock-fan").addEventListener("click", () => {
      if (tr.fan) this._callService("fan", "toggle", { entity_id: tr.fan });
    });
    r.getElementById("step-down").addEventListener("click", () => this._nudgeTemp(-1));
    r.getElementById("step-up").addEventListener("click", () => this._nudgeTemp(1));
    r.getElementById("step-center").addEventListener("click", () => this._openDrawer("climate"));
    r.getElementById("dock-saver").addEventListener("click", () => this._navigate(cfg.screensaver_path));
    r.getElementById("dock-weather").addEventListener("click", () => {
      if (cfg.weather_path) this._navigate(cfg.weather_path);
      else this._openMoreInfo(cfg.weather_entity);
    });
    const dockClock = r.getElementById("dock-clock");
    if (dockClock) {
      dockClock.addEventListener("click", () => {
        if (cfg.calendar_path) this._navigate(cfg.calendar_path);
      });
    }

    // Close modal on backdrop tap
    const backdrop = r.getElementById("modal-backdrop");
    backdrop.addEventListener("click", (ev) => {
      if (ev.target === backdrop) {
        this._closeConfirm();
        this._closeDrawer();
      }
    });
  }

  _nudgeTemp(delta) {
    const entityId = (this._config.this_room && this._config.this_room.climate) || "climate.den";
    const c = this._st(entityId);
    if (!c) return;
    const cur = parseFloat(c.attributes.temperature);
    if (!Number.isFinite(cur)) return;
    const min = c.attributes.min_temp || 50;
    const max = c.attributes.max_temp || 90;
    const next = Math.max(min, Math.min(max, Math.round(cur + delta)));
    this._callService("climate", "set_temperature", { entity_id: entityId, temperature: next });
  }

  _updateLiveDOM() {
    if (!this._built || !this._hass) return;
    const r = this.shadowRoot;
    const cfg = this._config;

    // 1. Hero Mode Switch
    const isFp = this._mode === "floorplan";
    r.getElementById("btn-mode-fp").classList.toggle("active", isFp);
    r.getElementById("btn-mode-ext").classList.toggle("active", !isFp);
    r.getElementById("view-floorplan").classList.toggle("active", isFp);
    r.getElementById("view-exterior").classList.toggle("active", !isFp);

    // 2. Floorplan Room Masks, Temps, Motion Radars, Fans, Bed Occupancy
    const fpRooms = (cfg.floorplan && cfg.floorplan.rooms) || [];
    let litRoomCount = 0;
    fpRooms.forEach((rm) => {
      const lightList = rm.lights || (rm.light ? [rm.light] : []);
      const lit = this._anyOn(lightList);
      if (lit) litRoomCount++;
      const mask = r.getElementById(`fp-mask-${rm.id}`);
      if (mask) mask.classList.toggle("lit", lit);

      const occupied = this._anyOn(rm.motion) || this._isOn(rm.bed);
      const radar = r.getElementById(`fp-radar-${rm.id}`);
      if (radar) radar.classList.toggle("active", occupied);

      const chip = r.getElementById(`fp-chip-${rm.id}`);
      if (chip) {
        chip.classList.toggle("lit", lit);
        chip.classList.toggle("occupied", occupied);
      }
      if (rm.temp) {
        const tEl = r.getElementById(`fp-temp-${rm.id}`);
        const ts = this._st(rm.temp);
        if (tEl) tEl.textContent = ts ? this._fmtTemp(ts.state) : "--°";
      }
      if (rm.fan) {
        const fEl = r.getElementById(`fp-fan-${rm.id}`);
        if (fEl) fEl.classList.toggle("spin", this._isOn(rm.fan));
      }
      if (rm.bed) {
        const bEl = r.getElementById(`fp-bed-${rm.id}`);
        if (bEl) bEl.classList.toggle("show", this._isOn(rm.bed));
      }
    });

    // 3. Floorplan Locks & Garage Badges
    let unlockedCount = 0;
    (cfg.locks || []).forEach((l) => {
      const ls = this._st(l.entity);
      const isLocked = ls && ls.state === "locked";
      const doorOpen = l.contact && this._isOn(l.contact);
      if (!isLocked || doorOpen) unlockedCount++;
      const el = r.getElementById(`fp-lock-${l.id}`);
      if (el) {
        el.classList.toggle("warn", !isLocked && !doorOpen);
        el.classList.toggle("alert", !!doorOpen);
        const ico = el.querySelector("ha-icon");
        const lbl = el.querySelector(".b-lbl");
        if (ico) ico.setAttribute("icon", doorOpen ? "mdi:door-open" : isLocked ? "mdi:lock" : "mdi:lock-open-variant");
        if (lbl) lbl.textContent = doorOpen ? `${l.short} OPEN` : isLocked ? l.short : `${l.short} UNLK`;
      }
    });

    const cov = this._st(cfg.garage_entity);
    const garOpen = (cov && cov.state === "open") || this._isOn(cfg.garage_contact);
    const fpGar = r.getElementById("fp-garage-badge");
    if (fpGar) {
      fpGar.classList.toggle("alert", garOpen);
      const ico = fpGar.querySelector("ha-icon");
      const lbl = fpGar.querySelector(".b-lbl");
      if (ico) ico.setAttribute("icon", garOpen ? "mdi:garage-open-variant" : "mdi:garage-variant");
      if (lbl) lbl.textContent = garOpen ? "GARAGE OPEN" : "GARAGE";
    }

    // 3B. Floorplan Camera Motion Pulse
    ((cfg.floorplan && cfg.floorplan.cameras) || []).forEach((c) => {
      const el = r.getElementById(`fp-cam-${c.id}`);
      if (!el) return;
      const mot = this._anyOn(c.motion);
      el.classList.toggle("warn", mot);
      el.classList.toggle("cyan", !mot);
    });

    // 4. Exterior Light Masks, Alarm Roofline Eaves, and Exterior Badges
    ((cfg.exterior && cfg.exterior.zones) || []).forEach((z) => {
      const mask = r.getElementById(`ext-mask-${z.id}`);
      if (mask) mask.classList.toggle("lit", this._anyOn(z.lights));
    });

    const alarm = this._st(cfg.alarm_entity);
    const alarmState = alarm ? alarm.state : "unknown";
    const isArmed = alarmState.startsWith("armed") || alarmState === "arming" || alarmState === "pending" || alarmState === "triggered";
    ((cfg.exterior && cfg.exterior.alarm_eaves) || []).forEach((_, idx) => {
      const eave = r.getElementById(`ext-eave-${idx}`);
      if (eave) eave.classList.toggle("armed", isArmed);
    });

    ((cfg.exterior && cfg.exterior.badges) || []).forEach((b) => {
      const el = r.getElementById(`ext-badge-${b.id}`);
      if (!el) return;
      el.classList.remove("warn", "alert", "cyan", "spin");
      const ico = el.querySelector("ha-icon");
      const lbl = el.querySelector(".b-lbl");

      if (b.type === "garage") {
        el.classList.toggle("alert", garOpen);
        if (ico) ico.setAttribute("icon", garOpen ? "mdi:garage-open-variant" : "mdi:garage-variant");
        if (lbl) lbl.textContent = garOpen ? "GARAGE OPEN" : "GARAGE CLOSED";
      } else if (b.type === "lock") {
        const ls = this._st(b.entity);
        const locked = ls && ls.state === "locked";
        const dOpen = b.contact && this._isOn(b.contact);
        if (dOpen) el.classList.add("alert");
        else if (!locked) el.classList.add("warn");
        if (ico) ico.setAttribute("icon", dOpen ? "mdi:door-open" : locked ? "mdi:lock" : "mdi:lock-open-variant");
        if (lbl) lbl.textContent = dOpen ? `${b.name} OPEN` : locked ? `${b.name}` : `${b.name} UNLK`;
      } else if (b.type === "climate") {
        const cs = this._st(b.entity);
        const act = cs && cs.attributes ? cs.attributes.hvac_action : "";
        const running = act === "heating" || act === "cooling" || (cs && cs.state !== "off" && act !== "idle");
        if (act === "heating") el.classList.add("warn", "spin");
        else if (act === "cooling") el.classList.add("cyan", "spin");
        else el.classList.add("cyan");
        if (lbl) lbl.textContent = `${b.name} ${cs ? this._fmtTemp(cs.attributes.current_temperature) : ""}`;
      } else if (b.type === "camera") {
        const mot = this._anyOn(b.motion);
        if (mot) el.classList.add("warn");
        else el.classList.add("cyan");
        if (lbl) lbl.textContent = mot ? `${b.name} · MOTION` : b.name;
      } else if (b.type === "light") {
        const on = this._isOn(b.entity);
        if (on) el.classList.add("warn");
        else el.classList.add("cyan");
        if (lbl) lbl.textContent = on ? `${b.name} ON` : b.name;
      }
    });

    // 4B. Exterior Floating Dock Pills (Fixed Labels + Live State Color & Icon)
    ((cfg.exterior && cfg.exterior.dock) || []).forEach((b) => {
      const el = r.getElementById(`ext-dock-${b.id}`);
      if (!el) return;
      el.classList.remove("warn", "alert", "cyan");
      const ico = el.querySelector("ha-icon");
      if (b.type === "garage") {
        if (garOpen) el.classList.add("alert");
        if (ico) ico.setAttribute("icon", garOpen ? "mdi:garage-open-variant" : "mdi:garage-variant");
      } else if (b.type === "lock") {
        const ls = this._st(b.entity);
        const locked = ls && ls.state === "locked";
        const dOpen = b.contact && this._isOn(b.contact);
        if (dOpen) el.classList.add("alert");
        else if (!locked) el.classList.add("warn");
        if (ico) ico.setAttribute("icon", dOpen ? "mdi:door-open" : locked ? "mdi:lock" : "mdi:lock-open-variant");
      } else if (b.type === "light") {
        const on = this._isOn(b.entity);
        el.classList.add(on ? "warn" : "cyan");
        if (ico) ico.setAttribute("icon", b.icon || "mdi:outdoor-lamp");
      }
    });

    // 5. Top Bar Live Pills
    const extLights = cfg.exterior_lights || [];
    const extOnCount = extLights.filter((l) => this._isOn(l.entity)).length;
    const pExtLights = r.getElementById("pill-ext-lights");
    if (pExtLights) {
      pExtLights.className = `pill-btn ${extOnCount > 0 ? "amber" : ""}`;
      r.getElementById("txt-ext-lights").textContent = extOnCount > 0 ? `EXTERIOR · ${extOnCount}` : "EXTERIOR";
    }

    const intExtraOn = (cfg.interior_extra_lights || []).filter((l) => this._isOn(l.entity)).length;
    const totalInteriorOn = litRoomCount + intExtraOn;
    const pLights = r.getElementById("pill-lights");
    pLights.className = `pill-btn ${totalInteriorOn > 0 ? "amber" : ""}`;
    r.getElementById("txt-lights").textContent = totalInteriorOn > 0 ? `INTERIOR · ${totalInteriorOn}` : "INTERIOR";

    const mainClim = this._st((cfg.this_room && cfg.this_room.climate) || "climate.den");
    const cAct = mainClim && mainClim.attributes ? mainClim.attributes.hvac_action : "";
    const pClim = r.getElementById("pill-climate");
    pClim.className = `pill-btn ${cAct === "heating" ? "amber" : cAct === "cooling" ? "cyan" : ""}`;
    r.getElementById("txt-climate").textContent = mainClim
      ? `${this._fmtTemp(mainClim.attributes.current_temperature)} · ${String(mainClim.state || "").toUpperCase()}`
      : "CLIMATE";

    const pSec = r.getElementById("pill-security");
    const secAlert = alarmState === "triggered" || alarmState === "pending" || garOpen;
    pSec.className = `pill-btn ${secAlert ? "red pulse" : isArmed ? "red" : unlockedCount > 0 ? "amber" : "green"}`;
    const alarmLabel =
      alarmState === "armed_home"
        ? "ARMED HOME"
        : alarmState === "armed_away"
        ? "ARMED AWAY"
        : alarmState === "armed_night"
        ? "ARMED NIGHT"
        : alarmState === "triggered"
        ? "ALARM TRIGGERED"
        : garOpen
        ? "GARAGE OPEN"
        : unlockedCount > 0
        ? `${unlockedCount} UNLOCKED`
        : "SECURE";
    r.getElementById("txt-security").textContent = alarmLabel;

    const extMotion = this._anyOn(cfg.exterior_motion_entities);
    const pCams = r.getElementById("pill-cams");
    pCams.className = `pill-btn ${extMotion ? "amber pulse" : "cyan"}`;
    r.getElementById("txt-cams").textContent = extMotion ? "CAM · MOTION" : "CAMERAS";

    const playing = (cfg.media_players || []).some((id) => {
      const ms = this._st(id);
      return ms && ms.state === "playing";
    });
    const pMus = r.getElementById("pill-music");
    pMus.className = `pill-btn ${playing ? "green" : ""}`;
    r.getElementById("txt-music").textContent = playing ? "PLAYING" : "MUSIC";

    // 6. Emergency Safety Banner (Leaks / Smoke / Triggered)
    const triggeredSafety = (cfg.safety_sensors || []).filter((id) => this._isOn(id));
    const banner = r.getElementById("safety-banner");
    if (alarmState === "triggered" || triggeredSafety.length > 0) {
      const names = triggeredSafety
        .map((id) => {
          const s = this._st(id);
          return (s && s.attributes && s.attributes.friendly_name) || id;
        })
        .join(" · ");
      r.getElementById("safety-text").textContent =
        alarmState === "triggered" ? "ALARM TRIGGERED — TAP FOR SECURITY" : `ALERT: ${names}`;
      banner.classList.add("show");
    } else {
      banner.classList.remove("show");
    }

    // 7. Bottom THIS ROOM Dock
    const tr = cfg.this_room || {};
    const trTemp = this._st(tr.temp);
    const trHum = this._st(tr.humidity);
    const metaParts = [];
    if (trTemp) metaParts.push(`${this._fmtTemp(trTemp.state)}F`);
    if (trHum && Number.isFinite(parseFloat(trHum.state))) metaParts.push(`${Math.round(parseFloat(trHum.state))}% RH`);
    r.getElementById("dock-room-meta").textContent = metaParts.join(" · ") || "READY";

    const dLightOn = this._isOn(tr.light);
    const dLightBtn = r.getElementById("dock-light");
    dLightBtn.className = `dock-btn ${dLightOn ? "on-amber" : ""}`;
    dLightBtn.querySelector("ha-icon").setAttribute("icon", dLightOn ? "mdi:lightbulb-on" : "mdi:lightbulb-outline");
    r.getElementById("dock-light-lbl").textContent = dLightOn ? "LIGHTS ON" : "LIGHTS";

    const dFanOn = this._isOn(tr.fan);
    const dFanBtn = r.getElementById("dock-fan");
    dFanBtn.className = `dock-btn ${dFanOn ? "on-cyan spin" : ""}`;
    r.getElementById("dock-fan-lbl").textContent = dFanOn ? "FAN ON" : "FAN";

    const dClim = this._st(tr.climate || "climate.den");
    const stepper = r.getElementById("dock-stepper");
    if (dClim) {
      const act = dClim.attributes.hvac_action || dClim.state;
      stepper.className = `stepper ${act === "heating" || dClim.state === "heat" ? "heat" : act === "cooling" || dClim.state === "cool" ? "cool" : ""}`;
      r.getElementById("step-val").textContent = this._fmtTemp(dClim.attributes.temperature);
      r.getElementById("step-sub").textContent = `${String(dClim.state).toUpperCase()} · ${String(act).toUpperCase()}`;
    }

    // 8. Weather
    const w = this._st(cfg.weather_entity);
    const ot = this._st(cfg.outdoor_temp_entity);
    const wCond = w ? w.state : "cloudy";
    r.getElementById("w-icon").setAttribute("icon", WEATHER_ICONS[wCond] || "mdi:weather-cloudy");
    const outVal = ot && Number.isFinite(parseFloat(ot.state)) ? ot.state : w && w.attributes ? w.attributes.temperature : null;
    r.getElementById("w-temp").textContent = outVal !== null ? `${Math.round(parseFloat(outVal))}°F` : "--°F";
    r.getElementById("w-cond").textContent = wCond.replace(/-/g, " ");

    // Refresh open honeycomb / drawer / confirm if visible
    if (this._honeycomb) this._refreshHoneycombStates();
    if (this._drawer || this._confirm) this._updateOverlay();
  }

  _resolveHexType(item) {
    if (item.type) return item.type;
    const id = item.entity || "";
    if (id.startsWith("light.")) return "light";
    if (id.startsWith("fan.")) return "fan";
    if (id.startsWith("switch.")) return "switch";
    if (id.startsWith("climate.")) return "climate";
    if (id.startsWith("lock.")) return "lock";
    if (id.startsWith("cover.")) return "garage";
    if (id.startsWith("media_player.")) return "media";
    if (id.startsWith("sensor.") || id.startsWith("binary_sensor.")) return "sensor";
    return "light";
  }

  _computeHexVisual(item) {
    const t = this._resolveHexType(item);
    const s = item.entity ? this._st(item.entity) : null;
    let cls = "";
    let icon = item.icon || "mdi:circle-outline";
    let val = "";
    let spin = false;
    let sensorBig = false;

    if (t === "light") {
      const on = !!s && s.state === "on";
      cls = on ? "lit" : "";
      if (!item.icon) icon = on ? "mdi:lightbulb-on" : "mdi:lightbulb-outline";
      const bri = on && s.attributes && s.attributes.brightness !== undefined
        ? Math.round((s.attributes.brightness / 255) * 100)
        : null;
      val = on ? (bri !== null ? `${bri}%` : "ON") : "OFF";
    } else if (t === "fan") {
      const on = !!s && s.state === "on";
      cls = on ? "cyan-on" : "";
      spin = on;
      if (!item.icon) icon = "mdi:fan";
      const pct = on && s.attributes && s.attributes.percentage ? Math.round(s.attributes.percentage) : null;
      val = on ? (pct ? `${pct}%` : "ON") : "OFF";
    } else if (t === "switch") {
      const on = !!s && s.state === "on";
      cls = on ? "lit" : "";
      if (!item.icon) icon = on ? "mdi:power-plug" : "mdi:power-plug-off";
      val = on ? "ON" : "OFF";
    } else if (t === "climate") {
      const mode = s ? String(s.state || "off") : "off";
      const act = s && s.attributes ? String(s.attributes.hvac_action || "") : "";
      const tgt = s && s.attributes && s.attributes.temperature !== undefined ? this._fmtTemp(s.attributes.temperature) : "";
      if (act === "heating" || mode === "heat") cls = "lit";
      else if (act === "cooling" || mode === "cool") cls = "cyan-on";
      else if (mode !== "off" && mode !== "unavailable") cls = "green-on";
      if (!item.icon) icon = "mdi:air-conditioner";
      val = mode === "off" ? "OFF" : `${tgt} ${mode.toUpperCase()}`.trim();
    } else if (t === "lock") {
      const locked = !!s && s.state === "locked";
      const open = item.contact && this._isOn(item.contact);
      cls = open ? "red-on" : locked ? "green-on" : "lit";
      icon = open ? "mdi:door-open" : locked ? "mdi:lock" : "mdi:lock-open-variant";
      val = open ? "OPEN" : locked ? "LOCKED" : "UNLOCKED";
    } else if (t === "garage") {
      const cfg = this._config;
      const cov = this._st(item.entity || cfg.garage_entity);
      const open = (cov && cov.state === "open") || this._isOn(cfg.garage_contact);
      cls = open ? "red-on" : "green-on";
      icon = open ? "mdi:garage-open-variant" : "mdi:garage-variant";
      val = open ? "OPEN" : "CLOSED";
    } else if (t === "media") {
      const st = s ? s.state : "off";
      cls = st === "playing" ? "purple-on" : st === "paused" || st === "idle" || st === "on" ? "cyan-on" : "";
      if (!item.icon) icon = "mdi:speaker";
      val = st === "playing" ? "PLAYING" : st === "paused" ? "PAUSED" : st === "idle" ? "IDLE" : "OFF";
    } else if (t === "camera") {
      const mot = this._anyOn(item.motion);
      cls = mot ? "lit" : "cyan-on";
      if (!item.icon) icon = "mdi:cctv";
      val = mot ? "MOTION" : "LIVE";
    } else if (t === "sensor") {
      sensorBig = true;
      if (item.secondary_entity) {
        const s2 = this._st(item.secondary_entity);
        const v1 = s ? parseFloat(s.state) : NaN;
        const v2 = s2 ? parseFloat(s2.state) : NaN;
        cls = "cyan-on";
        if (!item.icon) icon = "mdi:thermometer";
        val = `${Number.isFinite(v1) ? Math.round(v1) + "°" : "--"} · ${Number.isFinite(v2) ? Math.round(v2) + "%" : "--"}`;
      } else if (item.entity && item.entity.startsWith("binary_sensor.")) {
        const on = !!s && s.state === "on";
        const dc = s && s.attributes ? s.attributes.device_class : "";
        if (dc === "moisture") {
          cls = on ? "red-on" : "green-on";
          if (!item.icon) icon = on ? "mdi:water-alert" : "mdi:water-check";
          val = on ? "LEAK!" : "DRY";
        } else if (dc === "motion" || dc === "occupancy") {
          cls = on ? "lit" : "cyan-on";
          if (!item.icon) icon = on ? "mdi:motion-sensor" : "mdi:motion-sensor-off";
          val = on ? "MOTION" : "CLEAR";
        } else {
          cls = on ? "lit" : "cyan-on";
          if (!item.icon) icon = "mdi:eye-outline";
          val = on ? "ACTIVE" : "CLEAR";
        }
      } else {
        const num = s ? parseFloat(s.state) : NaN;
        const unit = (s && s.attributes && s.attributes.unit_of_measurement) || "";
        const dc = s && s.attributes ? s.attributes.device_class : "";
        if (dc === "humidity" || unit === "%") {
          cls = "purple-on";
          if (!item.icon) icon = "mdi:water-percent";
          val = Number.isFinite(num) ? `${Math.round(num)}%` : "--%";
        } else if (dc === "temperature" || unit.includes("°")) {
          cls = "cyan-on";
          if (!item.icon) icon = "mdi:thermometer";
          val = Number.isFinite(num) ? `${Math.round(num)}°F` : "--°";
        } else {
          cls = "cyan-on";
          if (!item.icon) icon = "mdi:gauge";
          val = s ? String(s.state).toUpperCase() : "--";
        }
      }
    }
    return { cls, icon, val, spin, sensorBig };
  }

  _openHoneycomb(roomId, tapX, tapY) {
    const r = this.shadowRoot;
    const cfg = this._config;
    const rm = ((cfg.floorplan && cfg.floorplan.rooms) || []).find((x) => x.id === roomId);
    if (!rm || !Array.isArray(rm.honeycomb) || rm.honeycomb.length === 0) return;

    const stage = r.querySelector(".stage-wrap");
    const stageRect = stage ? stage.getBoundingClientRect() : { left: 0, top: 56, width: window.innerWidth, height: window.innerHeight - 180 };
    const chipEl = r.getElementById(`fp-chip-${roomId}`);
    const chipRect = chipEl ? chipEl.getBoundingClientRect() : null;

    let cx = chipRect ? chipRect.left + chipRect.width / 2 : Number.isFinite(tapX) ? tapX : stageRect.left + stageRect.width / 2;
    let cy = chipRect ? chipRect.top + chipRect.height / 2 : Number.isFinite(tapY) ? tapY : stageRect.top + stageRect.height / 2;

    const maxSize = Math.floor(Math.min(stageRect.width - 28, stageRect.height - 20));
    const size = Math.max(240, Math.min(cfg.honeycomb_size || 360, maxSize));
    const hexSize = Math.round(size * 0.34);
    const radius = Math.round(size * 0.315);
    const halfW = radius + Math.round(hexSize * 0.48);
    const halfH = Math.round(radius * 0.866) + Math.round(hexSize * 0.52);

    const minX = stageRect.left + halfW + 10;
    const maxX = stageRect.left + stageRect.width - halfW - 10;
    const minY = stageRect.top + halfH + 8;
    const maxY = stageRect.top + stageRect.height - halfH - 8;
    cx = maxX > minX ? Math.max(minX, Math.min(maxX, cx)) : stageRect.left + stageRect.width / 2;
    cy = maxY > minY ? Math.max(minY, Math.min(maxY, cy)) : stageRect.top + stageRect.height / 2;

    this._honeycomb = { roomId, cx, cy };

    const backdrop = r.getElementById("hc-backdrop");
    const cluster = r.getElementById("hc-cluster");
    backdrop.classList.add("open");
    cluster.classList.add("open");
    cluster.style.left = `${cx}px`;
    cluster.style.top = `${cy}px`;

    const items = rm.honeycomb.slice(0, 6);
    const anglesDeg = [-60, 0, 60, 120, 180, -120];
    const ts = rm.temp ? this._st(rm.temp) : null;
    const roomTempTxt = ts ? `${this._fmtTemp(ts.state)}F` : "";

    let html = `
      <div class="hc-slot center-s anim" id="hc-center" style="left:0px;top:0px;width:${hexSize}px;height:${hexSize}px;animation-delay:0ms;">
        <div class="hc-hex">
          <div class="hc-inner">
            <div class="hc-center-title">${rm.name}</div>
            ${roomTempTxt ? `<div class="hc-center-sub" id="hc-center-temp">${roomTempTxt}</div>` : ""}
            <div class="hc-center-close">&times; CLOSE</div>
          </div>
        </div>
      </div>
    `;

    items.forEach((item, idx) => {
      const rad = (anglesDeg[idx] * Math.PI) / 180;
      const dx = Math.round(Math.cos(rad) * radius);
      const dy = Math.round(Math.sin(rad) * radius);
      const vis = this._computeHexVisual(item);
      const delay = 28 * (idx + 1);
      html += `
        <div class="hc-slot ${vis.cls} anim" id="hc-item-${idx}" data-hc-idx="${idx}" style="left:${dx}px;top:${dy}px;width:${hexSize}px;height:${hexSize}px;animation-delay:${delay}ms;">
          <div class="hc-hex">
            <div class="hc-inner">
              <ha-icon class="hc-ico ${vis.spin ? "spin" : ""}" icon="${vis.icon}"></ha-icon>
              <div class="hc-name">${item.name || ""}</div>
              <div class="hc-val ${vis.sensorBig ? "sensor-big" : ""}">${vis.val}</div>
            </div>
          </div>
        </div>
      `;
    });

    cluster.innerHTML = html;

    // Bind center hex: tap = close, hold = open room dimmer/details drawer
    const centerEl = cluster.querySelector("#hc-center");
    if (centerEl) {
      let cTimer = null;
      let cHeld = false;
      centerEl.addEventListener("contextmenu", (ev) => ev.preventDefault());
      centerEl.addEventListener("pointerdown", () => {
        cHeld = false;
        if (cTimer) clearTimeout(cTimer);
        cTimer = setTimeout(() => {
          cHeld = true;
          this._closeHoneycomb();
          this._openDrawer("room", roomId);
        }, 440);
      });
      const cancelCenter = () => {
        if (cTimer) {
          clearTimeout(cTimer);
          cTimer = null;
        }
      };
      centerEl.addEventListener("pointerup", () => {
        cancelCenter();
        if (!cHeld) this._closeHoneycomb();
      });
      centerEl.addEventListener("pointerleave", cancelCenter);
      centerEl.addEventListener("pointercancel", cancelCenter);
    }

    // Bind 6 outer hexes: tap = toggle/action (stays open for toggles!), hold = more-info
    items.forEach((item, idx) => {
      const el = cluster.querySelector(`[data-hc-idx="${idx}"]`);
      if (!el) return;
      el.addEventListener("contextmenu", (ev) => ev.preventDefault());
      el.addEventListener("pointerdown", () => {
        this._hexHoldFired = false;
        if (this._hexHoldTimer) clearTimeout(this._hexHoldTimer);
        if (item.entity) {
          this._hexHoldTimer = setTimeout(() => {
            this._hexHoldFired = true;
            this._closeHoneycomb();
            this._openMoreInfo(item.entity);
          }, 460);
        }
      });
      const cancelHex = () => {
        if (this._hexHoldTimer) {
          clearTimeout(this._hexHoldTimer);
          this._hexHoldTimer = null;
        }
      };
      el.addEventListener("pointerup", () => {
        cancelHex();
        if (this._hexHoldFired) return;
        this._handleHexTap(item);
      });
      el.addEventListener("pointerleave", cancelHex);
      el.addEventListener("pointercancel", cancelHex);
    });
  }

  _handleHexTap(item) {
    const cfg = this._config;
    const t = this._resolveHexType(item);
    if (t === "light" && item.entity) {
      this._callService("light", "toggle", { entity_id: item.entity });
    } else if (t === "fan" && item.entity) {
      this._callService("fan", "toggle", { entity_id: item.entity });
    } else if (t === "switch" && item.entity) {
      this._callService("switch", "toggle", { entity_id: item.entity });
    } else if (t === "lock" && item.entity) {
      this._toggleLockSafe(item);
    } else if (t === "garage") {
      this._toggleGarageSafe();
    } else if (t === "climate") {
      this._closeHoneycomb();
      this._openDrawer("climate");
    } else if (t === "media" && item.entity) {
      this._closeHoneycomb();
      this._openMoreInfo(item.entity);
    } else if (t === "sensor" && item.entity) {
      this._closeHoneycomb();
      this._openMoreInfo(item.entity);
    } else if (t === "camera") {
      this._closeHoneycomb();
      if (item.action === "more-info" || (!item.camera_option && item.entity)) {
        this._openMoreInfo(item.entity);
      } else {
        if (item.camera_option && cfg.camera_select_entity) {
          this._callService("input_select", "select_option", {
            entity_id: cfg.camera_select_entity,
            option: item.camera_option,
          });
        }
        this._navigate(cfg.cameras_path);
      }
    }
  }

  _refreshHoneycombStates() {
    if (!this._honeycomb) return;
    const r = this.shadowRoot;
    const cfg = this._config;
    const rm = ((cfg.floorplan && cfg.floorplan.rooms) || []).find((x) => x.id === this._honeycomb.roomId);
    if (!rm || !Array.isArray(rm.honeycomb)) return;

    const cTemp = r.getElementById("hc-center-temp");
    if (cTemp && rm.temp) {
      const ts = this._st(rm.temp);
      cTemp.textContent = ts ? `${this._fmtTemp(ts.state)}F` : "";
    }

    rm.honeycomb.slice(0, 6).forEach((item, idx) => {
      const slot = r.getElementById(`hc-item-${idx}`);
      if (!slot) return;
      const vis = this._computeHexVisual(item);
      slot.classList.remove("lit", "cyan-on", "green-on", "purple-on", "red-on");
      if (vis.cls) slot.classList.add(vis.cls);
      const ico = slot.querySelector(".hc-ico");
      if (ico) {
        ico.setAttribute("icon", vis.icon);
        ico.classList.toggle("spin", vis.spin);
      }
      const valEl = slot.querySelector(".hc-val");
      if (valEl) valEl.textContent = vis.val;
    });
  }

  _closeHoneycomb() {
    if (this._hexHoldTimer) {
      clearTimeout(this._hexHoldTimer);
      this._hexHoldTimer = null;
    }
    this._honeycomb = null;
    const r = this.shadowRoot;
    const backdrop = r.getElementById("hc-backdrop");
    const cluster = r.getElementById("hc-cluster");
    if (backdrop) backdrop.classList.remove("open");
    if (cluster) {
      cluster.classList.remove("open");
      cluster.innerHTML = "";
    }
  }

  _updateOverlay() {
    const r = this.shadowRoot;
    const backdrop = r.getElementById("modal-backdrop");
    const card = r.getElementById("modal-card");
    if (!backdrop || !card) return;

    if (!this._confirm && !this._drawer) {
      backdrop.classList.remove("open");
      card.innerHTML = "";
      return;
    }

    backdrop.classList.add("open");

    if (this._confirm) {
      const c = this._confirm;
      card.className = "modal-card confirm-box";
      card.innerHTML = `
        <div class="confirm-title">${c.title}</div>
        <div class="confirm-sub">${c.subtitle}</div>
        <div class="confirm-actions">
          <button class="btn-cancel" id="cf-cancel">CANCEL</button>
          <button class="btn-go" id="cf-go" style="border-color:${c.color}; background:${c.color}2e;">${c.actionLabel}</button>
        </div>
      `;
      card.querySelector("#cf-cancel").addEventListener("click", () => this._closeConfirm());
      card.querySelector("#cf-go").addEventListener("click", () => {
        const fn = c.onConfirm;
        this._closeConfirm();
        if (fn) fn();
      });
      return;
    }

    card.className = "modal-card";
    const cfg = this._config;
    const type = this._drawer.type;

    if (type === "lights") {
      const rooms = (cfg.floorplan && cfg.floorplan.rooms) || [];
      const extras = cfg.interior_extra_lights || [];
      const litRooms = rooms.filter((rm) => this._anyOn(rm.lights || (rm.light ? [rm.light] : [])));
      const litExtras = extras.filter((ex) => this._isOn(ex.entity));
      const totalOn = litRooms.length + litExtras.length;
      card.innerHTML = `
        <div class="modal-head">
          <div class="modal-title">INTERIOR LIGHTS · ${totalOn > 0 ? `${totalOn} ON` : "ALL OFF"}</div>
          <button class="modal-close" id="m-close">CLOSE</button>
        </div>
        <div class="drawer-grid">
          ${rooms
            .filter((rm) => rm.light || (rm.lights && rm.lights.length))
            .map((rm) => {
              const ent = rm.light || rm.lights[0];
              const on = this._anyOn(rm.lights || [ent]);
              return `<div class="drawer-item ${on ? "on" : ""}" data-toggle-light="${ent}">
                <div><div class="d-name">${rm.name}</div><div class="d-sub">${on ? "Illuminated" : "Off"}</div></div>
                <span class="d-badge">${on ? "ON" : "OFF"}</span>
              </div>`;
            })
            .join("")}
          ${extras
            .map((ex) => {
              const on = this._isOn(ex.entity);
              return `<div class="drawer-item ${on ? "on" : ""}" data-toggle-light="${ex.entity}">
                <div><div class="d-name">${ex.name}</div><div class="d-sub">${on ? "Illuminated" : "Off"}</div></div>
                <span class="d-badge">${on ? "ON" : "OFF"}</span>
              </div>`;
            })
            .join("")}
        </div>
        <div class="mode-row">
          <button class="action-chip danger" id="btn-all-off">TURN OFF ALL INSIDE LIGHTS</button>
        </div>
      `;
      card.querySelector("#m-close").addEventListener("click", () => this._closeDrawer());
      card.querySelectorAll("[data-toggle-light]").forEach((el) => {
        el.addEventListener("click", () =>
          this._callService("light", "toggle", { entity_id: el.getAttribute("data-toggle-light") })
        );
      });
      card.querySelector("#btn-all-off").addEventListener("click", () => {
        this._openConfirm({
          title: "TURN OFF ALL INSIDE LIGHTS?",
          subtitle: "Turns off light.every_light and interior utility lights across the house.",
          actionLabel: "ALL INSIDE OFF",
          color: "#ff3b5c",
          onConfirm: () => {
            this._callService("light", "turn_off", { entity_id: "light.every_light" });
            (cfg.interior_extra_lights || []).forEach((ex) => {
              if (this._isOn(ex.entity)) this._callService("light", "turn_off", { entity_id: ex.entity });
            });
          },
        });
      });
    } else if (type === "exterior_lights") {
      const extLights = cfg.exterior_lights || [];
      const onCount = extLights.filter((l) => this._isOn(l.entity)).length;
      card.innerHTML = `
        <div class="modal-head">
          <div class="modal-title">EXTERIOR LIGHTS · ${onCount > 0 ? `${onCount} ON` : "ALL OFF"}</div>
          <button class="modal-close" id="m-close">CLOSE</button>
        </div>
        <div class="drawer-grid">
          ${extLights
            .map((l) => {
              const on = this._isOn(l.entity);
              return `<div class="drawer-item ${on ? "on" : ""}" data-toggle-ext="${l.entity}">
                <div><div class="d-name">${l.name}</div><div class="d-sub">${on ? "Active" : "Off"}</div></div>
                <span class="d-badge">${on ? "ON" : "OFF"}</span>
              </div>`;
            })
            .join("")}
        </div>
        <div class="mode-row">
          <button class="action-chip active" id="btn-ext-all-on">ALL OUTSIDE ON</button>
          <button class="action-chip danger" id="btn-ext-all-off">ALL OUTSIDE OFF</button>
        </div>
      `;
      card.querySelector("#m-close").addEventListener("click", () => this._closeDrawer());
      card.querySelectorAll("[data-toggle-ext]").forEach((el) => {
        el.addEventListener("click", () =>
          this._callService("light", "toggle", { entity_id: el.getAttribute("data-toggle-ext") })
        );
      });
      card.querySelector("#btn-ext-all-on").addEventListener("click", () => {
        this._callService("light", "turn_on", { entity_id: cfg.exterior_lights_group || "light.outside_lights" });
      });
      card.querySelector("#btn-ext-all-off").addEventListener("click", () => {
        this._callService("light", "turn_off", { entity_id: cfg.exterior_lights_group || "light.outside_lights" });
        extLights.forEach((l) => {
          if (this._isOn(l.entity)) this._callService("light", "turn_off", { entity_id: l.entity });
        });
      });
    } else if (type === "climate") {
      const climates = cfg.climates || [];
      card.innerHTML = `
        <div class="modal-head">
          <div class="modal-title">CLIMATE CONTROL</div>
          <button class="modal-close" id="m-close">CLOSE</button>
        </div>
        ${climates
          .map((cl) => {
            const s = this._st(cl.entity);
            const cur = s ? this._fmtTemp(s.attributes.current_temperature) : "--°";
            const tgt = s ? this._fmtTemp(s.attributes.temperature) : "--°";
            const mode = s ? s.state : "off";
            const act = s && s.attributes ? s.attributes.hvac_action || "" : "";
            const modes = (s && s.attributes && s.attributes.hvac_modes) || ["heat", "cool", "off"];
            return `
            <div class="slider-row" style="margin-bottom:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <div class="d-name" style="font-size:13px;">${cl.name}</div>
                  <div class="d-sub">Current: ${cur}F · Action: ${String(act || mode).toUpperCase()}</div>
                </div>
                <div style="display:flex;align-items:center;gap:10px;">
                  <button class="action-chip" style="min-width:48px;font-size:20px;" data-clim-step="${cl.entity}" data-delta="-1">−</button>
                  <span style="font-size:22px;font-weight:800;min-width:52px;text-align:center;">${tgt}</span>
                  <button class="action-chip" style="min-width:48px;font-size:20px;" data-clim-step="${cl.entity}" data-delta="1">+</button>
                </div>
              </div>
              <div class="mode-row">
                ${modes
                  .map(
                    (m) =>
                      `<button class="action-chip ${m === mode ? "active" : ""}" data-clim-mode="${cl.entity}" data-mode="${m}">${m.toUpperCase()}</button>`
                  )
                  .join("")}
              </div>
            </div>`;
          })
          .join("")}
      `;
      card.querySelector("#m-close").addEventListener("click", () => this._closeDrawer());
      card.querySelectorAll("[data-clim-step]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-clim-step");
          const d = parseInt(btn.getAttribute("data-delta"), 10);
          const s = this._st(id);
          if (!s) return;
          const cur = parseFloat(s.attributes.temperature);
          if (Number.isFinite(cur)) {
            this._callService("climate", "set_temperature", { entity_id: id, temperature: Math.round(cur + d) });
          }
        });
      });
      card.querySelectorAll("[data-clim-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this._callService("climate", "set_hvac_mode", {
            entity_id: btn.getAttribute("data-clim-mode"),
            hvac_mode: btn.getAttribute("data-mode"),
          });
        });
      });
    } else if (type === "security") {
      const alarm = this._st(cfg.alarm_entity);
      const aState = alarm ? alarm.state : "unknown";
      const cov = this._st(cfg.garage_entity);
      const garOpen = (cov && cov.state === "open") || this._isOn(cfg.garage_contact);
      const activeAlerts = (cfg.safety_sensors || []).filter((id) => this._isOn(id));
      card.innerHTML = `
        <div class="modal-head">
          <div class="modal-title">SECURITY · LOCKS · SAFETY SHIELD</div>
          <button class="modal-close" id="m-close">CLOSE</button>
        </div>
        <div class="drawer-item ${aState.startsWith("armed") ? "red" : "green"}" style="margin-bottom:12px;" id="sec-alarm-info">
          <div>
            <div class="d-name">ALARMO STATUS</div>
            <div class="d-sub">Tap to open Alarmo keypad / more info</div>
          </div>
          <span class="d-badge">${aState.toUpperCase().replace(/_/g, " ")}</span>
        </div>
        <div class="drawer-grid">
          ${(cfg.locks || [])
            .map((l) => {
              const s = this._st(l.entity);
              const locked = s && s.state === "locked";
              const open = l.contact && this._isOn(l.contact);
              return `<div class="drawer-item ${open ? "red" : locked ? "green" : "on"}" data-sec-lock="${l.id}">
                <div><div class="d-name">${l.name}</div><div class="d-sub">${open ? "DOOR OPEN" : locked ? "Locked · Closed" : "Unlocked"}</div></div>
                <span class="d-badge">${locked ? "LOCKED" : "UNLOCKED"}</span>
              </div>`;
            })
            .join("")}
          <div class="drawer-item ${garOpen ? "red" : "green"}" id="sec-gar-btn">
            <div><div class="d-name">Garage Door</div><div class="d-sub">${garOpen ? "Bay Open" : "Bay Closed"}</div></div>
            <span class="d-badge">${garOpen ? "OPEN" : "CLOSED"}</span>
          </div>
        </div>
        <div class="slider-row">
          <div class="d-name">LEAK & SMOKE SHIELD · ${activeAlerts.length === 0 ? "ALL CLEAR" : `${activeAlerts.length} ACTIVE`}</div>
          <div class="d-sub">${
            activeAlerts.length === 0
              ? `Monitoring ${(cfg.safety_sensors || []).length} water leak, smoke & CO sensors — all dry & normal.`
              : activeAlerts.map((id) => (this._st(id)?.attributes?.friendly_name || id)).join(" · ")
          }</div>
        </div>
      `;
      card.querySelector("#m-close").addEventListener("click", () => this._closeDrawer());
      card.querySelector("#sec-alarm-info").addEventListener("click", () => {
        this._closeDrawer();
        this._openMoreInfo(cfg.alarm_entity);
      });
      card.querySelector("#sec-gar-btn").addEventListener("click", () => this._toggleGarageSafe());
      const locksById = {};
      (cfg.locks || []).forEach((l) => (locksById[l.id] = l));
      card.querySelectorAll("[data-sec-lock]").forEach((el) => {
        const l = locksById[el.getAttribute("data-sec-lock")];
        if (l) el.addEventListener("click", () => this._toggleLockSafe(l));
      });
    } else if (type === "room") {
      const rm = ((cfg.floorplan && cfg.floorplan.rooms) || []).find((x) => x.id === this._drawer.roomId);
      if (!rm) return;
      const lightId = rm.light || (rm.lights && rm.lights[0]);
      const ls = this._st(lightId);
      const lOn = ls && ls.state === "on";
      const briPct = ls && ls.attributes && ls.attributes.brightness ? Math.round((ls.attributes.brightness / 255) * 100) : lOn ? 100 : 0;
      const fanOn = rm.fan && this._isOn(rm.fan);
      const ts = rm.temp ? this._st(rm.temp) : null;
      const extras = Array.isArray(rm.extra_lights) ? rm.extra_lights : [];
      card.innerHTML = `
        <div class="modal-head">
          <div class="modal-title">${rm.name.toUpperCase()} CONTROLS ${ts ? `· ${this._fmtTemp(ts.state)}F` : ""}</div>
          <button class="modal-close" id="m-close">CLOSE</button>
        </div>
        <div class="drawer-grid">
          ${lightId
            ? `<div class="drawer-item ${lOn ? "on" : ""}" id="rm-light-toggle">
                <div><div class="d-name">Room Lights</div><div class="d-sub">${lOn ? `${briPct}% brightness` : "Off"}</div></div>
                <span class="d-badge">${lOn ? "ON" : "OFF"}</span>
              </div>`
            : ""}
          ${rm.fan
            ? `<div class="drawer-item ${fanOn ? "cyan" : ""}" id="rm-fan-toggle">
                <div><div class="d-name">Room Fan</div><div class="d-sub">${fanOn ? "Running" : "Off"}</div></div>
                <span class="d-badge">${fanOn ? "ON" : "OFF"}</span>
              </div>`
            : ""}
          ${extras
            .map((eid) => {
              const es = this._st(eid);
              const eOn = es && es.state === "on";
              const eName = (es && es.attributes && es.attributes.friendly_name) || eid;
              return `<div class="drawer-item ${eOn ? "on" : ""}" data-extra-light="${eid}">
                <div><div class="d-name">${eName}</div><div class="d-sub">Accent / Auxiliary</div></div>
                <span class="d-badge">${eOn ? "ON" : "OFF"}</span>
              </div>`;
            })
            .join("")}
        </div>
        ${lightId
          ? `<div class="slider-row">
              <div style="display:flex;justify-content:space-between;">
                <span class="d-name">BRIGHTNESS</span>
                <span class="d-sub" id="rm-bri-lbl">${briPct}%</span>
              </div>
              <input type="range" min="1" max="100" value="${Math.max(1, briPct)}" id="rm-bri-slider"/>
            </div>`
          : ""}
        <div class="mode-row">
          ${lightId ? `<button class="action-chip" id="rm-more-light">MORE LIGHT OPTIONS</button>` : ""}
          ${rm.fan ? `<button class="action-chip" id="rm-more-fan">FAN SPEED / OPTIONS</button>` : ""}
        </div>
      `;
      card.querySelector("#m-close").addEventListener("click", () => this._closeDrawer());
      card.querySelectorAll("[data-extra-light]").forEach((el) => {
        el.addEventListener("click", () =>
          this._callService("light", "toggle", { entity_id: el.getAttribute("data-extra-light") })
        );
      });
      if (lightId) {
        card.querySelector("#rm-light-toggle").addEventListener("click", () =>
          this._callService("light", "toggle", { entity_id: lightId })
        );
        const slider = card.querySelector("#rm-bri-slider");
        slider.addEventListener("input", () => {
          card.querySelector("#rm-bri-lbl").textContent = `${slider.value}%`;
        });
        slider.addEventListener("change", () => {
          this._callService("light", "turn_on", {
            entity_id: lightId,
            brightness_pct: parseInt(slider.value, 10),
          });
        });
        card.querySelector("#rm-more-light").addEventListener("click", () => {
          this._closeDrawer();
          this._openMoreInfo(lightId);
        });
      }
      if (rm.fan) {
        card.querySelector("#rm-fan-toggle").addEventListener("click", () =>
          this._callService("fan", "toggle", { entity_id: rm.fan })
        );
        card.querySelector("#rm-more-fan").addEventListener("click", () => {
          this._closeDrawer();
          this._openMoreInfo(rm.fan);
        });
      }
    }
  }
}

if (!customElements.get("neon-home-twin-card")) {
  customElements.define("neon-home-twin-card", NeonHomeTwinCard);
}
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "neon-home-twin-card")) {
  window.customCards.push({
    type: "neon-home-twin-card",
    name: "Neon Home Twin Card",
    description: "Zero-scroll 3-band 3D Isometric Floor Plan & Living Home Exterior wall tablet HUD.",
  });
}
console.info(`%c NEON-HOME-TWIN-CARD %c v${CARD_VERSION} `, "background:#00e5ff;color:#060a14;font-weight:700", "background:#0f172a;color:#00e5ff;font-weight:700");
