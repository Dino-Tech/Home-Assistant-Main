/**
 * neon-kiosk-cameras-card.js (v1.0.0)
 * Strictly-single-stream full-bleed 16:9 Neon HUD Camera Switcher for wall kiosks.
 * Engineered for Android 10 (2GB RAM, limited hardware MediaCodec decoders):
 * - NEVER pre-mounts inactive cameras (eliminates state-switch's 11-concurrent-WebRTC decoder exhaustion).
 * - Explicitly stops & releases <video> MediaStreams and unmounts the old player before mounting the next.
 * - Instant optimistic active-button highlight + two-way sync with input_select.camera_hud_view.
 * - Zero-scroll 100dvh layout: calc(100dvh - 80px) full-bleed viewport + 80px Neon HUD footer bar.
 */

const CAM_CARD_VERSION = "1.0.3";

class NeonKioskCamerasCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._hass = null;
    this._built = false;
    this._activeId = null;
    this._mountedId = null;
    this._mountSeq = 0;
    this._mountTimer = null;
    this._styleObserver = null;
    this._streamCard = null;
    this._localSelectUntil = 0;
    this._helpersPromise = null;
  }

  static getStubConfig() {
    return {
      select_entity: "input_select.camera_hud_view",
      home_path: "/dashboard-test/kiosk-den",
      default_camera: "driveway",
    };
  }

  setConfig(config) {
    if (!config) throw new Error("Missing configuration");
    this._config = {
      select_entity: config.select_entity || "input_select.camera_hud_view",
      home_path: config.home_path || "/dashboard-test/kiosk-den",
      default_camera: config.default_camera || "driveway",
      exterior: Array.isArray(config.exterior) ? config.exterior : [],
      interior: Array.isArray(config.interior) ? config.interior : [],
    };
    this._allCams = [...this._config.exterior, ...this._config.interior];
    this._camMap = {};
    this._allCams.forEach((c) => {
      this._camMap[c.id] = c;
    });
    this._built = false;
    this._mountedId = null;
    if (this._hass) this._buildAndSync();
  }

  connectedCallback() {
    if (this._built && this._hass && !this._streamCard && this._activeId) {
      this._mountCamera(this._activeId, true);
    }
  }

  disconnectedCallback() {
    this._teardownStream();
  }

  getCardSize() {
    return 12;
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!this._built) {
      this._buildAndSync();
      return;
    }
    if (this._streamCard) {
      this._streamCard.hass = hass;
    }
    const selState = this._getSelectState();
    const now = Date.now();
    if (
      selState &&
      this._camMap[selState] &&
      selState !== this._activeId &&
      now >= this._localSelectUntil
    ) {
      this._activeId = selState;
      this._updateFooterAndHud();
      this._mountCamera(selState, false);
    } else {
      this._updateFooterAndHud();
    }
  }

  _getSelectState() {
    const id = this._config && this._config.select_entity;
    const s = id && this._hass && this._hass.states ? this._hass.states[id] : null;
    return s && s.state ? s.state : null;
  }

  _anyMotion(motionList) {
    if (!motionList || !this._hass || !this._hass.states) return false;
    const arr = Array.isArray(motionList) ? motionList : [motionList];
    return arr.some((id) => {
      const s = this._hass.states[id];
      return !!s && s.state === "on";
    });
  }

  _navigate(path) {
    if (!path) return;
    this._teardownStream();
    window.history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { bubbles: true, composed: true }));
  }

  _selectCamera(camId, forceRemount = false) {
    if (!this._camMap[camId]) return;
    const changed = camId !== this._activeId;
    this._activeId = camId;
    this._localSelectUntil = Date.now() + 2000;
    this._updateFooterAndHud();

    if (this._hass && this._config.select_entity && this._getSelectState() !== camId) {
      this._hass.callService("input_select", "select_option", {
        entity_id: this._config.select_entity,
        option: camId,
      });
    }

    if (changed || forceRemount || this._mountedId !== camId) {
      this._mountCamera(camId, forceRemount);
    }
  }

  _cycleInterior() {
    const list = this._config.interior || [];
    if (!list.length) return;
    const idx = list.findIndex((c) => c.id === this._activeId);
    const next = list[(idx + 1) % list.length];
    this._selectCamera(next.id, false);
  }

  _stopVideosDeep(root) {
    if (!root) return;
    try {
      const videos = root.querySelectorAll ? root.querySelectorAll("video") : [];
      videos.forEach((v) => {
        try {
          v.pause();
          if (v.srcObject && typeof v.srcObject.getTracks === "function") {
            v.srcObject.getTracks().forEach((tr) => {
              try { tr.stop(); } catch (_) {}
            });
          }
          v.srcObject = null;
          v.removeAttribute("src");
          v.load();
        } catch (_) {}
      });
      const all = root.querySelectorAll ? root.querySelectorAll("*") : [];
      all.forEach((el) => {
        if (el.shadowRoot) this._stopVideosDeep(el.shadowRoot);
      });
    } catch (_) {}
  }

  _teardownStream() {
    this._mountSeq++;
    if (this._mountTimer) {
      clearTimeout(this._mountTimer);
      this._mountTimer = null;
    }
    if (this._styleObserver) {
      this._styleObserver.disconnect();
      this._styleObserver = null;
    }
    if (this._streamCard) {
      this._stopVideosDeep(this._streamCard);
      if (this._streamCard.shadowRoot) this._stopVideosDeep(this._streamCard.shadowRoot);
      try {
        this._streamCard.remove();
      } catch (_) {}
      this._streamCard = null;
    }
    const slot = this.shadowRoot && this.shadowRoot.getElementById("stream-slot");
    if (slot) slot.innerHTML = "";
    this._mountedId = null;
  }

  _injectFullBleedStyles(card) {
    const ensureStyle = (sr, id, cssText) => {
      if (!sr) return;
      let st = sr.getElementById ? sr.getElementById(id) : null;
      if (!st) {
        st = document.createElement("style");
        st.id = id;
        sr.appendChild(st);
      }
      if (st.textContent !== cssText) st.textContent = cssText;
    };

    const applyTree = () => {
      if (!card || !card.isConnected) return false;
      const csr = card.shadowRoot;
      if (csr) {
        ensureStyle(
          csr,
          "nk-card-css",
          `ha-card { height: 100% !important; width: 100% !important; border: none !important; border-radius: 0 !important; background: #000 !important; overflow: hidden !important; box-shadow: none !important; }
           hui-image { height: 100% !important; width: 100% !important; display: block !important; }
           .box { display: none !important; }`
        );
        const img = csr.querySelector("hui-image");
        if (img && img.shadowRoot) {
          ensureStyle(
            img.shadowRoot,
            "nk-img-css",
            `:host, #container, .ratio, ha-camera-stream { height: 100% !important; width: 100% !important; padding-bottom: 0 !important; display: block !important; }
             img { height: 100% !important; width: 100% !important; object-fit: contain !important; background: #000 !important; }`
          );
          const stream = img.shadowRoot.querySelector("ha-camera-stream");
          if (stream && stream.shadowRoot) {
            ensureStyle(
              stream.shadowRoot,
              "nk-stream-css",
              `:host, ha-web-rtc-player, ha-hls-player, img { height: 100% !important; width: 100% !important; display: block !important; background: #000 !important; }
               img { object-fit: contain !important; }`
            );
            const rtc = stream.shadowRoot.querySelector("ha-web-rtc-player, ha-hls-player");
            if (rtc && rtc.shadowRoot) {
              ensureStyle(
                rtc.shadowRoot,
                "nk-rtc-css",
                `:host { height: 100% !important; width: 100% !important; display: flex !important; align-items: center !important; justify-content: center !important; background: #000 !important; }
                 video { height: 100% !important; max-height: 100% !important; width: 100% !important; max-width: 100% !important; object-fit: contain !important; background: #000 !important; }`
              );
              const vid = rtc.shadowRoot.querySelector("video");
              if (vid) return true;
            }
          }
        }
      }
      return false;
    };

    applyTree();
    let tries = 0;
    const tick = () => {
      if (!card.isConnected || this._streamCard !== card) return;
      const done = applyTree();
      tries++;
      if (!done && tries < 25) {
        setTimeout(tick, 180);
      }
    };
    setTimeout(tick, 120);
  }

  _mountCamera(camId, forceRemount) {
    const cam = this._camMap[camId];
    if (!cam) return;
    if (!forceRemount && this._mountedId === camId && this._streamCard) return;

    this._teardownStream();
    const mySeq = ++this._mountSeq;

    const loading = this.shadowRoot.getElementById("loading-pill");
    const loadingText = this.shadowRoot.getElementById("loading-text");
    if (loading && loadingText) {
      loadingText.textContent = `CONNECTING · ${cam.name}`;
      loading.classList.add("show");
    }

    // 80ms breath lets Android MediaCodec cleanly release the previous hardware decoder
    this._mountTimer = setTimeout(async () => {
      this._mountTimer = null;
      if (mySeq !== this._mountSeq || !this.isConnected) return;

      try {
        if (!this._helpersPromise) {
          this._helpersPromise = window.loadCardHelpers();
        }
        const helpers = await this._helpersPromise;
        if (mySeq !== this._mountSeq || !this.isConnected) return;

        const el = await helpers.createCardElement({
          type: "picture-glance",
          camera_view: "live",
          camera_image: cam.entity,
          entities: [],
          tap_action: { action: "none" },
          hold_action: { action: "none" },
        });
        if (mySeq !== this._mountSeq || !this.isConnected) return;

        el.style.display = "block";
        el.style.width = "100%";
        el.style.height = "100%";
        el.hass = this._hass;

        const slot = this.shadowRoot.getElementById("stream-slot");
        if (!slot) return;
        slot.innerHTML = "";
        slot.appendChild(el);
        this._streamCard = el;
        this._mountedId = camId;
        this._injectFullBleedStyles(el);

        // Hide connecting overlay once element is mounted (or after short settle)
        setTimeout(() => {
          if (mySeq === this._mountSeq && loading) {
            loading.classList.remove("show");
          }
        }, 700);
      } catch (err) {
        console.error("[neon-kiosk-cameras-card] Mount error:", err);
        if (loadingText) loadingText.textContent = `STREAM ERROR · TAP RELOAD`;
      }
    }, 80);
  }

  _buildAndSync() {
    const cfg = this._config;
    const sel = this._getSelectState();
    this._activeId = sel && this._camMap[sel] ? sel : cfg.default_camera;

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
          --video-max-height: calc(100dvh - 80px);
        }
        *, *::before, *::after { box-sizing: border-box; }
        .shell {
          display: flex;
          flex-direction: column;
          width: 100%;
          height: 100%;
          background: #000;
          overflow: hidden;
        }
        .viewport {
          position: relative;
          flex: 1 1 auto;
          min-height: 0;
          height: calc(100dvh - 80px);
          width: 100%;
          background: #000;
          overflow: hidden;
          --video-max-height: calc(100dvh - 80px);
        }
        #stream-slot {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
        }
        .hud-top-left {
          position: absolute;
          bottom: 12px;
          left: 14px;
          z-index: 15;
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 7px 14px;
          border-radius: 999px;
          background: rgba(6, 10, 20, 0.80);
          border: 1.5px solid rgba(0, 229, 255, 0.58);
          box-shadow: 0 0 16px rgba(0, 229, 255, 0.25);
          pointer-events: none;
        }
        .live-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #39ff14;
          box-shadow: 0 0 8px #39ff14;
        }
        .hud-cam-name {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 1.2px;
          color: #f8fafc;
        }
        .hud-motion-tag {
          display: none;
          padding: 2px 8px;
          border-radius: 999px;
          background: rgba(255, 159, 28, 0.24);
          border: 1px solid #ff9f1c;
          color: #ffcf70;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.8px;
        }
        .hud-motion-tag.show { display: inline-block; }

        .hud-reload {
          position: absolute;
          top: 12px;
          right: 14px;
          z-index: 15;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 12px;
          border-radius: 10px;
          background: rgba(6, 10, 20, 0.76);
          border: 1.5px solid rgba(148, 163, 184, 0.35);
          color: #cbd5e1;
          font-family: inherit;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.8px;
          cursor: pointer;
        }
        .hud-reload:active { transform: scale(0.95); border-color: #00e5ff; color: #fff; }
        .hud-reload ha-icon { --mdc-icon-size: 16px; color: #00e5ff; }

        .loading-pill {
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          z-index: 12;
          display: none;
          align-items: center;
          gap: 10px;
          padding: 10px 18px;
          border-radius: 999px;
          background: rgba(6, 10, 20, 0.88);
          border: 1.5px solid rgba(0, 229, 255, 0.65);
          color: #7eeeff;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.1px;
          pointer-events: none;
        }
        .loading-pill.show { display: inline-flex; }

        .footer {
          flex: 0 0 80px;
          height: 80px;
          display: grid;
          grid-template-columns: repeat(8, minmax(0, 1fr));
          gap: 8px;
          padding: 10px 10px;
          background: #080d18;
          border-top: 1.5px solid rgba(0, 229, 255, 0.38);
          align-items: center;
          z-index: 20;
        }
        .cam-btn {
          height: 58px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
          padding: 4px 6px;
          border-radius: 12px;
          background: rgba(15, 23, 42, 0.92);
          border: 1.5px solid rgba(148, 163, 184, 0.28);
          color: #cbd5e1;
          font-family: inherit;
          font-size: 9.8px;
          font-weight: 800;
          letter-spacing: 0.65px;
          cursor: pointer;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          transition: background 0.15s, border-color 0.15s, box-shadow 0.15s, transform 0.08s;
        }
        .cam-btn:active { transform: scale(0.95); }
        .cam-btn ha-icon { --mdc-icon-size: 22px; color: #94a3b8; }

        .cam-btn.home {
          background: rgba(0, 229, 255, 0.14);
          border-color: rgba(0, 229, 255, 0.72);
          box-shadow: 0 0 12px rgba(0, 229, 255, 0.25);
          color: #e0f2fe;
        }
        .cam-btn.home ha-icon { color: #00e5ff; }

        .cam-btn.active {
          background: rgba(0, 229, 255, 0.22);
          border-color: #00e5ff;
          box-shadow: 0 0 14px rgba(0, 229, 255, 0.42);
          color: #ffffff;
        }
        .cam-btn.active ha-icon { color: #00e5ff; }

        .cam-btn.motion:not(.active) {
          background: rgba(255, 159, 28, 0.18);
          border-color: #ff9f1c;
          color: #ffcf70;
        }
        .cam-btn.motion:not(.active) ha-icon { color: #ff9f1c; }

        .cam-btn.interior {
          border-color: rgba(192, 132, 252, 0.45);
          color: #f3e8ff;
        }
        .cam-btn.interior ha-icon { color: #c084fc; }
        .cam-btn.interior.active {
          background: rgba(192, 132, 252, 0.24);
          border-color: #c084fc;
          box-shadow: 0 0 14px rgba(192, 132, 252, 0.42);
          color: #ffffff;
        }

        @media (max-width: 1150px) {
          .footer { gap: 5px; padding: 8px 6px; }
          .cam-btn { font-size: 8.5px; letter-spacing: 0.4px; }
          .cam-btn ha-icon { --mdc-icon-size: 19px; }
        }
      </style>

      <div class="shell">
        <div class="viewport">
          <div id="stream-slot"></div>
          <div class="hud-top-left">
            <span class="live-dot"></span>
            <span class="hud-cam-name" id="hud-cam-name">LIVE</span>
            <span class="hud-motion-tag" id="hud-motion-tag">MOTION</span>
          </div>
          <button class="hud-reload" id="btn-reload">
            <ha-icon icon="mdi:refresh"></ha-icon>
            <span>RELOAD</span>
          </button>
          <div class="loading-pill" id="loading-pill">
            <ha-icon icon="mdi:cctv" style="--mdc-icon-size:18px;color:#00e5ff;"></ha-icon>
            <span id="loading-text">CONNECTING...</span>
          </div>
        </div>

        <div class="footer">
          <button class="cam-btn home" id="btn-home">
            <ha-icon icon="mdi:home-floor-a"></ha-icon>
            <span>HOME</span>
          </button>
          ${cfg.exterior
            .map(
              (c) => `
            <button class="cam-btn" id="btn-cam-${c.id}" data-cam-id="${c.id}">
              <ha-icon icon="${c.icon || "mdi:cctv"}"></ha-icon>
              <span>${c.name}</span>
            </button>`
            )
            .join("")}
          <button class="cam-btn interior" id="btn-interior">
            <ha-icon icon="mdi:home-search"></ha-icon>
            <span id="lbl-interior">INTERIOR ▸</span>
          </button>
        </div>
      </div>
    `;

    const r = this.shadowRoot;
    r.getElementById("btn-home").addEventListener("click", () => {
      let dest = cfg.home_path;
      try {
        dest = sessionStorage.getItem("neon_kiosk_home_path") || cfg.home_path;
      } catch (_) {}
      this._navigate(dest);
    });
    r.getElementById("btn-reload").addEventListener("click", () => this._selectCamera(this._activeId, true));
    r.getElementById("btn-interior").addEventListener("click", () => this._cycleInterior());
    r.querySelectorAll("[data-cam-id]").forEach((btn) => {
      btn.addEventListener("click", () => this._selectCamera(btn.getAttribute("data-cam-id"), false));
    });

    this._built = true;
    this._updateFooterAndHud();
    this._mountCamera(this._activeId, true);
  }

  _updateFooterAndHud() {
    if (!this._built) return;
    const r = this.shadowRoot;
    const cfg = this._config;
    const cur = this._camMap[this._activeId];

    const nameEl = r.getElementById("hud-cam-name");
    if (nameEl && cur) nameEl.textContent = cur.name;

    const motTag = r.getElementById("hud-motion-tag");
    if (motTag) {
      motTag.classList.toggle("show", !!(cur && this._anyMotion(cur.motion)));
    }

    cfg.exterior.forEach((c) => {
      const btn = r.getElementById(`btn-cam-${c.id}`);
      if (!btn) return;
      btn.classList.toggle("active", this._activeId === c.id);
      btn.classList.toggle("motion", this._anyMotion(c.motion));
    });

    const intBtn = r.getElementById("btn-interior");
    const intLbl = r.getElementById("lbl-interior");
    const activeInt = cfg.interior.find((c) => c.id === this._activeId);
    if (intBtn && intLbl) {
      intBtn.classList.toggle("active", !!activeInt);
      intLbl.textContent = activeInt ? `${activeInt.name} ▸` : "INTERIOR ▸";
    }
  }
}

if (!customElements.get("neon-kiosk-cameras-card")) {
  customElements.define("neon-kiosk-cameras-card", NeonKioskCamerasCard);
}
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "neon-kiosk-cameras-card")) {
  window.customCards.push({
    type: "neon-kiosk-cameras-card",
    name: "Neon Kiosk Cameras Card",
    description: "Strictly-single-stream full-bleed 16:9 Neon HUD camera switcher for wall kiosks.",
  });
}
console.info(`%c NEON-KIOSK-CAMERAS-CARD %c v${CAM_CARD_VERSION} `, "background:#00e5ff;color:#060a14;font-weight:700", "background:#0f172a;color:#00e5ff;font-weight:700");
