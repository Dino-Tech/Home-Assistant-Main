/**
 * weather-neon-card v3.10.4
 * Carte météo néon Neo Tokyo pour Home Assistant.
 * Icônes SVG animées · accent couleur par météo · forecast en tuiles + barre min/max ·
 * FX canvas (pluie, vent, brouillard, givre, éclairs ramifiés) · nuit étoilée + lune à
 * phase réelle · vigilance Météo-France · Atmo France (air/pollens) · GLITCH le chat.
 *
 * Installation :
 *   1. Copier dans /config/www/weather-neon-card.js
 *   2. Ressources HA → /local/weather-neon-card.js (type: module)
 *
 * Config minimale :
 *   type: custom:weather-neon-card
 *   entity: weather.ma_station
 *
 * Options (défaut) :
 *   entity            (requis)   entité weather.*
 *   name                         libellé du lieu (défaut: friendly_name nettoyé)
 *   show_name         (true)     false (ou name: "") masque le libellé du lieu
 *   forecast_type     (daily)    daily | hourly
 *   forecast_count    (5)        nb de colonnes de prévision
 *   reactive_bg       (false)    fond dégradé selon la météo (sinon fond du thème)
 *   alert_entity                 vigilance MF, ex: sensor.<dept>_weather_alert
 *   sun_entity        (sun.sun)  lever/coucher pour la colonne droite + repli jour/nuit
 *   night_from_sun    (true)     recalcule jour/nuit ici (MF commute sur tranches horaires
 *                                fixes, pas sur l'éphéméride) ; false = condition brute
 *   lux_entity                   capteur de luminosité, 1re intention ; vide = soleil seul
 *   show_aside        (true)     colonne droite (lever/coucher/rafales)
 *   glitch            (true)     GLITCH le chat (pop depuis le divider)
 *   particles         (true)     tous les effets atmosphériques (CSS + canvas)
 *   neon_fx           (true)     scanlines + température glitchée
 *   frost             (true)     givre fractal quand temp ≤ frost_below
 *   frost_below       (3)        seuil °C du givre
 *   mood_accent       (true)     l'accent couleur de la card suit la condition
 *   orbitron          (false)    typo Orbitron (Google Fonts) sur temp/jours
 *   wind_entity / rain_chance_entity / snow_chance_entity   (auto-détectés sinon)
 *   show_humidity / show_wind / show_pressure (true)
 *   show_atmo         (true)     pastilles Atmo France
 *   air_entity (+ air_entity_next) / pollen_entity (+ pollen_entity_next)
 */

const VERSION = '3.10.4';

// ── Device detection (cf CARDS-METHOD.md) — allège les effets canvas sur tablette/mobile
const WNC_IS_IPAD = /iPad/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const WNC_IS_LOW_POWER = WNC_IS_IPAD || /iPhone|iPad|iPod|Android|Mobile|HomeAssistant/i.test(navigator.userAgent);

// ═══════════════════════════════════════════════════════
//  CONTEXTE WEBGL UNIQUE (v3.2.0)
// ═══════════════════════════════════════════════════════
// Chromium plafonne les contextes WebGL actifs d'une page a 8 sous Android (16
// ailleurs) et, au-dela, evince le MOINS RECEMMENT UTILISE (plus petit flush id,
// webgl_rendering_context_base.cc OldestContext). Cette card en ouvrait jusqu'a 4
// (ciel, fx, lune, aurore), detruits puis recrees a chaque detachement : sur le
// Pixel, l'app HA depassait 8 et nixie / la lune devenaient blanches (29 WARNING
// dans la WebView). Le vieil iPad, lui, a 16.
// Desormais UN contexte pour toutes les couches ET toutes les instances, sur un
// canvas hors DOM qui survit aux detachements. Chaque couche y dessine puis est
// recopiee (drawImage, dans la meme tache) dans SON canvas, devenu un canvas 2D :
// les calques restent intercales avec le DOM comme avant. Effet de bord voulu :
// un canvas 2D garde sa derniere image -- si le contexte saute, le ciel se FIGE
// au lieu de blanchir.
const WNC_GL = {
  cv: null, gl: null, lostAt: 0, failed: false, maxAttr: 8,
  users: new Set(), progs: new Map(), tri: null, _relT: null,

  // Le contexte vivant, ou null (pas de WebGL, ou perdu en attente de restauration).
  get() {
    if (this.failed) return null;
    const old = this.gl;
    if (old && !old.isContextLost()) return old;
    if (old) {
      const now = performance.now();
      if (!this.lostAt) this.lostAt = now;      // perte vue AVANT son evenement
      // 5 s pour que Chrome le rende ('webglcontextrestored'). Au-dela on abandonne ce
      // canvas : un canvas dont le contexte est perdu n'en redonne JAMAIS un neuf.
      if (now - this.lostAt < 5000) return null;
      for (const u of [...this.users]) u._glLost();   // son 'lost' sera desormais ignore
    }
    this._drop();
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    cv.dataset.wncShared = '1';                 // reperable par les sondes (glctx.py)
    const gl = cv.getContext('webgl', {
      alpha: true, premultipliedAlpha: true, antialias: false,
      depth: false, stencil: false, powerPreference: 'low-power',
      // false suffit : chaque passe est recopiee dans la meme tache, avant toute
      // composition. La persistance est portee par les canvas 2D cibles.
      preserveDrawingBuffer: false,
    });
    if (!gl) { this.failed = true; return null; }
    cv.addEventListener('webglcontextlost', (e) => {
      if (cv !== this.cv) return;               // canvas abandonne ou libere : on ignore
      e.preventDefault();                       // sans ca, jamais de 'restored'
      this.lostAt = this.lostAt || performance.now();
      this.progs.clear(); this.tri = null;
      for (const u of [...this.users]) u._glLost();
      // Pas de 'restored' sous 5 s : on relance les cards, leur get() ouvrira un canvas
      // neuf. Sans ce minuteur, rien ne redemande le contexte (toutes les boucles sont
      // arretees) avant le prochain _render -- ciel fige jusqu'a la prochaine meteo.
      setTimeout(() => {
        if (cv !== this.cv || !this.gl.isContextLost()) return;
        for (const u of [...this.users]) u._glRestored();
      }, 5100);
    }, false);
    cv.addEventListener('webglcontextrestored', () => {
      if (cv !== this.cv) return;
      this.lostAt = 0;
      for (const u of [...this.users]) u._glRestored();
    }, false);
    this.cv = cv; this.gl = gl;
    this.maxAttr = gl.getParameter(gl.MAX_VERTEX_ATTRIBS) || 8;
    // remplace un contexte abandonne : les cards rallument leurs couches tout de suite
    // (hors de la pile d'appel courante -- c'est peut-etre l'une d'elles qui demande).
    if (old) setTimeout(() => { for (const u of [...this.users]) u._glRestored(); }, 0);
    return gl;
  },

  _drop() { this.cv = null; this.gl = null; this.lostAt = 0; this.progs.clear(); this.tri = null; },

  hold(card) { clearTimeout(this._relT); this._relT = null; this.users.add(card); },
  // Plus aucune card : on garde le contexte 30 s (une reconstruction de vue detache
  // puis rattache en moins d'une seconde -- 3 fois en 4,5 s mesure sur le Pixel),
  // puis on le rend.
  release(card) {
    this.users.delete(card);
    if (this.users.size || this._relT || !this.gl) return;
    this._relT = setTimeout(() => {
      this._relT = null;
      if (this.users.size || !this.gl) return;
      const gl = this.gl;
      this._drop();                             // AVANT : le 'lost' qui suit est ignore
      const ext = gl.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
    }, 30000);
  },

  // Programme partage entre couches et instances : compile une fois par contexte.
  // ⚠️ Partage => une couche doit poser TOUS ses uniforms a chaque passe (c'est le cas
  // des 5 programmes) : rien ne doit etre pose une seule fois a l'init.
  prog(key, vsSrc, fsSrc, unames, tag) {
    if (this.progs.has(key)) return this.progs.get(key);
    const gl = this.gl;
    const mk = (t, s) => {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error(`[weather-neon-card-webgl] ${tag} shader:`, gl.getShaderInfoLog(sh));
        return null;
      }
      return sh;
    };
    const vs = mk(gl.VERTEX_SHADER, vsSrc), fs = mk(gl.FRAGMENT_SHADER, fsSrc);
    let P = null;
    if (vs && fs) {
      const pr = gl.createProgram();
      gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
      if (gl.getProgramParameter(pr, gl.LINK_STATUS)) {
        const U = {};
        for (const n of unames) U[n] = gl.getUniformLocation(pr, n);
        P = { pr, U, ap: gl.getAttribLocation(pr, 'p') };
      } else console.error(`[weather-neon-card-webgl] ${tag} link:`, gl.getProgramInfoLog(pr));
    }
    this.progs.set(key, P);                     // null aussi : on ne recompile pas a chaque frame
    return P;
  },

  // le triangle plein cadre, commun a toutes les couches
  triBuf() {
    const gl = this.gl;
    if (!this.tri) {
      this.tri = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.tri);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    }
    return this.tri;
  },

  use(P) {
    const gl = this.gl;
    gl.useProgram(P.pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.triBuf());
    if (P.ap >= 0) { gl.enableVertexAttribArray(P.ap); gl.vertexAttribPointer(P.ap, 2, gl.FLOAT, false, 0, 0); }
  },

  // Ouvre une passe w x h. Remet TOUT l'etat que chaque couche tenait pour acquis
  // quand elle avait son propre contexte : rien ne doit fuir d'une couche a l'autre.
  begin(w, h) {
    const gl = this.get();
    if (!gl || !w || !h) return null;
    const cv = this.cv;
    // le canvas partage ne fait que GRANDIR : le retailler a chaque passe
    // reallouerait le drawing buffer plusieurs fois par frame.
    if (cv.width < w || cv.height < h) {
      cv.width = Math.max(cv.width, w); cv.height = Math.max(cv.height, h);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    for (let i = 0; i < this.maxAttr; i++) gl.disableVertexAttribArray(i);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return gl;
  },

  // Recopie la passe dans le canvas 2D de la couche. viewport(0,0) = coin BAS-gauche
  // du drawing buffer, d'ou la source en (0, H-h).
  blit(dst) {
    const g = dst.getContext('2d');
    if (!g) return;
    const w = dst.width, h = dst.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, w, h);
    g.drawImage(this.cv, 0, this.cv.height - h, w, h, 0, 0, w, h);
  },
};

// ═══════════════════════════════════════════════════════
//  CONFIG
// ═══════════════════════════════════════════════════════
// 0 est une valeur legitime pour tous les reglages du ciel : `??` seul suffirait,
// mais on veut aussi rejeter les chaines vides que renvoie un champ d'editeur vide.
const _n = (v, d) => (v === undefined || v === null || v === '' ? d : Number(v));

function buildConfig(raw) {
  return {
    entity:        raw.entity        || null,
    name:          raw.name          || null,
    forecast_type: raw.forecast_type || 'daily',
    forecast_count: raw.forecast_count ?? 5,
    reactive_bg:   raw.reactive_bg   ?? false,  // défaut: laisse le fond/glow du thème (card-mod)
    alert_entity:  raw.alert_entity  || null,  // ex: sensor.<dept>_weather_alert (vigilance MF)
    // ── ciel WebGL (variante webgl) ──────────────────────────────────────────
    // Constantes ajustees visuellement : ne pas les modifier sans reverifier le rendu.
    sky:           raw.sky           ?? true,   // la couche GL elle-meme
    sky_opacite:   _n(raw.sky_opacite,   0.55), // maitre-volume de ce que le ciel AJOUTE (nuages, brume, halo)
    sky_fond:      _n(raw.sky_fond,      0.00), // le degrade de fond, A PART : 0 = l'image du theme est intacte
    sky_horizon:   _n(raw.sky_horizon,   0.86), // la card n'a pas de ville : l'horizon est bas dans le cadre
    sky_couverture:_n(raw.sky_couverture,1.00), // GAIN sur la couverture deduite de la condition
    sky_echelle:   _n(raw.sky_echelle,   2.20),
    sky_epaisseur: _n(raw.sky_epaisseur, 0.90),
    sky_vitesse:   _n(raw.sky_vitesse,   0.22), // ciel, pas timelapse
    sky_direction: _n(raw.sky_direction, -110),
    sky_relief:    _n(raw.sky_relief,    1.10), // la doublure argentee
    sky_crepuscule:_n(raw.sky_crepuscule,1.20),
    sky_halo:      _n(raw.sky_halo,      0.90),
    sky_brume:     _n(raw.sky_brume,     1.00), // GAIN
    sky_profondeur:_n(raw.sky_profondeur,1.00),
    sky_saturation:_n(raw.sky_saturation,1.00), // GAIN
    sky_grain:     _n(raw.sky_grain,     0.40), // OBLIGATOIRE : sans tramage, un degrade plein cadre bande
    // ── nuit : un nuage EST une ombre, pas un ciel diurne timide. Le lisere ET le halo de l'astre sont module par la VRAIE phase
    // lunaire du jour (moonPhase(), meme formule que le disque texture) -- pas un
    // reglage manuel : a nouvelle lune, plus de reflet sur les nuages ni de halo.
    // 3.00 et pas plus bas : ce reglage est MULTIPLIE par moonGain, l'illumination
    // reelle de la lune, qui le reduit fortement hors pleine lune.
    // ⚠️ 3.00 est la BORNE du clamp GLSL (clamp(uNightLit,0.0,3.0)) : plus haut n'aurait
    // aucun effet. Pour aller au-dela il faudrait relever le clamp dans sky_shader.py.
    sky_nuit_reflet:  _n(raw.sky_nuit_reflet,  3.00), // gain du lisere sur la face tournee vers la lune
    sky_nuit_plancher:_n(raw.sky_nuit_plancher,0.35), // plancher d'opacite du fond la nuit (s'ajoute a sky_fond)
    sky_nuit_portee:  _n(raw.sky_nuit_portee,  1.80), // portee du halo lunaire sur les nuages (grand = serre)
    // ── effets meteo WebGL (post-process) ────────────────────────────────────
    // Constantes ajustees visuellement : ne pas les modifier sans reverifier le rendu.
    fx_gl:         raw.fx_gl         ?? true,   // la passe post-process elle-meme
    // pluie sur vitre : lentille + rack focus
    fx_pluie:        _n(raw.fx_pluie,        0.70),
    // meme idiome que fx_aurore_toujours : force l'effet visible hors de sa condition
    // meteo reelle, pour le regler depuis l'editeur sans attendre la bonne meteo.
    fx_pluie_toujours: raw.fx_pluie_toujours ?? false,
    fx_pluie_taille: _n(raw.fx_pluie_taille, 1.00),
    fx_pluie_dens:   _n(raw.fx_pluie_dens,   0.55),
    fx_pluie_refr:   _n(raw.fx_pluie_refr,   1.20),
    fx_pluie_buee:   _n(raw.fx_pluie_buee,   0.85),
    fx_pluie_glisse: _n(raw.fx_pluie_glisse, 1.50),
    fx_pluie_spec:   _n(raw.fx_pluie_spec,   0.75),
    fx_pluie_fond:   _n(raw.fx_pluie_fond,   0.80),  // l'averse canvas DERRIERE la vitre
    // brouillard (valide du premier coup)
    fx_brouillard:   _n(raw.fx_brouillard,   0.80),
    fx_brouillard_toujours: raw.fx_brouillard_toujours ?? false,
    // ANTI-BROUILLARDS (v3.2.1) : intensite du detachement des textes sous le voile,
    // 0 = eteints.
    fx_antibrouillard: _n(raw.fx_antibrouillard, 0.70),
    // nappes billboards du brouillard -- fogx_level pilote le maitre-volume (voile plat ET billboards)
    fogx_level:      _n(raw.fogx_level,      0.80),
    fogx_count:      _n(raw.fogx_count,      150),
    fogx_size:       _n(raw.fogx_size,       1.30),
    fogx_opacity:    _n(raw.fogx_opacity,    0.09),
    fogx_speed:      _n(raw.fogx_speed,      0.70),
    fogx_spin:       _n(raw.fogx_spin,       0.60),
    fogx_hue:        _n(raw.fogx_hue,        0.30),
    fogx_blink:      _n(raw.fogx_blink,      0.25),
    fogx_ground:     _n(raw.fogx_ground,     0.45),
    // vent (valide apres refonte : 2 flux opposes)
    fx_vent_warp:    _n(raw.fx_vent_warp,    7.00),
    fx_vent_turb:    _n(raw.fx_vent_turb,    2.40),
    fx_vent_swirl:   _n(raw.fx_vent_swirl,   0.40),
    fx_vent_teinte:  _n(raw.fx_vent_teinte,  0.55),
    fx_vent_toujours: raw.fx_vent_toujours ?? false,
    // givre (valide apres 7 iterations)
    fx_givre:        _n(raw.fx_givre,        1.00),
    fx_givre_toujours: raw.fx_givre_toujours ?? false,
    fx_givre_pente:  _n(raw.fx_givre_pente,  5.00),
    fx_givre_force:  _n(raw.fx_givre_force, 14.00),
    fx_givre_epais:  _n(raw.fx_givre_epais,  0.46),
    fx_givre_spec:   _n(raw.fx_givre_spec,   2.00),
    fx_givre_relief: _n(raw.fx_givre_relief, 0.60),
    fx_givre_tuile:  _n(raw.fx_givre_tuile, 16.00),
    fx_givre_teinte: _n(raw.fx_givre_teinte, 0.35),
    fx_givre_paill:  _n(raw.fx_givre_paill,  0.35),
    fx_givre_dens:   _n(raw.fx_givre_dens,   3.20),
    fx_givre_couv:   _n(raw.fx_givre_couv,   2.40),
    fx_givre_lis:    _n(raw.fx_givre_lis,    0.80),
    fx_givre_seuil:  _n(raw.fx_givre_seuil,  0.06),
    // Rayon du halo de la clairiere, en px de la mixmap. STRUCTUREL : il faut
    // reconstruire le calque d encre quand il bouge (cf _fxInkKey).
    fx_givre_halo:   _n(raw.fx_givre_halo,  18),
    // ces cinq-la ne vont PAS au shader : ils construisent la mixmap (_fxFrostMap).
    // Les changer invalide le cache -> voir _fxMixKey.
    fx_givre_finesse:_n(raw.fx_givre_finesse,6),
    fx_givre_barbes: _n(raw.fx_givre_barbes, 5),
    fx_givre_trait:  _n(raw.fx_givre_trait,  0.55),
    fx_givre_grain:  _n(raw.fx_givre_grain,  0.55),
    fx_givre_sinu:   _n(raw.fx_givre_sinu,   0.45),
    // LUNE photo.
    // Remplace le sprite SVG (2 arcs) par l'albedo photo + terminateur calcule.
    // `taille` monte de 30 (SVG) a 96 : le
    // relief des crateres ne se lit pas a 30 px. Le halo deborde en plus du disque.
    fx_lune:         raw.fx_lune ?? true,
    fx_lune_toujours: raw.fx_lune_toujours ?? false,  // force visible meme hors nuit
    fx_lune_taille:  _n(raw.fx_lune_taille,  96),
    fx_lune_doux:    _n(raw.fx_lune_doux,    0.045),
    fx_lune_relief:  _n(raw.fx_lune_relief,  0.60),
    fx_lune_limbe:   _n(raw.fx_lune_limbe,   0.70),
    fx_lune_cendree: _n(raw.fx_lune_cendree, 0.16),
    fx_lune_nuit:    _n(raw.fx_lune_nuit,    0.35),
    fx_lune_teinte:  _n(raw.fx_lune_teinte,  0.30),
    fx_lune_eclat:   _n(raw.fx_lune_eclat,   1.05),
    fx_lune_halo:    _n(raw.fx_lune_halo,    20),
    fx_lune_halok:   _n(raw.fx_lune_halok,   0.40),
    fx_lune_incl:    _n(raw.fx_lune_incl,    -18),
    fx_lune_grain:   _n(raw.fx_lune_grain,   0.25),
    // EASTER EGGS de la lune : lune rouge + crane, Etoile de la Mort. Valeurs reglees au
    // banc. Declenchement reel = dates fixes (`fx_lune_dates`, cf _render) ; `*_toujours` =
    // demo, jamais en prod. L'Etoile de la Mort l'emporte si les deux sont actives.
    fx_lune_dates:           raw.fx_lune_dates           ?? true,
    fx_lune_rouge_toujours:  raw.fx_lune_rouge_toujours  ?? false,
    fx_lune_etoile_toujours: raw.fx_lune_etoile_toujours ?? false,
    fx_lune_rouge:        _n(raw.fx_lune_rouge,        0.90),   // teinte sang
    fx_lune_eclipse:      _n(raw.fx_lune_eclipse,      0.60),   // face sombre visible, cuivre
    fx_lune_clarte:       _n(raw.fx_lune_clarte,       0.85),
    fx_lune_opacite:      _n(raw.fx_lune_opacite,      0.90),   // plancher d'opacite du disque
    fx_lune_crane:        _n(raw.fx_lune_crane,        0.75),
    fx_lune_crane_taille: _n(raw.fx_lune_crane_taille, 0.72),   // x diametre
    fx_lune_crane_y:      _n(raw.fx_lune_crane_y,      0.02),
    fx_lune_crane_inv:    _n(raw.fx_lune_crane_inv,    0.14),   // 0 sombre, 1 lumineux
    fx_lune_etoile_phase: _n(raw.fx_lune_etoile_phase, 0.00),   // 0 = image telle quelle
    fx_lune_etoile_eclat: _n(raw.fx_lune_etoile_eclat, 1.00),
    fx_lune_etoile_halo:  _n(raw.fx_lune_etoile_halo,  25),
    fx_lune_etoile_halok: _n(raw.fx_lune_etoile_halok, 0.80),
    // neige GL_POINTS (v3.3.0, cles snowx_*). Elle tombe DEHORS, derriere la vitre :
    // rendue dans son FBO puis posee SOUS les effets de vitre (#define FX_SNOW), donc
    // deformee par les gouttes et voilee par la brume. La neige 2D (_drawSnow) ne
    // sert plus que de repli et lit les memes cles.
    fx_neige:        _n(raw.fx_neige,        0.75),   // snowx_level : pilote le NOMBRE effectif
    fx_neige_toujours: raw.fx_neige_toujours ?? false,
    fx_neige_nb:     _n(raw.fx_neige_nb,     1500),   // snowx_count : plafond
    fx_neige_taille: _n(raw.fx_neige_taille, 0.40),   // snowx_size
    fx_neige_grav:   _n(raw.fx_neige_grav,   1.00),   // snowx_gravity : la neige TOMBE
    fx_neige_vent:   _n(raw.fx_neige_vent,   0.55),   // snowx_wind : rafales, passent par zero
    fx_neige_balanc: _n(raw.fx_neige_balanc, 2.35),   // snowx_sway : va-et-vient par flocon
    fx_neige_prof:   _n(raw.fx_neige_prof,   6.6),    // snowx_depth : ecart des plans
    fx_neige_bokeh:  _n(raw.fx_neige_bokeh,  0.90),   // snowx_bokeh : premier plan hors focus
    fx_neige_fondu:  _n(raw.fx_neige_fondu,  0.50),   // snowx_fade : les lointains s'effacent
    fx_neige_teinte: _n(raw.fx_neige_teinte, 0.20),   // snowx_tint : 0 blanc -> 1 cyan #7df9ff
    // canicule (validee du premier coup)
    fx_chaleur:      _n(raw.fx_chaleur,      0.95),
    fx_chaleur_toujours: raw.fx_chaleur_toujours ?? false,
    fx_chaleur_amp:  _n(raw.fx_chaleur_amp, 18.00),
    fx_chaleur_freq: _n(raw.fx_chaleur_freq, 7.00),
    fx_chaleur_agl:  _n(raw.fx_chaleur_agl,  5.50),
    fx_chaleur_mont: _n(raw.fx_chaleur_mont, 0.55),
    fx_chaleur_brass:_n(raw.fx_chaleur_brass,0.60),
    fx_chaleur_src:  _n(raw.fx_chaleur_src,  0.10),
    fx_chaleur_dec:  _n(raw.fx_chaleur_dec,  1.30),
    fx_chaleur_aniso:_n(raw.fx_chaleur_aniso,0.75),
    fx_chaleur_mir:  _n(raw.fx_chaleur_mir,  0.30),
    fx_chaleur_glow: _n(raw.fx_chaleur_glow, 0.65),
    fx_chaleur_teint:_n(raw.fx_chaleur_teint,0.45),
    fx_chaleur_sat:  _n(raw.fx_chaleur_sat,  0.30),
    fx_chaleur_grain:_n(raw.fx_chaleur_grain,0.25),
    // arbitrage des CUMULS : deux effets sur la meme vitre se partagent
    fx_plafond:      _n(raw.fx_plafond,      1.00),
    fx_partage_vitre:_n(raw.fx_partage_vitre,0.50),
    fx_recul_brume:  _n(raw.fx_recul_brume,  0.60),
    fx_recul_givre:  _n(raw.fx_recul_givre,  0.70),
    // neige + givre : meme temperature, meme blanc -> les flocons disparaissent sur
    // le givre. La couverture du givre recule pour que les flocons existent encore.
    fx_recul_givre_neige: _n(raw.fx_recul_givre_neige, 0.45),
    // Largeur a laquelle la card est DESSINEE. En dessous, le bloc entier est mis
    // a l'echelle (cf _applyScale) au lieu de laisser les elements se tasser.
    // 380 : largeur ou la mise en page d'origine respire (temperature 50 px,
    // pills sur une ligne) sans etre trop grande pour une colonne de dashboard.
    largeur_ref:     _n(raw.largeur_ref,     380),
    // ── AURORE BOREALE : EASTER EGG ──────────────────────────────────────────
    // Constantes ajustees visuellement : ne pas les modifier sans reverifier le rendu.
    // ⚠️ Ce n'est PAS un effet meteo : il ne se declenche que sur LUNE NOIRE +
    // ciel DEGAGE + nuit (cf le verdict `aurNow`). Ne jamais l'ouvrir a toutes les
    // nuits claires : c'est ce qui le ferait mentir, et la card ne ment nulle part
    // ailleurs. Pour le VOIR sans attendre la prochaine nouvelle lune, mettre
    // `fx_aurore_toujours: true` dans le YAML (mode demo, jamais en prod).
    fx_aurore:       raw.fx_aurore ?? true,
    fx_aurore_toujours: raw.fx_aurore_toujours ?? false,
    // fraction du disque lunaire eclairee au-dessus de laquelle on renonce.
    // 0.07 ~ +/- 2,5 jours autour de la nouvelle lune, soit ~5 nuits par mois.
    fx_aurore_lune:  _n(raw.fx_aurore_lune,  0.07),
    // EASTER EGG E.T. : le velo passe devant la PLEINE lune (nuit + ciel degage),
    // une fois quand la card s'affiche, puis a chaque tap sur la lune. Ombre chinoise
    // pure. `fx_et_toujours` = mode demo, jamais en prod.
    fx_et:          raw.fx_et ?? true,
    fx_et_toujours: raw.fx_et_toujours ?? false,
    // fraction eclairee du disque au-dessus de laquelle la lune est "pleine"
    // (0.93 ~ +/- 2,5 jours autour de la pleine lune)
    fx_et_lune:     _n(raw.fx_et_lune,     0.93),
    fx_et_echelle:  _n(raw.fx_et_echelle,  0.29),   // largeur velo / diametre lune
    fx_et_duree:    _n(raw.fx_et_duree,    4.5),    // secondes pour un passage
    fx_et_etendue:  _n(raw.fx_et_etendue,  1.60),   // entre/sort a +/- etendue x R du centre
    fx_et_passage:  _n(raw.fx_et_passage,  0.05),   // hauteur de passage (x R, + = plus bas)
    fx_et_montee:   _n(raw.fx_et_montee,   0.45),   // montee gauche -> droite (x R)
    fx_et_arc:      _n(raw.fx_et_arc,      0.12),   // bombe de la trajectoire (x R)
    fx_et_cabre:    _n(raw.fx_et_cabre,    -6),     // inclinaison ajoutee (deg)
    fx_et_ondule:   _n(raw.fx_et_ondule,   0.50),   // battement de la cape
    // EASTER EGG PERE NOEL : traineau + rennes devant la lune, toutes les nuits de
    // decembre. Remplace E.T. ce mois-la. Valeurs reglees au banc noel_bench.html
    // (12/10/2026) : ne pas les rechoisir au juge. `fx_noel_toujours` = demo.
    fx_noel:          raw.fx_noel ?? true,
    fx_noel_toujours: raw.fx_noel_toujours ?? false,
    fx_noel_echelle:  _n(raw.fx_noel_echelle,  0.40),   // largeur du cortege / diametre lune
    fx_noel_rennes:   _n(raw.fx_noel_rennes,   4),      // attelage, Rudolph en tete
    fx_noel_duree:    _n(raw.fx_noel_duree,    6.0),    // secondes pour un passage
    fx_noel_etendue:  _n(raw.fx_noel_etendue,  2.20),   // entre/sort a +/- etendue x R du centre
    fx_noel_passage:  _n(raw.fx_noel_passage,  0.00),   // hauteur au milieu (x R, + = plus bas)
    fx_noel_montee:   _n(raw.fx_noel_montee,   0.35),   // montee gauche -> droite (x R)
    fx_noel_arc:      _n(raw.fx_noel_arc,      0.32),   // bombe de la trajectoire (x R)
    fx_noel_cabre:    _n(raw.fx_noel_cabre,    0),      // inclinaison ajoutee (deg)
    fx_noel_galop:    _n(raw.fx_noel_galop,    0.80),   // amplitude des pattes
    fx_noel_houle:    _n(raw.fx_noel_houle,    1.00),   // tangage de chaque renne
    fx_noel_nez:      _n(raw.fx_noel_nez,      1.00),   // nez rouge de Rudolph, 0 = ombre pure
    // EASTER EGG FEU D'ARTIFICE : la nuit du 14 juillet (tricolore) et du 31/12 (or +
    // multicolore), canvas 2D. Valeurs reglees au banc feu_bench.html (12/10/2026) :
    // ne pas les rechoisir au juge. `fx_feu_toujours` = demo (true = date de fete,
    // 'nouvel_an' = palette or).
    fx_feu:            raw.fx_feu ?? true,
    fx_feu_toujours:   raw.fx_feu_toujours ?? false,
    fx_feu_dates:      raw.fx_feu_dates ?? '07-14',                    // MM-JJ, separees par des virgules
    fx_feu_couleurs:   raw.fx_feu_couleurs ?? '#2f6bff,#f4f7ff,#ff2a3a', // palette des dates de fete
    fx_feu_fusees:     _n(raw.fx_feu_fusees,     6),      // gerbes par salve
    fx_feu_duree:      _n(raw.fx_feu_duree,      3.0),    // departs etales sur cette duree (s)
    fx_feu_particules: _n(raw.fx_feu_particules, 100),    // etincelles par gerbe
    fx_feu_rayon:      _n(raw.fx_feu_rayon,      75),     // rayon d'une gerbe (px)
    fx_feu_hauteur:    _n(raw.fx_feu_hauteur,    0.20),   // eclatements, fraction des 240 px du haut
    fx_feu_gravite:    _n(raw.fx_feu_gravite,    55),     // px/s2
    fx_feu_vie:        _n(raw.fx_feu_vie,        2.50),   // vie d'une etincelle (s)
    fx_feu_trainee:    _n(raw.fx_feu_trainee,    0.80),   // 0 = points nets
    fx_feu_eclat:      _n(raw.fx_feu_eclat,      1.00),   // halo de chaque etincelle
    fx_feu_melange:    _n(raw.fx_feu_melange,    0.50),   // 0 = une couleur par gerbe
    fx_feu_crepite:    _n(raw.fx_feu_crepite,    0.85),   // scintillement en fin de vie
    fx_feu_fusee:      _n(raw.fx_feu_fusee,      0.60),   // trace de la montee
    // POISSON D'AVRIL : le 1er avril, une meteo absurde pendant 3 s a l'affichage.
    fx_avril:          raw.fx_avril ?? true,
    fx_avril_toujours: raw.fx_avril_toujours ?? false,
    // 0.563 : rideau remonte de 3 px sur une couche de ~234 px (3/234 ~ 0.013).
    fx_aurore_base:      _n(raw.fx_aurore_base,      0.563),
    fx_aurore_amplitude: _n(raw.fx_aurore_amplitude, 0.24),
    fx_aurore_sigma:     _n(raw.fx_aurore_sigma,     0.90),
    fx_aurore_plis:      _n(raw.fx_aurore_plis,      3.40),
    fx_aurore_fin:       _n(raw.fx_aurore_fin,       0.20),
    fx_aurore_derive:    _n(raw.fx_aurore_derive,    0.14),
    fx_aurore_ondulation:_n(raw.fx_aurore_ondulation,0.40),
    fx_aurore_vert:      _n(raw.fx_aurore_vert,      1.00),
    fx_aurore_rouge:     _n(raw.fx_aurore_rouge,     1.45),
    fx_aurore_bleu:      _n(raw.fx_aurore_bleu,      1.85),
    fx_aurore_nappes:    _n(raw.fx_aurore_nappes,    3),
    fx_aurore_largeur:   _n(raw.fx_aurore_largeur,   0.66),
    fx_aurore_centre:    _n(raw.fx_aurore_centre,    0.55),
    fx_aurore_pulse:     _n(raw.fx_aurore_pulse,     0.90),
    fx_aurore_opacite:   _n(raw.fx_aurore_opacite,   0.80),

    sun_entity:    raw.sun_entity    || 'sun.sun',  // pour lever/coucher dans la colonne droite
    // Bascule jour/nuit : Météo-France commute sur des TRANCHES HORAIRES fixes, pas sur
    // l'éphéméride du lieu (d'où l'impression d'un basculement figé vers 22h alors que le
    // coucher réel est à 20h54). On la recalcule donc ici : luminosité en 1re intention,
    // sun_entity en repli. `false` → on garde la condition brute de l'intégration.
    // `in` et pas `??` : vider le champ dans l'éditeur envoie null, et `null ?? défaut`
    // rendrait le défaut -> impossible de dire "pas de capteur, utilise le soleil".
    lux_entity:    ('lux_entity' in raw) ? raw.lux_entity : null,
    night_from_sun: raw.night_from_sun ?? true,
    show_aside:    raw.show_aside    ?? true,  // colonne droite (lever/coucher/rafales)
    // bandeau horloge en tete de card (demande GitHub #1) : absent par defaut, la card
    // ne change alors ni de taille ni de rendu
    show_clock:    raw.show_clock    ?? false,
    clock_format:  ['12h', '24h'].includes(raw.clock_format) ? raw.clock_format : 'auto',
    clock_align:   raw.clock_align === 'left' ? 'left' : 'center',
    clock_date:    raw.clock_date    ?? true,
    clock_seconds: raw.clock_seconds ?? false,
    clock_size:    _n(raw.clock_size, 18),
    show_name:     (raw.show_name ?? true) && raw.name !== '',  // false -> pas de libelle de lieu
    glitch:        raw.glitch        ?? true,  // GLITCH le chat réactif à la météo
    // Valeurs réglées à l'œil au banc (gen_glitch_bench.py, 2026-10-12) : ne pas les rechoisir au jugé.
    fx_glitch_plisse:      _n(raw.fx_glitch_plisse, 0.55),      // brouillard : 0 = yeux ouverts, 1 = fermés
    fx_glitch_vent_seuil:  _n(raw.fx_glitch_vent_seuil, 35),    // km/h, écharpe au-delà
    fx_glitch_echarpe_amp: _n(raw.fx_glitch_echarpe_amp, 2.5),  // battement du pan, unités du dessin
    fx_glitch_echarpe_per: _n(raw.fx_glitch_echarpe_per, 0.6),  // s
    fx_glitch_boule:       _n(raw.fx_glitch_boule, 0.85),       // nuit : écrasement vertical
    fx_glitch_souffle:     _n(raw.fx_glitch_souffle, 0.04),     // nuit : amplitude de la respiration
    fx_glitch_z_taille:    _n(raw.fx_glitch_z_taille, 8),
    fx_glitch_z_periode:   _n(raw.fx_glitch_z_periode, 2.6),    // s
    fx_glitch_nuit_dehors: raw.fx_glitch_nuit_dehors ?? true,   // reste sorti toute la nuit claire
    fx_glitch_grelot:      _n(raw.fx_glitch_grelot, 1.2),       // px
    fx_glitch_clin_delai:  _n(raw.fx_glitch_clin_delai, 120),   // ms après l'éclair
    fx_glitch_clin_duree:  _n(raw.fx_glitch_clin_duree, 450),   // ms yeux fermés
    fx_glitch_sortie_min:  _n(raw.fx_glitch_sortie_min, 4),     // s, pluie/orage/neige
    fx_glitch_sortie_max:  _n(raw.fx_glitch_sortie_max, 8),
    particles:     raw.particles     ?? true,  // effets atmosphériques (CSS + canvas)
    frost:         raw.frost         ?? true,  // cristaux de givre quand temp ≤ frost_below
    frost_below:   raw.frost_below   ?? 3,     // seuil °C de déclenchement du givre
    neon_fx:       raw.neon_fx       ?? true,  // scanlines + temp glitchée (Neo Tokyo)
    mood_accent:   raw.mood_accent   ?? true,  // accent couleur de la card = condition météo
    orbitron:      raw.orbitron      ?? false, // typo Orbitron (Google Fonts) temp/jours
    // sensors externes (Météo-France expose vent/probas séparément de l'entité weather).
    // Si non fournis → auto-détectés depuis le préfixe de l'entité (cf _extra()).
    wind_entity:   raw.wind_entity   || null,  // ex: sensor.<x>_wind_speed
    rain_chance_entity: raw.rain_chance_entity || null,  // ex: sensor.<x>_rain_chance
    // Libellé de condition nuancé (Météo-France `_original_condition`, ex « Averses
    // faibles ») au lieu du générique HA (`rainy` → « Pluvieux »). `false` = ancien
    // comportement. `condition_label_entity` permet de pointer une autre entité.
    condition_label: raw.condition_label !== false,
    condition_label_entity: raw.condition_label_entity || null,
    snow_chance_entity: raw.snow_chance_entity || null,  // ex: sensor.<x>_snow_chance
    // Stats secondaires individuelles (peuvent faire doublon avec une autre card en dessous).
    show_humidity: raw.show_humidity ?? true,
    show_wind:     raw.show_wind     ?? true,
    show_pressure: raw.show_pressure ?? true,
    // Qualité de l'air & pollens (Atmo France) — pastilles cliquables dans .wstats.
    // Libellé + couleur lus dans les attributs de l'entité ; tendance via l'entité J+1.
    show_atmo:     raw.show_atmo     ?? true,
    air_entity:        raw.air_entity        || null,  // sensor.atmo_france_qualite_globale_<zone>
    air_entity_next:   raw.air_entity_next   || null,  // ...qualite_globale_<zone>_j_1
    pollen_entity:     raw.pollen_entity     || null,  // sensor.atmo_france_qualite_globale_pollen_<zone>
    pollen_entity_next: raw.pollen_entity_next || null, // ...qualite_globale_pollen_<zone>_j_1
  };
}

// familles de conditions (partagées entre particules, canvas et render)
const WET_CONDS   = new Set(['rainy', 'pouring', 'lightning-rainy', 'snowy-rainy']);
const SNOW_CONDS  = new Set(['snowy', 'hail']);
const STORM_CONDS = new Set(['lightning', 'lightning-rainy']);
const NIGHT_CONDS = new Set(['clear-night', 'partlycloudy-night']);

// Conditions ayant une variante nocturne. `rainy-night` est une invention MAISON :
// Météo-France ne l'émet jamais. La météo dit s'il pleut, la card sait s'il fait nuit.
const NIGHT_OF = { 'sunny': 'clear-night', 'clear': 'clear-night',
                   'partlycloudy': 'partlycloudy-night', 'rainy': 'rainy-night' };

// Hystérésis : on bascule en NUIT sous 10 lx, on ne revient en JOUR qu'au-dessus de 30 lx.
// Sans ça, un capteur brut qui oscille autour du seuil (phare de voiture, lampe allumée à
// proximité) ferait clignoter l'icône. Mesuré sur place : coucher réel 20h54 -> <10 lx vers
// 21h26 ; lever réel 06h25 -> >10 lx vers 06h07. Midi = ~48000 lx, aucun risque de collision.
const LUX_NIGHT = 10, LUX_DAY = 30;

/** Fait-il nuit ? Luminosité en 1re intention, position du soleil en repli.
 *  `prev` = dernier verdict connu, pour tenir l'hystérésis. */
function isNight(hass, cfg, prev) {
  const lx = cfg.lux_entity && hass.states[cfg.lux_entity];
  if (lx && lx.state !== 'unavailable' && lx.state !== 'unknown') {
    const v = parseFloat(lx.state);
    if (Number.isFinite(v)) {
      if (v <= LUX_NIGHT) return true;
      if (v >= LUX_DAY)   return false;
      if (prev !== undefined) return prev;   // dans la zone morte : on ne bouge pas
    }
  }
  const sun = hass.states[cfg.sun_entity];   // repli : éphéméride exacte du lieu
  return sun ? sun.state === 'below_horizon' : false;
}

// devine le préfixe ville depuis weather.xxx → "xxx" (pour retrouver les sensors MF)
function entityBase(weatherEntity) {
  return (weatherEntity || '').replace(/^weather\./, '');
}

// Formate un attribut sun (sensor.sun_next_* = datetime ISO) en 12h local (ex: 6:19 AM)
function fmtTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d)) return null;
  const h24 = d.getHours();
  const h12 = h24 % 12 || 12;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  return `${h12}:${String(d.getMinutes()).padStart(2, '0')} ${ampm}`;
}

function fmtDaylight(val) {
  if (!val || val === 'unknown' || val === 'unavailable') return null;
  const m = String(val).trim().match(/^(\d+):(\d{2})/);
  return m ? `${parseInt(m[1], 10)}h ${parseInt(m[2], 10)}m` : String(val);
}

// ── Vigilance Météo-France : niveaux + couleurs ──
const VIGI_RANK = { 'Vert': 0, 'Jaune': 1, 'Orange': 2, 'Rouge': 3 };
const VIGI_COLOR = { 1: '#ffe14d', 2: '#ff9a3c', 3: '#ff3b5c' }; // jaune/orange/rouge (vert = pas de halo)
// les 6 risques exposés en attributs par le capteur weather_alert
const VIGI_RISKS = ['Vent violent', 'Pluie-inondation', 'Orages', 'Canicule', 'Neige-verglas', 'Inondation'];

// Renvoie {rank, color, risks:[noms des risques au niveau max]} ou null si tout est vert/absent
function computeVigilance(state) {
  if (!state || !state.attributes) return null;
  const a = state.attributes;
  let maxRank = 0;
  for (const r of VIGI_RISKS) {
    const lvl = a[r];
    if (lvl && VIGI_RANK[lvl] > maxRank) maxRank = VIGI_RANK[lvl];
  }
  if (maxRank === 0) return null;
  const risks = VIGI_RISKS.filter(r => VIGI_RANK[a[r]] === maxRank);
  return { rank: maxRank, color: VIGI_COLOR[maxRank], risks };
}

// ── Atmo France ──────────────────────────────────────────────────────────────
// Les attributs Atmo arrivent en clés mal encodées (double-UTF8 : "Libellé"→"Libell\xc3\xa9").
// On retrouve l'attribut par PRÉFIXE robuste plutôt que par clé exacte.
function attrByPrefix(attrs, prefix) {
  if (!attrs) return null;
  for (const k of Object.keys(attrs)) {
    // normalise : retire les octets non-ASCII pour comparer "Libell…"/"Couleur"
    if (k.replace(/[^\x20-\x7e]/g, '').toLowerCase().startsWith(prefix.toLowerCase())) return attrs[k];
  }
  return null;
}

// Construit une pastille qualité air / pollen (libellé + couleur Atmo + tendance J→J+1).
// iconKey ∈ MINI_ICONS. Cliquable → more-info. Retourne '' si entité absente/indispo.
function atmoPastille(hass, iconKey, entityId, nextEntityId, prefixLabel) {
  if (!hass || !entityId) return '';
  const st = hass.states[entityId];
  if (!st || st.state === 'unavailable' || st.state === 'unknown') return '';

  const rawLabel = attrByPrefix(st.attributes, 'Libell') || st.attributes?.category || st.state;
  const label = prefixLabel ? `${prefixLabel} ${rawLabel}` : rawLabel;
  const color = attrByPrefix(st.attributes, 'Couleur') || st.attributes?.color_hex || 'currentColor';
  const cur   = parseFloat(st.state);

  // tendance vs J+1 (si dispo et numérique)
  let trend = '';
  const nx = nextEntityId ? hass.states[nextEntityId] : null;
  const nv = (nx && nx.state !== 'unavailable' && nx.state !== 'unknown')
    ? parseFloat(nx.state)
    : (st.attributes?.tomorrow_value != null ? parseFloat(st.attributes.tomorrow_value) : NaN);
  if (!isNaN(cur) && !isNaN(nv)) {
    if (nv > cur)      trend = `<span class="watmo-tr up"   title="${_t(`Se dégrade demain`)}">▲</span>`;
    else if (nv < cur) trend = `<span class="watmo-tr down" title="${_t(`S'améliore demain`)}">▼</span>`;
    else               trend = `<span class="watmo-tr flat" title="${_t(`Stable demain`)}">→</span>`;
  }

  return `<span class="watmo" data-atmo="${escHtml(entityId)}" style="color:${safeCssColor(color)}">`
       + `<span class="watmo-i">${MINI_ICONS[iconKey]}</span>`
       + `<b>${escHtml(label)}</b>${trend}</span>`;
}

// ═══════════════════════════════════════════════════════
//  ICÔNES SVG OUTLINE NÉON (animées) — 15 conditions HA
// ═══════════════════════════════════════════════════════
const CY = '#7df9ff', YEL = '#ffe14d', WHT = '#dfeef7';

// dégradés néon partagés (inspirés des icônes IA — version animée maison)
const SVG_DEFS = `
  <linearGradient id="wg-cyan" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#aef9ff"/><stop offset="1" stop-color="#0090ff"/></linearGradient>
  <linearGradient id="wg-vio" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9b3ff"/><stop offset="1" stop-color="#7a4dff"/></linearGradient>
  <linearGradient id="wg-grey" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cdd8e6"/><stop offset="1" stop-color="#7e8ca0"/></linearGradient>
  <radialGradient id="wg-suncore" cx="50%" cy="45%" r="55%"><stop offset="0" stop-color="#fffde6"/><stop offset="40%" stop-color="#ffd34d"/><stop offset="100%" stop-color="#ff8a00"/></radialGradient>
  <filter id="wglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
const GCY = 'url(#wg-cyan)', GVIO = 'url(#wg-vio)', GGREY = 'url(#wg-grey)';
function svgWrap(inner, size, haloColor) {
  const halo = haloColor
    ? `<circle cx="50" cy="50" r="40" fill="none" stroke="${haloColor}" stroke-width="3" opacity="0">
         <animate attributeName="opacity" values="0;.85;0" dur="4s" repeatCount="indefinite"/>
         <animate attributeName="r" values="34;46;34" dur="4s" repeatCount="indefinite"/></circle>`
    : '';
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" class="wico">
    <defs>${SVG_DEFS}</defs>
    <g filter="url(#wglow)">${halo}${inner}</g></svg>`;
}
// nuage rempli (léger) + contour dégradé
const _cloud = (c = GCY, x = 0, y = 0, sc = 1, fill = 'rgba(0,144,255,.10)') =>
  `<g transform="translate(${x} ${y}) scale(${sc})"><path d="M32 62 Q22 62 22 52 Q22 42 34 44 Q36 30 52 32 Q68 32 68 48 Q80 46 80 58 Q80 64 72 64 Z" fill="${fill}" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/></g>`;
const _drops = (c = GCY, y = 66, n = 4, x0 = 34) =>
  [...Array(n)].map((_, i) => `<line x1="${x0 + i * 11}" y1="${y}" x2="${x0 + i * 11}" y2="${y + 10}" stroke="${c}" stroke-width="2.5" stroke-linecap="round" opacity="0"><animate attributeName="opacity" values="0;1;0" dur="1s" begin="${i * 0.2}s" repeatCount="indefinite"/></line>`).join('');
// éclair plein (polygone) avec glow
const _bolt = (c = YEL) =>
  `<polygon points="53,48 42,70 51,70 45,88 66,62 55,62 60,48" fill="${c}"><animate attributeName="opacity" values="1;.15;1;.5;1" dur="1.7s" repeatCount="indefinite"/></polygon>`;
// flocon qui TOMBE (gravité) en tournant légèrement — la neige descend, elle ne tourne pas sur place.
// animateTransform additif : translate (chute) + rotate (rotation douce) cumulés.
const _flake = (x, y, c = GCY, dur = 2.6, delay = 0) =>
  `<g transform="translate(${x} ${y})">
     <animateTransform attributeName="transform" type="translate" additive="sum" values="0 -6; 0 12" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/>
     <animate attributeName="opacity" values="0;1;1;0" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/>
     <g stroke="${c}" stroke-width="1.6">
       <animateTransform attributeName="transform" type="rotate" values="0;360" dur="${dur * 1.4}s" begin="${delay}s" repeatCount="indefinite"/>
       ${[0, 60, 120].map(a => `<line x1="${(-3.2 * Math.cos(a * Math.PI / 180)).toFixed(1)}" y1="${(-3.2 * Math.sin(a * Math.PI / 180)).toFixed(1)}" x2="${(3.2 * Math.cos(a * Math.PI / 180)).toFixed(1)}" y2="${(3.2 * Math.sin(a * Math.PI / 180)).toFixed(1)}"/>`).join('')}
     </g></g>`;

// SOLEIL V1 : cœur dégradé radial + rayons triangulaires FIXES
// (pas de rotation) + halo qui pulse. cx/cy = centre, sc = échelle (1 = pleine icône).
const _sun = (cx = 50, cy = 48, sc = 1) => {
  const rays = [...Array(12)].map((_, i) => {
    const long = i % 2 === 0;
    const r1 = long ? 20 : 22, r2 = long ? 6 : 11;  // longueur du rayon (vers le centre/extérieur)
    return `<path d="M50 ${r2} L52.5 ${r1} L47.5 ${r1} Z" fill="#ffce4a" transform="rotate(${i * 30} 50 48)" opacity="${long ? 1 : .7}"/>`;
  }).join('');
  return `<g transform="translate(${cx - 50} ${cy - 48}) scale(${sc})" style="transform-origin:50px 48px">
    <circle cx="50" cy="48" r="26" fill="#ff8a00" opacity=".30">
      <animate attributeName="r" values="24;30;24" dur="3s" repeatCount="indefinite"/>
      <animate attributeName="opacity" values=".30;.10;.30" dur="3s" repeatCount="indefinite"/></circle>
    ${rays}
    <circle cx="50" cy="48" r="15" fill="url(#wg-suncore)"/>
  </g>`;
};

// >>> ICONS_COMPOSE (genere)
// Genere par emit_js.py -- NE PAS EDITER A LA MAIN.
// Source : weather-icons-neon/svg-compose/*.svg (compose.py + anim.py)
const ICONS_COMPOSE = {
  'clear-night': `<defs><path id="wi-clear-night-0" d="M36 87.5 C35.9 87.4 35 87.2 34.1 87 C30.4 86.2 24.5 83.7 21.7 81.6 C19.9 80.2 16.7 77.5 16.7 77.3 C16.7 77.2 16.2 76.7 15.7 76.1 C11.3 71.7 8.2 65.4 6.6 57.7 C6.3 56.6 6.2 47.9 6.4 47.1 C6.5 46.7 6.8 45.5 7.1 44.4 C10.3 30.9 22.2 19.7 35.8 17.5 C36.6 17.4 37.8 17.2 38.6 17.1 C41.3 16.6 47.5 17.1 48.5 17.9 C50.2 19.1 49.8 21.3 47.7 22.7 C37.1 29.6 31.4 41.6 33.6 52.5 C36.3 65 47.3 74 60.1 74 C71.5 74 62.8 83.7 48.3 87.2 C46.6 87.6 36.6 87.9 36 87.5 Z M45.3 83.3 C49.2 82.6 51.6 81.9 54.4 80.5 C57.8 78.8 58 78.4 55.8 78 C52.1 77.2 50.4 76.8 49 76.2 C44 74.2 39.4 71.1 36.7 67.7 C36.1 67.1 35.6 66.4 35.3 66.1 C33.8 64.5 31.6 60.4 30.6 57.5 C28.1 50 28.2 44.1 31 36.2 C32 33.2 34.6 28.9 36.7 26.7 C37.1 26.2 37.8 25.4 38.2 24.9 C38.5 24.4 39.3 23.7 39.9 23.2 C42 21.5 40.6 21 36.4 21.9 C17.9 25.8 6.8 43.4 11.8 60.8 C15.3 72.7 24.7 80.9 37.4 83.3 C38.9 83.6 43.8 83.6 45.3 83.3 Z"/><path id="wi-clear-night-1" d="M55.4 63.6 C55.1 63.3 54.6 62.6 54.4 61.8 C53.1 58.2 52.1 57.1 49.2 55.6 C44.9 53.5 44.9 52.4 49 50.3 C52 48.8 53.7 46.8 54.6 43.6 C55.3 41 57.5 41.2 58.6 44 C59.9 47.7 60.8 48.8 64.1 50.4 C68.2 52.3 68.1 53.4 63.9 55.6 C60.8 57.1 59.9 58.2 58.5 61.8 C57.9 63.7 56.5 64.4 55.4 63.6 Z M58.3 54.8 C60.3 52.8 60.3 52.8 59 51.8 C58.5 51.4 57.8 50.7 57.5 50.3 C56.9 49.5 56.6 49.3 56.2 49.5 C56.1 49.6 55.7 49.9 55.4 50.3 C55.1 50.7 54.5 51.4 53.9 51.8 C53.4 52.2 52.9 52.8 52.9 52.9 C52.9 53.1 53.4 53.6 53.9 54.1 C54.5 54.5 55.1 55.1 55.3 55.4 C56.4 56.8 56.3 56.8 58.3 54.8 Z"/><path id="wi-clear-night-2" d="M82.5 55.3 C82.3 55.1 81.8 54.2 81.5 53.3 C80.1 49.9 79.5 49.1 76.7 47.7 C72.5 45.6 72.4 44.4 76.2 42.6 C79.1 41.2 80.8 39.2 81.6 36.1 C82.5 33.1 84.7 33.4 85.8 36.7 C87.1 40.1 88.2 41.3 91.6 42.8 L93.8 43.8 L93.8 45 L93.8 46.2 L91.6 47.2 C88.3 48.7 87.2 49.8 85.8 53.1 C84.9 55.4 83.7 56.2 82.5 55.3 Z M84.7 47.4 C85.2 47 85.9 46.3 86.3 45.9 C87.3 45.1 87.3 44.9 86.4 44.2 C86.1 43.9 85.5 43.4 85.2 43 C83.7 41.2 83.5 41.2 82.7 42.4 C82.5 42.8 81.9 43.3 81.5 43.7 C79.9 44.9 79.9 44.9 81.7 46.8 C83.5 48.6 83.6 48.6 84.7 47.4 Z"/><path id="wi-clear-night-3" d="M69.4 36.4 C69 36 68.6 35.3 68.2 34.2 C66.8 30.2 66 29.2 62.5 27.5 C58.2 25.3 58 23.7 61.8 22.1 C65.6 20.5 66.9 19 68.3 14.4 L69 12.3 L70.4 12.3 C71.6 12.3 71.8 12.4 71.9 12.7 C73.7 18.5 74.8 19.9 78.9 21.9 C82.9 23.9 83.2 25.6 79.8 26.9 C75.7 28.5 74.3 30 72.7 34.4 C71.8 36.9 70.8 37.5 69.4 36.4 Z M71.7 27.6 C72.2 27.1 72.9 26.3 73.3 26 C75.1 24.8 75.1 24.6 73.6 23.5 C73 23 72.2 22.2 71.8 21.6 C70.7 20.1 70.5 20.1 69.3 21.6 C68.8 22.3 68 23.1 67.4 23.5 C66.2 24.5 66.2 24.7 67.7 26.1 C68.3 26.7 69.2 27.6 69.6 28.1 C70.5 29.1 70.7 29.1 71.7 27.6 Z"/><filter id="wi-clear-night-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-clear-night-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g filter="url(#wi-clear-night-b2)" opacity=".55"><g transform="translate(-1.36 -3.01) scale(1.0169)"><use href="#wi-clear-night-0" fill="var(--wi-1, #ffe7a8)" stroke-width="1.48"/></g></g><g filter="url(#wi-clear-night-b1)" opacity=".9"><g transform="translate(-1.36 -3.01) scale(1.0169)"><use href="#wi-clear-night-0" fill="var(--wi-1, #ffe7a8)" stroke-width="1.48"/></g></g><g fill="#fff"><g transform="translate(-1.36 -3.01) scale(1.0169)"><use href="#wi-clear-night-0" stroke="var(--wi-1, #ffe7a8)" stroke-width="1.48"/></g></g><g><g filter="url(#wi-clear-night-b2)" opacity=".55"><g transform="translate(-5.56 -4.17) scale(1.0833)"><use href="#wi-clear-night-1" fill="var(--wi-2, #ffffff)" stroke-width="1.38"/><use href="#wi-clear-night-2" fill="var(--wi-2, #ffffff)" stroke-width="1.38"/><use href="#wi-clear-night-3" fill="var(--wi-2, #ffffff)" stroke-width="1.38"/></g></g><g filter="url(#wi-clear-night-b1)" opacity=".9"><g transform="translate(-5.56 -4.17) scale(1.0833)"><use href="#wi-clear-night-1" fill="var(--wi-2, #ffffff)" stroke-width="1.38"/><use href="#wi-clear-night-2" fill="var(--wi-2, #ffffff)" stroke-width="1.38"/><use href="#wi-clear-night-3" fill="var(--wi-2, #ffffff)" stroke-width="1.38"/></g></g><g fill="#fff"><g transform="translate(-5.56 -4.17) scale(1.0833)"><use href="#wi-clear-night-1" stroke="var(--wi-2, #ffffff)" stroke-width="1.38"/><use href="#wi-clear-night-2" stroke="var(--wi-2, #ffffff)" stroke-width="1.38"/><use href="#wi-clear-night-3" stroke="var(--wi-2, #ffffff)" stroke-width="1.38"/></g></g><animate attributeName="opacity" values="1;.25;1" dur="2.40s" begin="0.00s" repeatCount="indefinite"/></g>`,
  'cloudy': `<defs><path id="wi-cloudy-0" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><filter id="wi-cloudy-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-cloudy-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g><g filter="url(#wi-cloudy-b2)" opacity=".55"><g transform="translate(-1.01 0.99) scale(1.0228)"><use href="#wi-cloudy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.47"/></g></g><g filter="url(#wi-cloudy-b1)" opacity=".9"><g transform="translate(-1.01 0.99) scale(1.0228)"><use href="#wi-cloudy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.47"/></g></g><g fill="#fff"><g transform="translate(-1.01 0.99) scale(1.0228)"><use href="#wi-cloudy-0" stroke="var(--wi-1, #12c2ff)" stroke-width="1.47"/></g></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; 3.0 0; 0 0" dur="6.00s" begin="0.00s" repeatCount="indefinite"/></g>`,
  'exceptional': `<defs><path id="wi-exceptional-0" d="M12.7 87.5 C12.5 87.4 11.8 87.1 11.1 86.8 C9.6 86.1 7.7 84.3 7 83 C6.8 82.5 6.5 82.1 6.4 82.1 C6.3 82.1 6.2 81 6.2 79.3 L6.2 76.4 L6.9 75.2 C7.3 74.6 7.9 73.6 8.2 73 C8.6 72.4 9.4 71.1 10 70.1 C10.6 69.1 11.5 67.7 12 66.8 C12.5 66 13.7 64 14.8 62.3 C15.8 60.7 17.2 58.3 18 57 C18.8 55.8 19.6 54.4 19.9 53.9 C23.2 48.5 24 47.1 24.8 45.9 C25.3 45.3 25.8 44.4 26 44 C26.2 43.6 26.9 42.4 27.6 41.4 C28.2 40.4 29 39.2 29.3 38.7 C29.6 38.2 30.4 36.7 31.2 35.5 C36.3 27.2 37.9 24.6 39.1 22.6 C40.2 20.9 42.1 17.8 43.2 16.2 C44 15 45.6 13.7 46.9 13.1 C47.4 12.8 48 12.6 48.1 12.5 C48.5 12.3 52.7 12.3 52.9 12.5 C52.9 12.6 53.3 12.8 53.8 12.9 C56.1 13.7 57.4 15.3 61.4 22.1 C63.1 25 63.3 25.4 65.2 28.6 C65.8 29.5 67 31.5 67.8 32.9 C68.7 34.3 69.6 35.9 69.9 36.4 C70.2 36.8 73.1 41.7 76.4 47.2 C82.4 57.3 84.9 61.5 85.9 63.1 C86.2 63.6 86.7 64.5 87.1 65.2 C87.5 65.9 88.6 67.8 89.6 69.4 C92.9 75.1 93.1 75.4 93.6 76.9 C93.8 77.7 93.8 79.3 93.6 79.9 C93.5 80.1 93.3 80.6 93.2 81.1 C92.4 83.9 90 86.2 86.5 87.3 C85.4 87.7 13.3 87.9 12.7 87.5 Z M85.4 83.5 C88.8 82.4 90.2 79.6 88.9 76.6 C88.5 75.7 88.4 75.6 84.9 69.6 C83.6 67.5 81.8 64.4 80.9 62.8 C80 61.3 78 57.9 76.4 55.3 C74.9 52.7 72.6 48.8 71.3 46.6 C70 44.4 68.5 42 68.1 41.1 C67.6 40.3 66.1 37.9 64.8 35.7 C63.5 33.5 62.2 31.3 61.9 30.8 C61.6 30.3 60.9 29.1 60.3 28.1 C59.7 27.1 58.8 25.6 58.3 24.8 C57.8 24 57.2 22.9 56.9 22.4 C54.4 18.3 53.8 17.5 52.5 16.9 C50.2 15.8 47.3 16.8 46.1 19.2 C45.9 19.5 45.4 20.3 45 20.9 C44.5 21.6 43.1 23.8 41.9 25.9 C38.1 32.2 37.1 33.7 36.5 34.7 C36.1 35.2 34.6 37.7 33 40.3 C31.5 42.8 29.6 45.9 28.8 47.2 C28 48.5 26.5 50.9 25.5 52.6 C24.5 54.3 23 56.7 22.2 58 C19.7 62.1 16.7 67 14.9 70 C14.3 71 13.2 72.8 12.5 74 C10.6 77.1 10.4 77.5 10.4 78.8 C10.4 80.9 11.6 82.6 13.6 83.3 C14.1 83.5 14.6 83.7 14.8 83.7 C15.6 84 84.5 83.8 85.4 83.5 Z"/><path id="wi-exceptional-1" d="M47.9 78.6 C41.7 76.4 41.5 67.9 47.5 65.2 C54.4 62 60.6 71.4 55.1 76.8 C53 78.9 50.5 79.5 47.9 78.6 Z M51.1 75.5 C55.4 74.6 54.5 67.9 50 67.9 C45.9 67.9 45.1 74.4 49.1 75.4 C50.1 75.7 50 75.7 51.1 75.5 Z"/><path id="wi-exceptional-2" d="M47.5 61.7 C44.7 60.4 44.2 59.3 44.1 53 C43.8 42.4 43.6 37.5 43.5 36.4 C42.8 29 53.1 26 56.4 32.6 L56.9 33.6 L56.8 39.3 C56.8 44.7 56.6 51 56.3 55.9 C56 61.1 51.9 63.8 47.5 61.7 Z M51.1 59 C52.8 58.2 52.9 57.8 53.1 50.3 C53.2 47.9 53.3 45.8 53.3 45.7 C53.6 45.3 53.5 34.4 53.2 34 C50.8 30.2 46.7 32.5 47 37.5 C47 38.6 47.1 41.8 47.2 44.6 C47.7 58.5 47.6 57.6 48.5 58.5 C49.3 59.2 50.2 59.4 51.1 59 Z"/><filter id="wi-exceptional-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-exceptional-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g filter="url(#wi-exceptional-b2)" opacity=".55"><g transform="translate(-1.17 -1.30) scale(1.0286)"><use href="#wi-exceptional-0" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-exceptional-1" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-exceptional-2" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/></g></g><g filter="url(#wi-exceptional-b1)" opacity=".9"><g transform="translate(-1.17 -1.30) scale(1.0286)"><use href="#wi-exceptional-0" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-exceptional-1" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-exceptional-2" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/></g></g><g fill="#fff"><g transform="translate(-1.17 -1.30) scale(1.0286)"><use href="#wi-exceptional-0" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-exceptional-1" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-exceptional-2" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/></g></g>`,
  'fog': `<defs><path id="wi-fog-0" d="M8.7 6.3 H91.3 A2.7 2.7 0 0 1 91.3 11.7 H8.7 A2.7 2.7 0 0 1 8.7 6.3 Z"/><path id="wi-fog-1" d="M28.1 20.6 H75.9 A2.1 2.1 0 0 1 75.9 24.8 H28.1 A2.1 2.1 0 0 1 28.1 20.6 Z"/><path id="wi-fog-2" d="M6.7 33.6 H93.3 A2.7 2.7 0 0 1 93.3 39.0 H6.7 A2.7 2.7 0 0 1 6.7 33.6 Z"/><path id="wi-fog-3" d="M26.1 47.9 H77.9 A2.1 2.1 0 0 1 77.9 52.1 H26.1 A2.1 2.1 0 0 1 26.1 47.9 Z"/><path id="wi-fog-4" d="M8.7 61.0 H91.3 A2.7 2.7 0 0 1 91.3 66.4 H8.7 A2.7 2.7 0 0 1 8.7 61.0 Z"/><path id="wi-fog-5" d="M30.1 75.2 H73.9 A2.1 2.1 0 0 1 73.9 79.4 H30.1 A2.1 2.1 0 0 1 30.1 75.2 Z"/><path id="wi-fog-6" d="M12.7 88.3 H87.3 A2.7 2.7 0 0 1 87.3 93.7 H12.7 A2.7 2.7 0 0 1 12.7 88.3 Z"/><filter id="wi-fog-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-fog-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g><g filter="url(#wi-fog-b2)" opacity=".55"><use href="#wi-fog-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><g filter="url(#wi-fog-b1)" opacity=".9"><use href="#wi-fog-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-fog-0" stroke="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; 3.5 0; 0 0" dur="7.00s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-fog-b2)" opacity=".55"><use href="#wi-fog-1" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-fog-b1)" opacity=".9"><use href="#wi-fog-1" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-fog-1" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; -3.5 0; 0 0" dur="7.60s" begin="0.30s" repeatCount="indefinite"/></g><g><g filter="url(#wi-fog-b2)" opacity=".55"><use href="#wi-fog-2" fill="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><g filter="url(#wi-fog-b1)" opacity=".9"><use href="#wi-fog-2" fill="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-fog-2" stroke="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; 3.5 0; 0 0" dur="8.20s" begin="0.60s" repeatCount="indefinite"/></g><g><g filter="url(#wi-fog-b2)" opacity=".55"><use href="#wi-fog-3" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-fog-b1)" opacity=".9"><use href="#wi-fog-3" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-fog-3" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; -3.5 0; 0 0" dur="8.80s" begin="0.90s" repeatCount="indefinite"/></g><g><g filter="url(#wi-fog-b2)" opacity=".55"><use href="#wi-fog-4" fill="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><g filter="url(#wi-fog-b1)" opacity=".9"><use href="#wi-fog-4" fill="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-fog-4" stroke="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; 3.5 0; 0 0" dur="9.40s" begin="1.20s" repeatCount="indefinite"/></g><g><g filter="url(#wi-fog-b2)" opacity=".55"><use href="#wi-fog-5" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-fog-b1)" opacity=".9"><use href="#wi-fog-5" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-fog-5" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; -3.5 0; 0 0" dur="10.00s" begin="1.50s" repeatCount="indefinite"/></g><g><g filter="url(#wi-fog-b2)" opacity=".55"><use href="#wi-fog-6" fill="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><g filter="url(#wi-fog-b1)" opacity=".9"><use href="#wi-fog-6" fill="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-fog-6" stroke="var(--wi-1, #12c2ff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; 3.5 0; 0 0" dur="10.60s" begin="1.80s" repeatCount="indefinite"/></g>`,
  'hail': `<defs><path id="wi-hail-0" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><path id="wi-hail-1" d="M19.0 66.0 a5.0 5.0 0 1 0 10.0 0 a5.0 5.0 0 1 0 -10.0 0 Z"/><path id="wi-hail-2" d="M43.0 62.0 a5.0 5.0 0 1 0 10.0 0 a5.0 5.0 0 1 0 -10.0 0 Z"/><path id="wi-hail-3" d="M67.0 66.0 a5.0 5.0 0 1 0 10.0 0 a5.0 5.0 0 1 0 -10.0 0 Z"/><path id="wi-hail-4" d="M31.0 84.0 a5.0 5.0 0 1 0 10.0 0 a5.0 5.0 0 1 0 -10.0 0 Z"/><path id="wi-hail-5" d="M55.0 84.0 a5.0 5.0 0 1 0 10.0 0 a5.0 5.0 0 1 0 -10.0 0 Z"/><filter id="wi-hail-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-hail-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g filter="url(#wi-hail-b2)" opacity=".55"><g transform="translate(6.27 -13.73) scale(0.8767)"><use href="#wi-hail-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.71"/></g></g><g filter="url(#wi-hail-b1)" opacity=".9"><g transform="translate(6.27 -13.73) scale(0.8767)"><use href="#wi-hail-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.71"/></g></g><g fill="#fff"><g transform="translate(6.27 -13.73) scale(0.8767)"><use href="#wi-hail-0" stroke="var(--wi-1, #12c2ff)" stroke-width="1.71"/></g></g><g><g filter="url(#wi-hail-b2)" opacity=".55"><use href="#wi-hail-1" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g filter="url(#wi-hail-b1)" opacity=".9"><use href="#wi-hail-1" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-hail-1" stroke="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 -3.0; 0 9.0" dur="0.90s" begin="0.00s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" dur="0.90s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-hail-b2)" opacity=".55"><use href="#wi-hail-2" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g filter="url(#wi-hail-b1)" opacity=".9"><use href="#wi-hail-2" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-hail-2" stroke="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 -3.0; 0 9.0" dur="0.90s" begin="0.18s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" dur="0.90s" begin="0.18s" repeatCount="indefinite"/></g><g><g filter="url(#wi-hail-b2)" opacity=".55"><use href="#wi-hail-3" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g filter="url(#wi-hail-b1)" opacity=".9"><use href="#wi-hail-3" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-hail-3" stroke="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 -3.0; 0 9.0" dur="0.90s" begin="0.36s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" dur="0.90s" begin="0.36s" repeatCount="indefinite"/></g><g><g filter="url(#wi-hail-b2)" opacity=".55"><use href="#wi-hail-4" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g filter="url(#wi-hail-b1)" opacity=".9"><use href="#wi-hail-4" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-hail-4" stroke="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 -3.0; 0 9.0" dur="0.90s" begin="0.54s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" dur="0.90s" begin="0.54s" repeatCount="indefinite"/></g><g><g filter="url(#wi-hail-b2)" opacity=".55"><use href="#wi-hail-5" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g filter="url(#wi-hail-b1)" opacity=".9"><use href="#wi-hail-5" fill="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-hail-5" stroke="var(--wi-2, #ffffff)" stroke-width="1.50"/></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 -3.0; 0 9.0" dur="0.90s" begin="0.72s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" dur="0.90s" begin="0.72s" repeatCount="indefinite"/></g>`,
  'lightning': `<defs><path id="wi-lightning-0" d="M25.4 93.6 C25.4 93.5 25.1 93.2 24.8 93.1 C22.6 91.9 22.8 90.5 25.8 84.6 C33.7 69.3 42 52.7 41.8 52.4 C41.6 52.1 40.7 52 36.3 51.9 C28.4 51.7 24.4 51.5 23.6 51.2 L23 50.9 L23 49.1 C23 48 23.1 47.2 23.2 47.2 C23.3 47.2 23.6 46.7 24 46.1 C24.3 45.5 25 44.2 25.6 43.3 C26.1 42.4 26.8 41.2 27.1 40.6 C27.4 40.1 27.9 39.2 28.2 38.6 C28.6 38 29.2 36.9 29.6 36.1 C30.1 35.3 30.8 34.1 31.2 33.3 C31.7 32.5 32.4 31.3 32.8 30.5 C33.2 29.8 34.1 28.4 34.6 27.4 C36 25.1 37.2 22.9 39.4 18.9 C42.6 12.7 42.9 12.2 43.8 11.3 C44.8 10.3 46.4 9.4 47.2 9.4 C47.5 9.4 48.6 9.2 49.6 9 C50.6 8.8 52.1 8.5 53 8.4 C53.8 8.3 54.8 8.1 55.3 8 C55.8 7.9 56.9 7.8 57.7 7.6 C59.1 7.4 60.3 7.2 63 6.8 C63.7 6.7 64.6 6.5 64.9 6.4 C66.5 5.9 68.4 6.2 69.2 7 C70.6 8.4 70.5 8.9 68.6 12.4 C65.3 18.4 64.2 20.4 63.5 21.4 C63.1 21.9 62.7 22.7 62.4 23.2 C61.9 24.2 59.8 27.5 57.7 30.4 C55.1 34.3 54.6 34 65 34.3 C73.9 34.4 75.3 34.6 76.3 35.2 L77 35.7 L77 37.1 C77 37.9 76.9 38.6 76.8 38.6 C76.7 38.6 76.1 39.3 75.4 40.1 C74.7 40.9 74.1 41.7 74 41.7 C74 41.8 73.5 42.3 73.1 42.9 C72.6 43.5 72 44.2 71.7 44.5 C71.4 44.8 70.8 45.5 70.3 46.1 C69.8 46.7 69.4 47.2 69.3 47.2 C69.3 47.3 68.8 47.8 68.3 48.4 C67.9 49 67.1 49.8 66.8 50.2 C66.4 50.6 65.7 51.4 65.2 52 C64.7 52.6 64.1 53.3 63.8 53.5 C63.5 53.8 62.9 54.5 62.4 55.1 C61.9 55.7 61.3 56.4 61 56.7 C60.8 57 60.1 57.7 59.7 58.3 C59.2 58.9 58.6 59.6 58.3 59.9 C58 60.1 57.4 60.8 56.9 61.4 C56.4 62 55.6 62.9 55.1 63.4 C54.6 63.9 53.8 64.8 53.4 65.4 C52.9 66 52.2 66.8 51.8 67.1 C51.4 67.5 50.7 68.3 50.2 68.9 C49.7 69.5 49.1 70.2 48.8 70.5 C48.5 70.8 47.9 71.5 47.4 72.1 C47 72.7 46.3 73.5 45.9 73.8 C45.5 74.2 44.8 75 44.3 75.6 C43.8 76.2 43.1 77 42.7 77.4 C42.3 77.8 41.6 78.6 41.1 79.2 C40.7 79.8 40 80.5 39.8 80.7 C39.5 81 38.8 81.7 38.4 82.3 C37.9 82.9 37.2 83.7 36.8 84.1 C36.4 84.5 35.7 85.3 35.2 85.9 C34.7 86.5 34.1 87.2 33.8 87.4 C33.6 87.7 32.9 88.4 32.4 89 C31.4 90.4 29.5 92.3 28.4 93.1 C27.6 93.8 25.4 94.1 25.4 93.6 Z M34.1 80.7 C34.7 80 35.6 79 36.1 78.5 C36.7 77.9 37.5 77 38 76.4 C38.4 75.8 39 75.2 39.2 75 C39.3 74.9 39.9 74.2 40.3 73.6 C40.8 73.1 41.5 72.3 41.9 71.9 C42.3 71.5 43 70.7 43.5 70.1 C44 69.5 44.7 68.7 45.1 68.3 C45.5 67.9 46.2 67.2 46.6 66.6 C47.1 66 47.8 65.2 48.2 64.8 C48.6 64.4 49.3 63.6 49.8 63 C50.3 62.4 50.9 61.7 51.2 61.4 C51.5 61.2 52.1 60.4 52.6 59.9 C53 59.3 53.7 58.5 53.9 58.3 C54.2 58 54.8 57.3 55.3 56.7 C55.8 56.1 56.5 55.3 56.9 54.9 C57.3 54.5 58 53.7 58.5 53.2 C59 52.6 59.7 51.8 60.1 51.4 C60.4 51 61.1 50.2 61.6 49.6 C62.1 49 62.7 48.3 63 48 C63.3 47.8 63.9 47 64.4 46.5 C64.9 45.9 65.4 45.2 65.6 45.1 C65.7 44.9 66.3 44.3 66.8 43.7 C67.2 43.1 68 42.2 68.6 41.7 C69.5 40.7 70.7 39.1 70.7 38.8 C70.7 38.3 69.9 38.3 63.3 38.1 C46.5 37.8 47.3 38.4 53.5 29.3 C56.7 24.5 59.1 20.6 63.8 12.7 C64.8 11.1 64.2 10.7 61.6 11.2 C61 11.3 59.9 11.5 59.2 11.6 C58.5 11.7 57.3 11.9 56.6 12 C55.2 12.2 52.7 12.6 49.4 13.2 C47.2 13.7 47 13.8 45.8 16.2 C44.8 18.1 43.4 20.6 41.4 24.3 C40.9 25.3 39.7 27.3 38.8 28.8 C35.3 34.7 34.7 35.7 34.2 36.6 C34 37.1 33.4 38.2 32.9 39 C32 40.4 31 42.2 29.3 45.4 C28.1 47.6 28 47.5 33.1 47.7 C35.4 47.8 39.4 47.9 42 48 L46.6 48.1 L47.2 48.7 C48.2 49.7 48.4 49.4 40 66.1 C31.4 83.2 31 84.3 34.1 80.7 Z"/><filter id="wi-lightning-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-lightning-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g><g filter="url(#wi-lightning-b2)" opacity=".55"><g transform="translate(1.85 1.97) scale(0.9630)"><use href="#wi-lightning-0" fill="var(--wi-1, #ff9a00)" stroke-width="1.56"/></g></g><g filter="url(#wi-lightning-b1)" opacity=".9"><g transform="translate(1.85 1.97) scale(0.9630)"><use href="#wi-lightning-0" fill="var(--wi-1, #ff9a00)" stroke-width="1.56"/></g></g><g fill="#fff"><g transform="translate(1.85 1.97) scale(0.9630)"><use href="#wi-lightning-0" stroke="var(--wi-1, #ff9a00)" stroke-width="1.56"/></g></g><animate attributeName="opacity" values="1;.15;1;.5;1" dur="1.70s" begin="0.00s" repeatCount="indefinite"/></g>`,
  'lightning-rainy': `<defs><path id="wi-lightning-rainy-0" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><path id="wi-lightning-rainy-1" d="M25.4 93.6 C25.4 93.5 25.1 93.2 24.8 93.1 C22.6 91.9 22.8 90.5 25.8 84.6 C33.7 69.3 42 52.7 41.8 52.4 C41.6 52.1 40.7 52 36.3 51.9 C28.4 51.7 24.4 51.5 23.6 51.2 L23 50.9 L23 49.1 C23 48 23.1 47.2 23.2 47.2 C23.3 47.2 23.6 46.7 24 46.1 C24.3 45.5 25 44.2 25.6 43.3 C26.1 42.4 26.8 41.2 27.1 40.6 C27.4 40.1 27.9 39.2 28.2 38.6 C28.6 38 29.2 36.9 29.6 36.1 C30.1 35.3 30.8 34.1 31.2 33.3 C31.7 32.5 32.4 31.3 32.8 30.5 C33.2 29.8 34.1 28.4 34.6 27.4 C36 25.1 37.2 22.9 39.4 18.9 C42.6 12.7 42.9 12.2 43.8 11.3 C44.8 10.3 46.4 9.4 47.2 9.4 C47.5 9.4 48.6 9.2 49.6 9 C50.6 8.8 52.1 8.5 53 8.4 C53.8 8.3 54.8 8.1 55.3 8 C55.8 7.9 56.9 7.8 57.7 7.6 C59.1 7.4 60.3 7.2 63 6.8 C63.7 6.7 64.6 6.5 64.9 6.4 C66.5 5.9 68.4 6.2 69.2 7 C70.6 8.4 70.5 8.9 68.6 12.4 C65.3 18.4 64.2 20.4 63.5 21.4 C63.1 21.9 62.7 22.7 62.4 23.2 C61.9 24.2 59.8 27.5 57.7 30.4 C55.1 34.3 54.6 34 65 34.3 C73.9 34.4 75.3 34.6 76.3 35.2 L77 35.7 L77 37.1 C77 37.9 76.9 38.6 76.8 38.6 C76.7 38.6 76.1 39.3 75.4 40.1 C74.7 40.9 74.1 41.7 74 41.7 C74 41.8 73.5 42.3 73.1 42.9 C72.6 43.5 72 44.2 71.7 44.5 C71.4 44.8 70.8 45.5 70.3 46.1 C69.8 46.7 69.4 47.2 69.3 47.2 C69.3 47.3 68.8 47.8 68.3 48.4 C67.9 49 67.1 49.8 66.8 50.2 C66.4 50.6 65.7 51.4 65.2 52 C64.7 52.6 64.1 53.3 63.8 53.5 C63.5 53.8 62.9 54.5 62.4 55.1 C61.9 55.7 61.3 56.4 61 56.7 C60.8 57 60.1 57.7 59.7 58.3 C59.2 58.9 58.6 59.6 58.3 59.9 C58 60.1 57.4 60.8 56.9 61.4 C56.4 62 55.6 62.9 55.1 63.4 C54.6 63.9 53.8 64.8 53.4 65.4 C52.9 66 52.2 66.8 51.8 67.1 C51.4 67.5 50.7 68.3 50.2 68.9 C49.7 69.5 49.1 70.2 48.8 70.5 C48.5 70.8 47.9 71.5 47.4 72.1 C47 72.7 46.3 73.5 45.9 73.8 C45.5 74.2 44.8 75 44.3 75.6 C43.8 76.2 43.1 77 42.7 77.4 C42.3 77.8 41.6 78.6 41.1 79.2 C40.7 79.8 40 80.5 39.8 80.7 C39.5 81 38.8 81.7 38.4 82.3 C37.9 82.9 37.2 83.7 36.8 84.1 C36.4 84.5 35.7 85.3 35.2 85.9 C34.7 86.5 34.1 87.2 33.8 87.4 C33.6 87.7 32.9 88.4 32.4 89 C31.4 90.4 29.5 92.3 28.4 93.1 C27.6 93.8 25.4 94.1 25.4 93.6 Z M34.1 80.7 C34.7 80 35.6 79 36.1 78.5 C36.7 77.9 37.5 77 38 76.4 C38.4 75.8 39 75.2 39.2 75 C39.3 74.9 39.9 74.2 40.3 73.6 C40.8 73.1 41.5 72.3 41.9 71.9 C42.3 71.5 43 70.7 43.5 70.1 C44 69.5 44.7 68.7 45.1 68.3 C45.5 67.9 46.2 67.2 46.6 66.6 C47.1 66 47.8 65.2 48.2 64.8 C48.6 64.4 49.3 63.6 49.8 63 C50.3 62.4 50.9 61.7 51.2 61.4 C51.5 61.2 52.1 60.4 52.6 59.9 C53 59.3 53.7 58.5 53.9 58.3 C54.2 58 54.8 57.3 55.3 56.7 C55.8 56.1 56.5 55.3 56.9 54.9 C57.3 54.5 58 53.7 58.5 53.2 C59 52.6 59.7 51.8 60.1 51.4 C60.4 51 61.1 50.2 61.6 49.6 C62.1 49 62.7 48.3 63 48 C63.3 47.8 63.9 47 64.4 46.5 C64.9 45.9 65.4 45.2 65.6 45.1 C65.7 44.9 66.3 44.3 66.8 43.7 C67.2 43.1 68 42.2 68.6 41.7 C69.5 40.7 70.7 39.1 70.7 38.8 C70.7 38.3 69.9 38.3 63.3 38.1 C46.5 37.8 47.3 38.4 53.5 29.3 C56.7 24.5 59.1 20.6 63.8 12.7 C64.8 11.1 64.2 10.7 61.6 11.2 C61 11.3 59.9 11.5 59.2 11.6 C58.5 11.7 57.3 11.9 56.6 12 C55.2 12.2 52.7 12.6 49.4 13.2 C47.2 13.7 47 13.8 45.8 16.2 C44.8 18.1 43.4 20.6 41.4 24.3 C40.9 25.3 39.7 27.3 38.8 28.8 C35.3 34.7 34.7 35.7 34.2 36.6 C34 37.1 33.4 38.2 32.9 39 C32 40.4 31 42.2 29.3 45.4 C28.1 47.6 28 47.5 33.1 47.7 C35.4 47.8 39.4 47.9 42 48 L46.6 48.1 L47.2 48.7 C48.2 49.7 48.4 49.4 40 66.1 C31.4 83.2 31 84.3 34.1 80.7 Z"/><path id="wi-lightning-rainy-2" d="M16.00 60.00 C15.09 66.46 9.50 71.40 9.50 72.50 A6.50 6.50 0 1 0 22.50 72.50 C22.50 71.40 16.91 66.46 16.00 60.00 Z M16.00 65.46 C15.45 69.18 12.10 72.02 12.10 72.50 A3.90 3.90 0 1 0 19.90 72.50 C19.90 72.02 16.55 69.18 16.00 65.46 Z"/><path id="wi-lightning-rainy-3" d="M84.00 60.00 C83.09 66.46 77.50 71.40 77.50 72.50 A6.50 6.50 0 1 0 90.50 72.50 C90.50 71.40 84.91 66.46 84.00 60.00 Z M84.00 65.46 C83.45 69.18 80.10 72.02 80.10 72.50 A3.90 3.90 0 1 0 87.90 72.50 C87.90 72.02 84.55 69.18 84.00 65.46 Z"/><mask id="wi-lightning-rainy-m1"><rect x="-25" y="-25" width="150" height="150" fill="#fff"/><g transform="translate(20.37 37.44) scale(0.5926)"><path d="M25.4 93.6 C25.4 93.5 25.1 93.2 24.8 93.1 C22.6 91.9 22.8 90.5 25.8 84.6 C33.7 69.3 42 52.7 41.8 52.4 C41.6 52.1 40.7 52 36.3 51.9 C28.4 51.7 24.4 51.5 23.6 51.2 L23 50.9 L23 49.1 C23 48 23.1 47.2 23.2 47.2 C23.3 47.2 23.6 46.7 24 46.1 C24.3 45.5 25 44.2 25.6 43.3 C26.1 42.4 26.8 41.2 27.1 40.6 C27.4 40.1 27.9 39.2 28.2 38.6 C28.6 38 29.2 36.9 29.6 36.1 C30.1 35.3 30.8 34.1 31.2 33.3 C31.7 32.5 32.4 31.3 32.8 30.5 C33.2 29.8 34.1 28.4 34.6 27.4 C36 25.1 37.2 22.9 39.4 18.9 C42.6 12.7 42.9 12.2 43.8 11.3 C44.8 10.3 46.4 9.4 47.2 9.4 C47.5 9.4 48.6 9.2 49.6 9 C50.6 8.8 52.1 8.5 53 8.4 C53.8 8.3 54.8 8.1 55.3 8 C55.8 7.9 56.9 7.8 57.7 7.6 C59.1 7.4 60.3 7.2 63 6.8 C63.7 6.7 64.6 6.5 64.9 6.4 C66.5 5.9 68.4 6.2 69.2 7 C70.6 8.4 70.5 8.9 68.6 12.4 C65.3 18.4 64.2 20.4 63.5 21.4 C63.1 21.9 62.7 22.7 62.4 23.2 C61.9 24.2 59.8 27.5 57.7 30.4 C55.1 34.3 54.6 34 65 34.3 C73.9 34.4 75.3 34.6 76.3 35.2 L77 35.7 L77 37.1 C77 37.9 76.9 38.6 76.8 38.6 C76.7 38.6 76.1 39.3 75.4 40.1 C74.7 40.9 74.1 41.7 74 41.7 C74 41.8 73.5 42.3 73.1 42.9 C72.6 43.5 72 44.2 71.7 44.5 C71.4 44.8 70.8 45.5 70.3 46.1 C69.8 46.7 69.4 47.2 69.3 47.2 C69.3 47.3 68.8 47.8 68.3 48.4 C67.9 49 67.1 49.8 66.8 50.2 C66.4 50.6 65.7 51.4 65.2 52 C64.7 52.6 64.1 53.3 63.8 53.5 C63.5 53.8 62.9 54.5 62.4 55.1 C61.9 55.7 61.3 56.4 61 56.7 C60.8 57 60.1 57.7 59.7 58.3 C59.2 58.9 58.6 59.6 58.3 59.9 C58 60.1 57.4 60.8 56.9 61.4 C56.4 62 55.6 62.9 55.1 63.4 C54.6 63.9 53.8 64.8 53.4 65.4 C52.9 66 52.2 66.8 51.8 67.1 C51.4 67.5 50.7 68.3 50.2 68.9 C49.7 69.5 49.1 70.2 48.8 70.5 C48.5 70.8 47.9 71.5 47.4 72.1 C47 72.7 46.3 73.5 45.9 73.8 C45.5 74.2 44.8 75 44.3 75.6 C43.8 76.2 43.1 77 42.7 77.4 C42.3 77.8 41.6 78.6 41.1 79.2 C40.7 79.8 40 80.5 39.8 80.7 C39.5 81 38.8 81.7 38.4 82.3 C37.9 82.9 37.2 83.7 36.8 84.1 C36.4 84.5 35.7 85.3 35.2 85.9 C34.7 86.5 34.1 87.2 33.8 87.4 C33.6 87.7 32.9 88.4 32.4 89 C31.4 90.4 29.5 92.3 28.4 93.1 C27.6 93.8 25.4 94.1 25.4 93.6 Z" fill="#000" stroke="#000" stroke-width="10.12"/></g></mask><filter id="wi-lightning-rainy-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-lightning-rainy-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g mask="url(#wi-lightning-rainy-m1)"><g filter="url(#wi-lightning-rainy-b2)" opacity=".55"><g transform="translate(8.10 -12.90) scale(0.8402)"><use href="#wi-lightning-rainy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.79"/></g></g><g filter="url(#wi-lightning-rainy-b1)" opacity=".9"><g transform="translate(8.10 -12.90) scale(0.8402)"><use href="#wi-lightning-rainy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.79"/></g></g><g fill="#fff"><g transform="translate(8.10 -12.90) scale(0.8402)"><use href="#wi-lightning-rainy-0" stroke="var(--wi-1, #12c2ff)" stroke-width="1.79"/></g></g></g><g><g filter="url(#wi-lightning-rainy-b2)" opacity=".55"><g transform="translate(20.37 37.44) scale(0.5926)"><use href="#wi-lightning-rainy-1" fill="var(--wi-2, #ff9a00)" stroke-width="2.53"/></g></g><g filter="url(#wi-lightning-rainy-b1)" opacity=".9"><g transform="translate(20.37 37.44) scale(0.5926)"><use href="#wi-lightning-rainy-1" fill="var(--wi-2, #ff9a00)" stroke-width="2.53"/></g></g><g fill="#fff"><g transform="translate(20.37 37.44) scale(0.5926)"><use href="#wi-lightning-rainy-1" stroke="var(--wi-2, #ff9a00)" stroke-width="2.53"/></g></g><animate attributeName="opacity" values="1;.15;1;.5;1" dur="1.70s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-lightning-rainy-b2)" opacity=".55"><use href="#wi-lightning-rainy-2" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-lightning-rainy-b1)" opacity=".9"><use href="#wi-lightning-rainy-2" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-lightning-rainy-2" stroke="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-lightning-rainy-b2)" opacity=".55"><use href="#wi-lightning-rainy-3" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-lightning-rainy-b1)" opacity=".9"><use href="#wi-lightning-rainy-3" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-lightning-rainy-3" stroke="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.20s" repeatCount="indefinite"/></g>`,
  'partlycloudy': `<defs><path id="wi-partlycloudy-0" d="M47.8 91.5 C47.4 90.9 46.2 88.3 45.2 85.8 C44.1 83.3 42.7 80.1 42.1 78.7 C41.1 76.4 41.1 76.2 41.3 75.5 C41.7 74 41.5 74.1 50 74.1 L57.7 74.1 L58.3 74.6 C58.8 75.1 59 75.4 59 76 C59 76.7 58.8 77.2 56.6 81.9 C56.1 83.1 55.2 85 54.8 86.1 C51.9 92.5 51.8 92.7 49.8 92.7 L48.4 92.7 L47.8 91.5 Z M51.2 84.5 C51.7 83.4 52.5 81.7 52.9 80.7 C54.3 77.8 54.3 77.8 49.9 77.8 C45.7 77.8 45.8 77.4 48 82.4 C50 87.2 50 87.2 51.2 84.5 Z"/><path id="wi-partlycloudy-1" d="M17.7 80.6 C17.3 80.3 16.9 79.7 16.8 79.2 L16.5 78.4 L20.4 70.7 C25.8 59.8 25.2 60.1 31.3 66.2 C34.1 68.9 36.9 72.2 36.9 72.6 C36.9 73.1 35.9 73.9 34.4 74.5 C30.8 75.9 24.1 78.8 21.8 79.9 C19.2 81.2 18.6 81.3 17.7 80.6 Z M24.7 75.1 C25.6 74.7 27.2 74.1 28.3 73.6 C31.7 72.3 31.7 72 29.2 69.5 C26.4 66.6 26.6 66.5 24.3 71.2 C21.8 76.1 21.8 76.3 24.7 75.1 Z"/><path id="wi-partlycloudy-2" d="M78.2 80.5 C77.3 80.2 75 79.2 73 78.4 C71 77.5 68.4 76.4 67.1 75.9 C61.8 73.8 61.8 73.5 68.3 66.9 C75.1 60.1 74.5 60 78.7 68.4 C83.1 77.3 83.5 78.3 83.2 79.2 C82.6 81.1 81 81.5 78.2 80.5 Z M77.6 75.1 C77.5 74.1 74.1 67.4 73.7 67.4 C73.3 67.4 69.5 71 69.1 71.7 C68.8 72.3 69.2 72.6 71.7 73.6 C72.8 74.1 74.4 74.7 75.2 75.1 C77 75.8 77.7 75.8 77.6 75.1 Z"/><path id="wi-partlycloudy-3" d="M47.3 72.6 C47 72.5 46.5 72.4 46.1 72.4 C38.9 72.2 30.7 64.3 28.2 55.4 C24.4 41.5 38.8 25.1 52.4 27.8 C53 27.9 54 28.1 54.7 28.2 C63.2 29.9 70.2 37.1 72 46 C72.1 46.6 72.3 47.7 72.4 48.2 C74.1 56.6 67.2 67.9 58.4 71.2 C54.6 72.6 49.4 73.3 47.3 72.6 Z M54.6 68.1 C67.7 64.4 72.6 49.6 64.4 39 C53.8 25.2 32 32.8 32 50.4 C32 62.4 43.4 71.4 54.6 68.1 Z"/><path id="wi-partlycloudy-4" d="M17.3 56.1 C9.9 52.9 8.2 52.2 7.1 51.5 L6.3 50.9 L6.3 49.5 C6.3 47.4 5.7 47.7 18.9 42.7 C24.6 40.6 24.3 40.6 25.3 41.6 C26 42.3 26 42.4 25.9 43.4 C25.8 44 25.7 47.4 25.7 51 L25.7 57.5 L25.1 58.1 C24.2 59 23.9 58.9 17.3 56.1 Z M21.8 53.3 C22.1 52.9 22.1 46.6 21.7 46.3 C21.4 46 20.9 46.1 17.6 47.4 C11.9 49.5 11.9 49.5 16 51.3 C21.2 53.5 21.4 53.6 21.8 53.3 Z"/><path id="wi-partlycloudy-5" d="M75.4 58.4 C74.2 57.9 74.2 57.9 74.3 49.7 L74.4 42.2 L74.9 41.6 C75.6 40.8 76.3 40.8 78.1 41.5 C79 41.9 81.2 42.7 83 43.4 C87.7 45.2 92 47 92.9 47.6 L93.8 48.1 L93.7 49.5 L93.7 50.9 L92.8 51.6 C91.7 52.3 77.5 58.5 76.6 58.6 C76.3 58.7 75.7 58.6 75.4 58.4 Z M81.2 52.6 C88.7 49.5 88.6 49.7 83.7 47.8 C82 47.2 80.2 46.5 79.8 46.3 C78.4 45.8 78.4 45.9 78.4 49.5 C78.4 53.9 78.3 53.8 81.2 52.6 Z"/><path id="wi-partlycloudy-6" d="M25.1 37.4 C23.9 36.3 18.3 22.7 18.3 20.9 C18.3 19.3 19.4 18.1 21 18.1 C22.2 18.1 36.2 24.9 36.9 25.9 C37.9 27.2 37.8 27.4 32.4 32.8 C27.5 37.7 27.1 38 26.3 38 C26 38 25.5 37.8 25.1 37.4 Z M29.5 30.2 C32.2 27.5 32.4 27.8 27.7 25.5 C23.1 23.2 23 23.2 24.5 27 C26.9 33 26.8 32.9 29.5 30.2 Z"/><path id="wi-partlycloudy-7" d="M72.9 37.7 C72.6 37.5 70.4 35.6 68.1 33.3 C61.1 26.3 61 26.8 69.9 22.3 C79.1 17.7 79.5 17.6 81 18.9 C82.7 20.4 82.9 19.9 77.4 32.7 C75.3 37.8 74.7 38.5 72.9 37.7 Z M74.5 29.6 C75.1 28.3 75.8 26.6 76.1 25.8 C77.2 23.1 77 23.1 72.5 25.3 C67.7 27.8 67.8 27.5 70.1 29.8 C73.2 33 73.2 33 74.5 29.6 Z"/><path id="wi-partlycloudy-8" d="M55.6 26.2 C55.3 26.1 52.2 26 48.7 26 L42.3 25.9 L41.7 25.3 C40.8 24.5 40.9 24 43.2 19.1 C43.8 17.8 44.9 15.2 45.7 13.3 C48.1 7.9 48.6 7.3 50.2 7.3 C51.8 7.3 52.2 7.9 54.8 13.7 C57.6 20.1 58.8 22.8 58.9 23.5 C59.5 25.4 57.7 26.8 55.6 26.2 Z M53.5 21.9 C53.8 21.6 53.7 21.3 52.6 18.5 C50.3 13.2 50.1 13.1 48.9 15.9 C48.6 16.6 47.9 18.1 47.4 19.4 C46.1 22.3 46 22.2 50.1 22.2 C52.6 22.2 53.3 22.2 53.5 21.9 Z"/><path id="wi-partlycloudy-9" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><mask id="wi-partlycloudy-m1"><rect x="-25" y="-25" width="150" height="150" fill="#fff"/><g transform="translate(10.45 13.45) scale(0.9132)"><path d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z" fill="#000" stroke="#000" stroke-width="6.57"/></g></mask><filter id="wi-partlycloudy-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-partlycloudy-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g mask="url(#wi-partlycloudy-m1)"><g><g filter="url(#wi-partlycloudy-b2)" opacity=".55"><g transform="translate(-0.43 -1.36) scale(0.5486)"><use href="#wi-partlycloudy-0" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-1" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-2" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-3" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-4" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-5" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-6" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-7" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-8" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/></g></g><g filter="url(#wi-partlycloudy-b1)" opacity=".9"><g transform="translate(-0.43 -1.36) scale(0.5486)"><use href="#wi-partlycloudy-0" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-1" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-2" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-3" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-4" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-5" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-6" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-7" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-8" fill="var(--wi-1, #ff9a00)" stroke-width="2.73"/></g></g><g fill="#fff"><g transform="translate(-0.43 -1.36) scale(0.5486)"><use href="#wi-partlycloudy-0" stroke="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-1" stroke="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-2" stroke="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-3" stroke="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-4" stroke="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-5" stroke="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-6" stroke="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-7" stroke="var(--wi-1, #ff9a00)" stroke-width="2.73"/><use href="#wi-partlycloudy-8" stroke="var(--wi-1, #ff9a00)" stroke-width="2.73"/></g></g><animateTransform attributeName="transform" type="scale" additive="sum" values="1;1.035;1" dur="3.00s" begin="0.00s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines="0.4 0 0.6 1;0.4 0 0.6 1"/></g></g><g filter="url(#wi-partlycloudy-b2)" opacity=".55"><g transform="translate(10.45 13.45) scale(0.9132)"><use href="#wi-partlycloudy-9" fill="var(--wi-2, #12c2ff)" stroke-width="1.64"/></g></g><g filter="url(#wi-partlycloudy-b1)" opacity=".9"><g transform="translate(10.45 13.45) scale(0.9132)"><use href="#wi-partlycloudy-9" fill="var(--wi-2, #12c2ff)" stroke-width="1.64"/></g></g><g fill="#fff"><g transform="translate(10.45 13.45) scale(0.9132)"><use href="#wi-partlycloudy-9" stroke="var(--wi-2, #12c2ff)" stroke-width="1.64"/></g></g>`,
  'partlycloudy-night': `<defs><path id="wi-partlycloudy-night-0" d="M36 87.5 C35.9 87.4 35 87.2 34.1 87 C30.4 86.2 24.5 83.7 21.7 81.6 C19.9 80.2 16.7 77.5 16.7 77.3 C16.7 77.2 16.2 76.7 15.7 76.1 C11.3 71.7 8.2 65.4 6.6 57.7 C6.3 56.6 6.2 47.9 6.4 47.1 C6.5 46.7 6.8 45.5 7.1 44.4 C10.3 30.9 22.2 19.7 35.8 17.5 C36.6 17.4 37.8 17.2 38.6 17.1 C41.3 16.6 47.5 17.1 48.5 17.9 C50.2 19.1 49.8 21.3 47.7 22.7 C37.1 29.6 31.4 41.6 33.6 52.5 C36.3 65 47.3 74 60.1 74 C71.5 74 62.8 83.7 48.3 87.2 C46.6 87.6 36.6 87.9 36 87.5 Z M45.3 83.3 C49.2 82.6 51.6 81.9 54.4 80.5 C57.8 78.8 58 78.4 55.8 78 C52.1 77.2 50.4 76.8 49 76.2 C44 74.2 39.4 71.1 36.7 67.7 C36.1 67.1 35.6 66.4 35.3 66.1 C33.8 64.5 31.6 60.4 30.6 57.5 C28.1 50 28.2 44.1 31 36.2 C32 33.2 34.6 28.9 36.7 26.7 C37.1 26.2 37.8 25.4 38.2 24.9 C38.5 24.4 39.3 23.7 39.9 23.2 C42 21.5 40.6 21 36.4 21.9 C17.9 25.8 6.8 43.4 11.8 60.8 C15.3 72.7 24.7 80.9 37.4 83.3 C38.9 83.6 43.8 83.6 45.3 83.3 Z"/><path id="wi-partlycloudy-night-1" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><mask id="wi-partlycloudy-night-m1"><rect x="-25" y="-25" width="150" height="150" fill="#fff"/><g transform="translate(10.45 11.45) scale(0.9132)"><path d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z" fill="#000" stroke="#000" stroke-width="6.57"/></g></mask><filter id="wi-partlycloudy-night-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-partlycloudy-night-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g mask="url(#wi-partlycloudy-night-m1)"><g><g filter="url(#wi-partlycloudy-night-b2)" opacity=".55"><g transform="translate(0.40 -5.04) scale(0.5763)"><use href="#wi-partlycloudy-night-0" fill="var(--wi-1, #ffe7a8)" stroke-width="2.60"/></g></g><g filter="url(#wi-partlycloudy-night-b1)" opacity=".9"><g transform="translate(0.40 -5.04) scale(0.5763)"><use href="#wi-partlycloudy-night-0" fill="var(--wi-1, #ffe7a8)" stroke-width="2.60"/></g></g><g fill="#fff"><g transform="translate(0.40 -5.04) scale(0.5763)"><use href="#wi-partlycloudy-night-0" stroke="var(--wi-1, #ffe7a8)" stroke-width="2.60"/></g></g><animateTransform attributeName="transform" type="scale" additive="sum" values="1;1.035;1" dur="4.00s" begin="0.00s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines="0.4 0 0.6 1;0.4 0 0.6 1"/></g></g><g filter="url(#wi-partlycloudy-night-b2)" opacity=".55"><g transform="translate(10.45 11.45) scale(0.9132)"><use href="#wi-partlycloudy-night-1" fill="var(--wi-2, #12c2ff)" stroke-width="1.64"/></g></g><g filter="url(#wi-partlycloudy-night-b1)" opacity=".9"><g transform="translate(10.45 11.45) scale(0.9132)"><use href="#wi-partlycloudy-night-1" fill="var(--wi-2, #12c2ff)" stroke-width="1.64"/></g></g><g fill="#fff"><g transform="translate(10.45 11.45) scale(0.9132)"><use href="#wi-partlycloudy-night-1" stroke="var(--wi-2, #12c2ff)" stroke-width="1.64"/></g></g>`,
  'pouring': `<defs><path id="wi-pouring-0" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><path id="wi-pouring-1" d="M16.00 52.00 C15.40 59.14 11.75 64.60 11.75 68.75 A4.25 4.25 0 1 0 20.25 68.75 C20.25 64.60 16.59 59.14 16.00 52.00 Z M16.00 57.46 C15.77 61.86 14.35 65.22 14.35 68.75 A1.65 1.65 0 1 0 17.65 68.75 C17.65 65.22 16.23 61.86 16.00 57.46 Z"/><path id="wi-pouring-2" d="M37.00 50.00 C36.41 57.14 32.75 62.60 32.75 66.75 A4.25 4.25 0 1 0 41.25 66.75 C41.25 62.60 37.59 57.14 37.00 50.00 Z M37.00 55.46 C36.77 59.86 35.35 63.22 35.35 66.75 A1.65 1.65 0 1 0 38.65 66.75 C38.65 63.22 37.23 59.86 37.00 55.46 Z"/><path id="wi-pouring-3" d="M58.00 53.00 C57.41 60.14 53.75 65.60 53.75 69.75 A4.25 4.25 0 1 0 62.25 69.75 C62.25 65.60 58.59 60.14 58.00 53.00 Z M58.00 58.46 C57.77 62.86 56.35 66.22 56.35 69.75 A1.65 1.65 0 1 0 59.65 69.75 C59.65 66.22 58.23 62.86 58.00 58.46 Z"/><path id="wi-pouring-4" d="M79.00 50.00 C78.41 57.14 74.75 62.60 74.75 66.75 A4.25 4.25 0 1 0 83.25 66.75 C83.25 62.60 79.59 57.14 79.00 50.00 Z M79.00 55.46 C78.77 59.86 77.35 63.22 77.35 66.75 A1.65 1.65 0 1 0 80.65 66.75 C80.65 63.22 79.23 59.86 79.00 55.46 Z"/><path id="wi-pouring-5" d="M27.00 70.00 C26.41 77.14 22.75 82.60 22.75 86.75 A4.25 4.25 0 1 0 31.25 86.75 C31.25 82.60 27.59 77.14 27.00 70.00 Z M27.00 75.46 C26.77 79.86 25.35 83.22 25.35 86.75 A1.65 1.65 0 1 0 28.65 86.75 C28.65 83.22 27.23 79.86 27.00 75.46 Z"/><path id="wi-pouring-6" d="M48.00 73.00 C47.41 80.14 43.75 85.60 43.75 89.75 A4.25 4.25 0 1 0 52.25 89.75 C52.25 85.60 48.59 80.14 48.00 73.00 Z M48.00 78.46 C47.77 82.86 46.35 86.22 46.35 89.75 A1.65 1.65 0 1 0 49.65 89.75 C49.65 86.22 48.23 82.86 48.00 78.46 Z"/><path id="wi-pouring-7" d="M69.00 70.00 C68.41 77.14 64.75 82.60 64.75 86.75 A4.25 4.25 0 1 0 73.25 86.75 C73.25 82.60 69.59 77.14 69.00 70.00 Z M69.00 75.46 C68.77 79.86 67.35 83.22 67.35 86.75 A1.65 1.65 0 1 0 70.65 86.75 C70.65 83.22 69.23 79.86 69.00 75.46 Z"/><path id="wi-pouring-8" d="M90.00 72.00 C89.41 79.14 85.75 84.60 85.75 88.75 A4.25 4.25 0 1 0 94.25 88.75 C94.25 84.60 90.59 79.14 90.00 72.00 Z M90.00 77.46 C89.77 81.86 88.35 85.22 88.35 88.75 A1.65 1.65 0 1 0 91.65 88.75 C91.65 85.22 90.23 81.86 90.00 77.46 Z"/><filter id="wi-pouring-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-pouring-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g filter="url(#wi-pouring-b2)" opacity=".55"><g transform="translate(11.74 -11.26) scale(0.7671)"><use href="#wi-pouring-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.96"/></g></g><g filter="url(#wi-pouring-b1)" opacity=".9"><g transform="translate(11.74 -11.26) scale(0.7671)"><use href="#wi-pouring-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.96"/></g></g><g fill="#fff"><g transform="translate(11.74 -11.26) scale(0.7671)"><use href="#wi-pouring-0" stroke="var(--wi-1, #12c2ff)" stroke-width="1.96"/></g></g><g><g filter="url(#wi-pouring-b2)" opacity=".55"><use href="#wi-pouring-1" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-pouring-b1)" opacity=".9"><use href="#wi-pouring-1" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-pouring-1" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-pouring-b2)" opacity=".55"><use href="#wi-pouring-2" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-pouring-b1)" opacity=".9"><use href="#wi-pouring-2" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-pouring-2" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.20s" repeatCount="indefinite"/></g><g><g filter="url(#wi-pouring-b2)" opacity=".55"><use href="#wi-pouring-3" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-pouring-b1)" opacity=".9"><use href="#wi-pouring-3" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-pouring-3" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.40s" repeatCount="indefinite"/></g><g><g filter="url(#wi-pouring-b2)" opacity=".55"><use href="#wi-pouring-4" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-pouring-b1)" opacity=".9"><use href="#wi-pouring-4" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-pouring-4" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.60s" repeatCount="indefinite"/></g><g><g filter="url(#wi-pouring-b2)" opacity=".55"><use href="#wi-pouring-5" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-pouring-b1)" opacity=".9"><use href="#wi-pouring-5" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-pouring-5" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-pouring-b2)" opacity=".55"><use href="#wi-pouring-6" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-pouring-b1)" opacity=".9"><use href="#wi-pouring-6" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-pouring-6" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.20s" repeatCount="indefinite"/></g><g><g filter="url(#wi-pouring-b2)" opacity=".55"><use href="#wi-pouring-7" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-pouring-b1)" opacity=".9"><use href="#wi-pouring-7" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-pouring-7" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.40s" repeatCount="indefinite"/></g><g><g filter="url(#wi-pouring-b2)" opacity=".55"><use href="#wi-pouring-8" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-pouring-b1)" opacity=".9"><use href="#wi-pouring-8" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-pouring-8" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.60s" repeatCount="indefinite"/></g>`,
  'rainy': `<defs><path id="wi-rainy-0" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><path id="wi-rainy-1" d="M26.00 66.00 C25.30 74.50 21.00 81.00 21.00 86.00 A5.00 5.00 0 1 0 31.00 86.00 C31.00 81.00 26.70 74.50 26.00 66.00 Z M26.00 71.46 C25.66 77.22 23.60 81.62 23.60 86.00 A2.40 2.40 0 1 0 28.40 86.00 C28.40 81.62 26.34 77.22 26.00 71.46 Z"/><path id="wi-rainy-2" d="M50.00 66.00 C49.30 74.50 45.00 81.00 45.00 86.00 A5.00 5.00 0 1 0 55.00 86.00 C55.00 81.00 50.70 74.50 50.00 66.00 Z M50.00 71.46 C49.66 77.22 47.60 81.62 47.60 86.00 A2.40 2.40 0 1 0 52.40 86.00 C52.40 81.62 50.34 77.22 50.00 71.46 Z"/><path id="wi-rainy-3" d="M74.00 66.00 C73.30 74.50 69.00 81.00 69.00 86.00 A5.00 5.00 0 1 0 79.00 86.00 C79.00 81.00 74.70 74.50 74.00 66.00 Z M74.00 71.46 C73.66 77.22 71.60 81.62 71.60 86.00 A2.40 2.40 0 1 0 76.40 86.00 C76.40 81.62 74.34 77.22 74.00 71.46 Z"/><filter id="wi-rainy-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-rainy-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g filter="url(#wi-rainy-b2)" opacity=".55"><g transform="translate(4.45 -10.55) scale(0.9132)"><use href="#wi-rainy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.64"/></g></g><g filter="url(#wi-rainy-b1)" opacity=".9"><g transform="translate(4.45 -10.55) scale(0.9132)"><use href="#wi-rainy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.64"/></g></g><g fill="#fff"><g transform="translate(4.45 -10.55) scale(0.9132)"><use href="#wi-rainy-0" stroke="var(--wi-1, #12c2ff)" stroke-width="1.64"/></g></g><g><g filter="url(#wi-rainy-b2)" opacity=".55"><use href="#wi-rainy-1" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-rainy-b1)" opacity=".9"><use href="#wi-rainy-1" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-rainy-1" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-rainy-b2)" opacity=".55"><use href="#wi-rainy-2" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-rainy-b1)" opacity=".9"><use href="#wi-rainy-2" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-rainy-2" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.20s" repeatCount="indefinite"/></g><g><g filter="url(#wi-rainy-b2)" opacity=".55"><use href="#wi-rainy-3" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-rainy-b1)" opacity=".9"><use href="#wi-rainy-3" fill="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-rainy-3" stroke="var(--wi-2, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.40s" repeatCount="indefinite"/></g>`,
  'rainy-night': `<defs><path id="wi-rainy-night-0" d="M36 87.5 C35.9 87.4 35 87.2 34.1 87 C30.4 86.2 24.5 83.7 21.7 81.6 C19.9 80.2 16.7 77.5 16.7 77.3 C16.7 77.2 16.2 76.7 15.7 76.1 C11.3 71.7 8.2 65.4 6.6 57.7 C6.3 56.6 6.2 47.9 6.4 47.1 C6.5 46.7 6.8 45.5 7.1 44.4 C10.3 30.9 22.2 19.7 35.8 17.5 C36.6 17.4 37.8 17.2 38.6 17.1 C41.3 16.6 47.5 17.1 48.5 17.9 C50.2 19.1 49.8 21.3 47.7 22.7 C37.1 29.6 31.4 41.6 33.6 52.5 C36.3 65 47.3 74 60.1 74 C71.5 74 62.8 83.7 48.3 87.2 C46.6 87.6 36.6 87.9 36 87.5 Z M45.3 83.3 C49.2 82.6 51.6 81.9 54.4 80.5 C57.8 78.8 58 78.4 55.8 78 C52.1 77.2 50.4 76.8 49 76.2 C44 74.2 39.4 71.1 36.7 67.7 C36.1 67.1 35.6 66.4 35.3 66.1 C33.8 64.5 31.6 60.4 30.6 57.5 C28.1 50 28.2 44.1 31 36.2 C32 33.2 34.6 28.9 36.7 26.7 C37.1 26.2 37.8 25.4 38.2 24.9 C38.5 24.4 39.3 23.7 39.9 23.2 C42 21.5 40.6 21 36.4 21.9 C17.9 25.8 6.8 43.4 11.8 60.8 C15.3 72.7 24.7 80.9 37.4 83.3 C38.9 83.6 43.8 83.6 45.3 83.3 Z"/><path id="wi-rainy-night-1" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><path id="wi-rainy-night-2" d="M36.00 64.00 C35.30 72.50 31.00 79.00 31.00 84.00 A5.00 5.00 0 1 0 41.00 84.00 C41.00 79.00 36.70 72.50 36.00 64.00 Z M36.00 69.46 C35.66 75.22 33.60 79.62 33.60 84.00 A2.40 2.40 0 1 0 38.40 84.00 C38.40 79.62 36.34 75.22 36.00 69.46 Z"/><path id="wi-rainy-night-3" d="M58.00 64.00 C57.30 72.50 53.00 79.00 53.00 84.00 A5.00 5.00 0 1 0 63.00 84.00 C63.00 79.00 58.70 72.50 58.00 64.00 Z M58.00 69.46 C57.66 75.22 55.60 79.62 55.60 84.00 A2.40 2.40 0 1 0 60.40 84.00 C60.40 79.62 58.34 75.22 58.00 69.46 Z"/><path id="wi-rainy-night-4" d="M80.00 64.00 C79.30 72.50 75.00 79.00 75.00 84.00 A5.00 5.00 0 1 0 85.00 84.00 C85.00 79.00 80.70 72.50 80.00 64.00 Z M80.00 69.46 C79.66 75.22 77.60 79.62 77.60 84.00 A2.40 2.40 0 1 0 82.40 84.00 C82.40 79.62 80.34 75.22 80.00 69.46 Z"/><mask id="wi-rainy-night-m1"><rect x="-25" y="-25" width="150" height="150" fill="#fff"/><g transform="translate(17.92 -4.08) scale(0.8037)"><path d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z" fill="#000" stroke="#000" stroke-width="7.47"/></g></mask><filter id="wi-rainy-night-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-rainy-night-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g mask="url(#wi-rainy-night-m1)"><g filter="url(#wi-rainy-night-b2)" opacity=".55"><g transform="translate(-1.60 -8.04) scale(0.5763)"><use href="#wi-rainy-night-0" fill="var(--wi-1, #ffe7a8)" stroke-width="2.60"/></g></g><g filter="url(#wi-rainy-night-b1)" opacity=".9"><g transform="translate(-1.60 -8.04) scale(0.5763)"><use href="#wi-rainy-night-0" fill="var(--wi-1, #ffe7a8)" stroke-width="2.60"/></g></g><g fill="#fff"><g transform="translate(-1.60 -8.04) scale(0.5763)"><use href="#wi-rainy-night-0" stroke="var(--wi-1, #ffe7a8)" stroke-width="2.60"/></g></g></g><g filter="url(#wi-rainy-night-b2)" opacity=".55"><g transform="translate(17.92 -4.08) scale(0.8037)"><use href="#wi-rainy-night-1" fill="var(--wi-2, #12c2ff)" stroke-width="1.87"/></g></g><g filter="url(#wi-rainy-night-b1)" opacity=".9"><g transform="translate(17.92 -4.08) scale(0.8037)"><use href="#wi-rainy-night-1" fill="var(--wi-2, #12c2ff)" stroke-width="1.87"/></g></g><g fill="#fff"><g transform="translate(17.92 -4.08) scale(0.8037)"><use href="#wi-rainy-night-1" stroke="var(--wi-2, #12c2ff)" stroke-width="1.87"/></g></g><g><g filter="url(#wi-rainy-night-b2)" opacity=".55"><use href="#wi-rainy-night-2" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-rainy-night-b1)" opacity=".9"><use href="#wi-rainy-night-2" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-rainy-night-2" stroke="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-rainy-night-b2)" opacity=".55"><use href="#wi-rainy-night-3" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-rainy-night-b1)" opacity=".9"><use href="#wi-rainy-night-3" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-rainy-night-3" stroke="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.20s" repeatCount="indefinite"/></g><g><g filter="url(#wi-rainy-night-b2)" opacity=".55"><use href="#wi-rainy-night-4" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-rainy-night-b1)" opacity=".9"><use href="#wi-rainy-night-4" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-rainy-night-4" stroke="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.40s" repeatCount="indefinite"/></g>`,
  'snowy': `<defs><path id="wi-snowy-0" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><path id="wi-snowy-1" d="M22.9 84.5 C22.7 84.3 22.5 83.8 22.4 83.4 C22.2 82.8 22.1 82.7 21.6 82.7 C20 82.7 19.8 81 21.2 80.2 C22.3 79.5 22.9 76.1 22.1 75.4 C21.3 74.7 19.3 76.5 18.7 78.6 C18.1 80.4 17.2 80.8 16.6 79.6 C16.3 79 16.2 78.9 15.7 79.1 C14.3 79.4 14 79.4 13.7 78.9 C13.2 78.2 13.3 77.6 14 76.9 C14.7 76.3 14.7 76.1 14.5 75.8 C13.8 74.6 13.7 74.6 14 74.2 C14.5 73.4 14.8 73.3 16.3 73.8 C17.9 74.4 18.2 74.3 19.6 73.4 C20.9 72.5 20.9 72.1 19.6 71.3 C18.2 70.3 18.1 70.3 16.7 70.7 C14.3 71.5 13 70.5 14.4 69 L14.8 68.5 L14.3 67.9 C13.3 66.8 13.8 65.4 15 65.7 C16.1 65.9 16.2 65.9 16.5 65.1 C17.3 63.5 18.3 64.2 19 66.7 C19.4 68.1 19.5 68.2 20.5 68.8 C22.1 69.9 22.3 69.8 22.4 67.6 L22.4 65.8 L21.3 64.7 C19.8 63.3 19.9 62 21.6 62 C22.1 62 22.2 61.9 22.6 61.1 C23.3 59.7 24.2 59.6 24.8 61 C25.2 61.8 25.4 61.9 26 62 C27.6 62.1 27.7 63.2 26.3 64.8 L25.2 66 L25.2 67.6 C25.2 69.7 25.3 69.8 26.8 68.9 C28 68.1 28.2 67.8 28.6 66.3 C29.1 64.4 29.9 64.1 30.9 65.3 C31.5 65.9 31.6 66 32.2 65.8 C33.6 65.6 34.1 66.5 33.2 67.7 L32.6 68.5 L33.1 69.2 C34 70.7 33.2 71.3 31 70.8 L29.5 70.4 L28.2 71.1 C26.2 72.2 26.2 72.5 28.1 73.6 C29.3 74.4 29.6 74.4 31.3 73.9 C33.2 73.4 34.5 74.4 33.2 75.5 C32.7 76 32.8 76.4 33.3 77.1 C34.2 78.2 33.6 79.3 32.2 79.1 C31.6 79 31.4 79 31.1 79.6 C30.1 80.9 29.2 80.5 28.5 78.3 C28.1 76.7 27.5 76 26 75.3 C24.1 74.4 24.2 78.3 26.2 80 C27.8 81.4 27.7 83 25.9 82.6 C25.2 82.5 24.8 82.8 24.8 83.5 C24.8 84.8 23.7 85.4 22.9 84.5 Z"/><path id="wi-snowy-2" d="M22.9 84.5 C22.7 84.3 22.5 83.8 22.4 83.4 C22.2 82.8 22.1 82.7 21.6 82.7 C20 82.7 19.8 81 21.2 80.2 C22.3 79.5 22.9 76.1 22.1 75.4 C21.3 74.7 19.3 76.5 18.7 78.6 C18.1 80.4 17.2 80.8 16.6 79.6 C16.3 79 16.2 78.9 15.7 79.1 C14.3 79.4 14 79.4 13.7 78.9 C13.2 78.2 13.3 77.6 14 76.9 C14.7 76.3 14.7 76.1 14.5 75.8 C13.8 74.6 13.7 74.6 14 74.2 C14.5 73.4 14.8 73.3 16.3 73.8 C17.9 74.4 18.2 74.3 19.6 73.4 C20.9 72.5 20.9 72.1 19.6 71.3 C18.2 70.3 18.1 70.3 16.7 70.7 C14.3 71.5 13 70.5 14.4 69 L14.8 68.5 L14.3 67.9 C13.3 66.8 13.8 65.4 15 65.7 C16.1 65.9 16.2 65.9 16.5 65.1 C17.3 63.5 18.3 64.2 19 66.7 C19.4 68.1 19.5 68.2 20.5 68.8 C22.1 69.9 22.3 69.8 22.4 67.6 L22.4 65.8 L21.3 64.7 C19.8 63.3 19.9 62 21.6 62 C22.1 62 22.2 61.9 22.6 61.1 C23.3 59.7 24.2 59.6 24.8 61 C25.2 61.8 25.4 61.9 26 62 C27.6 62.1 27.7 63.2 26.3 64.8 L25.2 66 L25.2 67.6 C25.2 69.7 25.3 69.8 26.8 68.9 C28 68.1 28.2 67.8 28.6 66.3 C29.1 64.4 29.9 64.1 30.9 65.3 C31.5 65.9 31.6 66 32.2 65.8 C33.6 65.6 34.1 66.5 33.2 67.7 L32.6 68.5 L33.1 69.2 C34 70.7 33.2 71.3 31 70.8 L29.5 70.4 L28.2 71.1 C26.2 72.2 26.2 72.5 28.1 73.6 C29.3 74.4 29.6 74.4 31.3 73.9 C33.2 73.4 34.5 74.4 33.2 75.5 C32.7 76 32.8 76.4 33.3 77.1 C34.2 78.2 33.6 79.3 32.2 79.1 C31.6 79 31.4 79 31.1 79.6 C30.1 80.9 29.2 80.5 28.5 78.3 C28.1 76.7 27.5 76 26 75.3 C24.1 74.4 24.2 78.3 26.2 80 C27.8 81.4 27.7 83 25.9 82.6 C25.2 82.5 24.8 82.8 24.8 83.5 C24.8 84.8 23.7 85.4 22.9 84.5 Z"/><path id="wi-snowy-3" d="M22.9 84.5 C22.7 84.3 22.5 83.8 22.4 83.4 C22.2 82.8 22.1 82.7 21.6 82.7 C20 82.7 19.8 81 21.2 80.2 C22.3 79.5 22.9 76.1 22.1 75.4 C21.3 74.7 19.3 76.5 18.7 78.6 C18.1 80.4 17.2 80.8 16.6 79.6 C16.3 79 16.2 78.9 15.7 79.1 C14.3 79.4 14 79.4 13.7 78.9 C13.2 78.2 13.3 77.6 14 76.9 C14.7 76.3 14.7 76.1 14.5 75.8 C13.8 74.6 13.7 74.6 14 74.2 C14.5 73.4 14.8 73.3 16.3 73.8 C17.9 74.4 18.2 74.3 19.6 73.4 C20.9 72.5 20.9 72.1 19.6 71.3 C18.2 70.3 18.1 70.3 16.7 70.7 C14.3 71.5 13 70.5 14.4 69 L14.8 68.5 L14.3 67.9 C13.3 66.8 13.8 65.4 15 65.7 C16.1 65.9 16.2 65.9 16.5 65.1 C17.3 63.5 18.3 64.2 19 66.7 C19.4 68.1 19.5 68.2 20.5 68.8 C22.1 69.9 22.3 69.8 22.4 67.6 L22.4 65.8 L21.3 64.7 C19.8 63.3 19.9 62 21.6 62 C22.1 62 22.2 61.9 22.6 61.1 C23.3 59.7 24.2 59.6 24.8 61 C25.2 61.8 25.4 61.9 26 62 C27.6 62.1 27.7 63.2 26.3 64.8 L25.2 66 L25.2 67.6 C25.2 69.7 25.3 69.8 26.8 68.9 C28 68.1 28.2 67.8 28.6 66.3 C29.1 64.4 29.9 64.1 30.9 65.3 C31.5 65.9 31.6 66 32.2 65.8 C33.6 65.6 34.1 66.5 33.2 67.7 L32.6 68.5 L33.1 69.2 C34 70.7 33.2 71.3 31 70.8 L29.5 70.4 L28.2 71.1 C26.2 72.2 26.2 72.5 28.1 73.6 C29.3 74.4 29.6 74.4 31.3 73.9 C33.2 73.4 34.5 74.4 33.2 75.5 C32.7 76 32.8 76.4 33.3 77.1 C34.2 78.2 33.6 79.3 32.2 79.1 C31.6 79 31.4 79 31.1 79.6 C30.1 80.9 29.2 80.5 28.5 78.3 C28.1 76.7 27.5 76 26 75.3 C24.1 74.4 24.2 78.3 26.2 80 C27.8 81.4 27.7 83 25.9 82.6 C25.2 82.5 24.8 82.8 24.8 83.5 C24.8 84.8 23.7 85.4 22.9 84.5 Z"/><filter id="wi-snowy-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-snowy-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g filter="url(#wi-snowy-b2)" opacity=".55"><g transform="translate(6.27 -13.73) scale(0.8767)"><use href="#wi-snowy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.71"/></g></g><g filter="url(#wi-snowy-b1)" opacity=".9"><g transform="translate(6.27 -13.73) scale(0.8767)"><use href="#wi-snowy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.71"/></g></g><g fill="#fff"><g transform="translate(6.27 -13.73) scale(0.8767)"><use href="#wi-snowy-0" stroke="var(--wi-1, #12c2ff)" stroke-width="1.71"/></g></g><g><g filter="url(#wi-snowy-b2)" opacity=".55"><g transform="translate(0.39 1.39) scale(1.0101)"><use href="#wi-snowy-1" fill="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><g filter="url(#wi-snowy-b1)" opacity=".9"><g transform="translate(0.39 1.39) scale(1.0101)"><use href="#wi-snowy-1" fill="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><g fill="#fff"><g transform="translate(0.39 1.39) scale(1.0101)"><use href="#wi-snowy-1" stroke="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 -6.0; 0 10.0" dur="3.20s" begin="0.00s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" dur="3.20s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-snowy-b2)" opacity=".55"><g transform="translate(26.39 1.39) scale(1.0101)"><use href="#wi-snowy-2" fill="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><g filter="url(#wi-snowy-b1)" opacity=".9"><g transform="translate(26.39 1.39) scale(1.0101)"><use href="#wi-snowy-2" fill="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><g fill="#fff"><g transform="translate(26.39 1.39) scale(1.0101)"><use href="#wi-snowy-2" stroke="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 -6.0; 0 10.0" dur="3.20s" begin="0.90s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" dur="3.20s" begin="0.90s" repeatCount="indefinite"/></g><g><g filter="url(#wi-snowy-b2)" opacity=".55"><g transform="translate(52.39 1.39) scale(1.0101)"><use href="#wi-snowy-3" fill="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><g filter="url(#wi-snowy-b1)" opacity=".9"><g transform="translate(52.39 1.39) scale(1.0101)"><use href="#wi-snowy-3" fill="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><g fill="#fff"><g transform="translate(52.39 1.39) scale(1.0101)"><use href="#wi-snowy-3" stroke="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 -6.0; 0 10.0" dur="3.20s" begin="1.80s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" dur="3.20s" begin="1.80s" repeatCount="indefinite"/></g>`,
  'snowy-rainy': `<defs><path id="wi-snowy-rainy-0" d="M20.1 77.2 C20.1 77.1 19.1 76.7 18.1 76.4 C13.1 74.7 8.3 69.7 7 64.6 C6.8 63.8 6.5 63.2 6.4 63.1 C6.2 62.8 6.2 56.8 6.5 56.1 C8.3 50.1 9.9 47.8 14.1 44.6 C17.2 42.3 22.5 40.3 25.7 40.3 C26.8 40.3 27.2 39.9 27.8 38.3 C30.6 30.5 36 25.8 45.5 23 C46.8 22.6 53.7 22.6 55.5 23.1 C62.8 24.7 69.6 31 71.7 37.8 C72.2 39.6 72.3 39.6 74.4 39.5 C82.2 39.4 90.1 45.2 92.8 53 C93.2 54.1 93.6 55 93.6 55.1 C93.8 55.3 93.8 62.3 93.6 62.8 C93.5 63 93.3 63.7 93.1 64.2 C91.6 69.6 85.7 75.4 80.5 76.7 C80 76.8 79.5 77 79.5 77.1 C79.3 77.3 20.4 77.4 20.1 77.2 Z M79.7 72.2 C84.5 70.6 87.8 66.6 88.9 61.5 C90.8 52.4 82.2 42.9 73.3 44.4 C70.6 44.9 70.2 44.9 69.5 44.6 C68.6 44.2 68.5 44.1 67.9 41.4 C63.2 22 36.8 22.5 31.6 42 C30.9 44.8 30.8 44.9 27.1 44.9 C11.1 44.9 4.5 64.7 18.3 71.6 C20.5 72.7 19 72.7 47.3 72.8 C78.1 72.9 77.4 72.9 79.7 72.2 Z"/><path id="wi-snowy-rainy-1" d="M22.9 84.5 C22.7 84.3 22.5 83.8 22.4 83.4 C22.2 82.8 22.1 82.7 21.6 82.7 C20 82.7 19.8 81 21.2 80.2 C22.3 79.5 22.9 76.1 22.1 75.4 C21.3 74.7 19.3 76.5 18.7 78.6 C18.1 80.4 17.2 80.8 16.6 79.6 C16.3 79 16.2 78.9 15.7 79.1 C14.3 79.4 14 79.4 13.7 78.9 C13.2 78.2 13.3 77.6 14 76.9 C14.7 76.3 14.7 76.1 14.5 75.8 C13.8 74.6 13.7 74.6 14 74.2 C14.5 73.4 14.8 73.3 16.3 73.8 C17.9 74.4 18.2 74.3 19.6 73.4 C20.9 72.5 20.9 72.1 19.6 71.3 C18.2 70.3 18.1 70.3 16.7 70.7 C14.3 71.5 13 70.5 14.4 69 L14.8 68.5 L14.3 67.9 C13.3 66.8 13.8 65.4 15 65.7 C16.1 65.9 16.2 65.9 16.5 65.1 C17.3 63.5 18.3 64.2 19 66.7 C19.4 68.1 19.5 68.2 20.5 68.8 C22.1 69.9 22.3 69.8 22.4 67.6 L22.4 65.8 L21.3 64.7 C19.8 63.3 19.9 62 21.6 62 C22.1 62 22.2 61.9 22.6 61.1 C23.3 59.7 24.2 59.6 24.8 61 C25.2 61.8 25.4 61.9 26 62 C27.6 62.1 27.7 63.2 26.3 64.8 L25.2 66 L25.2 67.6 C25.2 69.7 25.3 69.8 26.8 68.9 C28 68.1 28.2 67.8 28.6 66.3 C29.1 64.4 29.9 64.1 30.9 65.3 C31.5 65.9 31.6 66 32.2 65.8 C33.6 65.6 34.1 66.5 33.2 67.7 L32.6 68.5 L33.1 69.2 C34 70.7 33.2 71.3 31 70.8 L29.5 70.4 L28.2 71.1 C26.2 72.2 26.2 72.5 28.1 73.6 C29.3 74.4 29.6 74.4 31.3 73.9 C33.2 73.4 34.5 74.4 33.2 75.5 C32.7 76 32.8 76.4 33.3 77.1 C34.2 78.2 33.6 79.3 32.2 79.1 C31.6 79 31.4 79 31.1 79.6 C30.1 80.9 29.2 80.5 28.5 78.3 C28.1 76.7 27.5 76 26 75.3 C24.1 74.4 24.2 78.3 26.2 80 C27.8 81.4 27.7 83 25.9 82.6 C25.2 82.5 24.8 82.8 24.8 83.5 C24.8 84.8 23.7 85.4 22.9 84.5 Z"/><path id="wi-snowy-rainy-2" d="M54.00 64.00 C53.09 70.46 47.50 75.40 47.50 76.50 A6.50 6.50 0 1 0 60.50 76.50 C60.50 75.40 54.91 70.46 54.00 64.00 Z M54.00 69.46 C53.45 73.18 50.10 76.02 50.10 76.50 A3.90 3.90 0 1 0 57.90 76.50 C57.90 76.02 54.55 73.18 54.00 69.46 Z"/><path id="wi-snowy-rainy-3" d="M78.00 64.00 C77.09 70.46 71.50 75.40 71.50 76.50 A6.50 6.50 0 1 0 84.50 76.50 C84.50 75.40 78.91 70.46 78.00 64.00 Z M78.00 69.46 C77.45 73.18 74.10 76.02 74.10 76.50 A3.90 3.90 0 1 0 81.90 76.50 C81.90 76.02 78.55 73.18 78.00 69.46 Z"/><filter id="wi-snowy-rainy-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-snowy-rainy-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g filter="url(#wi-snowy-rainy-b2)" opacity=".55"><g transform="translate(6.27 -13.73) scale(0.8767)"><use href="#wi-snowy-rainy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.71"/></g></g><g filter="url(#wi-snowy-rainy-b1)" opacity=".9"><g transform="translate(6.27 -13.73) scale(0.8767)"><use href="#wi-snowy-rainy-0" fill="var(--wi-1, #12c2ff)" stroke-width="1.71"/></g></g><g fill="#fff"><g transform="translate(6.27 -13.73) scale(0.8767)"><use href="#wi-snowy-rainy-0" stroke="var(--wi-1, #12c2ff)" stroke-width="1.71"/></g></g><g><g filter="url(#wi-snowy-rainy-b2)" opacity=".55"><g transform="translate(4.39 1.39) scale(1.0101)"><use href="#wi-snowy-rainy-1" fill="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><g filter="url(#wi-snowy-rainy-b1)" opacity=".9"><g transform="translate(4.39 1.39) scale(1.0101)"><use href="#wi-snowy-rainy-1" fill="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><g fill="#fff"><g transform="translate(4.39 1.39) scale(1.0101)"><use href="#wi-snowy-rainy-1" stroke="var(--wi-2, #ffffff)" stroke-width="1.48"/></g></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 -6.0; 0 10.0" dur="3.20s" begin="0.00s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" dur="3.20s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-snowy-rainy-b2)" opacity=".55"><use href="#wi-snowy-rainy-2" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-snowy-rainy-b1)" opacity=".9"><use href="#wi-snowy-rainy-2" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-snowy-rainy-2" stroke="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.00s" repeatCount="indefinite"/></g><g><g filter="url(#wi-snowy-rainy-b2)" opacity=".55"><use href="#wi-snowy-rainy-3" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g filter="url(#wi-snowy-rainy-b1)" opacity=".9"><use href="#wi-snowy-rainy-3" fill="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><g fill="#fff"><use href="#wi-snowy-rainy-3" stroke="var(--wi-3, #0a76ff)" stroke-width="1.50"/></g><animate attributeName="opacity" values="0;1;0" dur="1.00s" begin="0.20s" repeatCount="indefinite"/></g>`,
  'sunny': `<defs><path id="wi-sunny-0" d="M47.8 91.5 C47.4 90.9 46.2 88.3 45.2 85.8 C44.1 83.3 42.7 80.1 42.1 78.7 C41.1 76.4 41.1 76.2 41.3 75.5 C41.7 74 41.5 74.1 50 74.1 L57.7 74.1 L58.3 74.6 C58.8 75.1 59 75.4 59 76 C59 76.7 58.8 77.2 56.6 81.9 C56.1 83.1 55.2 85 54.8 86.1 C51.9 92.5 51.8 92.7 49.8 92.7 L48.4 92.7 L47.8 91.5 Z M51.2 84.5 C51.7 83.4 52.5 81.7 52.9 80.7 C54.3 77.8 54.3 77.8 49.9 77.8 C45.7 77.8 45.8 77.4 48 82.4 C50 87.2 50 87.2 51.2 84.5 Z"/><path id="wi-sunny-1" d="M17.7 80.6 C17.3 80.3 16.9 79.7 16.8 79.2 L16.5 78.4 L20.4 70.7 C25.8 59.8 25.2 60.1 31.3 66.2 C34.1 68.9 36.9 72.2 36.9 72.6 C36.9 73.1 35.9 73.9 34.4 74.5 C30.8 75.9 24.1 78.8 21.8 79.9 C19.2 81.2 18.6 81.3 17.7 80.6 Z M24.7 75.1 C25.6 74.7 27.2 74.1 28.3 73.6 C31.7 72.3 31.7 72 29.2 69.5 C26.4 66.6 26.6 66.5 24.3 71.2 C21.8 76.1 21.8 76.3 24.7 75.1 Z"/><path id="wi-sunny-2" d="M78.2 80.5 C77.3 80.2 75 79.2 73 78.4 C71 77.5 68.4 76.4 67.1 75.9 C61.8 73.8 61.8 73.5 68.3 66.9 C75.1 60.1 74.5 60 78.7 68.4 C83.1 77.3 83.5 78.3 83.2 79.2 C82.6 81.1 81 81.5 78.2 80.5 Z M77.6 75.1 C77.5 74.1 74.1 67.4 73.7 67.4 C73.3 67.4 69.5 71 69.1 71.7 C68.8 72.3 69.2 72.6 71.7 73.6 C72.8 74.1 74.4 74.7 75.2 75.1 C77 75.8 77.7 75.8 77.6 75.1 Z"/><path id="wi-sunny-3" d="M47.3 72.6 C47 72.5 46.5 72.4 46.1 72.4 C38.9 72.2 30.7 64.3 28.2 55.4 C24.4 41.5 38.8 25.1 52.4 27.8 C53 27.9 54 28.1 54.7 28.2 C63.2 29.9 70.2 37.1 72 46 C72.1 46.6 72.3 47.7 72.4 48.2 C74.1 56.6 67.2 67.9 58.4 71.2 C54.6 72.6 49.4 73.3 47.3 72.6 Z M54.6 68.1 C67.7 64.4 72.6 49.6 64.4 39 C53.8 25.2 32 32.8 32 50.4 C32 62.4 43.4 71.4 54.6 68.1 Z"/><path id="wi-sunny-4" d="M17.3 56.1 C9.9 52.9 8.2 52.2 7.1 51.5 L6.3 50.9 L6.3 49.5 C6.3 47.4 5.7 47.7 18.9 42.7 C24.6 40.6 24.3 40.6 25.3 41.6 C26 42.3 26 42.4 25.9 43.4 C25.8 44 25.7 47.4 25.7 51 L25.7 57.5 L25.1 58.1 C24.2 59 23.9 58.9 17.3 56.1 Z M21.8 53.3 C22.1 52.9 22.1 46.6 21.7 46.3 C21.4 46 20.9 46.1 17.6 47.4 C11.9 49.5 11.9 49.5 16 51.3 C21.2 53.5 21.4 53.6 21.8 53.3 Z"/><path id="wi-sunny-5" d="M75.4 58.4 C74.2 57.9 74.2 57.9 74.3 49.7 L74.4 42.2 L74.9 41.6 C75.6 40.8 76.3 40.8 78.1 41.5 C79 41.9 81.2 42.7 83 43.4 C87.7 45.2 92 47 92.9 47.6 L93.8 48.1 L93.7 49.5 L93.7 50.9 L92.8 51.6 C91.7 52.3 77.5 58.5 76.6 58.6 C76.3 58.7 75.7 58.6 75.4 58.4 Z M81.2 52.6 C88.7 49.5 88.6 49.7 83.7 47.8 C82 47.2 80.2 46.5 79.8 46.3 C78.4 45.8 78.4 45.9 78.4 49.5 C78.4 53.9 78.3 53.8 81.2 52.6 Z"/><path id="wi-sunny-6" d="M25.1 37.4 C23.9 36.3 18.3 22.7 18.3 20.9 C18.3 19.3 19.4 18.1 21 18.1 C22.2 18.1 36.2 24.9 36.9 25.9 C37.9 27.2 37.8 27.4 32.4 32.8 C27.5 37.7 27.1 38 26.3 38 C26 38 25.5 37.8 25.1 37.4 Z M29.5 30.2 C32.2 27.5 32.4 27.8 27.7 25.5 C23.1 23.2 23 23.2 24.5 27 C26.9 33 26.8 32.9 29.5 30.2 Z"/><path id="wi-sunny-7" d="M72.9 37.7 C72.6 37.5 70.4 35.6 68.1 33.3 C61.1 26.3 61 26.8 69.9 22.3 C79.1 17.7 79.5 17.6 81 18.9 C82.7 20.4 82.9 19.9 77.4 32.7 C75.3 37.8 74.7 38.5 72.9 37.7 Z M74.5 29.6 C75.1 28.3 75.8 26.6 76.1 25.8 C77.2 23.1 77 23.1 72.5 25.3 C67.7 27.8 67.8 27.5 70.1 29.8 C73.2 33 73.2 33 74.5 29.6 Z"/><path id="wi-sunny-8" d="M55.6 26.2 C55.3 26.1 52.2 26 48.7 26 L42.3 25.9 L41.7 25.3 C40.8 24.5 40.9 24 43.2 19.1 C43.8 17.8 44.9 15.2 45.7 13.3 C48.1 7.9 48.6 7.3 50.2 7.3 C51.8 7.3 52.2 7.9 54.8 13.7 C57.6 20.1 58.8 22.8 58.9 23.5 C59.5 25.4 57.7 26.8 55.6 26.2 Z M53.5 21.9 C53.8 21.6 53.7 21.3 52.6 18.5 C50.3 13.2 50.1 13.1 48.9 15.9 C48.6 16.6 47.9 18.1 47.4 19.4 C46.1 22.3 46 22.2 50.1 22.2 C52.6 22.2 53.3 22.2 53.5 21.9 Z"/><filter id="wi-sunny-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-sunny-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g><g filter="url(#wi-sunny-b2)" opacity=".55"><g transform="translate(-1.43 -1.30) scale(1.0286)"><use href="#wi-sunny-0" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-1" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-2" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-3" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-4" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-5" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-6" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-7" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-8" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/></g></g><g filter="url(#wi-sunny-b1)" opacity=".9"><g transform="translate(-1.43 -1.30) scale(1.0286)"><use href="#wi-sunny-0" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-1" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-2" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-3" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-4" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-5" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-6" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-7" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-8" fill="var(--wi-1, #ff9a00)" stroke-width="1.46"/></g></g><g fill="#fff"><g transform="translate(-1.43 -1.30) scale(1.0286)"><use href="#wi-sunny-0" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-1" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-2" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-3" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-4" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-5" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-6" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-7" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/><use href="#wi-sunny-8" stroke="var(--wi-1, #ff9a00)" stroke-width="1.46"/></g></g><animateTransform attributeName="transform" type="scale" additive="sum" values="1;1.035;1" dur="3.00s" begin="0.00s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines="0.4 0 0.6 1;0.4 0 0.6 1"/></g>`,
  'windy': `<defs><path id="wi-windy-0" d="M66.9 92.7 C66.6 92.6 65.7 92.3 64.7 92 C48.2 86.7 49 65.7 65.8 62.2 C73.3 60.6 79.8 65.5 79.8 72.5 C79.8 80.2 70.7 84.7 66.4 79.2 C64.7 77 67.2 74.7 69.5 76.3 C73.9 79.4 77.6 72.5 73.6 68.5 C70.7 65.7 65.9 65.8 61.8 68.7 C56.7 72.5 55.9 78.8 60.1 84 C65.2 90.3 77.9 89.8 84.8 82.8 C92.8 74.7 89.1 60.5 78.3 57.7 C76.3 57.2 18.1 57.2 17.1 57.7 C15.9 58.3 15.5 59.3 16 60.6 C16.7 62.4 15.7 62.3 32.7 62.3 L47.6 62.3 L48.4 63.1 C49.5 64.1 49.5 64.9 48.4 66 L47.6 66.8 L32.1 66.7 L16.6 66.7 L15.4 66.1 C9.5 63.2 10.1 55.4 16.4 53.2 C17.5 52.9 18.7 52.9 47.8 52.9 L78 52.9 L79.8 53.4 C82.3 54.1 84.1 55 86.3 56.7 C89.7 59.3 91.6 62.3 93.5 68.5 C93.8 69.3 93.8 75.4 93.6 75.9 C93.4 76.1 93.1 77.1 92.8 78.1 C90.9 84.8 85.1 90.1 77.4 92.3 C75.4 92.8 67.9 93.2 66.9 92.7 Z"/><path id="wi-windy-1" d="M12.7 46.3 C9 45 6.2 41.4 6.2 37.9 C6.2 37.1 6.4 36.6 6.6 36.4 C6.7 36.2 7.1 35.7 7.4 35.3 C7.7 34.9 8.4 34.4 9 34.1 L10 33.6 L34.3 33.6 C62.3 33.6 60.5 33.8 57.4 32.1 C47 26.5 50.4 12.4 63.2 8.1 C64.2 7.7 65.2 7.4 65.4 7.3 C65.8 7 73.4 7 73.9 7.3 C74.1 7.4 75 7.7 75.9 8 C93.5 13.8 94.1 40.2 76.7 45.9 C74.8 46.5 14.3 46.9 12.7 46.3 Z M72.8 42 C80.1 40.7 86 33.7 85.1 27.2 C84.4 21.9 82.9 18.7 79.7 15.7 C71.5 8.1 58 11.6 55.9 21.9 C55 26.3 61.6 30.5 66.4 28.7 C70.5 27.2 71 22.3 67 22.7 C63.6 23 62.3 20.5 65.1 18.7 C68.9 16.3 74.5 19.9 74.5 24.9 C74.5 28.9 69.8 34.1 65.9 34.1 C65.3 34.1 65 34.3 64.8 35.2 C64.3 37.3 66.2 37.2 34 37.7 C9.5 38.2 10.7 38.1 11.4 39.8 C11.8 40.8 12.5 41.4 13.8 41.8 C15.1 42.3 70.2 42.5 72.8 42 Z"/><filter id="wi-windy-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-windy-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g><g filter="url(#wi-windy-b2)" opacity=".55"><g transform="translate(1.27 1.14) scale(0.9796)"><use href="#wi-windy-0" fill="var(--wi-1, #4b28ff)" stroke-width="1.53"/><use href="#wi-windy-1" fill="var(--wi-1, #4b28ff)" stroke-width="1.53"/></g></g><g filter="url(#wi-windy-b1)" opacity=".9"><g transform="translate(1.27 1.14) scale(0.9796)"><use href="#wi-windy-0" fill="var(--wi-1, #4b28ff)" stroke-width="1.53"/><use href="#wi-windy-1" fill="var(--wi-1, #4b28ff)" stroke-width="1.53"/></g></g><g fill="#fff"><g transform="translate(1.27 1.14) scale(0.9796)"><use href="#wi-windy-0" stroke="var(--wi-1, #4b28ff)" stroke-width="1.53"/><use href="#wi-windy-1" stroke="var(--wi-1, #4b28ff)" stroke-width="1.53"/></g></g><animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; 4.0 0; 0 0" dur="4.50s" begin="0.00s" repeatCount="indefinite"/></g>`,
  'windy-variant': `<defs><path id="wi-windy-variant-0" d="M61 90.6 C60.9 90.5 60.5 90.4 60.2 90.2 C56.2 89 54.4 83.7 57.1 81 C59.1 78.8 61.7 80.2 60 82.5 C58.2 84.9 60 87.6 63.4 87.6 C67.9 87.6 70.3 82.2 67 79 C65.4 77.5 65.9 77.5 54 77.4 C39.2 77.2 36.6 77.2 35 77.3 L33.7 77.5 L33 76.8 C32.1 75.9 32.1 75.4 32.9 74.6 L33.6 73.9 L39.8 74 C43.3 74 50.3 74.1 55.5 74.2 C64.8 74.3 65 74.3 66.3 74.7 C73.3 77.1 74 86.8 67.2 89.9 C66.6 90.2 65.9 90.5 65.8 90.6 C65.4 90.8 61.2 90.8 61 90.6 Z"/><path id="wi-windy-variant-1" d="M11.4 89.1 C10.7 88.8 9.6 87.6 9.5 86.9 C9.4 86.2 9.5 36.8 9.7 28.7 C9.8 22.4 9.9 23 8.5 21.5 C5.4 18.2 5.4 14.3 8.5 11.5 C15.1 5.5 24.3 12.2 20.3 20 C19.5 21.5 20.5 21.3 24.7 19.2 C27.4 17.8 32.8 15.5 34.9 14.8 C35.7 14.5 35.8 14.5 36.8 14.8 C37.3 14.9 39.1 15.3 40.8 15.6 C42.4 16 44.9 16.5 46.3 16.8 C47.7 17.1 50 17.6 51.3 17.9 C57.3 19.2 60.8 19.9 67.4 21.2 C69.4 21.6 71.7 22.1 72.5 22.2 C75.7 23 77.4 23.3 79 23.7 C87.9 25.5 90 26.3 91.8 28.3 C93.5 30.3 94.4 34.4 93.6 36.1 C93.5 36.2 93.2 37 92.8 37.7 C91.5 40.5 89.1 42.1 85.1 42.8 C84.4 42.9 82.9 43.1 81.8 43.3 C78.3 44 75.8 44.4 74.8 44.6 C74.2 44.6 72.9 44.9 71.8 45.1 C70.7 45.3 69.3 45.5 68.8 45.6 C68.2 45.7 67.3 45.9 66.7 46 C66.1 46.1 65.2 46.2 64.6 46.3 C64 46.4 63.1 46.6 62.5 46.7 C62 46.7 60.6 47 59.5 47.2 C58.4 47.4 57 47.6 56.5 47.7 C56 47.8 55 48 54.3 48.1 C53.6 48.2 51.9 48.5 50.5 48.8 C49.1 49 47.4 49.3 46.7 49.5 C46.1 49.6 44.3 49.9 42.7 50.2 C40 50.7 38.3 51 34.6 51.7 C32.3 52.1 31.6 51.8 25.9 47.5 C23.2 45.3 20.4 43.5 20.1 43.5 C19.7 43.6 19.7 43.6 19.7 49.7 C19.8 53.1 19.8 62.8 19.9 71.2 L20 86.5 L19.5 87.4 C18.6 89.2 13.8 90.2 11.4 89.1 Z M16.2 85.9 C16.7 85.4 16.3 23.8 15.7 23.5 C15.3 23.2 13.4 23.6 13.1 24 C12.8 24.4 12.9 85.7 13.1 86 C13.5 86.3 15.8 86.3 16.2 85.9 Z M32.9 48 C33.7 47.6 35.7 42.3 36.5 38.5 C38.1 30.3 37.5 18.6 35.4 18.1 C34.8 18 32.1 19 28.2 20.9 C26.5 21.7 25 22.4 24.9 22.4 C24.8 22.4 24.3 22.7 23.7 23 C23.1 23.4 22.2 23.9 21.6 24.1 C21 24.4 20.3 24.7 20 24.9 L19.6 25.3 L19.6 31.9 C19.6 39.8 19.3 38.8 21.9 40.5 C23 41.3 24.7 42.6 25.6 43.2 C28.8 45.6 32.2 48.1 32.5 48.1 C32.5 48.1 32.7 48 32.9 48 Z M42.2 47 C43.6 46.7 45.9 46.3 47.2 46 C48.5 45.8 49.7 45.5 50 45.4 C50.7 45 52.2 40.6 52.8 37 C52.9 36.4 53.1 35.3 53.2 34.6 C53.8 31 52.6 22.5 51.3 21.2 C51 20.9 49.2 20.5 45.3 19.7 C43.5 19.4 41.7 19 41.3 18.9 C39.9 18.7 39.8 18.8 40.3 21.3 C40.5 22.4 40.8 23.8 40.9 24.3 C41.7 28.9 40.3 39.5 38.1 45.5 C37.1 48.1 36.9 48 42.2 47 Z M56.9 44.3 C59 43.9 61.7 43.4 64.1 43 C67.1 42.5 67.1 42.4 67.4 41.7 C67.8 41 68.4 38.7 68.6 37 C68.7 36.3 68.9 35.2 69 34.6 C69.2 33.1 69 28.8 68.5 26.3 C68.2 25.1 67.9 24.8 66.6 24.5 C66 24.4 63.7 23.8 61.4 23.3 C55.1 21.7 55.4 21.7 55.9 24 C56.7 27.9 56.8 30.1 56.5 34.2 C56.3 37.2 56.1 38.3 55.3 41.1 C54.3 45 54.2 44.8 56.9 44.3 Z M73.9 41.2 C74.8 41 76.2 40.8 76.9 40.7 C79.4 40.3 82.6 39.6 83 39.4 C84 38.9 84.7 34.8 84.3 31 C84.1 29.2 83.8 28.4 83.2 28.3 C82.9 28.3 81.7 28 80.5 27.7 C72.9 26 72.5 25.9 72.2 26.2 C72 26.4 72 26.5 72.1 27.1 C72.4 28 72.4 35.9 72.1 37.3 C72 37.8 71.8 38.8 71.7 39.4 C71.2 41.7 71.2 41.8 73.9 41.2 Z M88.9 37.6 C90.7 35.7 90.9 32.1 89.2 30.6 C87.9 29.5 87.8 29.7 87.7 33.6 C87.7 35.3 87.6 37.1 87.5 37.5 C87.3 38.5 88 38.6 88.9 37.6 Z M15.7 19.8 C18.1 18.7 18.6 15.5 16.7 13.6 C15.4 12.3 13.7 12.1 11.9 13 C7.2 15.4 10.9 21.9 15.7 19.8 Z"/><path id="wi-windy-variant-2" d="M52.1 70.2 C51.3 69.4 51.5 68.3 52.6 67.8 C53.1 67.6 55.5 67.6 67.2 67.6 L81.2 67.6 L82.8 67.1 C91 64.7 91.5 53.3 83.4 51.2 C78.4 49.9 74.7 57 79.3 59.1 C82.1 60.3 80.4 62.9 76.3 63.8 C74.5 64.2 43.1 63.9 42.5 63.5 C41.6 62.9 41.7 61.8 42.6 61 L43.2 60.5 L59.1 60.5 C76.4 60.5 75.6 60.6 74.9 59.6 C70.4 52.6 79 45.1 87.1 49.1 C95.1 53.1 94 66.5 85.5 69.7 C82.4 70.8 83.3 70.7 67.3 70.7 L52.6 70.7 L52.1 70.2 Z"/><filter id="wi-windy-variant-b1" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.0"/></filter><filter id="wi-windy-variant-b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><g><g filter="url(#wi-windy-variant-b2)" opacity=".55"><g transform="translate(-1.15 -1.15) scale(1.0256)"><use href="#wi-windy-variant-0" fill="var(--wi-1, #4b28ff)" stroke-width="1.46"/><use href="#wi-windy-variant-1" fill="var(--wi-1, #4b28ff)" stroke-width="1.46"/><use href="#wi-windy-variant-2" fill="var(--wi-1, #4b28ff)" stroke-width="1.46"/></g></g><g filter="url(#wi-windy-variant-b1)" opacity=".9"><g transform="translate(-1.15 -1.15) scale(1.0256)"><use href="#wi-windy-variant-0" fill="var(--wi-1, #4b28ff)" stroke-width="1.46"/><use href="#wi-windy-variant-1" fill="var(--wi-1, #4b28ff)" stroke-width="1.46"/><use href="#wi-windy-variant-2" fill="var(--wi-1, #4b28ff)" stroke-width="1.46"/></g></g><g fill="#fff"><g transform="translate(-1.15 -1.15) scale(1.0256)"><use href="#wi-windy-variant-0" stroke="var(--wi-1, #4b28ff)" stroke-width="1.46"/><use href="#wi-windy-variant-1" stroke="var(--wi-1, #4b28ff)" stroke-width="1.46"/><use href="#wi-windy-variant-2" stroke="var(--wi-1, #4b28ff)" stroke-width="1.46"/></g></g><animateTransform attributeName="transform" type="rotate" additive="sum" values="-2.20 14.0 20.0; 2.20 14.0 20.0; -2.20 14.0 20.0" dur="4.00s" begin="0.00s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines="0.4 0 0.6 1;0.4 0 0.6 1"/></g>`,
};
// <<< ICONS_COMPOSE
const ICONS = {
  'sunny': () => _sun(50, 48, 1),
  'clear-night': () => `<path d="M62 32 A22 22 0 1 0 68 70 A18 18 0 1 1 62 32 Z" fill="rgba(0,144,255,.10)" stroke="${GCY}" stroke-width="2.5" stroke-linejoin="round"/>
    ${[...Array(3)].map((_, i) => `<circle cx="${30 + i * 8}" cy="${30 + i * 6}" r="1.4" fill="#fff"><animate attributeName="opacity" values="1;.2;1" dur="${2 + i}s" repeatCount="indefinite"/></circle>`).join('')}`,
  'partlycloudy': () => `${_sun(38, 36, .62)}${_cloud(GCY, 8, 14, .85)}`,
  'partlycloudy-night': () => `<path d="M44 30 A14 14 0 1 0 48 54 A11 11 0 1 1 44 30 Z" fill="none" stroke="${GCY}" stroke-width="2.5" stroke-linejoin="round"/>${_cloud(GCY, 8, 14, .85)}`,
  'cloudy': () => `<g style="animation:wdrift 6s ease-in-out infinite">${_cloud(GCY, -4, -2)}</g><g style="animation:wdrift 8s ease-in-out infinite" opacity=".55">${_cloud(GGREY, 8, 8, .7, 'rgba(126,140,160,.10)')}</g>`,
  'rainy': () => `${_cloud(GCY, 0, -6)}${_drops(GCY, 60, 4)}`,
  'rainy-night': () => `${_cloud(GCY, 0, -6)}${_drops(GCY, 60, 4)}`,
  'pouring': () => `${_cloud(GCY, 0, -8)}${_drops(GCY, 58, 6, 30)}`,
  'lightning': () => `${_cloud(GVIO, 0, -8, 1, 'rgba(122,77,255,.12)')}${_bolt(YEL)}`,
  'lightning-rainy': () => `${_cloud(GVIO, 0, -10, 1, 'rgba(122,77,255,.12)')}${_bolt(YEL)}${_drops(GCY, 60, 3, 32)}`,
  'snowy': () => `${_cloud(GCY, 0, -6)}${[...Array(4)].map((_, i) => _flake(34 + i * 11, 60, GCY, 2.4 + (i % 3) * 0.3, i * 0.35)).join('')}`,
  'snowy-rainy': () => `${_cloud(GCY, 0, -6)}<line x1="40" y1="60" x2="40" y2="70" stroke="${GCY}" stroke-width="2.5" stroke-linecap="round"><animate attributeName="opacity" values="0;1;0" dur="1s" repeatCount="indefinite"/></line>${_flake(58, 60, GCY, 2.6, 0.3)}`,
  'hail': () => `${_cloud(GCY, 0, -6)}${[...Array(4)].map((_, i) => `<circle cx="${34 + i * 11}" cy="64" r="2.4" fill="none" stroke="${WHT}" stroke-width="1.6"><animate attributeName="cy" values="60;72" dur="0.9s" begin="${i * 0.2}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;0" dur="0.9s" begin="${i * 0.2}s" repeatCount="indefinite"/></circle>`).join('')}`,
  'fog': () => `${_cloud(GCY, 0, -10, .9)}${[...Array(3)].map((_, i) => `<line x1="26" y1="${60 + i * 7}" x2="74" y2="${60 + i * 7}" stroke="${GGREY}" stroke-width="2.5" stroke-linecap="round" opacity=".7"><animateTransform attributeName="transform" type="translate" values="-6 0;6 0;-6 0" dur="${3 + i}s" repeatCount="indefinite"/></line>`).join('')}`,
  'windy': () => `${[...Array(3)].map((_, i) => `<path d="M22 ${40 + i * 12} h${36 - i * 4} a6 6 0 1 ${i % 2} -6 6" fill="none" stroke="${GCY}" stroke-width="2.5" stroke-linecap="round"><animateTransform attributeName="transform" type="translate" values="0 0;6 0;0 0" dur="${2.5 + i * 0.5}s" repeatCount="indefinite"/></path>`).join('')}`,
  'windy-variant': () => `${[...Array(3)].map((_, i) => `<path d="M22 ${40 + i * 12} h${36 - i * 4} a6 6 0 1 ${i % 2} -6 6" fill="none" stroke="${GVIO}" stroke-width="2.5" stroke-linecap="round"><animateTransform attributeName="transform" type="translate" values="0 0;6 0;0 0" dur="${2.5 + i * 0.5}s" repeatCount="indefinite"/></path>`).join('')}`,
  'exceptional': () => `<circle cx="50" cy="50" r="30" fill="none" stroke="${GVIO}" stroke-width="2.5"/><line x1="50" y1="34" x2="50" y2="56" stroke="${YEL}" stroke-width="4" stroke-linecap="round"/><circle cx="50" cy="66" r="2.6" fill="${YEL}"><animate attributeName="opacity" values="1;.2;1" dur="1.4s" repeatCount="indefinite"/></circle>`,
};
// Retire les animations SVG SMIL (<animate>, <animateTransform>, <animateMotion>) —
// le CSS animation:none ne les coupe PAS. Sur iPad/mobile → icônes figées (statiques).
function _stripSmil(svg) {
  return svg.replace(/<animate(Transform|Motion)?\b[^>]*\/>/g, '')
            .replace(/<animate(Transform|Motion)?\b[^>]*>[\s\S]*?<\/animate(Transform|Motion)?>/g, '');
}
// Cache d'icônes : les strings SVG sont déterministes par (cond, taille, halo)
// → on ne les reconstruit (ni ne repasse la regex _stripSmil) qu'une fois.
const ICON_CACHE = new Map();
function iconSvg(condition, size, haloColor) {
  const key = `${condition}|${size}|${haloColor || ''}`;
  let out = ICON_CACHE.get(key);
  if (!out) {
    // Icones RECOMPOSEES (compose.py) d'abord ; l'ancienne table reste en
    // repli pour une condition inattendue. Elles sont deja en viewBox
    // 0 0 100 100, le meme repere que svgWrap -> injection directe.
    const comp = ICONS_COMPOSE[condition];
    const fn = ICONS[condition] || ICONS['cloudy'];
    out = svgWrap(comp !== undefined ? comp : fn(), size, haloColor);
    if (WNC_IS_LOW_POWER) out = _stripSmil(out);   // iPad/mobile : icônes statiques
    ICON_CACHE.set(key, out);
  }
  return out;
}

// ── ACCENT PAR MÉTÉO (mood_accent) : la couleur d'accent de la card suit la condition.
//    Appliquée via --wnc-acc sur ha-card ; le CSS retombe sur --accent-color du thème
//    quand l'option est coupée (variables standard, jamais de couleur figée).
const ACCENT = {
  sunny: '#ffb64d', 'clear-night': '#8f9fff',
  partlycloudy: '#9fd4ff', 'partlycloudy-night': '#8f9fff',
  cloudy: '#8fa8c9', rainy: '#00e5ff', 'rainy-night': '#00e5ff', pouring: '#00e5ff',
  lightning: '#9a7dff', 'lightning-rainy': '#9a7dff',
  snowy: '#cfe8ff', 'snowy-rainy': '#9fd4ff', hail: '#cfe8ff',
  fog: '#9fb2c9', windy: '#6fe3d2', 'windy-variant': '#9a7dff',
  exceptional: '#ffe14d',
};

// ═══════════════════════════════════════════════════════
//  GLITCH le chat — mascotte réactive à la météo (pixel-art + RGB-split)
// ═══════════════════════════════════════════════════════
const GLITCH_PATH = "M15.724 15.662h5.454v5.454h5.455v-5.454h5.457v-5.455h5.455v5.455h-.001v10.91h-.003l.004.001v5.455l-.006.002h5.46v5.455H26.636V32.03h5.455v-5.458h-5.455v5.456h-5.456v-5.455l.006-.001h-5.461v5.458h5.455v5.455H4.813V32.03h5.462l-.006-.002v-5.455l.005-.001h-.006v-10.91h.001v-5.455h5.455v5.455Z";

// accessoire météo dessiné par-dessus le chat (viewBox 0 0 51 46)
function glitchAccessory(cond) {
  if (['sunny'].includes(cond))
    return `<rect x="13" y="22" width="9" height="4.5" rx="1.5" fill="#0b0b0b"/><rect x="29" y="22" width="9" height="4.5" rx="1.5" fill="#0b0b0b"/><rect x="22" y="23.4" width="7" height="1.6" fill="#0b0b0b"/>`; // lunettes
  if (['rainy', 'pouring', 'snowy-rainy'].includes(cond))
    return `<path d="M9 8 h33 v2 h-33 z" fill="#ffe14d"/><path d="M25.5 8 v-5" stroke="#ffe14d" stroke-width="2"/><path d="M13 8 q12.5 -11 24 0" fill="none" stroke="#ffe14d" stroke-width="2"/>`; // parapluie
  if (STORM_CONDS.has(cond))
    return `<polygon points="44,1 38,12 42.5,12 37,21 47,9.5 42.5,9.5 46,1" fill="#ffe14d"/>`; // éclair
  return '';
}
// classe d'animation selon météo : grelotte si froid/neige/gel, affolé si orage,
// plisse au brouillard, dort la nuit claire.
function glitchMood(cond, o = {}) {
  if (cond === 'clear-night') return 'wcat-sleep' + (o.nuitDehors ? ' wcat-out' : '');
  if (['snowy', 'hail', 'snowy-rainy'].includes(cond) || o.gel) return 'wcat-shiver';
  if (STORM_CONDS.has(cond)) return 'wcat-crazy';
  if (cond === 'fog') return 'wcat-fog';
  return '';
}
const GLITCH_ACTIVE = new Set(['rainy', 'pouring', 'snowy', 'snowy-rainy', 'hail', 'lightning', 'lightning-rainy']);
// génère le bloc GLITCH (3 calques rouge/cyan/principal en screen → aberration RGB).
// mainColor = couleur du calque principal : vert plasma au repos, ou couleur de
// vigilance (jaune/orange/rouge) quand une alerte est active → GLITCH "s'alarme".
function glitchHtml(cond, mainColor = '#4AF2A1', o = {}) {
  let acc = glitchAccessory(cond);
  if (o.vent) acc += `<rect x="10.3" y="32.03" width="27.3" height="2.7" fill="#ffe14d"/><g class="wcat-scarf"><rect x="37.5" y="32.4" width="4.4" height="2.4" fill="#ffe14d"/><rect x="41.9" y="33" width="4" height="2.2" fill="#ffe14d"/><rect x="45.9" y="32.6" width="3.6" height="2" fill="#ffe14d"/></g>`; // écharpe
  if (cond === 'clear-night') acc += `<g class="wcat-z"><text x="38" y="12" fill="${mainColor}">z</text><text x="38" y="12" fill="${mainColor}">z</text><text x="38" y="12" fill="${mainColor}">z</text></g>`;
  const mood = glitchMood(cond, o);
  // paupières sur le calque principal : prennent la couleur principale (se fondent dans la peau).
  // wcat-lid (œil droit) sert aussi au wink ; wcat-lidl (gauche) seulement à plisser/fermer.
  const lid = `<path class="wcat-lid" fill="${mainColor}" d="M26.631 26.571h5.455v5.455h-5.455Z"/><path class="wcat-lidl" fill="${mainColor}" d="M15.724 26.571h5.455v5.455h-5.455Z"/>`;
  const layer = (color, cls, withAcc) =>
    `<svg viewBox="0 0 51 46" class="${cls}"><path fill="${color}" d="${GLITCH_PATH}"/>${withAcc ? acc + lid : ''}</svg>`;
  // glow assorti à la couleur principale (via variable CSS lue par .wcat)
  return `<div class="wcat ${mood}" style="--cat-glow:${mainColor};${o.vars || ''}">
    ${layer('#ff2d6b', 'wcat-r', false)}
    ${layer('#00e5ff', 'wcat-c', false)}
    ${layer(mainColor, 'wcat-m', true)}
  </div>`;
}

// ═══════════════════════════════════════════════════════
//  PARTICULES & DÉCORS CSS (pluie/neige/rayons/nuit)
// ═══════════════════════════════════════════════════════
// générateurs de particules réutilisables (n = nombre, opacité optionnelle pour les "annonces")
const _rainSpans = (n, op = 1) => [...Array(n)].map((_, i) =>
  `<span class="wfx-rain" style="left:${(i * 6.3) % 100}%;animation-delay:${(i % 7) * 0.13}s;animation-duration:${0.7 + (i % 4) * 0.18}s;opacity:${op}"></span>`).join('');
// NEIGE PARALLAXE (technique radial-gradient) : on génère UNE tuile
// carrée de N flocons figés (radial-gradients empilés), puis 3 calques .wsnowfield
// /:before/:after la font défiler à 3 vitesses+blurs+opacités → effet de profondeur.
// Bien plus léger que des dizaines de spans : 3 éléments, juste background-position animé.
const SNOW_W = 600;  // taille de la tuile (px) — = distance de défilement d'une boucle
const _snowGrad = (density) => {
  const g = [];
  for (let i = 0; i < density; i++) {
    const v = Math.floor(Math.random() * 4) + 2;                 // rayon du flocon (2–5 px)
    const a = (Math.floor(Math.random() * 5) * 0.1 + 0.5).toFixed(2); // alpha 0.5–0.9
    const x = Math.floor(Math.random() * (SNOW_W - v * 2)) + v;
    const y = Math.floor(Math.random() * (SNOW_W - v * 2)) + v;
    g.push(`radial-gradient(${v}px ${v}px at ${x}px ${y}px, rgba(255,255,255,${a}) 50%, rgba(0,0,0,0))`);
  }
  return g.join(',');
};
const _snowField = (n, op = 1) => {
  const grad = _snowGrad(Math.max(18, n * 3));
  return `<div class="wsnowfield" style="--snow-grad:${grad};opacity:${op}"></div>`;
};

// Phase de lune réelle, calculée en JS pur (zéro capteur) : cycle synodique depuis
// la nouvelle lune de référence du 6 janvier 2000. 0 = nouvelle, 0.5 = pleine.
function moonPhase() {
  const SYNODIC = 29.53058867, NEW_MOON = Date.UTC(2000, 0, 6, 18, 14) / 864e5;
  return ((Date.now() / 864e5 - NEW_MOON) % SYNODIC + SYNODIC) % SYNODIC / SYNODIC;
}
// Lune SVG : disque sombre + demi-disque éclairé + ellipse de terminateur (technique
// classique des 2 arcs — juste pour les phases, pas d'éphéméride complète).
function moonSvg(size = 30) {
  const ph = moonPhase();
  const f = Math.cos(ph * 2 * Math.PI);            // 1 = nouvelle, -1 = pleine
  const semi = ph < 0.5 ? 'M50 5 A45 45 0 0 1 50 95 Z' : 'M50 5 A45 45 0 0 0 50 95 Z';
  return `<svg class="wmoon" viewBox="0 0 100 100" width="${size}" height="${size}">
    <circle cx="50" cy="50" r="45" fill="#232b40"/>
    <path d="${semi}" fill="#e9f3ff"/>
    <ellipse cx="50" cy="50" rx="${(Math.abs(f) * 45).toFixed(1)}" ry="45" fill="${f > 0 ? '#232b40' : '#e9f3ff'}"/>
  </svg>`;
}
// Nuit étoilée : étoiles CSS qui scintillent + lune à phase réelle. Les étoiles
// filantes sont injectées à part par _shootStar() (one-shot, timer JS).
// PRNG seedé (mulberry32) : même graine = même ciel. Obligatoire — .wfxlayer voit
// son innerHTML REMPLACÉ à chaque changement de clé FX, donc avec Math.random()
// les étoiles sauteraient de place à chaque re-render.
function starRng(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
// Graine par JOUR : ciel différent chaque nuit (« on se lasse pas »), mais stable
// pendant toute la nuit. Une graine par montage ferait sauter le semis au moindre
// re-render ; Math.random() le ferait plusieurs fois par minute.
function starSeed() { return Math.floor(Date.now() / 864e5) * 2654435761; }

// Constantes ajustées visuellement : ne pas les « arrondir ».
const STARS = {
  n: 115,        // nombre d'étoiles
  bias: 0.55,    // tassement vers le haut de la card
  hmax: 78,      // hauteur max en % (le bas reste à la température et aux pills)
  mag: 0.65,     // écart de taille entre faibles et brillantes
  smax: 2.8,     // taille max en px
  glow: 0.70,    // intensité du halo
  bright: 0.12,  // part d'étoiles brillantes forcées
  tint: 0.45,    // part d'étoiles colorées
  milky: 0.38,   // opacité de la Voie lactée
  mang: -24,     // son angle, en degrés depuis l'horizontale
  twk: 0.55,     // amplitude du scintillement
  twn: 0.60      // part d'étoiles qui scintillent
};

// Nuit étoilée : semis pseudo-aléatoire à magnitudes, Voie lactée, lune à phase
// réelle. Les filantes sont injectées à part par _shootStar() (one-shot, timer JS).
function nightHtml() {
  const r = starRng(starSeed()), out = [];
  for (let i = 0; i < STARS.n; i++) {
    const x = r() * 100;
    // un uniforme élevé à une puissance > 1 se tasse vers 0 = vers le haut
    const y = Math.pow(r(), 1 + STARS.bias * 2.2) * STARS.hmax;
    // magnitude en loi de puissance : beaucoup de faibles, peu de brillantes
    let m = Math.pow(r(), 2.4);
    if (r() < STARS.bright) m = 0.75 + r() * 0.25;
    const size = 1 + m * STARS.mag * (STARS.smax - 1);
    const op = 0.35 + m * 0.65;
    const blur = (size * 1.6 + m * STARS.glow * 4).toFixed(1);
    let col = '#dfeeff', shc = '200,225,255';
    if (r() < STARS.tint) {
      const t = r();
      if (t < 0.45)     { col = '#ffe3c4'; shc = '255,215,170'; }  // ambre (géantes rouges)
      else if (t < 0.8) { col = '#cfe0ff'; shc = '185,210,255'; }  // bleu-blanc
      else              { col = '#fff3d6'; shc = '255,240,200'; }  // jaune pâle
    }
    const sh = STARS.glow > 0
      ? `box-shadow:0 0 ${blur}px rgba(${shc},${(op * STARS.glow).toFixed(2)});` : '';
    // Tout le relief est dans la taille / l'opacité / le halo, JAMAIS dans
    // l'animation : .low-power coupe toute animation et effacerait le ciel.
    let anim;
    if (r() < STARS.twn && STARS.twk > 0) {
      anim = `animation-duration:${(2 + r() * 4.5).toFixed(1)}s;`
           + `animation-delay:${(r() * 6).toFixed(1)}s;`
           + `--tw-lo:${(op * (1 - STARS.twk * 0.8)).toFixed(2)};--tw-hi:${op.toFixed(2)};`;
    } else {
      r(); r(); anim = 'animation:none;';   // on consomme quand même les 2 tirages
    }
    out.push(`<span class="wstar" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;`
      + `width:${size.toFixed(2)}px;height:${size.toFixed(2)}px;`
      + `background:${col};opacity:${op.toFixed(2)};${sh}${anim}"></span>`);
  }
  const mo = STARS.milky, milky = mo <= 0 ? '' :
    `<div class="wmilky" style="background:linear-gradient(${90 + STARS.mang}deg,transparent 30%,`
    + `rgba(150,180,255,${(mo * 0.09).toFixed(3)}) 44%,rgba(200,215,255,${(mo * 0.16).toFixed(3)}) 50%,`
    + `rgba(150,180,255,${(mo * 0.09).toFixed(3)}) 56%,transparent 70%)"></div>`;
  return `<div class="wfx">${milky}${out.join('')}${moonSvg(30)}</div>`;
}

// Particules & décors CSS. cond = condition ; rainCh/snowCh = probabilités (0-100)
// → même par temps SEC, si la proba est élevée, quelques gouttes/flocons "d'annonce".
// Le vent/la pluie forte/le brouillard/les éclairs sont gérés par le CANVAS (moteur FX).
function particlesHtml(cond, rainCh = 0, snowCh = 0) {
  if (WET_CONDS.has(cond)) return `<div class="wfx">${_rainSpans(cond === 'pouring' ? 28 : 16)}</div>`;
  if (SNOW_CONDS.has(cond)) return `<div class="wfx">${_snowField(16)}</div>`;
  // condition sèche MAIS proba élevée → "annonce"
  if (snowCh >= 30) return `<div class="wfx">${_snowField(Math.round(snowCh / 100 * 14), 0.55)}</div>`;
  if (rainCh >= 30) return `<div class="wfx">${_rainSpans(Math.round(rainCh / 100 * 14), 0.5)}</div>`;
  // beau temps → god-rays (3 faisceaux qui respirent) + poussières dorées
  if (cond === 'sunny') {
    return `<div class="wfx">
      <span class="wray" style="left:8%;--ra:14deg"></span>
      <span class="wray" style="left:36%;--ra:9deg;width:90px;animation-delay:2s"></span>
      <span class="wray" style="left:62%;--ra:17deg;width:70px;animation-delay:4s"></span>
      ${[...Array(12)].map((_, i) => `<span class="wfx-dust" style="left:${(i * 8.3) % 100}%;top:${(i * 37) % 100}%;animation-delay:${i * 0.2}s;animation-duration:${3 + (i % 4)}s"></span>`).join('')}</div>`;
  }
  // nuit claire → étoiles + lune (les filantes arrivent par le timer)
  if (NIGHT_CONDS.has(cond)) return nightHtml();
  return '';
}

// Petites icônes ligne (colonne droite) — 16px, trait simple
const MINI_ICONS = {
  sunrise:  `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="${YEL}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="14" r="3.5"/><line x1="12" y1="3" x2="12" y2="6"/><polyline points="9,6 12,3 15,6"/><line x1="4" y1="20" x2="20" y2="20"/></svg>`,
  daylight: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="${YEL}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.93" y1="4.93" x2="7.05" y2="7.05"/><line x1="16.95" y1="16.95" x2="19.07" y2="19.07"/><line x1="19.07" y1="4.93" x2="16.95" y2="7.05"/><line x1="7.05" y1="16.95" x2="4.93" y2="19.07"/></svg>`,
  sunset:   `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#ff9a3c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="10" r="3.5"/><line x1="12" y1="3" x2="12" y2="5"/><line x1="4" y1="20" x2="20" y2="20"/><polyline points="9,17 12,20 15,17"/></svg>`,
  gust:    `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="${CY}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 14h15a3 3 0 1 1-3 3"/></svg>`,
  // stats en pastilles (currentColor → couleur de la pastille)
  wind:     `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 14h15a3 3 0 1 1-3 3"/><path d="M3 11h7"/></svg>`,
  humidity: `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 3.1S6 9.5 6 14a6 6 0 0 0 12 0c0-4.5-6-10.9-6-10.9m0 16.4a4 4 0 0 1-4-4c0-.4.3-.7.7-.7s.7.3.7.7a2.6 2.6 0 0 0 2.6 2.6c.4 0 .7.3.7.7s-.3.7-.7.7"/></svg>`,
  pressure: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18a8 8 0 1 1 16 0"/><line x1="12" y1="14" x2="15.5" y2="10.5"/></svg>`,
  rain:     `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 16.2A4.5 4.5 0 0 0 17.5 8h-1.8A7 7 0 1 0 4 14.9"/><line x1="8" y1="19" x2="7" y2="22"/><line x1="12" y1="18" x2="11" y2="21"/><line x1="16" y1="19" x2="15" y2="22"/></svg>`,
  // qualité de l'air : LE biohazard officiel (SVG Wikimedia), silhouette pleine.
  // Pour rester lisible en petit : disque de fond couleur Atmo (currentColor) + la silhouette
  // biohazard "creusée" par-dessus dans une couleur sombre → les 3 lobes ressortent.
  // ids renommés bh-* (évite collisions globales).
  biohazard: `<svg viewBox="-28 -30 56 56" width="16" height="16"><circle r="27" fill="currentColor"/><g fill="#10121a"><defs><clipPath id="bh-b"><circle cy="-15" r="9.5"/><circle cy="-15" r="9.5" transform="rotate(120)"/><circle cy="-15" r="9.5" transform="rotate(240)"/></clipPath><mask id="bh-a" width="60" height="60" x="-30" y="-30" maskUnits="userSpaceOnUse"><path fill="#fff" d="M-27-27h54v54h-54z"/><path d="M2-23v-4h-4v4M-.5-6v4h1v-4"/><circle cy="-15" r="10.5"/><g transform="rotate(120)"><path d="M2-23v-4h-4v4M-.5-6v4h1v-4"/><circle cy="-15" r="10.5"/></g><g transform="rotate(240)"><path d="M2-23v-4h-4v4M-.5-6v4h1v-4"/><circle cy="-15" r="10.5"/></g><circle r="3"/></mask></defs><g mask="url(#bh-a)"><circle cy="-11" r="15"/><circle cy="-11" r="15" transform="rotate(120)"/><circle cy="-11" r="15" transform="rotate(240)"/></g><circle r="11.75" fill="none" stroke="#10121a" stroke-width="3.5" clip-path="url(#bh-b)"/></g></svg>`,
  // pollens : mdi:flower-pollen (vrai path officiel — fleur + points de pollen) — fill currentColor
  pollen:    `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M18.4 12.75C18.4 11.37 17.28 10.25 15.9 10.25C15.37 10.25 14.88 10.41 14.5 10.69V10.5C14.5 9.12 13.38 8 12 8S9.5 9.12 9.5 10.5V10.69C9.12 10.41 8.63 10.25 8.1 10.25C6.72 10.25 5.6 11.37 5.6 12.75C5.6 13.74 6.19 14.6 7.03 15C6.19 15.4 5.6 16.25 5.6 17.25C5.6 18.63 6.72 19.75 8.1 19.75C8.63 19.75 9.12 19.58 9.5 19.31V19.5C9.5 20.88 10.62 22 12 22S14.5 20.88 14.5 19.5V19.31C14.88 19.58 15.37 19.75 15.9 19.75C17.28 19.75 18.4 18.63 18.4 17.25C18.4 16.25 17.81 15.4 16.97 15C17.81 14.6 18.4 13.74 18.4 12.75M12 17.5C10.62 17.5 9.5 16.38 9.5 15S10.62 12.5 12 12.5 14.5 13.62 14.5 15 13.38 17.5 12 17.5M11 6C11 5.45 11.45 5 12 5S13 5.45 13 6 12.55 7 12 7 11 6.55 11 6M7 8C7 7.45 7.45 7 8 7S9 7.45 9 8 8.55 9 8 9 7 8.55 7 8M5 6C4.45 6 4 5.55 4 5S4.45 4 5 4 6 4.45 6 5 5.55 6 5 6M8 3C8 2.45 8.45 2 9 2S10 2.45 10 3 9.55 4 9 4 8 3.55 8 3M14 3C14 2.45 14.45 2 15 2S16 2.45 16 3 15.55 4 15 4 14 3.55 14 3M20 5C20 5.55 19.55 6 19 6S18 5.55 18 5 18.45 4 19 4 20 4.45 20 5M16 7C16.55 7 17 7.45 17 8S16.55 9 16 9 15 8.55 15 8 15.45 7 16 7Z"/></svg>`,
};

// Fond atmosphérique selon la condition
const SKY = {
  'sunny':         'linear-gradient(160deg,#1f4a6b 0%,#2f6fa0 55%,#5ba3cf 100%)',
  'clear-night':   'linear-gradient(160deg,#0c1020 0%,#1a2238 60%,#2a3650 100%)',
  'partlycloudy':  'linear-gradient(160deg,#33435c 0%,#52688a 60%,#88a0bd 100%)',
  'cloudy':        'linear-gradient(160deg,#2c3543 0%,#444f5f 60%,#5e6b7c 100%)',
  'rainy':         'linear-gradient(160deg,#1c2430 0%,#303b4a 60%,#45525f 100%)',
  'pouring':       'linear-gradient(160deg,#161d27 0%,#28323f 60%,#3a4654 100%)',
  'lightning':     'linear-gradient(160deg,#15151f 0%,#272235 55%,#3a3450 100%)',
  'lightning-rainy':'linear-gradient(160deg,#13131c 0%,#231f31 55%,#332e48 100%)',
  'snowy':         'linear-gradient(160deg,#2a323d 0%,#475260 60%,#6b7888 100%)',
  'snowy-rainy':   'linear-gradient(160deg,#222a35 0%,#3a4554 60%,#566374 100%)',
  'hail':          'linear-gradient(160deg,#222a35 0%,#3a4554 60%,#566374 100%)',
  'fog':           'linear-gradient(160deg,#2e343c 0%,#4a515b 60%,#6c7480 100%)',
  'windy':         'linear-gradient(160deg,#26333b 0%,#3f5560 60%,#5d7f8c 100%)',
  'windy-variant': 'linear-gradient(160deg,#2a2636 0%,#433d59 60%,#5e5680 100%)',
  'exceptional':   'linear-gradient(160deg,#3a2a15 0%,#5e4422 60%,#8a6a2e 100%)',
};

// Labels FR des conditions
// Échappement HTML de toute chaîne issue de HA (état, attribut, `name`, id d'entité)
// avant injection dans un template `innerHTML` : ce n'est pas du HTML de confiance.
function escHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Couleur issue d'un attribut HA, injectée dans `style="color:…"` : liste blanche (hex,
// rgb/hsl, mot-clé) pour interdire toute déclaration CSS supplémentaire.
function safeCssColor(v) {
  const s = String(v ?? '').trim();
  return /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(?:rgb|hsl)a?\([\d\s.,%/-]{1,40}\))$/i.test(s) ? s : 'currentColor';
}

const COND_FR = {
  'sunny': 'Ensoleillé', 'clear-night': 'Nuit claire', 'partlycloudy': 'Partiellement nuageux',
  // Les variantes nocturnes ont leur PROPRE libellé : afficher « Partiellement nuageux »
  // à 23 h perd l'info que la card vient justement de basculer en nuit.
  'partlycloudy-night': 'Nuit nuageuse', 'rainy-night': 'Pluie nocturne',
  'cloudy': 'Nuageux', 'rainy': 'Pluie', 'pouring': 'Forte pluie', 'lightning': 'Orage',
  'lightning-rainy': 'Orage pluvieux', 'snowy': 'Neige', 'snowy-rainy': 'Pluie et neige',
  'hail': 'Grêle', 'fog': 'Brouillard', 'windy': 'Venteux', 'windy-variant': 'Très venteux',
  'exceptional': 'Exceptionnel',
};

const DAYS_FR = ['DIM', 'LUN', 'MAR', 'MER', 'JEU', 'VEN', 'SAM'];

// Nettoie le friendly_name verbeux de Météo-France :
// "Météo-France forecast for city Saint-Jean-de-Luz - Nouvelle-Aquitaine (64) - FR Saint-Jean-de-Luz"
//   → "Saint-Jean-de-Luz"
function cleanLocationName(fn) {
  if (!fn) return null;
  // cas Météo-France : "... for city XXX - Région ..." → on prend XXX.
  // On coupe sur " - " (tiret ENTOURÉ d'espaces) pour ne PAS casser les tirets
  // internes du nom (ex. Saint-Jean-de-Luz).
  let m = fn.match(/for city\s+(.+?)\s+[-–]\s+/i);
  if (m) return m[1].trim();
  // sinon, retire les préfixes de provider connus puis coupe sur " - "
  let s = fn.replace(/^.*?forecast\s+(for\s+)?/i, '').trim();
  s = s.split(/\s+[-–]\s+/)[0].trim();
  return s || fn;
}

// ═══════════════════════════════════════════════════════
//  CARD
// ═══════════════════════════════════════════════════════
/* ── i18n FR/EN : la clé est la chaîne française (le français s'affiche tel quel) ── */
let _lang = 'en';
const _EN = {
 "Horloge": "Clock",
 "Afficher l'heure (bandeau en haut)": "Show the time (banner at the top)",
 "Position": "Position",
 "À gauche": "Left",
 "Centré (défaut)": "Centred (default)",
 "Format": "Format",
 "Auto (réglage HA)": "Auto (HA setting)",
 "Afficher la date": "Show the date",
 "Afficher les secondes": "Show seconds",
 "Taille de l'heure (px)": "Time size (px)",
 "Accent couleur = condition": "Accent colour = condition",
 "Accent couleur selon la météo": "Accent colour by weather",
 "Activer": "Enable",
 "Afficher le nom": "Show name",
 "Amplitude": "Amplitude",
 "Angle": "Angle",
 "Anisotropie": "Anisotropy",
 "Anti-brouillards — lisibilité des textes en brouillard ou neige (0 = éteints)": "Anti-fog — text legibility in fog or snow (0 = off)",
 "Arc (x rayon)": "Arc (x radius)",
 "Assombrissement limbe": "Limb darkening",
 "Aurore boréale (easter egg)": "Northern lights (easter egg)",
 "Averse en fond (derrière vitre)": "Background shower (behind glass)",
 "Ballant": "Sway",
 "Barbes (mixmap)": "Barbs (mixmap)",
 "Battement de la cape": "Cape flutter",
 "Bloc air/pollens": "Air/pollen block",
 "Brassage": "Mixing",
 "Brouillard": "Fog",
 "Brouillard billboards (nappes WebGL).": "Billboard fog (WebGL layers).",
 "Brouillard billboards — nappe basse": "Billboard fog — ground layer",
 "Brouillard billboards — niveau": "Billboard fog — level",
 "Brouillard billboards — nombre": "Billboard fog — count",
 "Brouillard billboards — opacité": "Billboard fog — opacity",
 "Brouillard billboards — rotation": "Billboard fog — rotation",
 "Brouillard billboards — scintillement": "Billboard fog — flicker",
 "Brouillard billboards — taille": "Billboard fog — size",
 "Brouillard billboards — teinte": "Billboard fog — hue",
 "Brouillard billboards — vitesse": "Billboard fog — speed",
 "Brouillard toujours visible (démo)": "Fog always visible (demo)",
 "Brume (gain)": "Haze (gain)",
 "Buée": "Fog on glass",
 "Cabré (°)": "Rearing (°)",
 "Canal bleu": "Blue channel",
 "Canal rouge": "Red channel",
 "Canal vert": "Green channel",
 "Canicule": "Heatwave",
 "Capteur de luminosité (sinon : position du soleil)": "Illuminance sensor (otherwise: sun position)",
 "Centre": "Centre",
 "Chance de neige": "Snow chance",
 "Chance de pluie": "Rain chance",
 "Chute": "Fall",
 "Ciel WebGL": "WebGL sky",
 "Clairières : halo (px)": "Clearings: halo (px)",
 "Clairières : le givre s'écarte du contenu. Lisibilité = à quel point ça dégèle, seuil = à partir de quelle densité d'encre, halo = jusqu'où ça déborde autour de chaque texte.": "Clearings: the frost moves away from the content. Legibility = how much it thaws, threshold = from which ink density, halo = how far it spreads around each text.",
 "Clairières : lisibilité": "Clearings: legibility",
 "Clairières : seuil": "Clearings: threshold",
 "Colonne lever/coucher/rafales": "Sunrise/sunset/gusts column",
 "Couche ciel WebGL": "WebGL sky layer",
 "Couverture": "Coverage",
 "Couverture (gain)": "Coverage (gain)",
 "Cristaux de givre": "Frost crystals",
 "DIM": "SUN",
 "Densité": "Density",
 "Direction (degrés)": "Direction (degrees)",
 "Douceur terminateur": "Terminator softness",
 "Durée du passage (s)": "Flyby duration (s)",
 "Décalage": "Offset",
 "Dérive": "Drift",
 "E.T. pleine lune (easter egg)": "E.T. full moon (easter egg)",
 "Père Noël en décembre (easter egg)": "Santa in December (easter egg)",
 "Feu d'artifice (easter egg)": "Fireworks (easter egg)",
 "La nuit des dates de fête (MM-JJ, plusieurs séparées par des virgules, 07-14 par défaut) aux couleurs choisies, et du Nouvel An (or) : une salve à l'affichage puis à chaque tap sur la lune. Le 31/12, le traîneau passe d'abord. fx_feu_toujours = mode démo (true ou 'nouvel_an'), jamais en prod.": "On the night of your celebration dates (MM-DD, comma-separated, 07-14 by default) in the colours you pick, and on New Year's Eve (gold): one salvo when the card shows, then on every tap on the moon. On Dec 31 the sleigh flies first. fx_feu_toujours = demo mode (true or 'nouvel_an'), never in production.",
 "Dates de fête (MM-JJ)": "Celebration dates (MM-DD)",
 "Couleurs de la fête": "Celebration colours",
 "Fusées par salve": "Rockets per salvo",
 "Durée de la salve (s)": "Salvo duration (s)",
 "Particules par gerbe": "Sparks per burst",
 "Rayon de la gerbe (px)": "Burst radius (px)",
 "Hauteur des éclatements": "Burst height",
 "Gravité": "Gravity",
 "Vie d'une étincelle (s)": "Spark lifetime (s)",
 "Traînée": "Trail",
 "Mélange des couleurs": "Colour mix",
 "Crépitement": "Crackle",
 "Trace de la fusée": "Rocket trail",
 "Poisson d'avril (easter egg)": "April Fools (easter egg)",
 "Le 1er avril, une météo absurde s'affiche 3 s, puis l'aveu. fx_avril_toujours = mode démo, jamais en prod.": "On April 1st, absurd weather shows for 3 s, then the confession. fx_avril_toujours = demo mode, never in production.",
 "Pluie de grenouilles": "Raining frogs",
 "Averses de confettis": "Confetti showers",
 "Brouillard de guimauve": "Marshmallow fog",
 "Neige au chocolat": "Chocolate snow",
 "Tornade de chats": "Cat tornado",
 "Grêle de croquettes": "Kibble hail",
 "Poisson d'avril !": "April Fools!",
 "Toutes les nuits de décembre, le traîneau passe devant la lune (à la place d'E.T.) : un passage à l'affichage, puis à chaque tap sur la lune. fx_noel_toujours = mode démo, jamais en prod.": "Every December night, the sleigh flies across the moon (instead of E.T.): one flyby when the card shows, then on every tap on the moon. fx_noel_toujours = demo mode, never in production.",
 "Largeur du cortège (x diamètre)": "Sleigh team width (x diameter)",
 "Nombre de rennes": "Number of reindeer",
 "Galop des rennes": "Reindeer gallop",
 "Tangage de l'attelage": "Team bobbing",
 "Nez de Rudolph (0 = ombre pure)": "Rudolph's nose (0 = pure silhouette)",
 "Effets atmosphériques": "Atmospheric effects",
 "Effets généraux": "General effects",
 "Effets néon (scanlines)": "Neon effects (scanlines)",
 "Ensoleillé": "Sunny",
 "Entité introuvable :": "Entity not found:",
 "Entité météo": "Weather entity",
 "Entité soleil (lever/coucher, et repli jour/nuit)": "Sun entity (sunrise/sunset, and day/night fallback)",
 "Entité vigilance (optionnel)": "Alert entity (optional)",
 "Entités additionnelles": "Additional entities",
 "Exceptionnel": "Exceptional",
 "Face nuit": "Night side",
 "Finesse": "Fineness",
 "Finesse (mixmap)": "Fineness (mixmap)",
 "Flou premier plan": "Foreground blur",
 "Fond (dégradé)": "Background (gradient)",
 "Fond réactif (écrase card-mod)": "Reactive background (overrides card-mod)",
 "Fond réactif à la météo": "Weather-reactive background",
 "Fondu des lointains": "Distance fade",
 "Force": "Strength",
 "Forte pluie": "Heavy rain",
 "Fréquence": "Frequency",
 "GLITCH le chat": "GLITCH the cat",
 "GLITCH le chat 🐱": "GLITCH the cat 🐱",
 "Brouillard : yeux plissés (0-1)": "Fog: squinted eyes (0-1)",
 "Vent : seuil de l'écharpe (km/h)": "Wind: scarf threshold (km/h)",
 "Écharpe : amplitude": "Scarf: amplitude",
 "Écharpe : période (s)": "Scarf: period (s)",
 "Nuit : en boule": "Night: curled up",
 "Nuit : respiration": "Night: breathing",
 "Nuit : taille des z": "Night: z size",
 "Nuit : montée d'un z (s)": "Night: z rise (s)",
 "Nuit : dort dehors": "Night: sleeps outside",
 "Gel : grelottement (px)": "Frost: shiver (px)",
 "Éclair : délai du clin d'œil (ms)": "Lightning: blink delay (ms)",
 "Éclair : yeux fermés (ms)": "Lightning: eyes closed (ms)",
 "Météo active : sortie min (s)": "Active weather: min interval (s)",
 "Météo active : sortie max (s)": "Active weather: max interval (s)",
 "GLITCH réagit à la météo : plisse les yeux au brouillard, écharpe au-delà du seuil de vent, dort en boule la nuit claire, grelotte au gel, ferme les yeux aux éclairs. Par pluie, orage ou neige, il sort plus souvent.": "GLITCH reacts to the weather: squints in fog, wears a scarf above the wind threshold, sleeps curled up on clear nights, shivers in frost, closes its eyes at lightning. In rain, storms or snow it pops out more often.",
 "Givre": "Frost",
 "Glissement (rack focus)": "Sliding (rack focus)",
 "Glow": "Glow",
 "Grain": "Grain",
 "Grain (mixmap)": "Grain (mixmap)",
 "Grain (tramage)": "Grain (dithering)",
 "Grêle": "Hail",
 "Halo": "Halo",
 "Halo (intensité)": "Halo (intensity)",
 "Halo (px)": "Halo (px)",
 "Hauteur de passage (x rayon)": "Flyby height (x radius)",
 "Hauteur horizon": "Horizon height",
 "Horaire": "Hourly",
 "Humidité": "Humidity",
 "Inclinaison (degrés)": "Tilt (degrees)",
 "Inondation": "Flooding",
 "Intensité": "Intensity",
 "Intensité (nombre effectif)": "Intensity (effective count)",
 "Intensité crépuscule": "Twilight intensity",
 "JEU": "THU",
 "Jaune": "Yellow",
 "Journalier": "Daily",
 "LUN": "MON",
 "Largeur": "Width",
 "Largeur de référence (px)": "Reference width (px)",
 "Libellé condition": "Condition label",
 "Libellé condition custom": "Custom condition label",
 "Luminosité (jour/nuit)": "Illuminance (day/night)",
 "Lumière cendrée": "Earthshine",
 "Lune": "Moon",
 "Lune photo-réaliste (WebGL)": "Photo-realistic moon (WebGL)",
 "MAR": "TUE",
 "MER": "WED",
 "Mirage": "Mirage",
 "Montée": "Rise",
 "Montée (x rayon)": "Climb (x radius)",
 "Nb de jours/créneaux": "No. of days/slots",
 "Ne se déclenche que lune noire + ciel dégagé + nuit. fx_aurore_toujours = mode démo, jamais en prod.": "Only triggers with a new moon + clear sky + night. fx_aurore_toujours = demo mode, never in production.",
 "Neige": "Snow",
 "Neige-verglas": "Snow/ice",
 "Nom affiché": "Display name",
 "Nombre de colonnes": "Number of columns",
 "Nombre de flocons (plafond)": "Flake count (cap)",
 "Nombre de nappes": "Number of layers",
 "Nuageux": "Cloudy",
 "Nuit claire": "Clear night",
 "Nuit d'après la luminosité 🌙": "Night from illuminance 🌙",
 "Nuit déduite du soleil (sinon lux)": "Night from sun (else lux)",
 "Nuit nuageuse": "Cloudy night",
 "Nuit — plancher opacité": "Night — opacity floor",
 "Nuit — portée du halo": "Night — halo reach",
 "Nuit — reflet lunaire": "Night — moon reflection",
 "Ondulation": "Waviness",
 "Opacité": "Opacity",
 "Opacité (maître-volume)": "Opacity (master volume)",
 "Orage": "Thunderstorm",
 "Orage pluvieux": "Rainy thunderstorm",
 "Orages": "Thunderstorms",
 "Orange": "Orange",
 "Paillettes": "Glitter",
 "Partage vitre entre effets": "Glass sharing between effects",
 "Particules CSS/canvas": "CSS/canvas particles",
 "Partiellement nuageux": "Partly cloudy",
 "Pastilles qualité air / pollens ☣": "Air quality / pollen pills ☣",
 "Pente cristaux": "Crystal slope",
 "Plafond cumul vitre": "Glass stacking cap",
 "Pleine lune + ciel dégagé + nuit : un passage à l'affichage, puis à chaque tap sur la lune. fx_et_toujours = mode démo, jamais en prod.": "Full moon + clear sky + night: one flyby on display, then on every tap on the moon. fx_et_toujours = demo mode, never in production.",
 "Plis": "Folds",
 "Lune — easter eggs (lune rouge, Étoile de la Mort)": "Moon — easter eggs (blood moon, Death Star)",
 "Dates fixes, la nuit : 31/10 et vendredi 13 → lune rouge, 4 mai → Étoile de la Mort. La lune suit sa phase réelle. Les interrupteurs « toujours » = démo, jamais en prod ; l'Étoile l'emporte si les deux sont actifs.": "Fixed dates, at night: Oct 31 and Friday the 13th → blood moon, May 4 → Death Star. The moon keeps its real phase. The « always » switches = demo, never in production; the Death Star wins if both are on.",
 "Dates fixes (31/10, vendredi 13, 4 mai)": "Fixed dates (Oct 31, Friday 13th, May 4)",
 "Lune rouge + crâne — toujours (démo)": "Blood moon + skull — always (demo)",
 "Étoile de la Mort — toujours (démo)": "Death Star — always (demo)",
 "Lune rouge — teinte sang": "Blood moon — blood tint",
 "Lune rouge — éclipse (face sombre visible)": "Blood moon — eclipse (dark side visible)",
 "Lune rouge — clarté": "Blood moon — brightness",
 "Lune rouge — opacité du disque": "Blood moon — disc opacity",
 "Crâne — force": "Skull — strength",
 "Crâne — taille (x diamètre)": "Skull — size (x diameter)",
 "Crâne — décalage vertical": "Skull — vertical offset",
 "Crâne — 0 sombre / 1 lumineux": "Skull — 0 dark / 1 bright",
 "Étoile de la Mort — suit la phase": "Death Star — follows the phase",
 "Étoile de la Mort — éclat": "Death Star — brightness",
 "Étoile de la Mort — halo (px)": "Death Star — halo (px)",
 "Étoile de la Mort — intensité du halo": "Death Star — halo intensity",
 "Pluie": "Rain",
 "Pluie et neige": "Rain and snow",
 "Pluie nocturne": "Night rain",
 "Pluie sur vitre": "Rain on glass",
 "Pluie-inondation": "Rain/flood",
 "Pollens (J+1)": "Pollen (D+1)",
 "Pollens (jour)": "Pollen (today)",
 "Pollens — aujourd'hui": "Pollen — today",
 "Pollens — demain (J+1, tendance)": "Pollen — tomorrow (D+1, trend)",
 "Position de base": "Base position",
 "Post-process WebGL (pluie/givre/chaleur/neige)": "WebGL post-process (rain/frost/heat/snow)",
 "Pression": "Pressure",
 "Profondeur (gain)": "Depth (gain)",
 "Profondeur (écart des plans)": "Depth (layer spacing)",
 "Prévisions & affichage": "Forecast & display",
 "Pulsation": "Pulse",
 "Qualité air (J+1)": "Air quality (D+1)",
 "Qualité air (jour)": "Air quality (today)",
 "Qualité de l'air — aujourd'hui (Atmo France)": "Air quality — today (Atmo France)",
 "Qualité de l'air — demain (J+1, tendance)": "Air quality — tomorrow (D+1, trend)",
 "Recul brume (cumul)": "Haze back-off (stacking)",
 "Recul givre (cumul)": "Frost back-off (stacking)",
 "Recul givre si neige": "Frost back-off with snow",
 "Relief": "Relief",
 "Relief (doublure argentée)": "Relief (silver lining)",
 "Relief cratères": "Crater relief",
 "Rouge": "Red",
 "Réfraction": "Refraction",
 "S'améliore demain": "Improving tomorrow",
 "SAM": "SAT",
 "Saturation": "Saturation",
 "Saturation (gain)": "Saturation (gain)",
 "Scanlines + temp glitchée": "Scanlines + glitched temp",
 "Se dégrade demain": "Worsening tomorrow",
 "Seuil disque lunaire éclairé": "Lit moon disc threshold",
 "Seuil givre (°C)": "Frost threshold (°C)",
 "Sinuosité (mixmap)": "Sinuosity (mixmap)",
 "Soleil (lever/coucher)": "Sun (sunrise/sunset)",
 "Source": "Source",
 "Spéculaire": "Specular",
 "Stable demain": "Stable tomorrow",
 "Stat : Humidité": "Stat: Humidity",
 "Stat : Pression": "Stat: Pressure",
 "Stat : Vent": "Stat: Wind",
 "Taille": "Size",
 "Taille (px)": "Size (px)",
 "Taille des gouttes": "Drop size",
 "Taille du vélo (x diamètre)": "Bike size (x diameter)",
 "Taille tuilage": "Tile size",
 "Teinte": "Hue",
 "Teinte cyan": "Cyan tint",
 "Toujours actif (démo)": "Always active (demo)",
 "Toujours visible (démo)": "Always visible (demo)",
 "Trait (mixmap)": "Stroke (mixmap)",
 "Transverses (cumuls d'effets)": "Cross-effects (stacking)",
 "Très venteux": "Very windy",
 "Type de prévision": "Forecast type",
 "Typo Orbitron": "Orbitron font",
 "Typo Orbitron (Google Fonts)": "Orbitron font (Google Fonts)",
 "VEN": "FRI",
 "Vent": "Wind",
 "Vent & brouillard": "Wind & fog",
 "Vent (rafales)": "Wind (gusts)",
 "Vent toujours visible (démo)": "Wind always visible (demo)",
 "Vent violent": "Strong wind",
 "Vent — déformation": "Wind — distortion",
 "Vent — teinte": "Wind — hue",
 "Vent — tourbillon": "Wind — swirl",
 "Vent — turbulence": "Wind — turbulence",
 "Venteux": "Windy",
 "Vert": "Green",
 "Vigilance": "Alert",
 "Vigilance (Météo-France)": "Alert (Météo-France)",
 "Vitesse défilement": "Scroll speed",
 "ex: Maison": "e.g. Home",
 "finesse/barbes/trait/grain/sinu : cache la mixmap (pas envoyés au shader), changer invalide le cache.": "finesse/barbs/stroke/grain/sinu: mixmap cache (not sent to the shader), changing them invalidates the cache.",
 "sky_* : opacite/couverture/saturation/brume/profondeur = GAINS (1.00 = neutre), pas des absolus.": "sky_* : opacity/coverage/saturation/haze/depth = GAINS (1.00 = neutral), not absolute values.",
 "sun.sun (défaut)": "sun.sun (default)",
 "Échelle des nuages": "Cloud scale",
 "Éclat": "Brightness",
 "Épaisseur": "Thickness",
 "Épaisseur (sigma)": "Thickness (sigma)",
 "Étendue (x rayon)": "Extent (x radius)"
};
const _t = (fr) => {
  if (_lang === 'fr' || fr == null || fr === '') return fr;
  const k = String(fr).replace(/\s+/g, ' ').trim();
  return _EN[k] ?? fr;
};
const _setLang = (h) => {
  const l = /^fr/i.test(String(h?.locale?.language || h?.language || '')) ? 'fr' : 'en';
  if (l === _lang) return false;
  _lang = l; return true;
};

class WeatherNeonCardWebgl extends HTMLElement {
  // px : marge entre le bas des effets 2D et le trait des previsions.
  // A ZERO. La pluie de fond s'arretait DEJA pile sur le
  // trait (dernier pixel de trait a 112 pour un divider a 118) ; un A/B a 0 / 5 / 20 px
  // sur la meme frame ne montre AUCUNE difference visible -- la vitre du shader couvre
  // toute la card et noie la frontiere. Le curseur reste ici, il ne sert juste a rien.
  static FX_GAP = 0;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });  // CSS encapsulé → ne touche JAMAIS le thème
    this._built = false;
  }

  setConfig(config) {
    if (!config.entity) throw new Error('weather-neon-card : "entity" est requis (weather.*)');
    this._config = buildConfig(config);
    this._forecast = null;
    this._fcUnsub();
    this._lastHtml = null;
    this._renderSnap = null;
    // iPad/mobile : classe low-power → coupe scanline/glitch + fige les SVG animés.
    // Posé ici, PAS au constructor (NotSupportedError).
    if (WNC_IS_LOW_POWER) this.classList.add('low-power');
    // typo Orbitron optionnelle : la @font-face doit vivre dans le DOCUMENT (une
    // @font-face dans un shadow DOM n'est pas fiable) → lien Google Fonts injecté 1x.
    this.classList.toggle('wnc-orbitron', !!this._config.orbitron);
    if (this._config.orbitron && !document.getElementById('wnc-orbitron-font')) {
      const l = document.createElement('link');
      l.id = 'wnc-orbitron-font'; l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Orbitron:wght@700;900&display=swap';
      document.head.appendChild(l);
    }
  }

  set hass(hass) {
    this._hass = hass;
    _setLang(hass); if (this._lg !== _lang) { this._lg = _lang; this._renderSnap = null; }
    this._fetchForecast();
    this._render();
    // ré-arme la vie de GLITCH si le timer est tombé (retour sur la vue : le DOM
    // persiste → _lastHtml inchangé → _startGlitchLife ne serait jamais rappelé)
    if (this._built && this._config.glitch && !this._glitchTimer) this._startGlitchLife();
    if (this._built && this._config.show_clock && !this._clockTimer) this._clockStart();
  }

  // Prévisions via l'abonnement WS weather/subscribe_forecast (comme la card météo native) :
  // ouvert aux comptes non-admin (execute_script exige admin) et poussé par HA à chaque mise à jour.
  _fetchForecast() {
    if (!this._hass || !this._config?.entity) return;
    // entité absente (saisie en cours dans l'éditeur) ou type non supporté (twice_daily sur
    // Météo-France/met.no) → HA rejette l'abonnement et le logue en ERROR : on ne l'émet pas
    const st = this._hass.states[this._config.entity];
    const bit = { daily: 1, hourly: 2, twice_daily: 4 }[this._config.forecast_type];
    // au démarrage de HA (ou au rechargement de l'intégration) l'entité est « unavailable » :
    // on lâche l'abonnement, il sera rouvert sur la nouvelle instance de l'entité
    if (!st || st.state === 'unavailable' || !bit || !((st.attributes?.supported_features || 0) & bit)) {
      this._fcUnsub();
      if (st?.attributes?.forecast) { this._forecast = st.attributes.forecast; this._render(); }
      return;
    }
    if (!this.isConnected) return;
    const key = this._config.entity + '|' + this._config.forecast_type;
    if (this._fcKey === key) return;                       // déjà abonné (ou en cours)
    if (this._fcFailKey === key && Date.now() - this._fcFailTs < 60 * 1000) return;
    this._fcUnsub();
    this._fcKey = key;
    const sub = this._hass.connection.subscribeMessage((ev) => {
      if (this._fcSub !== sub || !ev?.forecast) return;
      this._forecast = ev.forecast;
      this._fcTs = (this._fcTs || 0) + 1;                  // entre dans le dirty-check de _render
      this._render();
    }, { type: 'weather/subscribe_forecast', forecast_type: this._config.forecast_type, entity_id: this._config.entity });
    this._fcSub = sub;
    sub.catch(() => {
      if (this._fcSub !== sub) return;
      this._fcSub = null; this._fcKey = null;
      this._fcFailKey = key; this._fcFailTs = Date.now();  // nouvel essai dans 1 min, pas à chaque set hass
      // certaines intégrations exposent encore forecast en attribut → fallback
      const at = this._hass?.states[this._config.entity]?.attributes?.forecast;
      if (at) { this._forecast = at; this._render(); }
    });
  }

  _fcUnsub() {
    const sub = this._fcSub;
    this._fcSub = null; this._fcKey = null;
    if (sub) sub.then((unsub) => unsub()).catch(() => {});
  }

  // HORLOGE : le texte est mis a jour hors _render (dont le dirty-check ignore l'heure) ;
  // un setTimeout cale sur la prochaine minute (ou seconde), pas un setInterval a 1 Hz.
  _clockFmt() {
    const h = this._hass, c = this._config, now = new Date();
    const lang = h?.locale?.language || h?.language || 'fr';
    const pref = h?.locale?.time_format;
    const hour12 = c.clock_format === '12h' ? true : c.clock_format === '24h' ? false
      : pref === '12' ? true : pref === '24' ? false : undefined;
    const tzo = h?.config?.time_zone ? { timeZone: h.config.time_zone } : {};
    const mk = (o) => { try { return new Intl.DateTimeFormat(lang, { ...o, ...tzo }).format(now); }
                        catch (e) { return new Intl.DateTimeFormat(lang, o).format(now); } };
    const t = mk({ hour: '2-digit', minute: '2-digit', ...(c.clock_seconds ? { second: '2-digit' } : {}), hour12 });
    const d = c.clock_date ? mk({ weekday: 'short', day: 'numeric', month: 'short' }) : '';
    return { t, d };
  }
  _clockTick() {
    const root = this.shadowRoot, t = root?.querySelector('.wck-t');
    if (!t) return;
    const { t: tt, d } = this._clockFmt();
    if (t.textContent !== tt) t.textContent = tt;
    const de = root.querySelector('.wck-d');
    if (de && de.textContent !== d) de.textContent = d;
  }
  _clockStart() {
    clearTimeout(this._clockTimer); this._clockTimer = null;
    if (!this._config?.show_clock) return;
    this._clockTick();
    const step = this._config.clock_seconds ? 1000 : 60000;
    const wait = step - (Date.now() % step) + 20;
    this._clockTimer = setTimeout(() => { this._clockTimer = null; this._clockStart(); }, wait);
  }

  // Construit le squelette UNE fois (style + ha-card) dans le shadowRoot.
  // CSS encapsulé → @keyframes et classes ne fuient PAS vers le thème.
  _build() {
    this.shadowRoot.innerHTML = `
      <style>${WeatherNeonCardWebgl.styles}</style>
      <div class="wscale"><ha-card>
        <svg class="wheat-defs" width="0" height="0" aria-hidden="true">
          <defs>
            <filter id="wheat-haze" x="-20%" y="-20%" width="140%" height="140%">
              <feTurbulence type="fractalNoise" baseFrequency="0.018 0.04"
                numOctaves="2" seed="7" stitchTiles="stitch" result="wheat-noise"/>
              <feDisplacementMap in="SourceGraphic" in2="wheat-noise"
                scale="6" xChannelSelector="R" yChannelSelector="G"/>
            </filter>
          </defs>
        </svg>
        <div class="wsky"></div>
        <canvas class="wskygl"></canvas>
        <canvas class="waurgl"></canvas>
        <canvas class="wfxmain"></canvas>
        <canvas class="wfxgl"></canvas>
        <canvas class="wfrost-canvas"></canvas>
        <div class="wflash"></div>
        <div class="wfxlayer"></div>
        <canvas class="wmoongl"></canvas>
        <svg class="wet" viewBox="0 0 100 60" aria-hidden="true" fill="#000" stroke="#000"><g class="wetcape"><path d="M45 12.5 C36 10.5 24 11.5 11 19.5 C15 20.5 17 22 15 25.5 C23 22.5 30 25.5 36 29.5 L44 22 Z"/></g><g fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="22" cy="47" r="10.3" stroke-width="2.4"/><circle cx="70" cy="47" r="10.3" stroke-width="2.4"/><path stroke-width="1.9" d="M22 47 L40 47 L35 31 Z M40 47 L62 30 M35.5 32.5 L62 30.5 M62 30 L70 47 M62 30 L60.5 22 M57 21.5 L64.5 20.5"/><path stroke-width="1.6" d="M40 47 L42.5 51.5 M22 47 L22 47.1 M70 47 L70 47.1"/><path stroke-width="2.8" d="M47 17 L59.5 21.5"/><path stroke-width="3.1" d="M37 29.5 L47.5 35.5 L42.8 51"/></g><path d="M34 31 C35 24 40 17 45.5 12.5 L50.5 15.5 C47.5 21 44.5 26 42.5 31.5 Z"/><circle cx="49" cy="8.6" r="4.6"/><rect x="58" y="17.5" width="14.5" height="9" rx="1.2"/><path d="M59.4 18.5 C58.8 10.5 61 3.2 65.8 2.2 C70.6 3.2 73 10.5 72.4 18.5 Z"/></svg>
        <svg class="wnoel" aria-hidden="true" fill="#000" stroke="#000"></svg>
        <canvas class="wfeu" aria-hidden="true"></canvas>
        <div class="wbeam"></div>
        ${this._config.neon_fx ? '<div class="wscan"></div>' : ''}
        <div class="winner"></div>
      </ha-card></div>`;
    this._elCard = this.shadowRoot.querySelector('ha-card');
    this._elSky = this.shadowRoot.querySelector('.wsky');
    this._elSkyGl = this.shadowRoot.querySelector('.wskygl');
    this._elAurGl = this.shadowRoot.querySelector('.waurgl');
    // PAS d'init ici : l'aurore ne s'allume que sur verdict (cf _aurEnsure). 29 nuits
    // sur 30 elle n'a rien a peindre. (Depuis la v3.2.0 elle ne coute plus de contexte :
    // toutes les couches partagent WNC_GL -- le plafond est de 8 sous Android, pas 16.)
    if (this._config.sky) this._skyInit();
    this._elFx = this.shadowRoot.querySelector('.wfxlayer');
    this._elMoonGl = this.shadowRoot.querySelector('.wmoongl');
    this._elEt = this.shadowRoot.querySelector('.wet');
    this._elNoel = this.shadowRoot.querySelector('.wnoel');
    this._elFeu = this.shadowRoot.querySelector('.wfeu');
    // PAS de _moonInit() ici : en plein jour ce contexte restait ouvert
    // a ne rien peindre (_moonDraw sort sur !_moonOn). _moonEnsure() l'ouvre quand la
    // nuit tombe -- il savait deja CREER a la demande, pas RELACHER.
    // Le jour, _moonStop() retire [moongl] : le sprite SVG reprend la main, le repli
    // deja utilise a la perte de contexte. La nuit on garde la vraie lune texturee
    // (le shader echantillonne une photo : le SVG ne la remplace pas).
    this._elFxCv = this.shadowRoot.querySelector('.wfxmain');
    this._elFxGl = this.shadowRoot.querySelector('.wfxgl');
    // PAS d'init ici. Le contexte FX ne sert QUE si un effet est actif
    // (cf _fxActive : pluie/brouillard/vent/givre/canicule) -- l'ouvrir au montage
    // brulait un contexte sur ~16 par beau temps, pour un shader qui sortait aussitot
    // par sa garde ligne 1 de _fxGlDraw. _fxGlEnsure() l'ouvre a la demande.
    // `_fxCapable` REMPLACE `this._fxGl` la ou le code testait la VARIANTE (suis-je
    // la card -webgl ?) et non le contexte vivant : ce test devenait faux en lazy,
    // ce qui aurait desarme _rainGlassOnly (les gouttes) et la neige GL.
    this._fxCapable = !!this._config.fx_gl;
    this._fxGlEnsure();
    this._elFrost = this.shadowRoot.querySelector('.wfrost-canvas');
    this._elFlash = this.shadowRoot.querySelector('.wflash');
    this._elInner = this.shadowRoot.querySelector('.winner');
    this._heatTurb = this.shadowRoot.querySelector('#wheat-haze feTurbulence');
    this._heatDisp = this.shadowRoot.querySelector('#wheat-haze feDisplacementMap');
    // scale réduit sur low-power (Companion/iPad) : ondulation plus discrète + moins de GPU.
    if (this._heatDisp) this._heatDisp.setAttribute('scale', WNC_IS_LOW_POWER ? 4 : 6);
    this._built = true;

    // E.T. : un tap sur la lune relance le passage. Hit-test sur le disque, pas de
    // calque cliquable : .winner (z-index 2) couvre la card et doit garder ses clics.
    this._elCard.addEventListener('click', e => {
      if (!(this._etOn || this._noelOn || this._feuOn) || e.target.closest('[data-atmo],[data-t]')) return;
      const r = this._elCard.getBoundingClientRect();
      const R = this._config.fx_lune_taille / 2;
      const dx = e.clientX - (r.right - 16 - R), dy = e.clientY - (r.top + 8 + R);
      if (dx * dx + dy * dy <= R * R * 1.3) {
        if (this._feuOn) this._feuSalve(0, this._feuOn);
        else if (this._noelOn) this._noelPass(0); else this._etPass(0);
      }
    });

    // Délégation de clic → more-info HA (pastilles Atmo + température). Posé 1x.
    this._elInner.addEventListener('click', e => {
      const el = e.target.closest('[data-atmo],[data-t]');
      if (!el) return;
      const entityId = el.getAttribute('data-atmo') || this._config.entity;
      if (!entityId) return;
      this.dispatchEvent(new CustomEvent('hass-more-info', {
        detail: { entityId }, bubbles: true, composed: true,
      }));
    });

    this._observeSize();
  }

  // ResizeObserver : masque GLITCH quand la carte est trop étroite (portrait serré),
  // pour qu'il ne chevauche JAMAIS le texte. Seuil 300px. On lit offsetWidth (fiable)
  // et on ignore les mesures à 0 (premier fire avant layout).
  _observeSize() {
    if (this._ro) this._ro.disconnect();
    const card = this._elCard;
    this._ro = new ResizeObserver(() => {
      // l'echelle EN PREMIER : elle fixe la largeur de mise en page de ha-card,
      // dont dependent et la mesure de la zone hero et le refit des canvas.
      this._applyScale();
      // w = largeur REELLE (l'hote), pas celle de ha-card : sous 1x cette derniere
      // est figee a la largeur de reference et ne dit plus rien de la place dispo.
      const w = this.offsetWidth;
      if (w > 0) this._elInner.classList.toggle('w-narrow', w < 300);
      this._measureFxH();   // la zone hero doit suivre la largeur, pas que l'etat meteo
      // Le givre est FIGE (one-shot : plus de RAF une fois pousse) -- personne ne le
      // redessinerait a la nouvelle taille. Les effets animes, eux, se refittent seuls
      // au prochain _fxTick. Debounce 180 ms : sans lui, un drag de fenetre rejouerait
      // l'animation de croissance a chaque pixel.
      clearTimeout(this._frostReflow);
      this._frostReflow = setTimeout(() => {
        if (this._frostOn) this._startFrost();
        // Les canvas ne sont redimensionnes que DANS _fxTick (via _fitCanvas), et cette
        // boucle dort des qu'aucun effet n'est actif : une card redimensionnee au repos
        // gardait donc un backing store a l'ancienne taille, etire par le CSS -- flou,
        // ou pire, deux frames a l'ancienne echelle au reveil. On refitte tout de suite.
        if (this._elFxCv) this._fitCanvas(this._elFxCv);
        // surtout PAS _fxGlDraw() directement : _fitCanvas vient de vider le canvas
        // source (changer cv.width efface le contenu), le GL n'aurait rien a lire.
        // On reveille la boucle 2D, qui repeint puis appelle le GL en fin de frame.
        this._fxMixUp = null;
        this._ensureFxLoop();
        // la lune n'a pas de boucle : personne ne la redessinerait a la nouvelle
        // taille. _moonDraw refitte son canvas et le snapshot detecte le changement.
        this._moonEnsure();
        // Le CIEL se refitte dans _skyLoop... mais seulement s'il TOURNE. Hors ecran
        // (_fxOff) ou boucle arretee, son backing store restait a l'ancienne largeur :
        // 748 px etires dans 260 px de CSS = ciel ecrase 2,9x, alors que le canvas
        // d'effets, lui, suivait. C'est le "la partie superieure a du mal a se
        // redimensionner" -- visible seulement en RETRECISSANT, et pas sur les pills
        // qui sont du DOM sans backing store.
        if (this._gl && this._elSkyGl && this._fitCanvas(this._elSkyGl)) {
          this._skyLast = 0;              // laisse la prochaine frame repeindre tout de suite
        }
      }, 180);
    });
    this._ro.observe(this);
  }

  disconnectedCallback() {
    this._skyStop();
    this._fcUnsub();
    this._fxGlStop();
    this._moonStop();
    this._aurStop();
    WNC_GL.release(this);   // le contexte partage survit 30 s : un rattachement le retrouve
    this._etStop(); this._etOn = false;
    this._noelStop(); this._noelOn = false;
    this._feuStop(); this._feuOn = 0;
    this._avrilStop(); this._avrilOn = false;
    clearTimeout(this._frostReflow); this._frostReflow = null;
    this._fxFlakes = null; this._fxFlakeKey = null; this._fxSnowLast = 0;
    for (const k of ['_fxRAF', '_frostRAF', '_heatRAF']) if (this[k]) { cancelAnimationFrame(this[k]); this[k] = null; }
    for (const k of ['_glitchTimer', '_stormTimer', '_nightTimer', '_clockTimer']) if (this[k]) { clearTimeout(this[k]); this[k] = null; }
    for (const k of ['_ro', '_fxIO']) if (this[k]) { this[k].disconnect(); this[k] = null; }
    this._bolt = null;
    this._frostOn = false; this._frostSegs = null;  // forcera la re-croissance à la reconnexion
    this._renderSnap = null;  // force un render complet à la reconnexion → relance les moteurs
    // /!\ REARMER la visibilite. `_fxIO` vient d'etre detruit juste au-dessus ; s'il
    // avait leve `_fxOff` (card detachee alors qu'elle etait hors ecran), plus personne
    // ne le rabaisserait avant le PREMIER callback du nouvel observateur, qui est
    // asynchrone. Entre les deux, _skyLoop et _fxTick sortent immediatement : ciel noir
    // au retour. On repart donc de 'visible', l'observateur corrigera si c'est faux.
    this._fxOff = false;
  }

  // ── Dimensionne un canvas overlay (fallback ha-card si le layout n'est pas prêt).
  //    Partagé par le moteur FX et le givre (avant : 4 copies quasi identiques).
  _fitCanvas(cv) {
    // offset* et PAS getBoundingClientRect() : le wrapper .wscale porte un
    // transform:scale(), et le rect le refleterait -> canvas refitte a la
    // taille visuelle alors qu'il est dessine en coordonnees de reference.
    let w = cv.offsetWidth, h = cv.offsetHeight;
    if (!w || !h) {
      const card = this._elCard;
      if (card) { w = w || card.offsetWidth; h = h || card.offsetHeight; }
    }
    if (!w || !h) return false;
    const dpr = WNC_IS_LOW_POWER ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    if (cv._w !== w || cv._h !== h || cv._dpr !== dpr) {
      cv.width = w * dpr; cv.height = h * dpr;
      cv._w = w; cv._h = h; cv._dpr = dpr;
    }
    return true;
  }

  // ═══ MOTEUR FX UNIQUE ═══════════════════════════════════
  // Vent + pluie + brouillard + éclairs partagent UN canvas et UNE boucle RAF
  // (avant : 3 canvas + 3 boucles concurrentes). La boucle S'ARRÊTE toute seule
  // quand plus rien n'est actif (avant : elle tournait à vide par temps calme).
  // Cap 30 fps desktop / 15 fps low-power, pause hors écran (IntersectionObserver).
  // Observateur de VISIBILITE, partage par le moteur FX et par le ciel.
  // Il etait cree DANS _ensureFxLoop et observait `_elFxCv` -- deux defauts :
  //  1. par temps calme le canvas d'effets est vide (hauteur possiblement nulle) :
  //     un IntersectionObserver sur un element de taille zero ne renseigne pas
  //     fiablement, et surtout il ne dit rien de la visibilite du CIEL, qui est un
  //     autre canvas et qui, lui, a une boucle RAF PERMANENTE (_skyLoop se
  //     re-arme toujours, contrairement a _fxTick qui s'arrete au repos).
  //  2. resultat : par beau temps, card hors ecran, le ciel continuait de dessiner
  //     a 30 fps pour personne -- `_fxOff` restait faux, personne ne le levait.
  // On observe donc l'HOTE (`this`), seule grandeur qui suit toujours la geometrie
  // reelle de la card (meme raison que le ResizeObserver, cf section 7quater).
  _ensureVisIO() {
    if (!window.IntersectionObserver || this._fxIO) return;
    this._fxIO = new IntersectionObserver(es => {
      const off = !es[0].isIntersecting;
      const back = this._fxOff && !off;
      this._fxOff = off;
      // Les boucles ne se contentent plus de sortir a vide hors ecran : elles se
      // DESARMENT (_skyRAF/_fxRAF a null). Personne ne les rappellerait donc au
      // retour -- c'est ici, et seulement ici, qu'on les relance.
      if (back) this._loopsResume();
    });
    this._fxIO.observe(this);
  }

  // Relance les boucles desarmees par la sortie d'ecran. La variante WebGL
  // surcharge ce point d'entree pour y rajouter le ciel.
  _loopsResume() {
    if (this._elFxCv) this._ensureFxLoop();
  }

  _ensureFxLoop() {
    const cv = this._elFxCv;
    if (!cv) return;
    this._ensureVisIO();
    // pools créés une fois
    if (!this._windSheets) {
      this._windSheets = [...Array(4)].map((_, i) => ({
        t: Math.random() * 1000, y: 0.18 + i * 0.21, speed: 0.5 + Math.random() * 0.5,
        amp: 6 + Math.random() * 10, len: 0.5 + Math.random() * 0.4, thick: 16 + Math.random() * 22,
      }));
      this._windParts = [...Array(40)].map(() => ({ reset: true }));
      this._rainDrops = []; this._rainSplash = [];
    }
    if (this._fxRAF) return;
    this._fxTickB = this._fxTickB || ((now) => this._fxTick(now));
    this._fxRAF = requestAnimationFrame(this._fxTickB);
  }

  _fxTick(now) {
    const cv = this._elFxCv;
    const active = this._fogLevel > 0 || this._rainLevel > 0 || this._windOn || this._bolt
                || this._fxSnowLvl > 0
                || (this._fxGl && (this._frostOn || this._fxHeatOn));
    if (!active) {
      // plus rien à animer → on nettoie et on ARRÊTE la boucle (0 CPU au repos)
      if (cv._w) {
        const ctx = cv.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      }
      if (this._elFlash) this._elFlash.style.opacity = 0;
      this._rainDrops.length = 0; this._rainSplash.length = 0;
      if (this._fxGl) {
        this._glWipe(this._elFxGl);   // v3.2.0 : la cible GL est un canvas 2D
        this._fxHadDraw = false;
        this.removeAttribute('fxgl');
      }
      this._fxRAF = null;
      return;
    }
    // hors ecran / onglet cache : on DESARME au lieu de re-armer pour sortir aussitot.
    // 60 reveils par seconde pour ne rien peindre, c'est le cout qu'on supprime.
    // `_loopsResume` (via l'IntersectionObserver) rallume au retour ; pour l'onglet
    // cache, le navigateur suspend deja rAF, et la premiere frame au reveil rearme.
    if (this._fxOff) { this._fxRAF = null; return; }
    this._fxRAF = requestAnimationFrame(this._fxTickB);
    if (document.hidden) return;
    if (now - (this._fxLast || 0) < (WNC_IS_LOW_POWER ? 66 : 33)) return;  // 15/30 fps
    this._fxLast = now;
    if (!this._fitCanvas(cv)) return;
    const ctx = cv.getContext('2d'), dpr = cv._dpr, W = cv._w, H = cv._h;
    const fxH = Math.min(this._fxH || H, H);   // zone hero (au-dessus du divider forecast)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // le voile 2D reste le fallback si WebGL est indisponible ; des que le contexte
    // FX existe, les nappes billboards (_fogFboDraw) + le voile GLSL FX_FOG suffisent,
    // le peindre ici aussi le dessinerait deux fois.
    if (this._fogLevel > 0 && !this._fxGl) this._drawFog(ctx, W, H, now);
    if (this._windOn || this._rainLevel > 0 || this._rainSplash.length || this._bolt) {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, W, fxH); ctx.clip();   // vent/pluie/éclair : zone hero
      if (this._windOn) this._drawWind(ctx, W, fxH);
      this._drawRain(ctx, W, fxH);
      if (this._bolt) this._drawBolt(ctx, W, fxH, now);
      ctx.restore();
    }
    // Neige 2D = REPLI : seulement si la neige GL_POINTS n'est pas dessinee cette
    // frame (meme predicat _snowGlOn que _fxGlDraw, sinon double neige ou aucune).
    // Peinte APRES les autres effets 2D mais AVANT la passe GL : elle fait partie de
    // la scene qu'on regarde a travers la vitre. TOUTE la card, previsions comprises :
    // pas de coupure nette au divider comme la pluie.
    if (this._fxSnowLvl > 0 && !this._snowGlOn()) {
      this._drawSnow(ctx, W, H, now);
    }
    if (this._fxGl) this._fxGlDraw(now);
  }

  // ── VENT : nappes de brume soufflée + particules portées. Densité/vitesse ∝
  //    this._windForce (km/h). Rien sous ~12 km/h (garanti par _windOn).
  _drawWind(ctx, W, H) {
    const force = this._windForce || 0;
    const intensity = Math.min((force - 12) / 38, 1);  // 0→1
    const speed = 0.4 + intensity * 1.4;               // vitesse globale du flux

    // 1) NAPPES de brume : bandes horizontales ondulées, gradient doux, dérivent.
    // DESACTIVEES (bande grise / bord dur) — code garde intact,
    // boucle simplement sautee via nSheets=0. Particules (partie 2 ci-dessous) toujours actives.
    const nSheets = false ? (WNC_IS_LOW_POWER ? 1 : 2 + Math.round(intensity * 2)) : 0;  // 1 (tablette) / 2-4
    for (let s = 0; s < nSheets; s++) {
      const sh = this._windSheets[s];
      sh.t += speed * sh.speed;
      const cy = sh.y * H;
      // Le degrade doit couvrir l'extent REEL rempli (cy -> cy+thick), pas cy-thick -> cy+thick :
      // sinon la moitie fade-in (cy-thick -> cy) n'est jamais dessinee et la nappe demarre
      // a alpha MAX des sa premiere ligne -- bord dur en haut.
      const grad = ctx.createLinearGradient(0, cy, 0, cy + sh.thick);
      grad.addColorStop(0, 'rgba(150,210,255,0)');
      grad.addColorStop(0.5, `rgba(170,225,255,${(0.05 + intensity * 0.07).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(150,210,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-20, cy);
      const seg = 40; // etait 10 : facettes visibles sur le contour sinusoidal a cette echelle
      const step = sh.len * 10 / seg; // garde la meme frequence de vague qu'avant le bump de seg
      for (let i = 0; i <= seg; i++) {
        const x = -20 + (W + 40) * (i / seg);
        const y = cy + Math.sin(sh.t * 0.04 + i * step) * sh.amp;
        ctx.lineTo(x, y);
      }
      for (let i = seg; i >= 0; i--) {
        const x = -20 + (W + 40) * (i / seg);
        const y = cy + Math.sin(sh.t * 0.04 + i * step) * sh.amp + sh.thick;
        ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.fill();
    }

    // 2) PARTICULES portées par le flux (poussières/feuilles) — petites traînées.
    const resetPart = (p) => {
      p.x = -8 - Math.random() * 40;
      p.y = Math.random() * H;
      p.r = 0.7 + Math.random() * 1.8;
      p.sp = 0.5 + Math.random() * 0.9;
      p.amp = 4 + Math.random() * 12;
      p.freq = 0.5 + Math.random() * 1.3;
      p.ph = Math.random() * Math.PI * 2;
      p.a = 0.25 + Math.random() * 0.4;
      p.reset = false;
    };
    const nParts = WNC_IS_LOW_POWER ? 4 + Math.round(intensity * 6)    // 4-10 tablette
                                    : 12 + Math.round(intensity * 26); // 12-38 desktop
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(190,230,255,1)';
    for (let i = 0; i < nParts; i++) {
      const p = this._windParts[i];
      if (p.reset || p.x === undefined) resetPart(p);
      const vx = speed * 2.4 * p.sp;
      p.x += vx;
      p.ph += 0.04 * p.freq * (0.5 + intensity * 1.5);
      const yy = p.y + Math.sin(p.ph) * p.amp;
      ctx.globalAlpha = p.a * (0.5 + intensity * 0.5);
      ctx.lineWidth = p.r;
      ctx.beginPath();
      ctx.moveTo(p.x, yy);
      ctx.lineTo(p.x - vx * 2.2, yy + Math.sin(p.ph - 0.3) * 1.5);
      ctx.stroke();
      if (p.x > W + 12) resetPart(p);
    }
    ctx.globalAlpha = 1;
  }

  // ── PLUIE : gouttes en biais + cercles d'impact (rebonds au sol).
  //    this._rainLevel = 0 (sec) à 1 (pouring).
  _drawRain(ctx, W, H) {
    // `_rainGlassOnly` (annonce < 50 %) : la vitre garde ses gouttes, l'averse s'arrête.
    // On passe par un niveau à 0 plutôt que par un `return` sec, pour que les
    // éclaboussures déjà en vol finissent leur course au lieu de disparaître d'un coup.
    const level = this._rainGlassOnly ? 0 : (this._rainLevel || 0);
    const drops = this._rainDrops, splash = this._rainSplash;
    if (level <= 0 && !splash.length) { drops.length = 0; return; }

    const newDrop = (init) => {
      const sc = 0.3 + Math.random() * 0.7;                 // échelle (profondeur)
      return { x: Math.random() * (W + 80) - 40, y: init ? Math.random() * H : -20,
        len: 8 + sc * 14, vx: 1.2 + sc * 1.5, vy: 7 + sc * 9, sc, a: 0.25 + sc * 0.45 };
    };
    const target = Math.round(level * (WNC_IS_LOW_POWER ? 35 : 120));  // densité ∝ niveau
    while (drops.length < target) drops.push(newDrop(drops.length < target / 2));
    if (drops.length > target) drops.length = target;

    ctx.lineCap = 'round';
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]; d.x += d.vx; d.y += d.vy;
      ctx.globalAlpha = d.a; ctx.strokeStyle = 'rgba(170,230,255,.9)'; ctx.lineWidth = 0.6 + d.sc * 1.2;
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.vx * 1.6, d.y - d.len); ctx.stroke();
      if (d.y > H) {                                       // impact → cercle d'éclaboussure
        splash.push({ x: d.x, y: H - 1, r: 1, max: 4 + d.sc * 7, a: 0.5 * d.sc + 0.2 });
        Object.assign(d, newDrop(false));
      }
    }
    for (let i = splash.length - 1; i >= 0; i--) {
      const s = splash[i]; s.r += 0.7; s.a *= 0.9;
      ctx.globalAlpha = s.a; ctx.strokeStyle = 'rgba(190,235,255,.8)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, Math.PI, Math.PI * 2); ctx.stroke();
      if (s.r > s.max || s.a < 0.03) splash.splice(i, 1);
    }
    ctx.globalAlpha = 1;
  }

  // ── BROUILLARD v2 : nappes elliptiques sur 3 profondeurs (fond = gros/lent/pâle,
  //    devant = petit/rapide), bob vertical doux, le tout "respire" (sinus lent) +
  //    voile bas qui traîne au sol. this._fogLevel = 0 → 1.
  _drawFog(ctx, W, H, now) {
    const level = this._fogLevel;
    const n = WNC_IS_LOW_POWER ? 6 : 12;
    if (!this._fogBlobs || this._fogBlobs.length !== n) {
      this._fogBlobs = [...Array(n)].map((_, i) => {
        const depth = i / n;                        // 0 = arrière-plan, 1 = premier plan
        return {
          x: Math.random() * W, y: H * (0.22 + Math.random() * 0.7),
          rx: (0.30 - depth * 0.12) * W + 40,       // ellipses larges (wisps)
          ry: (0.16 - depth * 0.05) * H + 14,
          v: 0.10 + depth * 0.5 + Math.random() * 0.15,
          ph: Math.random() * Math.PI * 2,
          a: 0.10 + depth * 0.10,
        };
      });
    }
    const breath = 0.75 + 0.25 * Math.sin(now / 4000);   // le brouillard respire
    for (const b of this._fogBlobs) {
      b.x -= b.v;
      if (b.x + b.rx < 0) { b.x = W + b.rx; b.y = H * (0.22 + Math.random() * 0.7); }
      const yy = b.y + Math.sin(now / 2600 + b.ph) * 6;   // bob vertical doux
      const g = ctx.createRadialGradient(b.x, yy, 0, b.x, yy, b.rx);
      g.addColorStop(0, `rgba(186,196,205,${(b.a * level * breath).toFixed(3)})`);
      g.addColorStop(1, 'rgba(186,196,205,0)');
      ctx.fillStyle = g;
      ctx.save();
      ctx.translate(b.x, yy); ctx.scale(1, b.ry / b.rx); ctx.translate(-b.x, -yy);
      ctx.beginPath(); ctx.arc(b.x, yy, b.rx, 0, 2 * Math.PI); ctx.fill();
      ctx.restore();
    }
    // voile bas : le brouillard s'accumule au sol (bas de card)
    const gl = ctx.createLinearGradient(0, H * 0.55, 0, H);
    gl.addColorStop(0, 'rgba(186,196,205,0)');
    gl.addColorStop(1, `rgba(186,196,205,${(0.16 * level * breath).toFixed(3)})`);
    ctx.fillStyle = gl;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);
  }

  // ── ÉCLAIR RAMIFIÉ : un arbre de segments (tronc + branches, biais vers le bas)
  //    généré au hasard, révélé en ~130 ms puis fondu — one-shot, le flash overlay
  //    est piloté en même temps. Remplace le flash plein écran CSS.
  _genBolt(W, H) {
    const segs = [];
    const cap = WNC_IS_LOW_POWER ? 120 : 220;
    const stack = [{ x: W * 0.25 + Math.random() * W * 0.5, y: 0,
      a: Math.PI / 2 + (Math.random() - .5) * .3, w: 2.6 }];
    while (stack.length) {
      let { x, y, a, w } = stack.pop();
      while (y < H * 0.8 && w > 0.35 && segs.length < cap) {
        const len = 8 + Math.random() * 14;
        const na = a + (Math.random() - .5) * .75;
        const nx = x + Math.cos(na) * len, ny = y + Math.sin(na) * len;
        segs.push({ x1: x, y1: y, x2: nx, y2: ny, w });
        if (Math.random() < .13) stack.push({ x, y, a: na + (Math.random() < .5 ? -.8 : .8), w: w * .5 });
        x = nx; y = ny; a = na * .94 + (Math.PI / 2) * .06;   // biais vers le bas
      }
    }
    return segs;
  }

  _fireBolt() {
    const cv = this._elFxCv;
    if (!cv || !this._fitCanvas(cv)) return;
    const H = Math.min(this._fxH || cv._h, cv._h);
    this._bolt = { segs: this._genBolt(cv._w, H), t0: performance.now() };
    this._ensureFxLoop();
    this._glitchBlink();
  }

  // GLITCH ferme les yeux à l'éclair ; caché, il sort d'abord (≈0.5 s pour émerger du divider).
  _glitchBlink() {
    const c = this._config;
    const cat = c.glitch && this._elInner && this._elInner.querySelector('.wcat');
    if (!cat || this.classList.contains('w-narrow')) return;
    let wait = c.fx_glitch_clin_delai;
    if (!cat.classList.contains('wcat-pop') && !cat.classList.contains('wcat-out')) {
      if (this._glitchPop) this._glitchPop();
      wait += 520;
    }
    setTimeout(() => {
      cat.classList.add('wcat-blink');
      setTimeout(() => cat.classList.remove('wcat-blink'), c.fx_glitch_clin_duree);
    }, wait);
  }

  _drawBolt(ctx, W, H, now) {
    const b = this._bolt, GROW = 130, HOLD = 90, FADE = 480;
    const t = now - b.t0;
    let alpha = 1, reveal = b.segs.length;
    if (t < GROW) reveal = Math.floor(b.segs.length * t / GROW);
    else if (t > GROW + HOLD) alpha = 1 - (t - GROW - HOLD) / FADE;
    if (alpha <= 0) {
      this._bolt = null;
      if (this._elFlash) this._elFlash.style.opacity = 0;
      return;
    }
    ctx.globalAlpha = alpha; ctx.lineCap = 'round';
    ctx.strokeStyle = '#eaf6ff';
    ctx.shadowColor = '#7df9ff'; ctx.shadowBlur = WNC_IS_LOW_POWER ? 0 : 14;
    for (let i = 0; i < reveal; i++) {
      const s = b.segs[i];
      ctx.lineWidth = s.w;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    if (this._elFlash) this._elFlash.style.opacity = (.5 * alpha).toFixed(2);
  }

  // orage : éclairs par rafales espacées (4,5–11 s), premier coup rapide
  _startStorm() {
    if (this._stormTimer) return;
    const sched = (delay) => {
      this._stormTimer = setTimeout(() => {
        if (!document.hidden) this._fireBolt();
        sched(4500 + Math.random() * 6500);
      }, delay);
    };
    sched(1200 + Math.random() * 1800);
  }
  _stopStorm() {
    if (this._stormTimer) { clearTimeout(this._stormTimer); this._stormTimer = null; }
    this._bolt = null;
    if (this._elFlash) this._elFlash.style.opacity = 0;
  }

  // nuit claire : étoiles filantes one-shot par rafales espacées (6–15 s)
  _startNight() {
    if (this._nightTimer) return;
    const sched = () => {
      this._nightTimer = setTimeout(() => {
        if (!document.hidden && !this._elInner.classList.contains('w-narrow')) this._shootStar();
        sched();
      }, 6000 + Math.random() * 9000);
    };
    sched();
  }
  _stopNight() {
    if (this._nightTimer) { clearTimeout(this._nightTimer); this._nightTimer = null; }
  }
  _shootStar() {
    const fx = this._elFx && this._elFx.querySelector('.wfx');
    if (!fx) return;
    const s = document.createElement('span');
    s.className = 'wshoot';
    s.style.cssText = `left:${(5 + Math.random() * 55).toFixed(0)}%;top:${(6 + Math.random() * 30).toFixed(0)}%;--sa:${(16 + Math.random() * 16).toFixed(0)}deg`;
    fx.appendChild(s);
    setTimeout(() => s.remove(), 1000);
  }

  // ── GIVRE : cristaux fractals (dendrites) qui poussent depuis les 4 coins vers le
  //    centre quand temp ≤ frost_below. Dessin ONE-SHOT animé : la croissance dure ~2,5 s
  //    (facteur grow 0→1) puis on s'ARRÊTE (pas de RAF continu → idéal low-power/Companion).
  //    L'arbre de branches est généré une fois (récursif, seedé) et figé tant que la
  //    condition gel tient ; on ne le régénère qu'au passage sec→gel (cf _frostOn).
  _startFrost() {
    const cv = this._elFrost;
    if (!cv) return;
    if (!this._fitCanvas(cv)) {                 // layout pas prêt → re-tente au prochain frame
      requestAnimationFrame(() => this._startFrost());
      return;
    }
    const W = cv._w, H = cv._h;

    // 1) Génère l'arbre de dendrites une fois (segments {x1,y1,x2,y2,depth,t0,t1}).
    //    t0/t1 = fenêtre temporelle [0..1] de croissance du segment (les enfants
    //    poussent après le parent → effet de ramification progressive).
    if (!this._frostSegs || this._frostSegW !== W || this._frostSegH !== H) {
      const segs = [];
      const grow = (x, y, ang, len, depth, t0, span) => {
        if (depth <= 0 || len < 5) return;
        const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
        const t1 = Math.min(1, t0 + span);
        segs.push({ x1: x, y1: y, x2, y2, depth, t0, t1 });
        // épines latérales courtes le long de la branche (look cristal)
        const spikes = 2 + Math.floor(Math.random() * 2);
        for (let s = 1; s <= spikes; s++) {
          const f = s / (spikes + 1);
          const sx = x + (x2 - x) * f, sy = y + (y2 - y) * f;
          const sa = ang + (s % 2 ? 1 : -1) * (0.7 + Math.random() * 0.5);
          const st0 = t0 + span * f;
          grow(sx, sy, sa, len * 0.45, depth - 1, st0, span * 0.6);
        }
        // continuation de la branche principale (légèrement déviée)
        grow(x2, y2, ang + (Math.random() - 0.5) * 0.5, len * 0.78, depth - 1, t1 - span * 0.2, span * 0.9);
      };
      const reach = Math.min(W, H) * (WNC_IS_LOW_POWER ? 0.34 : 0.42);  // un peu moins ample sur mobile
      const depth = WNC_IS_LOW_POWER ? 4 : 5;
      // 4 coins, chacun pousse vers le centre (diagonale) avec un petit éventail
      [[0, 0, 0.25 * Math.PI], [W, 0, 0.75 * Math.PI], [0, H, -0.25 * Math.PI], [W, H, -0.75 * Math.PI]]
        .forEach(([cx, cy, base]) => {
          for (let b = -1; b <= 1; b++) grow(cx, cy, base + b * 0.42, reach, depth, 0, 0.5);
        });
      this._frostSegs = segs; this._frostSegW = W; this._frostSegH = H;
    }

    // 2) Anime la croissance (grow 0→1 sur ~2,5 s) puis fige.
    if (this._frostRAF) cancelAnimationFrame(this._frostRAF);
    const dpr = cv._dpr, segs = this._frostSegs;
    const DUR = 2500, start = performance.now();
    const render = (now) => {
      const k = Math.min(1, (now - start) / DUR);
      const e = 1 - Math.pow(1 - k, 3);                 // ease-out cubic
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cv._w, cv._h);
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(180,230,255,.9)'; ctx.shadowBlur = WNC_IS_LOW_POWER ? 0 : 4;
      for (const s of segs) {
        if (e <= s.t0) continue;
        const f = Math.min(1, (e - s.t0) / Math.max(0.001, s.t1 - s.t0));  // avancée du segment
        const x2 = s.x1 + (s.x2 - s.x1) * f, y2 = s.y1 + (s.y2 - s.y1) * f;
        ctx.globalAlpha = (0.25 + s.depth * 0.12) * Math.min(1, e * 1.4);
        ctx.lineWidth = 0.5 + s.depth * 0.45;
        ctx.strokeStyle = 'rgba(214,240,255,.85)';
        ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      ctx.globalAlpha = 1; ctx.shadowBlur = 0;
      if (k < 1) this._frostRAF = requestAnimationFrame(render);
      else this._frostRAF = null;                       // fini → on laisse le givre figé
    };
    this._frostRAF = requestAnimationFrame(render);
  }

  // Efface le givre (transition gel→sec)
  _clearFrost() {
    if (this._frostRAF) { cancelAnimationFrame(this._frostRAF); this._frostRAF = null; }
    const cv = this._elFrost;
    if (cv && cv._w) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
  }

  // ── HEAT-HAZE (canicule) : fait dériver la turbulence du filtre SVG appliqué à
  //    l'icône hero → ondulation continue type "air chaud" (validé en preview).
  //    On module baseFrequency (montée de chaleur) + on fait glisser seed. Cap 30 fps,
  //    pause si onglet caché. Pas de canvas → léger.
  _startHeat() {
    if (this._heatRAF || !this._heatTurb) return;
    const BASE = 0.018;                          // baseFrequency horizontale (= preview)
    const minDt = WNC_IS_LOW_POWER ? 66 : 33;    // 15 fps Companion / 30 fps PC
    const start = performance.now();
    const draw = (now) => {
      this._heatRAF = requestAnimationFrame(draw);
      if (document.hidden) return;
      if (now - (this._heatLast || 0) < minDt) return;
      this._heatLast = now;
      const t = (now - start) / 1000;
      const fy = BASE * (2 + Math.sin(t * 0.6) * 0.4);  // fréquence verticale modulée
      this._heatTurb.setAttribute('baseFrequency', `${BASE.toFixed(4)} ${fy.toFixed(4)}`);
      this._heatTurb.setAttribute('seed', 7 + (Math.floor(t * 8) % 50));
    };
    this._heatRAF = requestAnimationFrame(draw);
  }
  _stopHeat() {
    if (this._heatRAF) { cancelAnimationFrame(this._heatRAF); this._heatRAF = null; }
  }

  // Met le BLOC COMPLET a l'echelle (pas les elements un par un).
  // ha-card est figee a la largeur de reference et le wrapper .wscale la reduit
  // d'un seul tenant. k plafonne a 1 : on retrecit, on n'agrandit jamais.
  _applyScale() {
    const host = this.offsetWidth;
    if (!host || !this._elCard) return;
    const ref = this._config.largeur_ref || 380;
    const k = Math.min(1, host / ref);
    // sous 1x, ha-card garde la largeur de reference et c'est le scale qui la
    // ramene a la largeur reelle. A 1x (card large) on la laisse fluide a 100%,
    // sinon elle resterait bloquee a 380 px avec du vide a droite.
    const st = this.style;
    if (k < 1) {
      st.setProperty('--wsc', k);
      st.setProperty('--wsc-w', ref + 'px');
    } else {
      st.setProperty('--wsc', 1);
      st.setProperty('--wsc-w', '100%');
    }
    // Un element transforme occupe sa hauteur NON scalee dans le flux : sans
    // compensation, un vide egal a (1-k) x hauteur reste sous la card.
    // On l'absorbe par une MARGE NEGATIVE, surtout pas en fixant la hauteur du
    // wrapper.
    // Avec `height: var(--wsc-h)`, le wrapper contraint ha-card, qui se remesure
    // plus courte, ce qui re-reduit --wsc-h au tour de ResizeObserver suivant :
    // boucle de retroaction qui rogne le bas de la card (les pills de previsions).
    // La marge negative, elle, ne participe pas a la mise en page interne : elle
    // ne peut structurellement pas provoquer ce retour.
    const h = this._elCard.offsetHeight;
    if (h) st.setProperty('--wsc-mb', Math.round(-h * (1 - k)) + 'px');
    this._scaleK = k;
  }

  // Hauteur de la zone hero = distance du haut de la card au divider des previsions.
  // Appelee au re-render ET au resize (cf _observeSize).
  _measureFxH() {
    if (!this._elCard || !this._elInner) return;
    const fcEl = this._elInner.querySelector('.wforecast');
    if (!fcEl) { this._elCard.style.removeProperty('--fx-h'); this._fxH = null; return; }
    // Les rects sont mesures A L'ECRAN, donc DEJA reduits par le scale du
    // wrapper. --fx-h decoupe des canvas dessines en coordonnees de REFERENCE :
    // on divise par k pour revenir dans ce repere, sinon la zone hero retrecit
    // une seconde fois et les effets s'arretent trop haut.
    const k = this._scaleK || 1;
    // FX_GAP : on s'arrete quelques pixels AVANT le trait des previsions, pas dessus.
    // --fx-h valait exactement le haut de .wforecast, or le
    // trait EST son ::before en top:0 -- la pluie mourait donc pile sur la ligne, et
    // les deux traits se disputaient le meme pixel. Un retrait laisse respirer le
    // divider et rend la coupure moins franche. Vaut aussi pour .wflash et le halo
    // ::before, qui lisent le meme --fx-h : toute la zone hero recule ensemble.
    const h = Math.round(
      (fcEl.getBoundingClientRect().top - this._elCard.getBoundingClientRect().top) / k)
      - WeatherNeonCardWebgl.FX_GAP;
    if (h <= 0 || h === this._fxH) return;      // layout pas pret, ou rien n'a bouge
    this._elCard.style.setProperty('--fx-h', h + 'px');
    this._fxH = h;
    // les canvas sont dimensionnes en px : une nouvelle hauteur invalide la mixmap
    // de givre (construite par taille) et impose un refit au prochain tick.
    this._fxMixUp = null;
  }

  _render() {
    if (!this._hass || !this._config) return;
    if (!this._built) this._build();
    if (!this._ro) this._observeSize();   // ré-arme après une déconnexion
    // idem pour le ciel GL. Couvre aussi le cas `sky` basculé dans l'éditeur YAML.
    if (this._config.sky) { if (!this._gl) this._skyInit(); }
    else if (this._gl || (this._elSkyGl && this._elSkyGl.width)) this._skyStop();
    // FX GL : _fxGlEnsure decide (ouvre si un effet est actif, ferme sinon). Avant,
    // ce `if` rouvrait le contexte a CHAQUE rendu des que fx_gl etait active, ce qui
    // aurait annule le lazy-init du montage.
    this._fxCapable = !!this._config.fx_gl;
    this._fxGlEnsure();
    // l'aurore, elle, n'est pas rearmee ici : c'est le verdict (_aurEnsure) qui
    // decide, et il repasse a chaque _render.

    const st = this._hass.states[this._config.entity];
    if (!st) { this._elInner.innerHTML = `<div style="padding:16px">${_t('Entité introuvable :')} ${escHtml(this._config.entity)}</div>`; return; }

    // Dirty-check : HA pousse `set hass` plusieurs fois/seconde. On ne re-render que
    // si un état PERTINENT a changé (sinon : centaines de recalculs/RAF inutiles =
    // CPU/mémoire qui s'envolent). Snapshot léger des entités qui affectent le rendu.
    const S = this._hass.states;
    const base = entityBase(this._config.entity);
    const watch = [this._config.entity, this._config.alert_entity, this._config.sun_entity,
      this._config.daylight_entity || 'sensor.daylight',
      this._config.air_entity, this._config.air_entity_next, this._config.pollen_entity, this._config.pollen_entity_next,
      `sensor.${base}_wind_speed`, `sensor.${base}_wind_gust`, `sensor.${base}_rain_chance`, `sensor.${base}_snow_chance`,
      // `_original_condition` : libelle Météo-France NUANCÉ (« Averses faibles ») là où la
      // condition HA générique dit juste `rainy`. À surveiller ici, sinon le libellé
      // resterait figé tant qu'aucune AUTRE entité ne bouge.
      `sensor.${base}_original_condition`, this._config.condition_label_entity,
      this._config.wind_entity, this._config.rain_chance_entity, this._config.snow_chance_entity];
    let snap = '';
    for (const e of watch) { const s = e && S[e]; if (s) snap += e + '=' + s.state + ';'; }
    // température = attribut (pas l'état) → l'ajouter au snapshot, sinon le givre (seuil
    // sur la temp) ne se déclencherait pas quand seule la temp change.
    snap += '|t=' + (S[this._config.entity]?.attributes?.temperature ?? '');
    snap += '|fc=' + (this._forecast ? this._forecast.length : 0) + ':' + (this._fcTs || 0);
    // On snapshote le VERDICT nuit, pas la valeur en lux : les lux bougent en continu et
    // re-rendraient la card à chaque mesure, alors que le verdict ne change que 2×/jour.
    if (this._config.night_from_sun)
      snap += '|n=' + (this._isNight = isNight(this._hass, this._config, this._isNight));
    if (snap === this._renderSnap) return;   // rien de pertinent n'a changé → skip
    this._renderSnap = snap;

    // Jour/nuit recalculé ici, AVANT tous les consommateurs de `cond` (icône, accent,
    // fond réactif, FX) : une seule interception suffit puisque tout part d'ici.
    let cond = st.state;
    if (this._config.night_from_sun) {   // _isNight vient d'être calculé par le dirty-check
      if (this._isNight) cond = NIGHT_OF[cond] || cond;
      else if (NIGHT_CONDS.has(cond)) cond = cond === 'clear-night' ? 'sunny' : 'partlycloudy';
    }
    const a = st.attributes;
    const name = this._config.name || cleanLocationName(a.friendly_name) || this._config.entity;
    const showName = this._config.show_name !== false;
    const temp = Math.round(a.temperature);
    const unit = escHtml(a.temperature_unit || '°C');

    // ACCENT PAR MÉTÉO : --wnc-acc sur ha-card ; sans l'option → retombe sur le thème
    const acc = this._config.mood_accent ? (ACCENT[cond] || null) : null;
    if (acc) this._elCard.style.setProperty('--wnc-acc', acc);
    else this._elCard.style.removeProperty('--wnc-acc');
    this._elCard.style.setProperty('--wck-size', this._config.clock_size);
    this._elCard.classList.toggle('wck-on', !!this._config.show_clock);

    // sensors externes (Météo-France) : vent + probas. Config explicite OU auto-détection
    // depuis le préfixe ville (weather.<base> → sensor.<base>_wind_speed, _rain_chance…).
    const ex = this._extra(a);
    // reactive_bg=false (défaut) → fond transparent : on laisse le thème / card-mod néon agir.
    const sky = this._config.reactive_bg ? (SKY[cond] || SKY['cloudy']) : 'transparent';
    if (this._gl) this._skyCond = cond;   // le RAF du ciel lira ca a la frame suivante

    // vigilance Météo-France (halo sur l'icône hero si ≥ Jaune)
    const vigi = this._config.alert_entity
      ? computeVigilance(this._hass.states[this._config.alert_entity])
      : null;
    const haloColor = vigi ? vigi.color : null;

    // CANICULE → heat-haze sur la hero zone (icône). Déclenché par la vigilance MF
    // "Canicule" ≥ Jaune. Actif aussi sur Companion en version allégée : filtre SVG
    // sur 1 petit élément, RAF léger → pas un canvas en boucle.
    const heatOn = this._config.fx_chaleur_toujours || (!!vigi && vigi.risks.includes('Canicule'));

    // forecast en TUILES + barre thermique min/max : la fourchette lo→hi du jour est
    // positionnée (left/width) dans la fourchette de la période affichée, couleur
    // froid→chaud (bleu 210° → ambre 35°). En hourly (pas de templow) : pas de barre.
    const fc = (this._forecast || []).slice(0, this._config.forecast_count);
    const isHourly = this._config.forecast_type === 'hourly';
    const lows = fc.filter(f => f.templow != null).map(f => Math.round(f.templow));
    const his = fc.map(f => Math.round(f.temperature));
    const wMin = lows.length ? Math.min(...lows) : Math.min(...his);
    const wMax = Math.max(...his);
    const span = (wMax - wMin) || 1;
    const tcol = (t) => `hsl(${210 - Math.max(0, Math.min(1, (t - wMin) / span)) * 175} 90% 62%)`;
    const fcHtml = fc.map((f, i) => {
      const d = new Date(f.datetime);
      const lbl = isHourly ? `${String(d.getHours()).padStart(2, '0')}h` : _t(DAYS_FR[d.getDay()]);
      const hi = Math.round(f.temperature);
      const lo = f.templow != null ? Math.round(f.templow) : null;
      const range = lo != null
        ? `<div class="wrange"><i style="left:${((lo - wMin) / span * 100).toFixed(1)}%;width:${Math.max(6, (hi - lo) / span * 100).toFixed(1)}%;background:linear-gradient(90deg,${tcol(lo)},${tcol(hi)})"></i></div>`
        : '';
      return `<div class="wday${i === 0 ? ' today' : ''}">
        <div class="wd">${lbl}</div>
        <div class="wmini">${iconSvg(f.condition, 40, null)}</div>
        <div class="whl"><span class="whi">${hi}°</span>${lo != null ? `<span class="wlo">${lo}°</span>` : ''}</div>
        ${range}
      </div>`;
    }).join('');

    // stats secondaires — en pastilles (même style que les pastilles Atmo, pour l'homogénéité).
    const statPill = (iconKey, v) => v == null ? '' :
      `<span class="watmo watmo-stat"><span class="watmo-i">${MINI_ICONS[iconKey]}</span><b>${escHtml(v)}</b></span>`;
    const pUnit = a.pressure_unit || 'hPa';
    const wUnit = a.wind_speed_unit || 'km/h';
    const windVal = ex.wind != null ? ex.wind : a.wind_speed;  // sensor externe prioritaire
    const pFmt = a.pressure != null ? (pUnit === 'inHg' ? Number(a.pressure).toFixed(2) : Math.round(a.pressure)) + ' ' + pUnit : null;
    const rainPct = ex.rainPct != null ? Math.round(ex.rainPct) : (fc[0]?.precipitation_probability != null ? Math.round(fc[0].precipitation_probability) : null);
    const c = this._config;
    const stats = [
      c.show_humidity ? statPill('humidity', a.humidity != null ? a.humidity + ' %' : null) : '',
      c.show_wind     ? statPill('wind', windVal != null ? Math.round(windVal) + ' ' + wUnit : null) : '',
      c.show_pressure ? statPill('pressure', pFmt) : '',
      statPill('rain', rainPct != null ? rainPct + ' %' : null),
    ].join('');

    // pastilles Atmo France (qualité air + pollens) — cliquables, avec tendance J→J+1
    const atmoHtml = this._config.show_atmo ? [
      atmoPastille(this._hass, 'biohazard', this._config.air_entity,    this._config.air_entity_next,    'AQI'),
      atmoPastille(this._hass, 'pollen',    this._config.pollen_entity, this._config.pollen_entity_next, 'Pollen'),
    ].join('') : '';

    // Ligne de badges Soleil : Lever (12h) + Durée du jour (sensor.daylight) + Coucher (12h)
    const sunPill = (iconKey, v, sub) => v == null ? '' :
      `<span class="watmo watmo-stat watmo-sun"><span class="wsun-top"><span class="watmo-i">${MINI_ICONS[iconKey]}</span><b>${escHtml(v)}</b></span><small class="wsun-sub">${escHtml(sub)}</small></span>`;
    let sunStatsHtml = '';
    if (this._config.show_aside) {
      const sun = this._hass.states[this._config.sun_entity];
      const dlEntity = this._config.daylight_entity || 'sensor.daylight';
      const dlState = this._hass.states[dlEntity];
      const rise = sun ? fmtTime(sun.attributes.next_rising) : null;
      const dl = dlState ? fmtDaylight(dlState.state) : null;
      const set = sun ? fmtTime(sun.attributes.next_setting) : null;
      const sunPills = [
        rise ? sunPill('sunrise',  rise, 'Sunrise')        : '',
        dl   ? sunPill('daylight', dl,   'Daylight Hours') : '',
        set  ? sunPill('sunset',   set,  'Sunset')         : '',
      ].join('');
      if (sunPills) sunStatsHtml = `<div class="wstats wsunstats">${sunPills}</div>`;
    }

    const tempCls = this._config.neon_fx ? 'wtemp wtemp-glitch' : 'wtemp';
    // couleur de GLITCH = vigilance si alerte active, sinon vert plasma
    const catColor = vigi ? vigi.color : '#4AF2A1';

    // LIBELLÉ DE CONDITION — nuance Météo-France quand elle est disponible.
    // La condition HA est un vocabulaire fermé (`rainy`, `cloudy`…) : « Averses faibles »
    // et « Pluie modérée » s'y écrasent toutes deux en « Pluvieux ». C'est ce qui rendait
    // la card contradictoire à l'œil : « Pluvieux » + 20 % de risque. `_original_condition`
    // porte le libellé fin, sur la MÊME échelle de temps que la condition (l'heure en
    // cours) — contrairement à `_daily_original_condition`, qui décrit la journée entière
    // et n'a donc rien à faire ici.
    // Repli sur le générique si l'entité manque (intégration non-Météo-France) ou si son
    // état est indisponible — sinon la card afficherait « unavailable » en clair.
    const condGeneric = _t(COND_FR[cond]) || cond;
    let condLabel = condGeneric;
    // ⚠️ La nuit, on garde le générique. Le capteur Météo-France décrit le temps DU JOUR
    // et ne connaît pas la nuit : il renvoie « Ensoleillé » à 21h, à côté de la lune et
    // des étoiles. Le générique, lui, part de `cond` déjà passé
    // par NIGHT_OF → « Nuit claire ». Une couverture nuageuse reste visible via l'icône,
    // le fond et les FX, qui eux ont bien basculé.
    if (this._config.condition_label && !(this._config.night_from_sun && this._isNight)) {
      const clState = S[this._config.condition_label_entity || `sensor.${base}_original_condition`];
      const cl = clState && String(clState.state).trim();
      if (cl && !['unknown', 'unavailable', 'none', ''].includes(cl.toLowerCase())) condLabel = cl;
    }
    const gc = this._config;
    this._glitchActive = GLITCH_ACTIVE.has(cond);
    const glitch = gc.glitch ? glitchHtml(cond, catColor, {
      vent: Number(windVal) >= gc.fx_glitch_vent_seuil,
      gel: !!gc.fx_givre_toujours || (Number.isFinite(temp) && temp <= gc.frost_below),
      nuitDehors: gc.fx_glitch_nuit_dehors !== false,
      vars: `--plisse:${gc.fx_glitch_plisse};--eamp:${gc.fx_glitch_echarpe_amp}px;--edur:${gc.fx_glitch_echarpe_per}s;`
        + `--boule:${gc.fx_glitch_boule};--souffle:${gc.fx_glitch_souffle};--zs:${gc.fx_glitch_z_taille}px;`
        + `--zdur:${gc.fx_glitch_z_periode}s;--grelot:${gc.fx_glitch_grelot}px`,
    }) : '';

    // GLITCH : planqué SOUS le divider du forecast, il émerge par rafales (cf glitch-header).
    // La bande .wcatband est clippée sur le divider ; le chat (.wcat) part caché et émerge.
    const glitchBand = glitch ? `<div class="wcatband">${glitch}</div>` : '';

    const clockHtml = this._config.show_clock
      ? `<div class="wclock wck-${this._config.clock_align}">${this._config.clock_date ? '<span class="wck-d"></span>' : ''}<b class="wck-t"></b></div>`
      : '';
    const inner = `
      ${clockHtml}
      <div class="whero">
        <div class="wicon">${iconSvg(cond, 70, haloColor)}</div>
        <div class="${tempCls}" data-t="${temp}${unit}">${temp}<small>${unit}</small></div>
        <div class="wnow">
          <div class="wcond">${escHtml(condLabel)}</div>
          ${vigi ? `<div class="wvigi" style="color:${vigi.color}">⚠ ${_t('Vigilance')} ${_t(Object.keys(VIGI_RANK)[vigi.rank])} — ${vigi.risks.map(r => _t(r)).join(', ')}</div>` : ''}
          ${showName ? `<div class="wloc">${escHtml(name)}</div>` : ''}
        </div>
      </div>
      ${sunStatsHtml}
      ${stats ? `<div class="wstats">${stats}</div>` : ''}
      ${atmoHtml ? `<div class="wstats">${atmoHtml}</div>` : ''}
      ${fc.length ? `<div class="wforecast">${glitchBand}${fcHtml}</div>` : ''}`;

    // ne réécrit (et donc ne redémarre les animations SVG) QUE si le contenu a changé.
    // Le calcul de --fx-h (mesure layout, dans un RAF) est DANS ce bloc → uniquement
    // quand le DOM change, pas à chaque tick hass.
    if (inner !== this._lastHtml) {
      this._elInner.innerHTML = inner;
      this._lastHtml = inner;
      this._clockStart();
      this._startGlitchLife();  // (re)lance la vie de GLITCH sur le nouvel élément
      requestAnimationFrame(() => {
        this._measureFxH();
      });
    }

    // ═══ MOTEUR FX : niveaux selon la condition, la boucle unique s'occupe du reste.
    const rainLevel = this._config.fx_pluie_toujours ? 1
      : cond === 'pouring' ? 1
      : ['rainy', 'lightning-rainy'].includes(cond) ? 0.6
      : cond === 'snowy-rainy' ? 0.4
      : (ex.rainCh >= 40 && this._config.particles) ? ex.rainCh / 100 * 0.4  // annonce forte → bruine
      : 0;
    // Effets canvas actifs partout, y compris HA Companion — en low-power ils tournent
    // en version ALLÉGÉE (15 fps, DPR 1, densités réduites) : "un minimum d'animation
    // météo" sans surchauffer.
    const fxOn = this._config.particles;
    this._rainLevel = fxOn ? rainLevel : 0;
    // Sous les 50 % de risque, on garde les
    // gouttes sur la vitre — passe GL, qui lit `_rainLevel` — et on éteint les traits +
    // éclaboussures du canvas 2D.
    // ⚠️ La garde n'exige PAS une condition SÈCHE
    // (`!WET_CONDS.has(cond)`), ce qui réduisait la règle au seul cas « annonce sur ciel
    // sec ». Dès qu'il pleuvait pour de vrai — `rainy` à 20 % de risque, cas observé —
    // la règle ne s'appliquerait plus (gouttes ET averse). On ne garde
    // donc que les conditions où couper l'averse serait FAUX :
    //   • `pouring` : il tombe des cordes, un pourcentage bas serait une incohérence de la
    //     source, pas un signal à lisser ;
    //   • orage (STORM_CONDS) : l'averse accompagne les éclairs, la couper les isolerait.
    // `rainy` et `snowy-rainy` passent désormais par le seuil, comme demandé.
    // ⚠️ `this._fxGl` n'existe QUE dans la variante -webgl : la card de base n'a pas de
    // vitre, y couper le 2D ne laisserait plus rien du tout. La garde s'en charge seule,
    // pas besoin de deux versions de ce calcul.
    // ⚠️ `_fxCapable` (variante -webgl) et NON `_fxGl` (contexte vivant) : depuis le
    // lazy-init le contexte FX n'existe que si un effet tourne deja. Tester
    // `_fxGl` ici créait un cercle — pas de contexte donc pas de mode gouttes-seules,
    // donc l'averse 2D. Sur la card de BASE (sans
    // WebGL) `_fxCapable` est `undefined` → faux : elle garde son averse, comme avant.
    this._rainGlassOnly = !!(this._fxCapable && this._config.fx_pluie > 0
      && cond !== 'pouring' && !STORM_CONDS.has(cond) && (ex.rainCh || 0) < 50);
    const wKmhFactor = (a.wind_speed_unit === 'mph') ? 1.60934 : 1;
    this._windForce = Math.max(ex.gust || 0, ex.wind || 0) * wKmhFactor;
    this._windOn = fxOn && (this._windForce >= 12 || this._config.fx_vent_toujours);
    this._fogLevel = this._config.fx_brouillard_toujours ? 1 : (fxOn && cond === 'fog') ? 1 : 0;
    const snowLevel = this._config.fx_neige_toujours ? 1
      : SNOW_CONDS.has(cond) ? 1
      : cond === 'snowy-rainy' ? 0.6
      : (ex.snowCh >= 30 && this._config.particles) ? ex.snowCh / 100 * 0.5
      : 0;
    // `_fxCapable` et non `_fxGl` : depuis le lazy-init le contexte peut etre ferme
    // alors que la card EST bien la variante -webgl. Tester le contexte vivant ici
    // aurait mis la neige GL a 0 tant qu'aucun effet n'etait deja actif -- soit jamais.
    this._fxSnowLvl = (fxOn && this._fxCapable) ? snowLevel : 0;
    if (this._rainLevel > 0 || this._windOn || this._fogLevel > 0 || this._fxSnowLvl > 0) this._ensureFxLoop();

    // ORAGE → éclairs ramifiés par rafales (one-shot, flash overlay piloté en même temps)
    if (fxOn && STORM_CONDS.has(cond)) this._startStorm(); else this._stopStorm();
    // NUIT CLAIRE → étoiles filantes one-shot par rafales
    // NUIT. On se base sur le VERDICT (`_isNight`, luminosite mesuree) et pas seulement
    // sur NIGHT_CONDS : la condition peut etre 'rainy-night', 'cloudy'... qui n y sont pas,
    // et on perdait la lune ces soirs-la. Or c est precisement pour l avoir TOUS LES SOIRS
    // que ce truc existe.
    const nightNow = this._isNight || NIGHT_CONDS.has(cond);
    if (fxOn && nightNow) this._startNight(); else this._stopNight();
    // Dates fixes, la nuit seulement : 31/10 et vendredi 13 -> lune rouge, 4 mai -> Etoile.
    // -12 h : une nuit porte la date de son soir, pas celle d'apres minuit.
    const eve = new Date(Date.now() - 43200000);
    const eM = eve.getMonth() + 1, eD = eve.getDate();
    const dateMode = !(this._config.fx_lune_dates && nightNow) ? 0
      : (eM === 5 && eD === 4) ? 2
      : ((eM === 10 && eD === 31) || (eD === 13 && eve.getDay() === 5)) ? 1 : 0;
    this._moonMode = this._config.fx_lune_etoile_toujours ? 2 : (this._config.fx_lune_rouge_toujours ? 1 : dateMode);
    this._moonOn = !!(this._config.fx_lune && (nightNow || this._config.fx_lune_toujours || this._moonMode));
    this._moonEnsure();
    // AURORE (easter egg) : lune NOIRE + ciel DEGAGE + nuit. Les trois, sans quoi
    // l'effet mentirait (aucun capteur Kp ici). `cond` est deja passe en variante
    // nocturne plus haut, donc 'clear-night' EST le ciel degage de nuit.
    // `fx_aurore_toujours` = interrupteur de demo, a ne jamais laisser en prod.
    const aurNow = !!this._config.fx_aurore && (this._config.fx_aurore_toujours ||
      (nightNow && cond === 'clear-night' &&
       this._aurMoonLit() <= this._config.fx_aurore_lune));
    this._aurOn = aurNow;
    this._aurEnsure();
    // E.T. (easter egg) : PLEINE lune + ciel DEGAGE + nuit, symetrique de l'aurore.
    // Front montant = un passage quand la card s'affiche (le ménage remet _etOn a
    // false), puis au tap sur la lune. `fx_et_toujours` = demo, jamais en prod.
    // Pere Noel : toutes les nuits de decembre (date du soir, cf `eve`), ciel quelconque
    // puisque la lune s'affiche toutes les nuits. Prend la place d'E.T. ce mois-la.
    const noelNow = !!this._config.fx_noel && (this._config.fx_noel_toujours ||
      (nightNow && this._moonOn && eM === 12));
    if (noelNow && !this._noelOn) this._noelPass(900);
    if (!noelNow) this._noelStop();
    this._noelOn = noelNow;
    const etNow = !noelNow && !!this._config.fx_et && (this._config.fx_et_toujours ||
      (nightNow && cond === 'clear-night' &&
       this._aurMoonLit() >= this._config.fx_et_lune));
    if (etNow && !this._etOn) this._etPass(900);
    if (!etNow) this._etStop();
    this._etOn = etNow;
    // Feu d'artifice : nuit d'une date de fx_feu_dates (1, fx_feu_couleurs) ou du 31/12 (2, or).
    // Le 31/12 est aussi une nuit de decembre : le traineau passe d'abord, la salve
    // suit, et le tap sur la lune lance le feu.
    const ft = this._config.fx_feu_toujours;
    const md = String(eM).padStart(2, '0') + '-' + String(eD).padStart(2, '0');
    // "7/4" ou "07-04" : jour et mois normalises sur 2 chiffres avant comparaison.
    const fete = String(this._config.fx_feu_dates || '').split(/[,;\s]+/).some(t =>
      t && t.split(/[-/.]/).map(x => x.padStart(2, '0')).join('-') === md);
    const feuNow = !this._config.fx_feu ? 0
      : ft ? (ft === 'nouvel_an' ? 2 : 1)
      : !nightNow ? 0 : fete ? 1 : (eM === 12 && eD === 31) ? 2 : 0;
    if (feuNow && feuNow !== this._feuOn)
      this._feuSalve(noelNow ? 900 + this._config.fx_noel_duree * 1000 : 900, feuNow);
    if (!feuNow) this._feuStop();
    this._feuOn = feuNow;
    // Poisson d'avril : date du jour reelle (pas celle du soir), de jour comme de nuit.
    const today = new Date();
    const avrilNow = !!this._config.fx_avril && (this._config.fx_avril_toujours ||
      (today.getMonth() === 3 && today.getDate() === 1));
    if (avrilNow && !this._avrilOn) this._avrilPrank(1200);
    if (!avrilNow) this._avrilStop();
    this._avrilOn = avrilNow;

    // particules CSS (pluie légère/neige/annonces/rayons/étoiles).
    if (this._config.particles) {
      // pluie neutralisée si gérée par canvas OU sur low power (canvas allégé la couvre)
      const wet = WET_CONDS.has(cond) || STORM_CONDS.has(cond);
      // 'cloudy' = fourre-tout << les gouttes CSS sont inutiles, le canvas s en charge >>.
      // /!\ De NUIT il effacait aussi les etoiles ET le sprite lune : particlesHtml('cloudy')
      // renvoie '' : rain_chance 40% -> rainLevel 0.16 -> couche FX vide
      // toute la soiree. On neutralise donc la pluie CSS
      // vers la variante NOCTURNE quand il fait nuit, jamais vers le profil diurne.
      const mute = nightNow ? 'partlycloudy-night' : 'cloudy';
      // `_rainGlassOnly` (< 50 % de risque) coupe le canvas 2D ; sans ce terme la couche
      // CSS reprenait la pluie a son compte -- une averse chassee, une autre revenue.
      let cssCond = ((fxOn && rainLevel > 0) || this._rainGlassOnly
        || (WNC_IS_LOW_POWER && wet)) ? mute : cond;
      if (this._fxSnowLvl > 0 && SNOW_CONDS.has(cssCond)) cssCond = 'cloudy';
      // d<jour> dans la clé : la lune (phase réelle) se met à jour au changement de jour
      // `g${...}` : sans lui, passer de 51 % a 49 % garderait la meme cle -- donc le
      // HTML precedent en place, et les traits CSS avec.
      const fxKey = `${cssCond}|${ex.rainCh}|${ex.snowCh}|${this._fxSnowLvl > 0 ? 'S' : ''}`
                  + `|g${this._rainGlassOnly ? 1 : 0}|${WNC_IS_LOW_POWER ? 'L' : ''}|d${new Date().getDate()}`;
      if (this._fxKey !== fxKey) {
        this._elFx.innerHTML = particlesHtml(cssCond,
                                            ((fxOn && rainLevel > 0) || this._rainGlassOnly) ? 0 : ex.rainCh,
                                            this._fxSnowLvl > 0 ? 0 : ex.snowCh);
        this._fxKey = fxKey;
      }
    }

    // GIVRE (canvas) : cristaux quand temp ≤ frost_below. One-shot animé : on ne (re)lance
    // la croissance qu'au PASSAGE sec→gel (_frostOn), sinon chaque tick rejouerait l'anim.
    const frostNow = this._config.fx_givre_toujours || (this._config.frost && this._config.particles
      && Number.isFinite(temp) && temp <= this._config.frost_below);
    if (frostNow && !this._frostOn) { this._frostOn = true; this._startFrost(); }
    else if (!frostNow && this._frostOn) { this._frostOn = false; this._clearFrost(); }

    // CANICULE : heat-haze sur l'icône hero (au-dessus du divider). La classe pose le
    // filter SVG sur .wicon ; l'anim JS fait dériver la turbulence (= la chaleur monte).
    this._fxHeatOn = heatOn;
    // _fxGlEnsure tourne en TETE de _render, avant que _frostOn/_fxHeatOn soient poses
    // ci-dessus : au premier rendu en gel (ou canicule) le contexte FX restait donc ferme,
    // et le dirty-check bloquait tout rendu suivant -- pas de givre apres un F5 tant
    // qu'aucune entite surveillee ne bougeait. On redemande ici, flags a jour.
    if (frostNow || heatOn) { this._fxGlEnsure(); if (this._fxGl) this._ensureFxLoop(); }
    // Le filtre SVG RESTE : la passe GL post-traite le canvas d'effets, pas l'icone
    // (qui est du DOM). Le GL ajoute la chaleur SUR les effets meteo -- mirage, glow,
    // teinte -- la ou le SVG ne touche que .wicon. Les deux sont complementaires,
    // pas redondants, et ne se marchent pas dessus (calques differents).
    this._elInner.classList.toggle('wheat-on', heatOn);
    // ANTI-BROUILLARDS (v3.2.1) : en brouillard les textes se noient dans le voile
    // (accent #9fb2c9 pale sur un fond que les nappes eclaircissent). Meme predicat
    // que _fxActive().fog : la classe ne s'allume que si le voile est vraiment peint,
    // demo comprise. --wfk = intensite. CSS : .winner.wfog-on.
    // v3.3.0 : allumes aussi quand il NEIGE (meme predicat que _fxActive().snow, GL
    // ou repli 2D) -- la neige couvre toute la card, previsions comprises, et les
    // flocons passent sur les textes.
    const fogOn  = (this._fogLevel  || 0) > 0 && this._config.fx_brouillard > 0;
    const snowOn = (this._fxSnowLvl || 0) > 0 && this._config.fx_neige > 0;
    const fogLights = (fogOn || snowOn) && this._config.fx_antibrouillard > 0;
    this._elInner.classList.toggle('wfog-on', fogLights);
    if (fogLights) this._elInner.style.setProperty('--wfk', String(Math.min(1, this._config.fx_antibrouillard)));
    else this._elInner.style.removeProperty('--wfk');
    if (heatOn) this._startHeat(); else this._stopHeat();
    if (this._fxGl && heatOn) this._ensureFxLoop();

    this._elSky.style.background = sky;  // le fond peut changer sans toucher au DOM animé
    this._skyCss = sky;                 // relu tel quel par _fxSkyGrad (plaque de pluie)
  }

  // résout les sensors externes (vent / rafales / probas) : config explicite, sinon
  // auto-détection depuis le préfixe ville (weather.<base> → sensor.<base>_<suffixe>).
  _extra(a) {
    const S = this._hass.states;
    const base = entityBase(this._config.entity);
    const num = (eid) => {
      const s = eid && S[eid];
      if (!s) return null;
      const v = parseFloat(s.state);
      return isNaN(v) ? null : v;
    };
    const pick = (cfg, suffix) => num(cfg) ?? num(`sensor.${base}_${suffix}`);
    const rPct = pick(this._config.rain_chance_entity, 'rain_chance') ?? this._forecast?.[0]?.precipitation_probability;
    return {
      wind:    pick(this._config.wind_entity, 'wind_speed'),
      gust:    pick(null, 'wind_gust'),
      rainPct: rPct != null ? rPct : null,
      rainCh:  rPct ?? 0,
      snowCh:  pick(this._config.snow_chance_entity, 'snow_chance') ?? 0,
    };
  }

  // GLITCH émerge du divider par RAFALES (principe glitch-header) : il pop, joue une
  // brique d'anim au hasard, replonge. Discret — apparition espacée, pas permanent.
  _startGlitchLife() {
    if (this._glitchTimer) { clearTimeout(this._glitchTimer); this._glitchTimer = null; }
    if (!this._config.glitch) return;
    const cat = this._elInner.querySelector('.wcat');
    if (!cat) return;

    const pop = (once) => {
      if (this.classList.contains('w-narrow') || document.hidden) { if (!once) schedule(); return; }
      if (cat.classList.contains('wcat-pop')) { if (!once) schedule(); return; }
      // brique pendant le pic : aucune en dormant, pas de wink quand les yeux sont plissés
      const DOS = cat.classList.contains('wcat-sleep') ? ['']
        : cat.classList.contains('wcat-fog') ? ['wcat-do-nod', 'wcat-do-vib']
        : ['wcat-do-nod', 'wcat-do-wink', 'wcat-do-vib'];
      const dur = 2600 + Math.random() * 800;                    // durée du pop : 2.6–3.4 s
      const doCls = DOS[Math.floor(Math.random() * DOS.length)];
      if (!cat.classList.contains('wcat-out')) {
        const x = 4 + Math.random() * 80;                        // X aléatoire : 4–84% du divider
        cat.style.setProperty('--pop-x', x.toFixed(1) + '%');
        cat.style.setProperty('--pop-dur', dur + 'ms');
        cat.classList.add('wcat-pop');
      }
      if (doCls) cat.classList.add(doCls);
      setTimeout(() => { cat.classList.remove('wcat-pop'); if (doCls) cat.classList.remove(doCls); }, dur + 60);
      if (!once) schedule();
    };
    this._glitchPop = () => pop(true);
    const schedule = () => {
      const c = this._config;
      const lo = Math.min(c.fx_glitch_sortie_min, c.fx_glitch_sortie_max);
      const hi = Math.max(c.fx_glitch_sortie_min, c.fx_glitch_sortie_max);
      const delay = this._glitchActive ? (lo + Math.random() * (hi - lo)) * 1000
                                       : 9000 + Math.random() * 14000;  // 9–23 s par temps calme
      this._glitchTimer = setTimeout(pop, delay);
    };
    schedule();
  }


  // ══════════════════════════════════════════════════════════════════════════
  //    CIEL WebGL
  //    Shader : .preview-tooling/weather-neon-card-webgl/sky_shader.py
  //    ⚠️ NE PAS editer le GLSL ici : ce fichier est GENERE. Toute correction va
  //       dans sky_shader.py, sinon le banc et la card divergent.
  // ══════════════════════════════════════════════════════════════════════════

  // Par condition : couverture, grisaille, brume, teinte. C'est la table qui fait
  // qu'un ciel "rainy" ne ressemble pas a un ciel "sunny" -- les curseurs ne sont
  // que des GAINS par-dessus.
  static get SKY_COND() {
    return {
      'clear-night':   { cover: 0.06, grey: 0.00, haze: 0.22, tint: [0.00, 0.00, 0.03] },
      'sunny':         { cover: 0.10, grey: 0.00, haze: 0.30, tint: [0.02, 0.01, 0.00] },
      'partlycloudy':  { cover: 0.38, grey: 0.05, haze: 0.36, tint: [0.00, 0.00, 0.00] },
      // Variantes nocturnes fabriquees par NIGHT_OF. SANS ELLES le lookup plus bas
      // retombe silencieusement sur 'partlycloudy' -- soit le profil DIURNE, de nuit.
      // Construites mecaniquement : couverture/grisaille de leur pendant de jour,
      // teinte bleutee de 'clear-night', brume un cran plus basse (l atmosphere
      // diffuse moins une fois le soleil couche).
      'partlycloudy-night': { cover: 0.38, grey: 0.05, haze: 0.30, tint: [0.00, 0.00, 0.03] },
      'rainy-night':        { cover: 0.82, grey: 0.40, haze: 0.50, tint: [-0.01, 0.00, 0.03] },
      'cloudy':        { cover: 0.72, grey: 0.28, haze: 0.44, tint: [0.00, 0.00, 0.01] },
      'fog':           { cover: 0.55, grey: 0.55, haze: 0.92, tint: [0.01, 0.01, 0.01] },
      'rainy':         { cover: 0.82, grey: 0.45, haze: 0.56, tint: [-0.01, 0.00, 0.02] },
      'pouring':       { cover: 0.92, grey: 0.55, haze: 0.66, tint: [-0.02, 0.00, 0.02] },
      'lightning':     { cover: 0.86, grey: 0.42, haze: 0.52, tint: [0.01, -0.01, 0.02] },
      'lightning-rainy': { cover: 0.92, grey: 0.48, haze: 0.60, tint: [0.01, -0.01, 0.02] },
      'snowy':         { cover: 0.86, grey: 0.34, haze: 0.62, tint: [0.01, 0.01, 0.03] },
      'snowy-rainy':   { cover: 0.88, grey: 0.44, haze: 0.62, tint: [0.00, 0.01, 0.03] },
      'hail':          { cover: 0.88, grey: 0.46, haze: 0.56, tint: [0.00, 0.01, 0.03] },
      'windy':         { cover: 0.34, grey: 0.10, haze: 0.34, tint: [0.00, 0.01, 0.01] },
      'windy-variant': { cover: 0.46, grey: 0.14, haze: 0.38, tint: [0.00, 0.01, 0.01] },
      'exceptional':   { cover: 0.50, grey: 0.20, haze: 0.48, tint: [0.03, 0.00, 0.01] },
    };
  }

  _skyInit() {
    const cv = this._elSkyGl;
    if (!cv || this._gl) return;
    // Le ciel a une boucle RAF PERMANENTE (_skyLoop se re-arme toujours) et sa seule
    // mise en pause est `_fxOff`. Cet observateur etait arme uniquement par
    // _ensureFxLoop, appele quand un effet meteo demarre : PAR BEAU TEMPS il n'etait
    // jamais arme, `_fxOff` restait faux, et le ciel dessinait a 30 fps hors ecran.
    // On l'arme donc ici aussi : le ciel ne depend plus de la meteo pour se taire.
    this._ensureVisIO();
    // premultiplied:false serait le defaut ; on ecrit du premultiplie dans le shader
    // (col*a, a) et on blende en ONE/ONE_MINUS_SRC_ALPHA -- c'est ce qui rend une
    // opacite < 1 correcte au-dessus du fond du theme au lieu de le laver.
    // v3.2.0 : contexte PARTAGE (WNC_GL). Plus de preserveDrawingBuffer : la plaque de
    // pluie (_fxPlate) relit le canvas 2D du ciel, qui garde son image de lui-meme.
    const gl = WNC_GL.get();
    if (!gl) return;   // pas de WebGL : on ne casse rien, la card reste celle d'avant

    const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}';
    const FS = `
precision highp float;
uniform vec2  uRes;
uniform float uTime,uHorizon,uCover,uScale,uThick,uSpeed,uDir,uRelief,uDusk,uHalo,
              uHaze,uDepth,uSat,uGrain,uOpacity,uSunAlt,uLumX,uGrey,uVeil,uNightLit,uNightFloor,
              uNightSpan;
uniform vec3  uTint;

float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vnoise(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
  float a=h21(i),b=h21(i+vec2(1.0,0.0)),c=h21(i+vec2(0.0,1.0)),d=h21(i+vec2(1.0,1.0));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float fbm(vec2 p){
  float s=0.0,a=0.5;
  for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.3,9.1); a*=0.5; }
  return s;
}

void main(){
  vec2 uv=gl_FragCoord.xy/uRes;              // uv.y monte
  float hy=1.0-uHorizon;                     // horizon en coordonnees "y qui monte"

  // ── palette pilotee par la HAUTEUR DU SOLEIL, pas par une triplette figee ──
  // C est tout le sujet : le ciel doit savoir quelle heure il est.
  float alt=uSunAlt;
  float dayW  =smoothstep(-0.02,0.30,alt);         // plein jour
  // cloche autour de l horizon. ⚠️ pas trop etroite : a 19h30 en aout le soleil est deja
  // a -34 deg et le ciel est TOUJOURS embrase. Un exp(-alt*alt*26) tuait le crepuscule
  // partout sauf a l instant exact du coucher -> ciel gris toute la soiree.
  float duskW =exp(-alt*alt*7.0);
  vec3 zNight=vec3(0.024,0.039,0.094), hNight=vec3(0.075,0.110,0.200);
  vec3 zDay  =vec3(0.122,0.290,0.420), hDay  =vec3(0.357,0.639,0.812);
  vec3 zen=mix(zNight,zDay,dayW);
  vec3 hor=mix(hNight,hDay,dayW);
  // le crepuscule rechauffe le BAS du ciel, pas le zenith : sinon on peint un filtre
  hor=mix(hor,vec3(0.85,0.42,0.24),clamp(duskW*uDusk*0.85,0.0,0.92));
  zen=mix(zen,vec3(0.20,0.13,0.30),clamp(duskW*uDusk*0.34,0.0,0.6));

  float v=clamp((uv.y-hy)/max(1.0-hy,1e-3),0.0,1.0);   // 0 horizon -> 1 zenith
  float grad=pow(v,mix(1.0,1.9,clamp(uDepth,0.0,2.0)*0.5));
  vec3 col=mix(hor,zen,grad);

  // ── l astre : soleil le jour, lune la nuit ────────────────────────────────
  // Le soleil suit une VRAIE course (uLumX vient de l heure). La lune, non : la card la
  // dessine a une position FIXE (.wmoon{right:16px;top:8px}). Si le ciel eclairait depuis
  // une lune astronomique, on aurait deux sources qui se contredisent -- nuages ourles a
  // gauche, sprite lune en haut a droite. On ancre donc le halo nocturne SUR le sprite.
  vec2 sunP =vec2(uLumX, hy+max(alt,-0.25)*(1.0-hy)*1.15);
  vec2 moonP=vec2(0.885,0.855);              // = .wmoon, en fraction de la card
  vec2 lum=mix(moonP,sunP,smoothstep(-0.16,0.06,alt));
  float dl=length((uv-lum)*vec2(uRes.x/uRes.y,1.0));
  vec3 lumCol=mix(vec3(0.78,0.86,1.00),vec3(1.00,0.86,0.62),dayW);
  // le halo est NOMME : il ne sert pas qu a colorer, il porte aussi de l alpha
  // (cf le bloc ALPHA en bas). Un halo qui eclaire sans exister ne se verrait pas
  // sur un ciel degage devenu transparent.
  float glow=exp(-dl*5.5)*uHalo*mix(0.30,0.75,dayW)+exp(-dl*22.0)*uHalo*0.55;
  // ⚠️ L ASTRE N EST PLUS AJOUTE ICI. Il l etait, et la grisaille de condition
  // (bloc plus bas : col=mix(col,vec3(lum0)*0.92,uGrey)) le RAMENAIT VERS LE GRIS
  // SOMBRE. Comme le halo est justement la zone la plus lumineuse, c est elle que
  // uGrey ecrasait le plus fort : par temps de pluie (uGrey=0.45) le disque devenait
  // PLUS SOMBRE que le ciel autour -- un "trou noir" au-dessus de la temperature
  // On garde donc glow pour l alpha
  // et on reinjecte la lumiere APRES la grisaille. Un soleil derriere des nuages
  // reste lumineux : le voiler, oui ; l eteindre, non.

  // ── nuages : plan en PERSPECTIVE, pas une texture plaquee ──────────────────
  // Sans la division par la hauteur au-dessus de l horizon, les nuages ont la meme
  // taille au zenith et au loin -> ca lit comme un papier peint, pas comme un ciel.
  // ⚠️ BORNER la distance. Sans le clamp, 1/ah part a 250 au ras de l horizon contre 1.6
  // au zenith : le bruit defile si vite sur les derniers pixels que tout le ciel lit
  // comme des trainees de fumee horizontales, pas comme des nuages.
  float ah=uv.y-hy;
  float d=1.0/max(ah,0.07);                  // distance sur le plan nuageux, plafonnee a ~14
  vec2 pl=vec2((uv.x-0.5)*d, d)*uScale*0.18;
  float ang=radians(uDir);
  vec2 wind=vec2(cos(ang),sin(ang))*uTime*uSpeed*0.35;
  float n=fbm(pl+wind);
  float n2=fbm(pl*2.7+wind*1.9+vec2(31.0,7.0));
  float dens=mix(n,n2,0.35);
  float cov=clamp(uCover,0.0,1.0);
  float e=clamp(0.42/max(uThick,0.05),0.02,0.9);
  float cl=smoothstep(1.0-cov-e*0.5,1.0-cov+e*0.5,dens);
  // fondu LARGE, pas une coupe. Une transition sur 6% de hauteur + la brume qui pique
  // juste dessous dessinait un lisere net -- ca lisait comme une ligne de cote.
  cl*=smoothstep(-0.04,0.20,uv.y-hy);

  // eclairage : on echantillonne le champ DECALE VERS L ASTRE. La difference donne
  // la doublure argentee. Un nuage eclaire uniformement est un aplat, pas un nuage.
  vec2 toL=normalize(lum-uv+vec2(1e-4));
  float nl=fbm(pl+wind+toL*0.40);            // decalage en unites de BRUIT, pas d ecran
  float lit=clamp((dens-nl)*3.4*uRelief+0.42,0.0,1.6);
  vec3 clDark=mix(vec3(0.10,0.12,0.17),vec3(0.30,0.33,0.38),dayW);
  // ── nuit : PAS de soleil qui illumine le nuage -- seulement la lune, faible et froide.
  // clLit "de jour" (0.42,0.47,0.62) reste un ciel diurne timide si on ne fait que le
  // mixer par dayW : a dayW=0 il vaut encore 42-62% de luminosite, un bleu-gris clair,
  // pas une ombre. La nuit un nuage EST une ombre, seule sa face tournee vers la lune
  // recoit un lisere. uNightLit (defaut bas) est ce lisere -- un gain sur clDark, pas
  // un plafond a 60% de blanc.
  // ⚠️ SEULS les nuages colles a la lune
  // recoivent ce lisere -- le reste du ciel, loin de l astre, reste aussi noir que le
  // fond. Un gain UNIFORME sur toute la scene "allume" tous les nuages a la fois, ce qui
  // ne ressemble a rien de reel. On pondere donc par la proximite au point lumineux 'lum'
  // (deja calcule plus haut pour le halo/glow) via 'dl', la meme distance ecran -- falloff
  // large (exp(-dl*1.8)) car un nuage est etendu, pas un point : le halo du disque (glow,
  // exp(-dl*5.5)) est volontairement plus serre que cette retombee sur les nuages.
  float moonNear=exp(-dl*max(uNightSpan,0.1));
  vec3 clLitNight=clDark+vec3(0.14,0.16,0.22)*clamp(uNightLit,0.0,3.0)*moonNear;
  vec3 clLitDay  =vec3(0.98,0.97,0.95);
  vec3 clLit=mix(clLitNight,clLitDay,dayW);
  clLit=mix(clLit,vec3(1.00,0.72,0.48),clamp(duskW*uDusk*0.7,0.0,0.85));
  vec3 cloud=mix(clDark,clLit,clamp(lit,0.0,1.0));
  col=mix(col,cloud,cl*0.94);

  // ── brume d horizon : la profondeur, et le seul truc qui vend la distance ──
  vec3 hazeCol=mix(vec3(0.10,0.13,0.19),vec3(0.72,0.80,0.88),dayW);
  hazeCol=mix(hazeCol,vec3(0.86,0.55,0.36),clamp(duskW*uDusk*0.6,0.0,0.8));
  float hz=clamp(exp(-max(uv.y-hy,0.0)*4.5)*uHaze,0.0,0.95);
  // sous l horizon la brume valait exp(0)=1 : une DALLE pleine en bas de cadre. Tant que
  // l alpha etait uniforme ca ne se voyait pas ; maintenant que le ciel degage est
  // transparent, cette dalle serait le dernier endroit qui masque encore le fond.
  hz*=smoothstep(-0.16,0.01,uv.y-hy);
  col=mix(col,hazeCol,hz);

  // sous l horizon on n est plus dans le ciel : on assombrit, sinon la brume deverse un
  // aplat clair derriere la ville et la silhouette perd son contre-jour.
  col*=mix(1.0,0.62,smoothstep(0.0,-0.40,uv.y-hy));

  // ── grisaille de la condition, puis teinte, puis saturation ───────────────
  float lum0=dot(col,vec3(0.299,0.587,0.114));
  col=mix(col,vec3(lum0)*0.92,clamp(uGrey,0.0,1.0));
  // L astre APRES la grisaille (cf le bloc halo plus haut). Attenue par la couverture
  // nuageuse -- derriere des nuages epais on ne voit qu une tache diffuse -- mais
  // jamais eteint ni noirci. C est ce qui empeche le disque de virer au sombre.
  col+=lumCol*glow*mix(1.0,0.45,clamp(cl,0.0,1.0));
  col+=uTint*(0.6+0.8*dayW);
  float lum1=dot(col,vec3(0.299,0.587,0.114));
  col=mix(vec3(lum1),col,clamp(uSat,0.0,2.0));

  // tramage : un degrade plein cadre sur 8 bits BANDE, toujours.
  col+=(h21(gl_FragCoord.xy+uTime)-0.5)*uGrain*0.012;
  col=max(col,vec3(0.0));

  // ── ALPHA DERIVEE DU CONTENU ──────────────────────────────────────────────
  // Avant : alpha = uOpacity PARTOUT. Donc meme un ciel parfaitement degage posait
  // un voile plein cadre, et le fond du theme (l image de ville cyberpunk) passait
  // a la trappe (meme defaut que reactive_bg).
  // Maintenant : n est opaque que ce que le ciel AJOUTE vraiment -- les nuages, la
  // brume d horizon, le halo de l astre. Ciel degage = alpha 0 = l image passe.
  // uOpacity garde son role, mais devient un maitre-volume et non plus un voile.
  float a=clamp(cl*0.94+hz+glow,0.0,1.0)*clamp(uOpacity,0.0,1.0);

  // ⚠️ LA NUIT, UN NUAGE EST OPAQUE. L alpha ci-dessus derive de la CLARTE du contenu -- excellent de jour,
  // faux de nuit : un nuage nocturne est SOMBRE, donc 'cl' est faible, donc son alpha
  // est faible... et le fond du theme (ville cyberpunk violette) passe A TRAVERS le
  // nuage, qui parait teinte en mauve. Sur fond noir le defaut est invisible.
  // Physiquement un nuage CACHE le ciel qu il soit eclaire ou non : de nuit l alpha
  // doit suivre la COUVERTURE (cl), pas la luminosite. On releve donc l opacite du
  // contenu nuageux a mesure que la nuit tombe, sans toucher au jour (dayW=1 -> a
  // inchange, l image du theme passe comme avant sous un ciel degage).
  float aNight=clamp(cl*1.7+hz+glow,0.0,1.0)*clamp(uOpacity,0.0,1.0);
  a=mix(aNight,a,dayW);

  // ── ...ET LE FOND, REGLABLE A PART ────────────────────────────────────────
  // uOpacity ne pilote que ce que le ciel AJOUTE. uVeil pilote le degrade de fond
  // plein cadre -- l ancien voile, mais devenu son propre bouton.
  //   uVeil=0   -> l image de ville du theme est intacte, on ne voit que nuages+halo
  //   uVeil=1   -> ciel opaque, on retrouve le comportement d avant
  // Compose SOUS le contenu (a + (1-a)*v) et pas en max() : sinon un nuage a 0.3
  // deviendrait TRANSPARENT des que le fond monte a 0.5, au lieu de s y ajouter.
  //
  // ⚠️ PLANCHER NOCTURNE. uVeil est un reglage MANUEL fixe (sky_fond) : a une
  // valeur basse (ex 0.15), un ciel de nuit PEU couvert (cl faible car
  // peu de nuages au-dessus du seuil de couverture) retombe presque entierement
  // sur ce plancher -> le fond du theme domine et la nuit "a des effets mais reste
  // transparente" (une nuit nuageuse est dense et sombre, pas un voile leger). Le ciel DIURNE n a pas ce
  // probleme (le the theme est deja clair). On ajoute donc un plancher qui ne vit
  // QUE la nuit, proportionnel a (1-dayW), AVANT le veil manuel -- il s ajoute a
  // uVeil, il ne le remplace pas, donc sky_fond=0 reste "image intacte" le jour
  // comme prevu.
  float nightFloor=(1.0-dayW)*clamp(uNightFloor,0.0,1.0);
  float bg=clamp(max(uVeil,nightFloor),0.0,1.0);   // pas v tout court : deja pris par la rampe horizon->zenith
  a=a+(1.0-a)*bg;
  gl_FragColor=vec4(col*a,a);   // premultiplie
}
`;

    const P = WNC_GL.prog('sky', VS, FS,
      ['uRes', 'uTime', 'uHorizon', 'uCover', 'uScale', 'uThick', 'uSpeed',
       'uDir', 'uRelief', 'uDusk', 'uHalo', 'uHaze', 'uDepth', 'uSat',
       'uGrain', 'uOpacity', 'uSunAlt', 'uLumX', 'uGrey', 'uTint',
       'uVeil', 'uNightLit', 'uNightFloor', 'uNightSpan'], 'ciel');
    if (!P) return;
    WNC_GL.hold(this);
    this._gl = gl; this._glP = P; this._glU = P.U;
    // Perte de contexte : geree UNE fois pour toutes les couches (WNC_GL -> _glLost /
    // _glRestored). Le canvas du ciel n'est plus jamais remplace : c'est un canvas 2D.

    this._skyT0 = performance.now();
    this._skyLoop();
  }

  // hard=true : demontage VOLONTAIRE (detachement, mode edition, sky off) -> on efface.
  // hard=false : le contexte partage vient d'etre perdu -> on oublie les handles et la
  // derniere image RESTE dans le canvas 2D : le ciel se fige, il ne blanchit pas.
  // v3.2.0 : plus de perte volontaire du contexte ni de remplacement de noeud ici -- le contexte est
  // partage (WNC_GL) et la cible, un canvas 2D, se reutilise telle quelle.
  _skyStop(hard = true) {
    if (this._skyRAF) { cancelAnimationFrame(this._skyRAF); this._skyRAF = null; }
    if (hard) this._glWipe(this._elSkyGl);
    this._gl = null; this._glP = null; this._glU = null;
  }

  // Vide un canvas cible 2D. width=0 rend aussi la memoire ; _w=0 force _fitCanvas a
  // le redimensionner au prochain dessin.
  _glWipe(cv) { if (cv && cv.width) { cv.width = 0; cv._w = 0; } }

  // Appeles par WNC_GL pour TOUTES les cards qui partagent le contexte.
  // Perte : le contexte est mort, il n'y a rien a supprimer -- on oublie les handles.
  // Ciel, lune et aurore gardent leur derniere image (canvas 2D). Le FX est vide par
  // _fxGlStop : sa frame figee recouvrirait le canvas 2D d'effets qui reprend la main.
  _glLost() {
    this._skyStop(false);
    this._fxGlStop(false);
    this._moonGl = null; this._moonP = null; this._moonU = null;
    this._moonTex = null; this._moonSnap = ''; this._moonAuxT = null;
    this._aurStop(false);
  }
  // Restauration : exactement le chemin du rattachement, qui sait deja tout rallumer.
  _glRestored() { if (this.isConnected) this.connectedCallback(); }

  // Position de l'astre. `sun.sun` donne elevation/azimut REELS -- strictement mieux
  // que la sinusoide horaire du banc, qui ignore la saison et la latitude. On ne
  // retombe sur l'horloge que si l'entite manque.
  _skySun() {
    const s = this._hass && this._hass.states[this._config.sun_entity];
    const el = s && Number(s.attributes.elevation);
    if (Number.isFinite(el)) {
      const az = Number(s.attributes.azimuth);
      // azimut 90 = Est -> bord gauche ; 180 = Sud -> centre ; 270 = Ouest -> bord droit
      const x = Number.isFinite(az) ? (az - 90) / 180 : 0.5;
      return { alt: Math.sin(el * Math.PI / 180), x: Math.max(-0.2, Math.min(1.2, x)) };
    }
    const h = new Date().getHours() + new Date().getMinutes() / 60;
    return { alt: Math.sin((h - 6) / 12 * Math.PI),
             x: h >= 6 && h < 18 ? (h - 6) / 12 : (h < 6 ? (h + 6) / 12 : (h - 18) / 12) };
  }

  _skyLoop() {
    const gl = this._gl, cv = this._elSkyGl;
    if (!gl || !cv) { this._skyRAF = null; return; }
    // hors ecran : l'observateur de visibilite (_ensureVisIO) a leve _fxOff. On ne se
    // contente plus de sortir a vide -- on DESARME la boucle. C'est _loopsResume, cote
    // observateur, qui la relance au retour a l'ecran (et lui seul : ne jamais compter
    // sur un autre chemin, une boucle desarmee sans relanceur = ciel fige).
    // Le ResizeObserver sait deja refitter le ciel boucle arretee (section 7quater).
    if (this._fxOff) { this._skyRAF = null; return; }
    this._skyRAF = requestAnimationFrame(() => this._skyLoop());
    // onglet cache : rAF est deja suspendu par le navigateur, on garde la boucle armee.
    if (document.hidden) return;
    const now = performance.now();
    // 30 fps suffit largement pour un ciel qui derive ; 15 sur iPad/low-power.
    const step = WNC_IS_LOW_POWER ? 66 : 33;
    if (this._skyLast && now - this._skyLast < step) return;
    this._skyLast = now;

    if (!this._fitCanvas(cv)) return;
    // contexte partage : begin() pose viewport + blend et EFFACE (sans ce clear les
    // frames s'accumuleraient -- lavis rose sature).
    if (WNC_GL.begin(cv.width, cv.height) !== gl) return;
    WNC_GL.use(this._glP);
    const c = this._config, U = this._glU, t = (now - this._skyT0) / 1000;
    const K = WeatherNeonCardWebgl.SKY_COND[this._skyCond] ||
              WeatherNeonCardWebgl.SKY_COND['partlycloudy'];
    const sun = this._skySun();
    // ⚠️ LA NUIT SE MESURE, ELLE NE SE CALCULE PAS. La card SAIT deja qu il
    // fait nuit -- `_isNight`, verdict du capteur de luminosite avec hysterese, c est lui
    // qui fait apparaitre la lune. Le ciel GL, lui, refaisait sa propre ephemeride dans
    // son coin a partir de sun.elevation : deux sources de verite pour la meme question,
    // et un ciel qui pouvait rester diurne alors que la lune etait affichee.
    // On force donc l altitude vue par le shader sous l horizon des que le capteur dit
    // nuit. On ne la remplace pas par une constante : la vraie altitude continue de
    // piloter la POSITION de l astre et la profondeur du crepuscule ; on la borne
    // seulement pour que 'il fait nuit dehors' implique 'il fait nuit dans la card'.
    const alt = this._isNight ? Math.min(sun.alt, -0.05) : sun.alt;
    // meme illumination lunaire que le disque texture (moon_shader.py) -- pas un
    // second calcul independant. dayW recycle EXACTEMENT la formule du shader
    // (smoothstep(-0.02,0.30,alt)) pour que moonGain=1 pile quand le halo redevient
    // celui du soleil : la phase n'a aucun sens tant que l'astre affiche est le soleil.
    const dayW = Math.min(1, Math.max(0, (alt + 0.02) / 0.32));
    const moonGain = 1 - (1 - this._aurMoonLit()) * (1 - dayW);

    gl.uniform2f(U.uRes, cv.width, cv.height);
    gl.uniform1f(U.uTime, t);
    gl.uniform1f(U.uHorizon, c.sky_horizon);
    gl.uniform1f(U.uCover, K.cover * c.sky_couverture);   // gain x condition
    gl.uniform1f(U.uScale, c.sky_echelle);
    gl.uniform1f(U.uThick, c.sky_epaisseur);
    gl.uniform1f(U.uSpeed, c.sky_vitesse);
    gl.uniform1f(U.uDir, c.sky_direction);
    gl.uniform1f(U.uRelief, c.sky_relief);
    // Le crepuscule s eteint AVEC le capteur, pas avec l altitude. duskW =
    // exp(-alt*alt*7) est une cloche en sin(elevation) : a -7.8 deg elle vaut
    // encore 0.88, et il faudrait -33 deg pour la fermer -- l horizon restait
    // donc peint 75% orange TOUTE la nuit. On ne touche pas a alt (il
    // pilote dayW, le halo, la position de l astre) : on coupe le seul uniform
    // qui ne sert QU AU crepuscule. Le vrai crepuscule -- capteur encore au-
    // dessus du seuil, soleil juste sous l horizon -- garde sa bande orangee.
    // Rampe : _isNight bascule d un coup (hysterese du capteur), le ciel perdrait
    // son orange en UNE frame. On glisse sur ~8 s. Etat local au rendu, jamais
    // persiste : au montage il part deja a la bonne valeur, pas de fondu parasite.
    const duskTarget = this._isNight ? 0 : 1;
    if (this._duskEase === undefined) this._duskEase = duskTarget;
    else {
      const dDt = Math.min(0.1, Math.max(0, t - (this._duskLast || t)));
      this._duskEase += (duskTarget - this._duskEase) * Math.min(1, dDt / 8);
    }
    this._duskLast = t;
    gl.uniform1f(U.uDusk, c.sky_crepuscule * this._duskEase);
    gl.uniform1f(U.uHalo, c.sky_halo * moonGain);
    gl.uniform1f(U.uHaze, K.haze * c.sky_brume);          // gain x condition
    gl.uniform1f(U.uDepth, c.sky_profondeur);
    gl.uniform1f(U.uSat, c.sky_saturation);
    gl.uniform1f(U.uGrain, c.sky_grain);
    gl.uniform1f(U.uOpacity, c.sky_opacite);
    gl.uniform1f(U.uVeil, c.sky_fond);
    gl.uniform1f(U.uNightLit, c.sky_nuit_reflet * moonGain);
    gl.uniform1f(U.uNightFloor, c.sky_nuit_plancher);
    gl.uniform1f(U.uNightSpan, c.sky_nuit_portee);
    // ATTENTION : `alt` CORRIGE, pas `sun.alt` brut. Le bloc ci-dessus borne l altitude
    // sous l horizon des que le capteur de luminosite dit nuit -- mais la valeur
    // n arrivait jamais au shader, qui recevait l ephemeride brute. Or c est uSunAlt
    // qui pilote TOUTE la palette cote GLSL (dayW zenith/horizon, duskW crepuscule, et
    // le basculement soleil->lune via smoothstep(-0.16,0.06,alt)) : la lune s affichait
    // sur un ciel encore diurne. Le correctif etait ecrit, il n etait pas cable.
    // NB : gen_sky_bench.py et gen_sun_bench.py envoyaient DEJA `alt` corrige -- le banc
    // ne pouvait donc pas montrer ce defaut, seule la vraie card l avait.
    gl.uniform1f(U.uSunAlt, alt);
    gl.uniform1f(U.uLumX, sun.x);
    gl.uniform1f(U.uGrey, K.grey);
    gl.uniform3f(U.uTint, K.tint[0], K.tint[1], K.tint[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    WNC_GL.blit(cv);
  }

  // ══════════════════════════════════════════════════════════════════════════
  //    EFFETS METEO WebGL (post-process)
  //    Shader : .preview-tooling/weather-neon-card-webgl/fx_shader.py
  //    ⚠️ NE PAS editer le GLSL ici : ce fichier est GENERE.
  //
  //    Principe : le canvas 2D existant (.wfxmain) reste
  //    la SOURCE -- pluie/vent/brouillard/eclair continuent d'y etre peints par
  //    _fxTick, inchanges. Chaque frame on l'uploade en texture (uSharp) plus une
  //    copie floutee (uBlur), et UNE passe fullscreen applique les effets. L'orage
  //    traverse donc tel quel : il est dans la texture, pas dans le shader.
  //
  //    Ni framebuffer ni texture flottante : RGBA/UNSIGNED_BYTE uniquement, c'est
  //    ce qui fait tenir l'effet dans le WebView Android de l'app HA (cf
  //    ha-responsive-cards : pas d'OES_texture_float la-bas).
  // ══════════════════════════════════════════════════════════════════════════

  _fxGlInit() {
    const cv = this._elFxGl;
    if (!cv || this._fxGl) return;
    const gl = WNC_GL.get();     // v3.2.0 : contexte partage
    if (!gl) return;            // pas de WebGL : le canvas 2D reste visible, rendu d'avant

    // 4 unites : 0 scene nette, 1 scene floutee (buee), 2 carte de givre, 3 encre
    // (la scene AVANT effets, que le givre lit pour laisser transparaitre le texte).
    const mkTex = (unit) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    };
    this._fxTex = [mkTex(0), mkTex(1), mkTex(2), mkTex(3)];

    // canvas hors-ecran pour la version floutee. Un SEUL blur pour tout le canvas :
    // surtout pas un ctx.filter par trait (rendu headless pendu).
    this._fxBlurCv = document.createElement('canvas');

    WNC_GL.hold(this);
    this._fxGl = gl;
    this._fogFboInit(gl);
    this._snowFboInit(gl);
    this.setAttribute('fxgl', '');          // masque le canvas 2D (CSS :host([fxgl]))
    // perte de contexte : geree par WNC_GL (_glLost / _glRestored).
  }

  // ── FBO BROUILLARD ─────────────────────────────────────────────────────────
  //    Un FBO couleur RGBA8 (pas de depth/stencil -- meme contrainte que les 4
  //    textures voisines : RGBA/UNSIGNED_BYTE uniquement pour rester dans le
  //    WebView Android de l'app HA, cf commentaire au-dessus de _fxGlInit).
  //    checkFramebufferStatus() une fois a l'init : si ca echoue (GPU/driver
  //    exotique), this._fogFbo reste null et le brouillard retombe sur le seul
  //    voile plat FX_FOG existant -- jamais d'ecran noir pour un FBO manquant.
  _fogFboInit(gl) {
    this._fogFbo = null; this._fogFboTex = null; this._fogW = 0; this._fogH = 0;
    const fbo = gl.createFramebuffer();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return; }
    this._fogFbo = fbo; this._fogFboTex = tex;

    // buffer STATIQUE : N nappes x 6 sommets (2 triangles), chaque sommet porte son
    // coin (-1..1) + son uv (0..1) + une graine d'instance (aRnd) commune aux 6
    // sommets d'une meme nappe -- c'est elle qui fait tourner/vivre la nappe entiere
    // ensemble dans le vertex shader, sans instancing.
    const N = (this._config && this._config.fogx_count) || WeatherNeonCardWebgl.FOG_N;
    const CORNERS = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1],
                      [-1, -1, 0, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
    const verts = new Float32Array(N * 6 * 7);   // aCorner(2) aUv(2) aRnd(3)
    let o = 0;
    for (let i = 0; i < N; i++) {
      const r0 = Math.random(), r1 = Math.random(), r2 = Math.random();
      for (const [cx, cy, ux, uy] of CORNERS) {
        verts[o++] = cx; verts[o++] = cy; verts[o++] = ux; verts[o++] = uy;
        verts[o++] = r0; verts[o++] = r1; verts[o++] = r2;
      }
    }
    const vbuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    this._fogBuf = vbuf; this._fogCount = N * 6;

    const P = WNC_GL.prog('fog', WeatherNeonCardWebgl.FOG_VS, WeatherNeonCardWebgl.FOG_FS,
                          WeatherNeonCardWebgl.FOG_UNAMES, 'fog');
    if (!P) return;
    const pr = P.pr;
    this._fogProg = { pr, U: P.U,
      aCorner: gl.getAttribLocation(pr, 'aCorner'),
      aUv: gl.getAttribLocation(pr, 'aUv'),
      aRnd: gl.getAttribLocation(pr, 'aRnd') };

    // texture de puff : fBm sur canvas, verbatim du banc (makePuff) -- generee UNE FOIS
    // (statique, pas de bruit anime) et uploadee comme n'importe quelle texture 2D.
    // uTex absent de FOG_UNAMES == sampler reste sur l'unite 0 (silencieux, pas d'erreur
    // GL) == feedback-loop avec la texture de scene : garder uTex dans FOG_UNAMES.
    const puffTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, puffTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    // contexte PARTAGE : FLIP_Y peut etre reste a true (fx, lune). Ce upload comptait
    // sur les valeurs par defaut d'un contexte neuf -- on les pose.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this._fogMakePuffTex(192));
    this._fogPuffTex = puffTex;
  }

  // fBm (5 octaves, bruit de valeur) sur un canvas NxN, alpha nul au bord et zones a
  // zero DUR a l'interieur -- casse la symetrie radiale parfaite d'un smoothstep.
  // Fonction makePuff, elle-meme un repli du
  // sketch ykob/sketch-threejs (fog.fs echantillonne une vraie texture PNG, inaccessible
  // ici -- meme mecanisme : alpha texture, pas gradient radial).
  _fogMakePuffTex(N) {
    const h2 = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };
    const vn = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
      const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      return h2(i, j) * (1 - u) * (1 - v) + h2(i + 1, j) * u * (1 - v) + h2(i, j + 1) * (1 - u) * v + h2(i + 1, j + 1) * u * v;
    };
    const fbm = (x, y) => { let s = 0, a = 0.5, f = 1; for (let o = 0; o < 5; o++) { s += a * vn(x * f, y * f); f *= 2; a *= 0.5; } return s; };
    const c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d'), img = x.createImageData(N, N), d = img.data;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = i / N * 2 - 1, v = j / N * 2 - 1;
      const r = Math.sqrt(u * u + v * v);
      let fall = Math.max(0, 1 - r); fall *= fall;
      const n = fbm(i / N * 4.5, j / N * 4.5);
      const a = Math.max(0, n * 1.5 - 0.32) * fall;
      const k = (j * N + i) * 4;
      d[k] = 255; d[k + 1] = 255; d[k + 2] = 255; d[k + 3] = Math.min(255, a * 255 * 2.2) | 0;
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  // Rend les nappes dans this._fogFbo (additif ONE,ONE sur fond transparent), puis
  // restaure viewport + blend du quad vitre. Appelee par _fxGlDraw avant useProgram(G.pr).
  _fogFboDraw(gl, now, cvW, cvH, c, level) {
    if (!this._fogFbo || !this._fogProg) return;
    if (this._fogW !== cvW || this._fogH !== cvH) {
      gl.bindTexture(gl.TEXTURE_2D, this._fogFboTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cvW, cvH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this._fogW = cvW; this._fogH = cvH;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._fogFbo);
    gl.viewport(0, 0, cvW, cvH);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE);   // additif pur

    const P = this._fogProg;
    gl.useProgram(P.pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._fogBuf);
    const stride = 7 * 4;
    gl.enableVertexAttribArray(P.aCorner);
    gl.vertexAttribPointer(P.aCorner, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(P.aUv);
    gl.vertexAttribPointer(P.aUv, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(P.aRnd);
    gl.vertexAttribPointer(P.aRnd, 3, gl.FLOAT, false, stride, 16);

    // Reglages : count/size/opacity/speed/
    // spin/hue/blink/ground en config fogx_*, level = maitre-volume (fogLevelFbo).
    const U = P.U;
    if (U.uRes != null) gl.uniform2f(U.uRes, cvW, cvH);
    if (U.uTime != null) gl.uniform1f(U.uTime, now / 1000);
    if (U.uSpin != null) gl.uniform1f(U.uSpin, c.fogx_spin);
    if (U.uSize != null) gl.uniform1f(U.uSize, c.fogx_size);
    if (U.uSpeed != null) gl.uniform1f(U.uSpeed, c.fogx_speed);
    if (U.uGround != null) gl.uniform1f(U.uGround, c.fogx_ground);
    if (U.uHue != null) gl.uniform1f(U.uHue, c.fogx_hue);
    if (U.uBlink != null) gl.uniform1f(U.uBlink, c.fogx_blink);
    if (U.uOpacity != null) gl.uniform1f(U.uOpacity, c.fogx_opacity * level);
    if (U.uTex != null) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this._fogPuffTex);
      gl.uniform1i(U.uTex, 0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, this._fogCount);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cvW, cvH);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // restaure la convention du quad vitre
  }

  // ── NEIGE GL_POINTS (v3.3.0) ───────────────────────────────────────────────
  //    Portage du banc weather_snow_points_bench (shader-program de Bojan Sehovac,
  //    codepen GPwXxq). Points semes DANS le cadre ; la profondeur n'est qu'un
  //    DIVISEUR (taille/z, chute/z, vent/z) -- un lointain est petit, lent ET peu
  //    deporte. Rendus dans un FBO a part (meme patron que _fogFboInit), puis poses
  //    SOUS la vitre par le shader FX (#define FX_SNOW). Tout-ou-rien : _snowFbo n'est
  //    pose qu'a la toute fin, quand programme, FBO, buffer et textures sont la --
  //    sinon _snowGlOn() reste faux et la neige 2D prend le relais.
  _snowFboInit(gl) {
    this._snowFbo = null; this._snowFboTex = null; this._snowProg = null;
    this._snowBuf = null; this._snowTex = null; this._snowW = 0; this._snowH = 0;
    const P = WNC_GL.prog('snow', WeatherNeonCardWebgl.SNOW_VS, WeatherNeonCardWebgl.SNOW_FS,
                          WeatherNeonCardWebgl.SNOW_UNAMES, 'neige');
    if (!P) return;
    const pr = P.pr;
    const prog = { pr, U: P.U,
      aSeed: gl.getAttribLocation(pr, 'aSeed'), aSpeed: gl.getAttribLocation(pr, 'aSpeed'),
      aRnd: gl.getAttribLocation(pr, 'aRnd'), aSize: gl.getAttribLocation(pr, 'aSize') };
    if (prog.aSeed < 0 || prog.aSpeed < 0 || prog.aRnd < 0 || prog.aSize < 0) return;

    const fbo = gl.createFramebuffer();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return; }

    // buffer STATIQUE entrelace, 9 flottants par flocon : aSeed(3) aSpeed(3) aRnd(2)
    // aSize(1). Semis verbatim du banc (seedFlakes). Le compte dessine est un PREFIXE
    // du buffer (drawArrays(0, n)) : equivalent au filtre de rang du banc, sans
    // envoyer 5000 sommets pour en jeter les trois quarts dans le vertex shader.
    const N = WeatherNeonCardWebgl.SNOW_MAX;
    const d = new Float32Array(N * 9);
    for (let i = 0, o = 0; i < N; i++) {
      d[o++] = Math.random();                        // x ecran
      d[o++] = Math.random();                        // y ecran
      d[o++] = Math.pow(Math.random(), 0.75);        // plan (biais vers l'avant)
      d[o++] = Math.random() * 0.45;                 // chute propre
      d[o++] = 0.25 + Math.random() * 0.85;          // frequence du ballant
      d[o++] = 0.55 + Math.random() * 0.9;           // prise au vent
      d[o++] = 0.015 + Math.random() * 0.055;        // amplitude du ballant
      d[o++] = Math.random();                        // phase de rotation
      d[o++] = 0.45 + Math.random() * 0.95;          // taille
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);

    // deux textures du MEME flocon, nette et hors focus, melangees selon z (bokeh).
    // Contexte PARTAGE : on pose FLIP_Y / PREMULTIPLY au lieu de compter sur les
    // valeurs d'un contexte neuf (cf _fogFboInit).
    const mk = (src) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      return t;
    };
    const sharp = this._snowMakeFlake(96);
    // UN seul ctx.filter, sur le flocon entier (jamais un filter par trait : rendu
    // headless pendu -- cf _fxBlurCv).
    const soft = document.createElement('canvas'); soft.width = soft.height = 96;
    const sx = soft.getContext('2d');
    if ('filter' in sx) sx.filter = 'blur(7px)';   // Safari ancien : pas de filter -> net
    sx.drawImage(sharp, 0, 0);
    this._snowTex = [mk(sharp), mk(soft)];

    // plafond materiel de gl_PointSize : 64 sur certains GPU mobiles, 1024 ailleurs.
    const r = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
    this._snowPtMax = (r && r[1]) || 64;
    this._snowRM = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    this._snowBuf = buf; this._snowProg = prog;
    this._snowFboTex = tex; this._snowFbo = fbo;   // EN DERNIER : rend _snowGlOn() vrai
  }

  // Le flocon du banc (makeFlake) : un noyau lumineux avec un simple SOUVENIR de
  // branches. Une etoile nette lit « emoji ». Blanc pur : la teinte est dans le shader.
  _snowMakeFlake(N) {
    const c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d'), R = N * 0.40;
    x.translate(N / 2, N / 2);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, R * 1.25);
    g.addColorStop(0, 'rgba(255,255,255,.95)');
    g.addColorStop(0.18, 'rgba(255,255,255,.62)');
    g.addColorStop(0.50, 'rgba(255,255,255,.20)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, R * 1.25, 0, 6.284); x.fill();
    x.strokeStyle = 'rgba(255,255,255,.42)'; x.lineCap = 'round';
    for (let a = 0; a < 6; a++) {
      x.save(); x.rotate(a * Math.PI / 3);
      x.lineWidth = N * 0.045;
      x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -R * 0.92); x.stroke();
      x.lineWidth = N * 0.030;
      x.beginPath(); x.moveTo(0, -R * 0.50); x.lineTo(-R * 0.24, -R * 0.70); x.stroke();
      x.beginPath(); x.moveTo(0, -R * 0.50); x.lineTo(R * 0.24, -R * 0.70); x.stroke();
      x.restore();
    }
    return c;
  }

  // Rend les flocons dans this._snowFbo (premultiplie, ONE / ONE_MINUS_SRC_ALPHA :
  // la neige COUVRE, elle n'additionne pas), sur TOUTE la card. Appelee par
  // _fxGlDraw avant useProgram(G.pr) ; restaure FBO, viewport et blend en sortant.
  _snowFboDraw(gl, now, cvW, cvH, c) {
    const P = this._snowProg;
    if (this._snowW !== cvW || this._snowH !== cvH) {
      gl.bindTexture(gl.TEXTURE_2D, this._snowFboTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cvW, cvH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this._snowW = cvW; this._snowH = cvH;
    }

    // Horloge PROPRE, avancee par dt et bouclee a 1 h : uTime*chute dans un mod()
    // perd sa precision float32 au bout de quelques jours (tablette murale) -- les
    // flocons se mettraient a sautiller. Le bouclage est INVISIBLE : SNOW_VS arrondit
    // chaque vitesse (chute, ballant, rotation) pour qu'une heure en contienne un
    // nombre entier de cycles -- 3600 ici = SNOW_P la-bas, les deux vont ensemble.
    // dt plafonne a 0,1 s : a 15 fps (low power) un plafond a 0,05 ralentirait la neige.
    const dt = Math.min(0.1, Math.max(0, (now - (this._snowLast || now)) / 1000));
    this._snowLast = now;
    const w = this._snowWind || (this._snowWind = { cur: 0, force: 0, target: 0, tmr: 0 });
    let t = 9;                                   // reduced-motion : image figee (banc)
    if (!this._snowRM) {
      t = this._snowT = ((this._snowT || 0) + dt) % 3600;
      // vent : une RAFALE qui s'installe, passe par zero et s'inverse (banc stepWind).
      // Sans passage par zero la neige part en travers en permanence.
      w.tmr -= dt;
      if (w.tmr <= 0) { w.tmr = 2.5 + Math.random() * 5; w.target = (Math.random() * 2 - 1) * c.fx_neige_vent; }
      w.force += (w.target - w.force) * Math.min(1, dt * 0.9);
      w.cur += w.force * dt;
    }

    // La card est une DECOUPE du banc (700x500) mise a sa largeur. Les points vivent
    // en espace clip : sans correction, les flocons du banc se tasseraient dans une
    // card plus plate (sur la seule bande hero 560x118 : 72 % couverts =
    // blizzard) et y tomberaient trop lentement en px/s.
    // K = forme du banc / forme de la card. K >= 1 (cas normal, card plate) : la scene
    // du banc est etiree en y de K et rognee -- meme nombre, meme vitesse, meme
    // recurrence qu'au banc, chaque flocon n'est visible qu'une fraction 1/K de son
    // tour. K < 1 (card plus haute que le banc) : on ne peut pas rogner, on densifie
    // (nombre /K) et on ralentit en clip (chute xK). Taille et lateral suivent deja la
    // largeur (uPx ; clip x = la largeur dans les deux cas). Pas de reduction
    // low-power : le banc n'en a pas, et le cout est dans le remplissage des gros
    // bokeh (deja a DPR 1 en low-power), pas dans le nombre de sommets.
    const K = (5 / 7) / Math.max(cvH / cvW, 0.02);
    let n = Math.round(c.fx_neige_nb * c.fx_neige * (this._fxSnowLvl || 0) / Math.min(K, 1));
    n = Math.max(0, Math.min(WeatherNeonCardWebgl.SNOW_MAX, n));

    gl.bindFramebuffer(gl.FRAMEBUFFER, this._snowFbo);
    gl.viewport(0, 0, cvW, cvH);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (n > 0) {
      gl.useProgram(P.pr);
      gl.bindBuffer(gl.ARRAY_BUFFER, this._snowBuf);
      const S = 9 * 4;
      gl.enableVertexAttribArray(P.aSeed);  gl.vertexAttribPointer(P.aSeed, 3, gl.FLOAT, false, S, 0);
      gl.enableVertexAttribArray(P.aSpeed); gl.vertexAttribPointer(P.aSpeed, 3, gl.FLOAT, false, S, 12);
      gl.enableVertexAttribArray(P.aRnd);   gl.vertexAttribPointer(P.aRnd, 2, gl.FLOAT, false, S, 24);
      gl.enableVertexAttribArray(P.aSize);  gl.vertexAttribPointer(P.aSize, 1, gl.FLOAT, false, S, 32);

      // programme PARTAGE : tous les uniforms a chaque passe (cf WNC_GL.prog)
      const U = P.U;
      const u1 = (k, v) => { if (U[k] != null) gl.uniform1f(U[k], v); };
      // taille proportionnelle a la LARGEUR, comme au banc (canvas de 700 px) : la
      // card est une tuile, le flocon garde la meme part de la scene.
      const px = cvW / 700;
      u1('uTime', t);                   u1('uWind', w.cur);
      u1('uGravity', c.fx_neige_grav);  u1('uSize', c.fx_neige_taille);
      u1('uSway', c.fx_neige_balanc);   u1('uDepth', Math.max(0.01, c.fx_neige_prof));
      u1('uFade', c.fx_neige_fondu);    u1('uTint', c.fx_neige_teinte);
      u1('uBokeh', c.fx_neige_bokeh);   u1('uPx', px);
      u1('uFallK', Math.min(K, 1));    u1('uYK', Math.max(K, 1));
      u1('uMaxPt', Math.min(220 * Math.max(1, px), this._snowPtMax));
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this._snowTex[0]);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this._snowTex[1]);
      if (U.uTex != null) gl.uniform1i(U.uTex, 0);
      if (U.uSoft != null) gl.uniform1i(U.uSoft, 1);

      gl.drawArrays(gl.POINTS, 0, n);

      gl.disableVertexAttribArray(P.aSeed); gl.disableVertexAttribArray(P.aSpeed);
      gl.disableVertexAttribArray(P.aRnd);  gl.disableVertexAttribArray(P.aSize);
      gl.activeTexture(gl.TEXTURE0);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cvW, cvH);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  // meme contrat que _skyStop : hard=false quand le contexte partage est perdu.
  // La cible est videe DANS LES DEUX CAS : figee, elle recouvrirait le canvas 2D
  // d'effets qui redevient visible (retrait de [fxgl]) -> double rendu.
  _fxGlStop(hard = true) {
    const gl = this._fxGl;
    this.removeAttribute('fxgl');           // le 2D redevient visible : jamais d'ecran vide
    this._glWipe(this._elFxGl);
    if (gl && hard && !gl.isContextLost()) {
      // programmes et triangle : partages (WNC_GL), on ne supprime que le PROPRE a la card
      for (const t of (this._fxTex || [])) gl.deleteTexture(t);
      if (this._fogBuf) gl.deleteBuffer(this._fogBuf);
      if (this._fogFboTex) gl.deleteTexture(this._fogFboTex);
      if (this._fogPuffTex) gl.deleteTexture(this._fogPuffTex);
      if (this._fogFbo) gl.deleteFramebuffer(this._fogFbo);
      if (this._snowBuf) gl.deleteBuffer(this._snowBuf);
      if (this._snowFboTex) gl.deleteTexture(this._snowFboTex);
      for (const t of (this._snowTex || [])) gl.deleteTexture(t);
      if (this._snowFbo) gl.deleteFramebuffer(this._snowFbo);
    }
    this._fxGl = null;
    this._fxTex = null; this._fxBlurCv = null; this._fxPlateCv = null;
    this._fxGrad = null; this._fxGradCss = null;
    // textures neuves au prochain init : forcer le re-upload de la mixmap ET de la
    // clairiere (cette derniere n'etait pas invalidee -> encre vide apres un re-init)
    this._fxMixUp = null; this._fxInkUp = null;
    this._fogFbo = null; this._fogFboTex = null; this._fogProg = null;
    this._fogBuf = null; this._fogW = 0; this._fogH = 0; this._fogPuffTex = null;
    this._snowFbo = null; this._snowFboTex = null; this._snowProg = null;
    this._snowBuf = null; this._snowTex = null; this._snowW = 0; this._snowH = 0;
  }

  // OUVRE/FERME le contexte FX selon un BESOIN REEL.
  // _fxGlDraw savait deja qu'il n'avait rien a faire (sa garde ligne 1 teste exactement
  // ce predicat) -- mais il l'apprenait APRES l'ouverture du contexte. On remonte donc
  // le test au niveau de la creation : par beau temps, plus aucun contexte FX.
  // La bascule s'appuie sur _fxGlStop/_fxGlInit, tous deux deja eprouves par la perte
  // et la restauration de contexte (le chemin le plus risque, et il est deja couvert) :
  // on ne cree pas de machinerie neuve, on reutilise celle qui tient deja.
  // Surcharge -webgl : la variante de base ne connait que le canvas 2D d'effets ;
  // ici il y a en plus le ciel, dont la boucle se desarme aussi hors ecran.
  _loopsResume() {
    if (this._elFxCv) this._ensureFxLoop();
    if (this._gl && this._elSkyGl && !this._skyRAF) { this._skyLast = 0; this._skyLoop(); }
  }

  _fxGlEnsure() {
    if (!this._fxCapable) { if (this._fxGl) this._fxGlStop(); return; }
    const A = this._fxActive();
    const need = A.rain || A.fog || A.wind || A.frost || A.heat || A.snow;
    if (need && !this._fxGl) this._fxGlInit();
    // /!\ Fermer sur `!need` UNIQUEMENT. Surtout pas sur "hors ecran" : le contexte
    // serait detruit/recree a chaque scroll -- couteux, et c'est precisement le chemin
    // qui produisait des ecrans noirs. Hors ecran, on cesse de DESSINER (_fxOff), on ne
    // demonte pas.
    else if (!need && this._fxGl) this._fxGlStop();
  }

  // Un programme PAR COMBINAISON d'effets (#define) : pas un shader unique a cinq
  // branches mortes. Cache par cle, sinon on recompilerait a chaque changement de temps.
  _fxProgram(key, defs) {
    const head = defs.map(d => '#define ' + d).join('\n') + '\n';
    return WNC_GL.prog('fx:' + key, WeatherNeonCardWebgl.FX_VS,
                       head + WeatherNeonCardWebgl.FX_FS, WeatherNeonCardWebgl.FX_UNAMES, 'fx');
  }

  // Quels effets sont actifs, d'apres la meteo courante. C'est ici que la card
  // decide -- le shader ne fait qu'executer.
  _fxActive() {
    const c = this._config;
    return {
      rain:  (this._rainLevel || 0) > 0 && c.fx_pluie > 0,
      fog:   (this._fogLevel  || 0) > 0 && c.fx_brouillard > 0,
      wind:  !!this._windOn && c.fx_vent_warp > 0,
      frost: !!this._frostOn && c.fx_givre > 0,
      heat:  !!this._fxHeatOn && c.fx_chaleur > 0,
      snow:  (this._fxSnowLvl || 0) > 0 && c.fx_neige > 0,
    };
  }

  // LE predicat « neige GL dessinee cette frame ». Partage par la boucle FX (qui saute
  // alors la neige 2D) et par _fxGlDraw (qui ajoute FX_SNOW) : deux tests differents
  // donneraient double neige ou pas de neige. FBO incomplet -> faux -> repli 2D, qui
  // passe par la texture de scene.
  _snowGlOn() {
    return !!(this._fxGl && this._snowFbo && this._snowProg && this._fxActive().snow);
  }

  // ======================================================================
  //    PLAQUE DE FOND (pluie sur vitre)
  //
  //    Une goutte est une LENTILLE : elle courbe ce qu'il y a DERRIERE elle. Or la
  //    seule source du post-process etait `.wfxmain`, le canvas d'effets, qui est
  //    majoritairement TRANSPARENT (il ne porte que l'averse, ni le ciel ni la card).
  //    La ou il est vide, rgb=0 : une goutte y serait noire, d'ou le pansement
  //    gris-bleu du shader. Une goutte sans fond ne peut pas etre une lentille.
  //
  //    On reconstitue donc ici le VRAI arriere-plan : tout ce qui vit SOUS le calque
  //    GL (z-index 0), dans son ordre de composition -- fond de card, degrade .wsky,
  //    ciel WebGL, aurore en `screen` -- puis l'averse par-dessus. La plaque est
  //    OPAQUE, ce qui neutralise mecaniquement le pansement gris (sup = drop - 1 = 0)
  //    et rend le calque GL exactement equivalent a ce qu'il recouvre.
  //
  //    /!\ Elle ne contient QUE le z0. La lune, le faisceau, les etoiles CSS et les
  //    textes sont AU-DESSUS de .wfxgl : les peindre ici les dessinerait deux fois.
  // ======================================================================
  _fxPlate(src) {
    let p = this._fxPlateCv;
    if (!p) p = this._fxPlateCv = document.createElement('canvas');
    if (p.width !== src.width || p.height !== src.height) {
      p.width = src.width; p.height = src.height;
    }
    const g = p.getContext('2d');
    const W = p.width, H = p.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;

    // 1. le fond du theme. Peint sur un opaque d'abord : --ha-card-background est
    //    souvent semi-transparent, et une plaque a alpha<1 rouvrirait le trou.
    g.fillStyle = '#12141e';
    g.fillRect(0, 0, W, H);
    g.fillStyle = this._fxCardBg();
    g.fillRect(0, 0, W, H);

    // 2. le degrade atmospherique .wsky (transparent si reactive_bg est off)
    const gr = this._fxSkyGrad(g, W, H);
    if (gr) { g.fillStyle = gr; g.fillRect(0, 0, W, H); }

    // 3. le ciel WebGL (nuages, halo, crepuscule). Son canvas est un canvas 2D (v3.2.0)
    //    qui garde son image : ce drawImage est licite hors de la frame du ciel.
    const sk = this._elSkyGl;
    if (this._gl && sk && sk.width) { try { g.drawImage(sk, 0, 0, W, H); } catch (e) {} }

    // 4. l'aurore : purement emissive, comme son mix-blend-mode:screen
    const au = this._elAurGl;
    if (this._aurGl && au && au.width && this.hasAttribute('aurgl')) {
      g.globalCompositeOperation = 'screen';
      try { g.drawImage(au, 0, 0, W, H); } catch (e) {}
      g.globalCompositeOperation = 'source-over';
    }

    // 5. l'averse en dernier : un peu de pluie derriere la vitre,
    //    donc les traits tombent DANS la texture et les gouttes les devient.
    g.drawImage(src, 0, 0, W, H);
    return p;
  }

  // Couleur de fond effective de la ha-card. getComputedStyle force un recalcul de
  // style : on ne le refait pas 30 fois par seconde, 2 s suffisent pour rattraper
  // un changement de theme.
  _fxCardBg(now) {
    const t = (now || performance.now());
    if (this._fxBgCol && t - (this._fxBgT || 0) < 2000) return this._fxBgCol;
    let c = '';
    try { c = getComputedStyle(this._elCard).backgroundColor; } catch (e) {}
    if (!c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)') c = 'rgb(18,20,30)';
    this._fxBgT = t;
    return (this._fxBgCol = c);
  }

  // `linear-gradient(160deg,#1c2430 0%,...)` -> CanvasGradient. Une seule forme a
  // couvrir : toutes les entrees de la table SKY sont ecrites comme ca, en HEX
  // (d'ou le split sur ',' -- il casserait sur un rgba(), qu'on n'utilise pas ici).
  _fxSkyGrad(g, W, H) {
    const css = this._skyCss;
    if (!css || css.indexOf('linear-gradient') !== 0) return null;
    if (this._fxGradCss !== css || this._fxGradW !== W || this._fxGradH !== H) {
      this._fxGradCss = css; this._fxGradW = W; this._fxGradH = H;
      this._fxGrad = null;
      const m = /^linear-gradient\(\s*(-?[0-9.]+)deg\s*,(.*)\)$/.exec(css.trim());
      if (!m) return null;
      // angle CSS : 0deg = vers le HAUT, sens horaire. La ligne passe par le centre
      // et sa longueur est |W.sin a| + |H.cos a| (sinon les stops sont decales).
      const a = parseFloat(m[1]) * Math.PI / 180;
      const dx = Math.sin(a), dy = -Math.cos(a);
      const L = Math.abs(W * dx) + Math.abs(H * dy);
      const gr = g.createLinearGradient(W / 2 - dx * L / 2, H / 2 - dy * L / 2,
                                        W / 2 + dx * L / 2, H / 2 + dy * L / 2);
      const st = m[2].split(',');
      for (let i = 0; i < st.length; i++) {
        const f = st[i].trim().split(/\s+/);
        const pos = f[1] ? parseFloat(f[1]) / 100 : i / Math.max(1, st.length - 1);
        try { gr.addColorStop(Math.min(1, Math.max(0, pos)), f[0]); } catch (e) { return null; }
      }
      this._fxGrad = gr;
    }
    return this._fxGrad;
  }

  _fxGlDraw(now) {
    const gl = this._fxGl, cv = this._elFxGl, src = this._elFxCv;
    if (!gl || !cv || !src || !src._w) return;
    const c = this._config;
    const A = this._fxActive();
    if (!A.rain && !A.fog && !A.wind && !A.frost && !A.heat && !this._snowGlOn()) {
      // rien a post-traiter : on efface le GL et on laisse passer le canvas 2D nu
      // (l'orage seul, par exemple, n'a aucun effet GL et doit rester net).
      if (this._fxHadDraw) {
        this._glWipe(cv);
        this._fxHadDraw = false;
      }
      this.removeAttribute('fxgl');
      return;
    }
    this.setAttribute('fxgl', '');
    this._fxHadDraw = true;

    // le canvas GL suit la taille reelle (DPR) du canvas 2D source
    if (cv.width !== src.width || cv.height !== src.height) {
      cv.width = src.width; cv.height = src.height;
    }
    // contexte partage : viewport, blend, FBO, unite active et attributs remis a neuf
    if (WNC_GL.begin(cv.width, cv.height) !== gl) return;

    const defs = [], key = [];
    if (A.rain)  { defs.push('FX_RAIN');  key.push('r'); }
    if (A.fog)   { defs.push('FX_FOG');   key.push('f'); }
    if (A.wind)  { defs.push('FX_WIND');  key.push('w'); }
    if (A.frost) { defs.push('FX_FROST'); key.push('g'); }
    if (A.heat)  { defs.push('FX_HEAT');  key.push('h'); }
    const snowGl = this._snowGlOn();      // meme predicat que le repli 2D de la boucle
    if (snowGl)  { defs.push('FX_SNOW');  key.push('s'); }
    const G = this._fxProgram(key.join('') || 'none', defs);
    if (!G) { this._fxGlStop(); return; }   // shader casse -> on rend la main au 2D

    // fogAmt calcule ICI (avant others/le reste de l'arbitrage cumuls) pour piloter
    // le maitre-volume des nappes du FBO -- besoin du meme calcul que plus bas ligne
    // ~2896, mais celui-la n'a pas encore tourne quand _fogFboDraw part. fogx_level
    // remplace fx_brouillard comme pilote du FBO (meme semantique, "0 clair -> 1
    // puree de pois"), fx_brouillard reste le pilote du voile plat GLSL (FX_FOG).
    const fogOthers = (A.rain ? 1 : 0) + (A.wind ? 1 : 0) + (A.frost ? 1 : 0) + (A.heat ? 1 : 0);
    const fogLevelFbo = c.fogx_level * (fogOthers > 0 ? c.fx_recul_brume : 1) * (this._fogLevel || 0);

    // passe FBO brouillard AVANT le quad vitre : elle change viewport/blend/FBO
    // binding, tout est restaure a la fin de _fogFboDraw.
    if (A.fog) this._fogFboDraw(gl, now, cv.width, cv.height, c, fogLevelFbo);
    // passe FBO neige, meme contrat (etat restaure a la fin). Toute la card, pas
    // seulement la zone hero : la neige ne s'arrete pas au divider.
    if (snowGl) this._snowFboDraw(gl, now, cv.width, cv.height, c);

    gl.useProgram(G.pr);
    const U = G.U;

    // uSharp : la scene a refracter. Avec pluie c'est la PLAQUE (fond de card reel
    // + averse, cf _fxPlate) -- sans fond, une goutte n'est pas une lentille. Sans
    // pluie on garde le canvas d'effets nu : brouillard/givre/chaleur sont des voiles
    // qui doivent laisser passer la card, pas la recouvrir.
    const plate = A.rain ? this._fxPlate(src) : null;
    const tex0 = plate || src;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._fxTex[0]);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    // Un canvas 2D stocke ses pixels PREMULTIPLIES. Le shader travaille en couleur
    // droite (il mixe des teintes) et re-premultiplie a la sortie : on demande donc
    // la de-premultiplication a l'upload, sinon les zones semi-transparentes de la
    // pluie ressortiraient assombries.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tex0);

    // uBlur : la meme, floutee -- c'est elle qui donne le rack focus de la pluie
    // (hors goutte on lit le flou = buee ; dans la goutte on lit le net).
    if (A.rain) {
      const b = this._fxBlurCv;
      if (b.width !== tex0.width || b.height !== tex0.height) {
        b.width = tex0.width; b.height = tex0.height;
      }
      const bx = b.getContext('2d');
      bx.setTransform(1, 0, 0, 1, 0, 0);
      bx.clearRect(0, 0, b.width, b.height);
      bx.filter = 'blur(5px)'; bx.drawImage(tex0, 0, 0); bx.filter = 'none';
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this._fxTex[1]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b);
    }
    // uMix : la carte de relief du givre (normale+hauteur+ordre de pousse).
    // uInk : le calque d'encre -- ou l'icone et les textes se trouvent, pour que le
    // givre y laisse une clairiere au lieu de les recouvrir.
    // Sans givre actif on n'uploade ni l'un ni l'autre.
    if (A.frost) {
      // la mixmap et la clairiere ne bougent pas d'une frame a l'autre : on ne les
      // re-uploade qu'au changement de cle (taille / reglages), sinon c'est deux
      // texImage2D pleine resolution par frame pour rien.
      const mix = this._fxFrostMap();
      if (this._fxMixUp !== this._fxMixKey) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this._fxTex[2]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mix);
        this._fxMixUp = this._fxMixKey;
      }
      // La clairiere a sa PROPRE cle. Elle suit le texte affiche -- la temperature
      // change toutes les minutes -- alors que l arbre de dendrites coute un Sobel
      // pleine resolution : les melanger reconstruirait tout l arbre a chaque degre.
      const ink = this._fxInkMap();
      if (ink && this._fxInkUp !== this._fxInkHeatFor) {
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, this._fxTex[3]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ink);
        this._fxInkUp = this._fxInkHeatFor;
      }
    }
    // Contexte PARTAGE : une autre couche, ou une autre instance de la card, a pu
    // rebinder n'importe quelle unite depuis la frame precedente (la mixmap et la
    // clairiere ne sont uploadees qu'au changement de cle). On rebinde les 5.
    // Unite 4 = uFog, les nappes rendues juste au-dessus dans this._fogFboTex.
    for (let i = 0; i < 4; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this._fxTex[i]);
    }
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this._fogFboTex || null);
    // Unite 5 = uSnow, les flocons rendus dans this._snowFboTex (rebind a chaque frame,
    // meme raison que l'unite 4 : contexte partage).
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this._snowFboTex || null);

    const ap = G.ap;
    gl.bindBuffer(gl.ARRAY_BUFFER, WNC_GL.triBuf());
    gl.enableVertexAttribArray(ap);
    gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);

    // getUniformLocation rend null pour un uniform elimine par le compilateur ;
    // gl.uniform*(null, ...) est un no-op legal -> on pousse tout le jeu sans tester.
    const u1 = (n, v) => { if (U[n] != null) gl.uniform1f(U[n], v); };
    if (U.uSharp != null) gl.uniform1i(U.uSharp, 0);
    if (U.uBlur  != null) gl.uniform1i(U.uBlur, 1);
    if (U.uMix   != null) gl.uniform1i(U.uMix, 2);
    if (U.uInk   != null) gl.uniform1i(U.uInk, 3);
    if (U.uFog   != null) gl.uniform1i(U.uFog, 4);
    if (U.uSnow  != null) gl.uniform1i(U.uSnow, 5);
    if (U.uRes   != null) gl.uniform2f(U.uRes, cv.width, cv.height);
    u1('uTime', (now - (this._fxT0 = this._fxT0 || now)) / 1000);
    u1('uCap', c.fx_plafond);

    // ── ARBITRAGE DES CUMULS : deux effets sur la meme vitre se
    //    partagent, sinon pluie+givre donne une bouillie illisible.
    const shr = c.fx_partage_vitre;
    const dropRefr  = c.fx_pluie_refr * (A.frost ? shr : 1);
    const dropLevel = c.fx_pluie      * (A.frost ? (0.4 + 0.6 * shr) : 1);
    const frStr     = c.fx_givre_force * (A.rain ? (1 - shr) : 1);
    const frDens    = c.fx_givre_dens  * (A.rain ? (0.4 + 0.6 * (1 - shr)) : 1);
    // neige + givre : meme temperature, meme blanc -> les flocons se noieraient dans
    // le givre. On fait reculer la COUVERTURE du givre pour qu'ils existent encore.
    const snowing   = (this._fxSnowLvl || 0) > 0;
    const frCouv    = c.fx_givre_couv * (snowing ? c.fx_recul_givre_neige : 1);
    const others    = (A.rain ? 1 : 0) + (A.wind ? 1 : 0) + (A.frost ? 1 : 0) + (A.heat ? 1 : 0);
    const fogAmt    = c.fx_brouillard * (others > 0 ? c.fx_recul_brume : 1) * (this._fogLevel || 0);

    u1('uRainLvl', dropLevel * (this._rainLevel || 0));
    u1('uRainSize', c.fx_pluie_taille); u1('uRainDens', c.fx_pluie_dens);
    u1('uRainRefr', dropRefr);          u1('uRainFog', c.fx_pluie_buee);
    u1('uRainSlide', c.fx_pluie_glisse); u1('uRainSpec', c.fx_pluie_spec);

    u1('uFogAmt', fogAmt);

    const wf = Math.min(Math.max(((this._windForce || 0) - 12) / 38, 0), 1);
    // wf module aussi turb/swirl/vitesse du bruit : avant seul uWindWarp suivait la
    // force reelle du vent, turb/swirl restaient a la valeur config, fixe.
    u1('uWindWarp', c.fx_vent_warp * wf);        u1('uWindTurb', c.fx_vent_turb * (1 + wf));
    u1('uWindSwirl', c.fx_vent_swirl * (1 + wf * 2)); u1('uWindTint', c.fx_vent_teinte);
    u1('uWindTimeScale', 0.2 + wf * 0.8);

    u1('uFrAmt', c.fx_givre);        u1('uFrSteep', c.fx_givre_pente);
    u1('uFrStr', frStr);             u1('uFrThick', c.fx_givre_epais);
    u1('uFrSpec', c.fx_givre_spec);  u1('uFrRelief', c.fx_givre_relief);
    u1('uFrTile', c.fx_givre_tuile); u1('uFrTint', c.fx_givre_teinte);
    u1('uFrSpark', c.fx_givre_paill); u1('uFrDens', frDens);
    u1('uFrCouv', frCouv * (A.frost ? 1 : 0));
    u1('uFrLis', c.fx_givre_lis);    u1('uFrSeuil', c.fx_givre_seuil);

    u1('uHeatLvl', c.fx_chaleur * (A.heat ? 1 : 0));
    u1('uHeatAmp', c.fx_chaleur_amp);     u1('uHeatFreq', c.fx_chaleur_freq);
    u1('uHeatSquash', c.fx_chaleur_agl);  u1('uHeatRise', c.fx_chaleur_mont);
    u1('uHeatChurn', c.fx_chaleur_brass); u1('uHeatSrc', c.fx_chaleur_src);
    u1('uHeatFall', c.fx_chaleur_dec);    u1('uHeatAniso', c.fx_chaleur_aniso);
    u1('uHeatMir', c.fx_chaleur_mir);     u1('uHeatGlow', c.fx_chaleur_glow);
    u1('uHeatTint', c.fx_chaleur_teint);  u1('uHeatSat', c.fx_chaleur_sat);
    u1('uHeatGrain', c.fx_chaleur_grain);

    gl.drawArrays(gl.TRIANGLES, 0, 3);      // begin() a deja efface
    WNC_GL.blit(cv);
  }

  // ── LA LUNE PHOTO ─────────────────────────────────────────────────────────
  //    Un canvas, un programme, une texture (albedo aplati, 128 px, embarquee en
  //    data: URI). Elle ne redessine QUE si quelque chose a bouge : la phase varie
  //    de 1/29,5 par jour, un RAF permanent serait du chauffage.
  _moonInit() {
    const cv = this._elMoonGl;
    if (!cv || this._moonGl) return;
    const gl = WNC_GL.get();               // v3.2.0 : contexte partage
    if (!gl) return;                       // pas de WebGL (ou perdu) -> le SVG garde la main
    const P = WNC_GL.prog('moon', WeatherNeonCardWebgl.MOON_VS, WeatherNeonCardWebgl.MOON_FS,
                          WeatherNeonCardWebgl.MOON_UN, 'lune');
    if (!P) return;
    WNC_GL.hold(this);
    this._moonGl = gl; this._moonP = P; this._moonU = P.U;
    this._moonTex = null; this._moonSnap = ''; this._moonAuxT = null;
    // a partir d'ici seulement, le sprite SVG est redondant : on l'efface.
    this.setAttribute('moongl', '');
    // perte de contexte : geree par WNC_GL (_glLost). La lune deja peinte reste dans
    // son canvas 2D -- elle ne bouge que de 1/29,5 par jour.

    // la texture arrive de facon asynchrone (decodage JPEG) -- on redessine a l'arrivee
    const img = new Image();
    img.onload = () => {
      if (this._moonGl !== gl || gl.isContextLost()) return;
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      this._moonTex = t; this._moonSnap = ''; this._moonDraw();
    };
    img.src = WeatherNeonCardWebgl.MOON_TEX;
  }

  /** Recree le contexte si besoin, PUIS dessine.
   *  Les 3 appelants testaient `if (this._moonGl) this._moonDraw()`. Or Chrome recycle les
   *  contextes WebGL quand on change de vue (le dashboard en ouvre deja 3 rien que pour cette
   *  card, et la lune est celle qui redessine le moins souvent -> c'est elle la victime).
   *  Une fois `webglcontextlost` tire, plus AUCUN chemin ne recreait le contexte : la lune
   *  disparaissait jusqu'au F5 (`_moonSnap === 'lost'` apres nav SPA). */
  _moonEnsure() {
    if (!this._config || !this._config.fx_lune) return;
    // SYMETRIE : cette methode savait CREER a la demande mais jamais
    // RELACHER -- en plein jour le contexte lune restait ouvert a ne rien peindre
    // (_moonDraw sort aussitot sur !_moonOn). C'est un contexte sur ~16 immobilise
    // toute la journee. En le fermant, _moonStop() retire [moongl] et le sprite SVG
    // reprend la main : le repli est deja celui de la perte de contexte, pas du neuf.
    // `hasAttribute` : apres une perte de contexte _moonGl est null mais la lune figee
    // est toujours affichee -- elle doit s'effacer quand meme au lever du jour.
    if (!this._moonOn) { if (this._moonGl || this.hasAttribute('moongl')) this._moonStop(); return; }
    // v3.2.0 : plus de canvas a remplacer apres une perte -- la cible est un canvas 2D
    // et le contexte, partage, est rouvert par WNC_GL.get().
    if (!this._moonGl) this._moonInit();
    this._moonDraw();
  }

  // Textures des easter eggs (masque de crane, Etoile de la Mort), decodees a la demande :
  // en usage normal elles ne coutent ni memoire GPU ni decodage. Renvoie vrai si prete.
  _moonAux(key, unit, fmt) {
    const gl = this._moonGl;
    const m = this._moonAuxT || (this._moonAuxT = {});
    if (m[key]) return !!m[key].t;
    const st = m[key] = { t: null };
    const img = new Image();
    img.onload = () => {
      if (this._moonGl !== gl || gl.isContextLost()) return;
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, fmt, fmt, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      st.t = t; this._moonSnap = ''; this._moonDraw();
    };
    img.src = key === 'skull' ? WeatherNeonCardWebgl.MOON_SKULL : WeatherNeonCardWebgl.MOON_DS;
    return false;
  }

  _moonStop() {
    const gl = this._moonGl;
    if (gl && this._moonTex && !gl.isContextLost()) gl.deleteTexture(this._moonTex);
    if (gl && this._moonAuxT && !gl.isContextLost()) {
      for (const k in this._moonAuxT) if (this._moonAuxT[k].t) gl.deleteTexture(this._moonAuxT[k].t);
    }
    this._moonAuxT = null;
    this._glWipe(this._elMoonGl);
    this._moonGl = null; this._moonP = null;
    this._moonTex = null; this._moonU = null; this._moonSnap = '';
    this.removeAttribute('moongl');   // le SVG reprend la main
  }

  _moonDraw() {
    const gl = this._moonGl, cv = this._elMoonGl;
    if (!gl || !cv || !this._moonTex) return;
    if (!this._moonOn) {                     // pas nuit claire : on efface et on sort
      if (this._moonSnap !== 'off') {
        this._glWipe(cv);
        this._moonSnap = 'off';
      }
      return;
    }
    if (!this._fitCanvas(cv)) return;
    const c = this._config, U = this._moonU;
    const ph = moonPhase();
    const size = c.fx_lune_taille;
    // meme ancre que le sprite qu'elle remplace (.wmoon { right:16px; top:8px })
    const mx = cv.width - (16 + size / 2) * cv._dpr;
    const my = (8 + size / 2) * cv._dpr;
    // Rien ne bouge d'une frame a l'autre : la phase avance de 1/29,5 par JOUR. On
    // ne redessine que si l'etat a change (taille du canvas, phase au millieme).
    const mode = this._moonMode || 0;
    // une texture absente se lit noire : on attend son decodage (onload redessine)
    if (mode === 1 && !this._moonAux('skull', 1, gl.LUMINANCE)) return;
    if (mode === 2 && !this._moonAux('ds', 2, gl.RGBA)) return;
    const fx = mode ? [c.fx_lune_rouge, c.fx_lune_eclipse, c.fx_lune_clarte, c.fx_lune_opacite,
      c.fx_lune_crane, c.fx_lune_crane_taille, c.fx_lune_crane_y, c.fx_lune_crane_inv,
      c.fx_lune_etoile_phase, c.fx_lune_etoile_eclat, c.fx_lune_etoile_halo,
      c.fx_lune_etoile_halok].join(',') : '';
    const snap = [cv.width, cv.height, ph.toFixed(4), size, mode, fx].join(':');
    if (snap === this._moonSnap) return;
    this._moonSnap = snap;
    const u1 = (n, v) => { if (U[n] != null) gl.uniform1f(U[n], v); };
    // contexte partage : begin() pose viewport/blend et efface ; s'il echoue, on
    // oublie le snapshot pour que le prochain appel retente.
    if (WNC_GL.begin(cv.width, cv.height) !== gl) { this._moonSnap = ''; return; }
    WNC_GL.use(this._moonP);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._moonTex);
    if (U.uTex != null) gl.uniform1i(U.uTex, 0);
    if (U.uRes != null) gl.uniform2f(U.uRes, cv.width, cv.height);
    // gl_FragCoord.y monte, le CSS descend
    if (U.uC != null) gl.uniform2f(U.uC, mx, cv.height - my);
    u1('uR', Math.max(size / 2 * cv._dpr, 1));
    u1('uPhase', ph);
    u1('uSoft', c.fx_lune_doux);      u1('uRelief', c.fx_lune_relief);
    u1('uLimb', c.fx_lune_limbe);     u1('uEarth', c.fx_lune_cendree);
    u1('uNight', c.fx_lune_nuit);     u1('uTint', c.fx_lune_teinte);
    u1('uGain', c.fx_lune_eclat);     u1('uHalo', c.fx_lune_halo * cv._dpr);
    u1('uHaloK', c.fx_lune_halok);    u1('uIncl', c.fx_lune_incl);
    u1('uGrain', c.fx_lune_grain);
    u1('uTexel', 1 / WeatherNeonCardWebgl.MOON_TEXSZ);
    u1('uMode', mode);
    if (mode) {
      u1('uRed', c.fx_lune_rouge);          u1('uFull', c.fx_lune_eclipse);
      u1('uDim', c.fx_lune_clarte);         u1('uOpa', c.fx_lune_opacite);
      u1('uSkK', c.fx_lune_crane);          u1('uSkS', c.fx_lune_crane_taille);
      u1('uSkY', c.fx_lune_crane_y);        u1('uSkInv', c.fx_lune_crane_inv);
      u1('uDsPh', c.fx_lune_etoile_phase);  u1('uDsGain', c.fx_lune_etoile_eclat);
      u1('uDsHalo', c.fx_lune_etoile_halo * cv._dpr);
      u1('uDsHaloK', c.fx_lune_etoile_halok);
      const t = this._moonAuxT[mode === 1 ? 'skull' : 'ds'].t;
      gl.activeTexture(gl.TEXTURE0 + mode);
      gl.bindTexture(gl.TEXTURE_2D, t);
      const ul = mode === 1 ? U.uSk : U.uDs;
      if (ul != null) gl.uniform1i(ul, mode);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    WNC_GL.blit(cv);
  }

  // ── NEIGE 2D = REPLI (canvas 2D, DANS la texture de scene) ────────────────
  //    v3.3.0 : la neige normale est la GL_POINTS (_snowFboDraw). Celle-ci ne sert
  //    plus que si le FBO neige manque (WebGL absent/perdu, FBO incomplet) ; elle
  //    lit les memes cles fx_neige_* avec leurs nouveaux defauts, sans retouche.
  //    Portage de drawSnow() du banc cumul. La neige tombe DEHORS : elle n'a rien
  //    a faire dans le shader de vitre. Peinte ici, elle traverse ensuite la passe
  //    GL -- donc une goutte la deforme, la brume la voile, la chaleur la fait
  //    onduler.
  //    La profondeur n'est qu'un DIVISEUR (taille/z, chute/z).
  _fxSnowSeed(W, H) {
    const c = this._config;
    const key = [W | 0, H | 0, c.fx_neige_nb, c.fx_neige_prof].join(':');
    if (this._fxFlakes && this._fxFlakeKey === key) return this._fxFlakes;
    let s0 = 97; const r = () => { s0 = (s0 * 16807) % 2147483647; return s0 / 2147483647; };
    // 2D : moins de flocons, plus gros (0.22 du compte 3D).
    let n = Math.round(c.fx_neige_nb * 0.22);
    if (WNC_IS_LOW_POWER) n = Math.round(n * 0.5);
    const f = [];
    for (let i = 0; i < n; i++) {
      f.push({ x: r() * W, y: r() * H, z: 1 + r() * c.fx_neige_prof,
               ph: r() * 6.28, sp: 0.6 + r() * 0.8 });
    }
    this._fxFlakes = f; this._fxFlakeKey = key;
    return f;
  }

  _drawSnow(ctx, W, H, now) {
    const c = this._config;
    const lvl = this._fxSnowLvl || 0;
    if (lvl <= 0) return;
    const t = now / 1000;
    const dt = Math.min(0.05, (now - (this._fxSnowLast || now)) / 1000);
    this._fxSnowLast = now;
    const flakes = this._fxSnowSeed(W, H);
    const amp = c.fx_neige * lvl;
    ctx.save();
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += (130 * c.fx_neige_grav / f.z) * dt;
      // le seul mouvement permanent est la CHUTE : le balancement passe par zero,
      // il ne derive pas (sinon toute la neige part sur un cote au bout d'une minute).
      const swy = Math.sin(t * f.sp + f.ph) * c.fx_neige_balanc * (14 / f.z);
      if (f.y > H + 12) { f.y = -12; f.x = Math.random() * W; }
      const rad = (9 * c.fx_neige_taille) / f.z * 1.7;
      const a = (0.85 * c.fx_neige_fondu) / f.z * amp;
      if (a <= 0.004) continue;
      const gx = f.x + swy;
      const g = ctx.createRadialGradient(gx, f.y, 0, gx, f.y, rad);
      g.addColorStop(0, 'rgba(240,252,255,' + a + ')');
      g.addColorStop(0.45, 'rgba(200,236,255,' + (a * 0.5) + ')');
      g.addColorStop(1, 'rgba(190,225,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(gx, f.y, rad, 0, 6.2832); ctx.fill();
    }
    ctx.restore();
  }

  // ── LA MIXMAP DE GIVRE ────────────────────────────────────────────────────
  //    Portage verbatim de buildMixSegs()+buildMix() du banc cumul. Ce n'est PAS
  //    le canvas .wfrost-canvas : celui-la est un dessin bleu de dendrites, alors
  //    que le shader attend RG=normale (Sobel), B=hauteur, A=ordre de pousse.
  //    Construite UNE fois par taille (Sobel sur 4x les pixels : trop cher par frame),
  //    exactement comme _startFrost ne genere son arbre qu'au passage sec->gel.
  _fxFrostMap() {
    const src = this._elFxCv;
    const RW = src.width, RH = src.height;
    if (!RW || !RH) return src;
    const c = this._config;
    // la cle inclut les reglages de CONSTRUCTION : sans ca, bouger finesse/barbes
    // dans l'editeur YAML ne changerait rien tant que la taille ne bouge pas.
    const key = [RW, RH, c.fx_givre_finesse, c.fx_givre_barbes,
                 c.fx_givre_trait, c.fx_givre_grain, c.fx_givre_sinu].join(':');
    if (this._fxMixCv && this._fxMixKey === key) return this._fxMixCv;

    // 1) l'arbre de dendrites (rng deterministe : le givre ne doit pas sauter au resize)
    let s0 = 1; const rnd = () => { s0 = (s0 * 16807) % 2147483647; return s0 / 2147483647; };
    const segs = [], CAP = 90000;
    const DMAX = Math.round(c.fx_givre_finesse), NB = Math.round(c.fx_givre_barbes);
    const JIT = c.fx_givre_sinu;
    const grow = (x, y, ang, len, depth, t0, span) => {
      if (depth <= 0 || len < 1.2 || segs.length > CAP) return;
      // le nombre de pas suit la LONGUEUR : sinon les branches racines restent des
      // droites traversantes malgre la derive (c'est ce qui faisait "toile d'araignee").
      const STEPS = Math.max(2, Math.min(9, Math.round(len / 14)));
      const pts = [{ x, y }]; let cx = x, cy = y, ca = ang; const sl = len / STEPS;
      for (let st = 0; st < STEPS; st++) {
        ca += (rnd() - 0.5) * JIT;
        const nx = cx + Math.cos(ca) * sl, ny = cy + Math.sin(ca) * sl;
        const ta = t0 + span * (st / STEPS), tb = Math.min(1, t0 + span * ((st + 1) / STEPS));
        segs.push({ x1: cx, y1: cy, x2: nx, y2: ny, depth, t0: ta, t1: tb, barb: 0 });
        if (depth <= 2 && NB > 0) {          // barbes : pointes fines seulement, sinon fourrure
          for (let q = 1; q <= NB; q++) {
            const bf = q / (NB + 1);
            const bx0 = cx + (nx - cx) * bf, by0 = cy + (ny - cy) * bf;
            const ba = ca + (q % 2 ? 1 : -1) * (1.05 + rnd() * 0.35);
            const bl = sl * (0.30 + rnd() * 0.34);
            segs.push({ x1: bx0, y1: by0, x2: bx0 + Math.cos(ba) * bl, y2: by0 + Math.sin(ba) * bl,
                        depth: 0, t0: tb, t1: Math.min(1, tb + span * 0.12), barb: 1 });
          }
        }
        cx = nx; cy = ny; pts.push({ x: cx, y: cy });
      }
      const t1 = Math.min(1, t0 + span);
      const spikes = 2 + Math.floor(rnd() * 2);
      for (let s = 1; s <= spikes; s++) {
        const f = s / (spikes + 1);
        const pi = Math.min(pts.length - 1, Math.round(f * (pts.length - 1)));
        const sa = ca + (s % 2 ? 1 : -1) * (0.62 + rnd() * 0.50);
        grow(pts[pi].x, pts[pi].y, sa, len * 0.44, depth - 1, t0 + span * f, span * 0.62);
      }
      grow(cx, cy, ca + (rnd() - 0.5) * 0.55, len * 0.79, depth - 1, t1 - span * 0.2, span * 0.9);
    };
    const R = Math.min(RW, RH) * 0.42;
    [[0, 0, 0.25 * Math.PI], [RW, 0, 0.75 * Math.PI], [0, RH, -0.25 * Math.PI], [RW, RH, -0.75 * Math.PI]]
      .forEach(k => { for (let b = -1; b <= 1; b++) grow(k[0], k[1], k[2] + b * 0.42, R, DMAX, 0, 0.5); });
    // bords : semis secondaire, plus court et plus tardif -> le givre mord vers le centre
    [[RW * 0.5, 0, 0.5 * Math.PI], [RW * 0.5, RH, -0.5 * Math.PI], [0, RH * 0.5, 0], [RW, RH * 0.5, Math.PI]]
      .forEach(k => { for (let b = -1; b <= 1; b += 2) grow(k[0], k[1], k[2] + b * 0.55, R * 0.62, DMAX - 1, 0.12, 0.62); });

    // 2) super-echantillonnage x2, jamais redescendu : sans lui un trait de 0,5 px
    //    n'existe simplement pas dans la texture (cause du rendu "grosse toile" v4).
    const SS = 2, MW = Math.round(RW * SS), MH = Math.round(RH * SS);
    const mk = (w, h) => { const k = document.createElement('canvas'); k.width = w; k.height = h; return k; };

    // B : hauteur/densite -- traits fins, alpha faible, accumules en 'lighter'
    const hCv = mk(MW, MH), hc = hCv.getContext('2d', { willReadFrequently: true });
    hc.fillStyle = '#000'; hc.fillRect(0, 0, MW, MH);
    hc.setTransform(SS, 0, 0, SS, 0, 0);
    hc.globalCompositeOperation = 'lighter';
    hc.lineCap = 'round'; hc.lineJoin = 'round';
    for (const s of segs) {
      if (s.barb) { hc.lineWidth = c.fx_givre_trait * 0.62; hc.strokeStyle = 'rgba(255,255,255,0.085)'; }
      // le tronc reste plus large mais a peine plus dense, sinon il ecrase les ramifications
      else { hc.lineWidth = c.fx_givre_trait * (1 + s.depth * 0.34);
             hc.strokeStyle = 'rgba(255,255,255,' + (0.060 + s.depth * 0.014).toFixed(3) + ')'; }
      hc.beginPath(); hc.moveTo(s.x1, s.y1); hc.lineTo(s.x2, s.y2); hc.stroke();
    }
    hc.setTransform(1, 0, 0, 1, 0, 0);
    if (c.fx_givre_grain > 0) {   // grain MULTIPLIE : il creuse la matiere, il n'en cree pas
      hc.globalCompositeOperation = 'multiply';
      hc.globalAlpha = c.fx_givre_grain;
      hc.drawImage(this._fxNoise(MW, MH, 2), 0, 0);
      hc.globalAlpha = 1;
    }
    hc.globalCompositeOperation = 'lighter';
    hc.filter = 'blur(1.2px)'; hc.drawImage(hCv, 0, 0); hc.filter = 'none';

    // A : gradient = ordre de pousse (blanc = gele en premier, pres des bords)
    // ⚠️ PIEGE : ctx.filter s'applique a CHAQUE stroke() -> un flou plein cadre par trait.
    //    A 60 000 traits la page ne rend jamais. On trace net, on floute UNE fois a la copie.
    const gRaw = mk(MW, MH), gr = gRaw.getContext('2d');
    gr.setTransform(SS, 0, 0, SS, 0, 0);
    gr.globalCompositeOperation = 'lighter';
    gr.lineCap = 'round'; gr.lineJoin = 'round';
    for (const t of segs) {
      if (t.barb) continue;                    // les barbes suivent leur branche, inutile ici
      const v = Math.max(0, 1 - t.t0 * 0.85);
      gr.lineWidth = 4 + t.depth * 2.6;
      gr.strokeStyle = 'rgba(255,255,255,' + (v * 0.13).toFixed(3) + ')';
      gr.beginPath(); gr.moveTo(t.x1, t.y1); gr.lineTo(t.x2, t.y2); gr.stroke();
    }
    const gCv = mk(MW, MH), gc = gCv.getContext('2d', { willReadFrequently: true });
    gc.fillStyle = '#000'; gc.fillRect(0, 0, MW, MH);
    gc.filter = 'blur(' + (4 * SS) + 'px)'; gc.drawImage(gRaw, 0, 0); gc.filter = 'none';

    // RG : normale par Sobel sur la hauteur (kN compense la pente doublee par le SS)
    const hpx = hc.getImageData(0, 0, MW, MH).data;
    const gpx = gc.getImageData(0, 0, MW, MH).data;
    const hh = new Uint8Array(MW * MH);
    for (let q = 0; q < MW * MH; q++) hh[q] = hpx[q * 4];
    const outI = hc.createImageData(MW, MH), o = outI.data, kN = 0.42 / SS;
    for (let y = 0; y < MH; y++) {
      const ym = (y > 0 ? y - 1 : 0) * MW, y0 = y * MW, yp = (y < MH - 1 ? y + 1 : MH - 1) * MW;
      for (let x = 0; x < MW; x++) {
        const xm = x > 0 ? x - 1 : 0, xp = x < MW - 1 ? x + 1 : MW - 1;
        const gx = (hh[ym + xm] + 2 * hh[y0 + xm] + hh[yp + xm]) - (hh[ym + xp] + 2 * hh[y0 + xp] + hh[yp + xp]);
        const gy = (hh[ym + xm] + 2 * hh[ym + x] + hh[ym + xp]) - (hh[yp + xm] + 2 * hh[yp + x] + hh[yp + xp]);
        const k = (y0 + x) * 4;
        o[k]     = Math.max(0, Math.min(255, 128 + gx * kN));
        o[k + 1] = Math.max(0, Math.min(255, 128 + gy * kN));
        o[k + 2] = hh[y0 + x];
        o[k + 3] = Math.max(0, Math.min(255, gpx[k] * 1.5));
      }
    }
    const mCv = mk(MW, MH);
    mCv.getContext('2d').putImageData(outI, 0, 0);
    this._fxMixCv = mCv; this._fxMixKey = key;
    return mCv;
  }

  // bruit lisse : petit canvas aleatoire re-etire en LINEAR (le lissage vient du filtrage)
  _fxNoise(W2, H2, cell) {
    const lo = document.createElement('canvas');
    lo.width = Math.max(2, Math.ceil(W2 / cell)); lo.height = Math.max(2, Math.ceil(H2 / cell));
    const lc = lo.getContext('2d'), id = lc.createImageData(lo.width, lo.height);
    for (let i = 0; i < id.data.length; i += 4) {
      const v = Math.random() * 255;
      id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255;
    }
    lc.putImageData(id, 0, 0);
    const hi = document.createElement('canvas'); hi.width = W2; hi.height = H2;
    const hx = hi.getContext('2d');
    hx.imageSmoothingEnabled = true; hx.imageSmoothingQuality = 'high';
    hx.drawImage(lo, 0, 0, W2, H2);
    return hi;
  }

  // ── LA CLAIRIERE (uInk) ───────────────────────────────────────────────────
  //    Le givre ne doit pas manger la card. Pas de masque dessine a la main au centre :
  //    ca ne survivrait pas au premier changement de layout. Une clairiere par element
  //    de contenu, DERIVEE DU CONTENU LUI-MEME.
  //
  //    /!\ Deux pieges :
  //
  //    a) la LUMINANCE DE LA SCENE n est pas le bon signal. Elle degage la temperature
  //       et le flocon mais pas les petits libelles violets -- plus sombres que les
  //       fenetres de la ville, donc la ville degelait a leur place.
  //    b) des BOITES pleines floutees (ancienne version de cette methode)
  //       saturent a 1.0 en leur centre : la clairiere redevient un DISQUE a bord franc,
  //       exactement le masque dessine a la main qu on voulait eviter.
  //
  //    On rasterise donc un calque d ENCRE : les vrais glyphes + l icone, blancs sur
  //    noir. Une card connait ses propres textes, elle sait faire exactement ca.

  // Le calque NET. Met a jour this._fxInkKey ; le flou et l upload s y raccrochent.
  _fxInkSharp() {
    const src = this._elFxCv;
    const RW = src.width, RH = src.height;
    const host = this.getBoundingClientRect();
    if (!RW || !RH || !host.width || !host.height) return null;
    const root = this.shadowRoot.querySelector('.winner') || this.shadowRoot;
    if (!root) return null;

    // L icone est un SVG : il faut le rasteriser, donc le charger, donc attendre.
    // On le prepare avant de calculer la cle pour que son arrivee la fasse bouger.
    // /!\ querySelectorAll, PAS querySelector : .wicon est la grosse icone de
    // l entete, mais les 7 tuiles de prevision ont chacune la leur (.wmini). Avec
    // le singulier, le givre recouvrait les 7 icones.
    const svgs = root.querySelectorAll('.wicon svg, .wmini svg');
    // Cache par SIGNATURE : le meme soleil revient sur plusieurs jours, on ne le
    // rasterise qu une fois. Les entrees sont l Image, ou 'ko' si le SVG a echoue.
    const cache = this._fxInkImgs || (this._fxInkImgs = new Map());
    // /!\ On MEMORISE la paire {el, sig}. Cette methode tourne a chaque frame (elle
    // est appelee par _fxInkMap() l.1029, dans la boucle de rendu) et la signature
    // etait calculee deux fois par SVG -- ici puis dans la boucle des boites -- soit
    // 16 serialisations XML par frame pour 8 icones, le tout AVANT l early-return.
    const svgi = [];
    for (const s of svgs) {
      // /!\ XMLSerializer, PAS outerHTML : outerHTML serialise en HTML, donc sans
      // xmlns. Une data: URI svg+xml est lue en XML strict et un <svg> sans namespace
      // est rejete en silence -- l icone retombait sur le fillBox, c est-a-dire
      // exactement le disque a bord net que le banc interdit.
      const isig = new XMLSerializer().serializeToString(s);
      svgi.push({ el: s, sig: isig });
      if (cache.has(isig)) continue;
      cache.set(isig, null);
      const im = new Image();
      im.onload = () => {
        // La forme est arrivee : on invalide pour que la prochaine frame la prenne.
        cache.set(isig, im); this._fxInkKey = null;
      };
      im.onerror = () => { cache.set(isig, 'ko'); this._fxInkKey = null; };
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(isig);
    }

    // Les noeuds texte, un par un : un Range donne la boite REELLE de chacun, donc
    // le <small> de l unite est capte avec sa propre taille de police.
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const rg = document.createRange();
    const runs = [];
    // La cle compte les icones PRETES : quand la derniere arrive, la cle bouge et
    // le calque est refait avec toutes les silhouettes.
    let nrdy = 0;
    for (const v of cache.values()) if (v && v !== 'ko') nrdy++;
    let sig = RW + 'x' + RH + '|i' + nrdy + '/' + cache.size;
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const raw = n.data.trim();
      if (!raw) continue;
      const pe = n.parentElement;
      if (!pe) continue;
      const cs = getComputedStyle(pe);
      if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
      rg.selectNodeContents(n);
      const r = rg.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      // text-transform est du RENDU : le noeud porte encore le texte d origine.
      const tt = cs.textTransform;
      const t = tt === 'uppercase' ? raw.toUpperCase()
              : tt === 'lowercase' ? raw.toLowerCase() : raw;
      runs.push({ t, cs, x: r.left - host.left, y: r.top - host.top + r.height / 2 });
      sig += '|' + t + '@' + Math.round(r.left) + ',' + Math.round(r.top);
    }
    const icons = [];
    for (const it of svgi) {
      const s = it.el;
      const r = s.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(s);
      if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
      icons.push({ sig: it.sig,
                   x: r.left - host.left, y: r.top - host.top, w: r.width, h: r.height });
      sig += '|ic' + Math.round(r.left) + ',' + Math.round(r.top);
    }
    if (sig === this._fxInkKey && this._fxInkSh) return this._fxInkSh;

    if (!this._fxInkSh) this._fxInkSh = document.createElement('canvas');
    const k = this._fxInkSh;
    if (k.width !== RW || k.height !== RH) { k.width = RW; k.height = RH; }
    const x = k.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalCompositeOperation = 'source-over';
    x.fillStyle = '#000'; x.fillRect(0, 0, RW, RH);
    // On dessine en px CSS ; le canvas met a l echelle de la mixmap tout seul.
    x.setTransform(RW / host.width, 0, 0, RH / host.height, 0, 0);
    x.fillStyle = '#fff';
    x.textBaseline = 'middle';
    for (const r of runs) {
      x.font = r.cs.fontStyle + ' ' + r.cs.fontWeight + ' ' + r.cs.fontSize + ' ' + r.cs.fontFamily;
      // letterSpacing : Chrome 99+. Ailleurs le texte est juste un peu plus serre --
      // sans consequence, on ne fabrique qu une carte de chaleur.
      try { x.letterSpacing = r.cs.letterSpacing; } catch (e) { }
      x.fillText(r.t, r.x, r.y);
    }
    try { x.letterSpacing = '0px'; } catch (e) { }
    for (const i of icons) {
      const img = cache.get(i.sig);
      if (img && img !== 'ko') {
        // La FORME de l icone, repeinte en blanc : le calque d encre ne veut que la
        // silhouette. C est ce qui fait que la clairiere suit les 6 branches du flocon
        // au lieu d etre le disque que donnait un fillRect.
        const t = this._fxInkTmp || (this._fxInkTmp = document.createElement('canvas'));
        const tw2 = Math.max(1, Math.round(i.w)), th2 = Math.max(1, Math.round(i.h));
        if (t.width !== tw2 || t.height !== th2) { t.width = tw2; t.height = th2; }
        const tx = t.getContext('2d');
        tx.setTransform(1, 0, 0, 1, 0, 0);
        tx.globalCompositeOperation = 'source-over';
        tx.clearRect(0, 0, tw2, th2);
        tx.drawImage(img, 0, 0, tw2, th2);
        tx.globalCompositeOperation = 'source-in';
        tx.fillStyle = '#fff'; tx.fillRect(0, 0, tw2, th2);
        x.drawImage(t, i.x, i.y, i.w, i.h);
      } else {
        // Filet, le temps que le SVG charge (ou s il echoue) : mieux vaut la boite que
        // pas de clairiere du tout sur l icone.
        x.fillRect(i.x, i.y, i.w, i.h);
      }
    }
    x.setTransform(1, 0, 0, 1, 0, 0);
    this._fxInkKey = sig;
    return k;
  }

  // La carte de chaleur = le calque net, floute, puis REMONTE.
  _fxInkMap() {
    const sh = this._fxInkSharp();
    if (!sh) return null;
    // /!\ Le halo est un RAYON DE FLOU EN PIXELS, calibre sur un canvas
    // de reference de 700 px de large. Applique tel quel sur une card de 380 px il
    // couvre une fraction 2x plus grande de l image : les 7 tuiles de prevision
    // fusionnent en nappe et degelent 90% de la surface -- le givre disparaissait alors
    // que la mixmap etait pleine. On ramene donc le reglage dans le
    // repere de la card : 700 = largeur de reference, donc `halo: 18` reste exact
    // la-bas et devient proportionnel ici.
    // /!\ En CSS px, PAS en device : le calque d encre est rendu en pixels device,
    // donc a dpr 2 une card de 355 CSS px donne sh.width = 760 -- soit la largeur
    // de reference, et un facteur 1 qui ne corrige rien. C est la largeur APPARENTE qui
    // compte, puisque le halo doit couvrir la meme fraction d image qu a 700 px.
    const cssW = this.getBoundingClientRect().width || (sh.width / (window.devicePixelRatio || 1));
    const haloK = Math.max(0.35, Math.min(1.0, cssW / 700));
    const halo = Math.max(2, this._config.fx_givre_halo * haloK * (sh.width / Math.max(1, cssW)));
    const key = this._fxInkKey + '|h' + halo.toFixed(2);
    if (this._fxInkHeatFor === key && this._fxInkCv) return this._fxInkCv;
    const RW = sh.width, RH = sh.height;
    if (!this._fxInkCv) this._fxInkCv = document.createElement('canvas');
    const c = this._fxInkCv;
    if (c.width !== RW || c.height !== RH) { c.width = RW; c.height = RH; }
    const x = c.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalCompositeOperation = 'source-over';
    x.fillStyle = '#000'; x.fillRect(0, 0, RW, RH);
    x.filter = 'blur(' + halo.toFixed(1) + 'px)';
    x.drawImage(sh, 0, 0);
    x.filter = 'none';
    // Le flou divise l encre par la surface du noyau : un glyphe fin retombe a ~0.15 et
    // ne degele plus rien. On la remonte en la re-additionnant, SANS elargir le halo.
    // /!\ 2 passes (x4) et pas 3 : a x8 le flou sature en plateau et la clairiere
    // redevient un disque a bord net -- le masque dessine a la main qu on evite.
    x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 2; i++) x.drawImage(c, 0, 0);
    x.globalCompositeOperation = 'source-over';
    this._fxInkHeatFor = key;
    return c;
  }

  // ══════════════════════════════════════════════════════════════════════════
  //    AURORE BOREALE -- EASTER EGG
  //    Shader : .preview-tooling/weather-neon-card-webgl/aurora_shader.py
  //    ⚠️ NE PAS editer le GLSL ici : ce fichier est GENERE.
  //
  //    Ce n'est pas un effet meteo. Aucun capteur Kp / aurore n'existe dans ce HA
  //    (verifie) : une aurore inconditionnelle serait le SEUL element de la card
  //    qui ment. Elle n'apparait donc que les nuits ou l'on verrait vraiment
  //    quelque chose depuis un lieu sans pollution lumineuse :
  //    LUNE NOIRE + ciel DEGAGE + nuit. Rare, et vrai -- c'est le propre d'un
  //    easter egg. Le verdict est calcule dans _render (cf `aurNow`).
  //
  //    Contrairement a la lune (repeinte seulement quand la phase change), l'aurore
  //    DERIVE en continu : elle a sa propre boucle RAF, calquee sur celle du ciel.
  // ══════════════════════════════════════════════════════════════════════════

  // Fraction du disque lunaire eclairee, 0 = nouvelle lune. moonPhase() rend la
  // position dans le cycle synodique ; l'illumination en est le cosinus recentre.
  // C'est cette grandeur-la qu'il faut seuiller et pas la phase : a 0.97 comme a
  // 0.03 on est a 3 jours de la nouvelle lune, et le ciel est aussi noir.
  // Un passage d'E.T. : Web Animations en ONE-SHOT, jamais de boucle RAF (iPad).
  // Trajectoire = fonction pure du progres p, recopiee du banc et_bench.html.
  _etPass(delay) {
    const svg = this._elEt;
    if (!svg || !svg.animate) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    clearTimeout(this._etTimer);
    this._etTimer = setTimeout(() => {
      this._etTimer = null;
      // largeur via le rect et pas clientWidth : 0 si ha-card n'est pas (encore) un bloc
      const W = this._elCard ? this._elCard.getBoundingClientRect().width : 0;
      if (!W) return;
      const c = this._config, R = c.fx_lune_taille / 2;
      const cx = W - (16 + R), cy = 8 + R;
      const w = c.fx_et_echelle * 2 * R, h = w * 0.6;
      svg.style.width = w + 'px'; svg.style.height = h + 'px';
      const N = Math.max(24, Math.ceil(c.fx_et_duree * 24));
      const body = [], cape = [];
      for (let i = 0; i <= N; i++) {
        const p = i / N, t = p * c.fx_et_duree;
        const x = cx + (p * 2 - 1) * c.fx_et_etendue * R;
        const y = cy + c.fx_et_passage * R + (0.5 - p) * c.fx_et_montee * R
                - 4 * p * (1 - p) * c.fx_et_arc * R;
        const dx = 2 * c.fx_et_etendue * R;
        const dy = -c.fx_et_montee * R - 4 * (1 - 2 * p) * c.fx_et_arc * R;
        const ang = Math.atan2(dy, dx) * 180 / Math.PI + c.fx_et_cabre;
        body.push({ opacity: 1, transform: 'translate(' + (x - w / 2).toFixed(2) + 'px,' +
          (y - h / 2).toFixed(2) + 'px) rotate(' + ang.toFixed(2) + 'deg)' });
        const k = c.fx_et_ondule * Math.sin(t * 9);
        cape.push({ transform: 'translate(44px,22px) skewY(' + (k * 6).toFixed(2) + 'deg) scale(1,' +
          (1 + k * 0.08).toFixed(3) + ') translate(-44px,-22px)' });
      }
      this._etStop(true);
      const o = { duration: c.fx_et_duree * 1000, easing: 'linear' };
      this._etAnim = [svg.animate(body, o)];
      const g = svg.querySelector('.wetcape');
      if (g) this._etAnim.push(g.animate(cape, o));
    }, delay || 0);
  }

  _etStop(keepTimer) {
    if (!keepTimer) { clearTimeout(this._etTimer); this._etTimer = null; }
    if (this._etAnim) { for (const a of this._etAnim) a.cancel(); this._etAnim = null; }
  }

  // Silhouette du cortege pour n rennes (viewBox 0 0 W 40), recopiee du banc.
  // Pattes = <g class="leg"> tournant autour de la hanche (data-hx/hy), rennes = .bob.
  _noelSil(n) {
    const RS = 26, SLED = 46, W = SLED + n * RS, xl = SLED + (n - 1) * RS;
    const leg = (hx, hy, b, ph) => '<g class="leg" data-hx="' + hx + '" data-hy="' + hy + '" data-b="' + b +
      '" data-ph="' + ph + '"><path fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M' +
      hx + ' ' + hy + ' l0 5 l1.5 4.5"/></g>';
    let h = '<path fill="none" stroke-width="1.7" stroke-linecap="round" d="M2 36.5 L35 36.5 C40.5 36.5 42.5 33 44 29.5 M10 32 L10 36.5 M27 32 L27 36.5"/>' +
      '<path d="M4 22 C2.5 16 3.4 11.6 6.2 10.8 L9.4 12 L9 22 L30 22 C34 22 36 18.4 38 15.2 L40.4 15.2 L38.4 24.4 C36.6 30.2 32.4 32.4 26.2 32.4 L8.4 32.4 C5.2 32.4 4 28.4 4 22 Z"/>' +
      '<path d="M9.4 22 C7.6 14.6 10 9.4 13.6 9.2 C17.4 9.4 19.4 14.4 18.4 22 Z"/><path fill="none" stroke-width="1.1" stroke-linecap="round" d="M13.4 9.4 L12.4 6.6 M13.8 9.4 L15.6 7"/>' +
      '<path d="M18.6 22 C18.4 15.4 21.2 12.4 25 12.4 C28.8 12.4 31.4 15.8 31.2 22 Z"/>' +
      '<circle cx="25.2" cy="9.2" r="3.6"/><path d="M21.8 8.4 C22.6 3.4 27 1.6 31.4 3.8 L29 7.6 Z"/><circle cx="31.8" cy="4.4" r="1.3"/>' +
      '<path fill="none" stroke-width="1.8" stroke-linecap="round" d="M28.4 15.6 L35.4 14"/>' +
      '<path fill="none" stroke-width="0.7" d="M35.4 14 L' + (xl + 16) + ' 18.4"/>' +
      '<path fill="none" stroke-width="0.9" d="M39 22.5 L' + (xl + 12) + ' 22.5"/>';
    for (let i = 0; i < n; i++) {
      h += '<g transform="translate(' + (SLED + i * RS) + ' 0)"><g class="bob">' +
        '<ellipse cx="11" cy="20" rx="8.2" ry="3.9"/>' +
        '<path d="M15.5 18.5 L20 11.5 L23.5 10 L26.5 11.6 L23.6 13.4 L19.8 20.6 Z"/>' +
        '<path d="M3.4 18.6 L1 16.8 L3.2 19.8 Z"/>' +
        '<path fill="none" stroke-width="1" stroke-linecap="round" d="M21.6 10.6 L19.6 5.4 L17.4 4.2 M19.9 6.3 L21.6 3.3 M22.8 10.2 L24.6 5.2 L26.9 4.2 M24.3 6.1 L23.6 2.9"/>' +
        leg(15.5, 22, -38, 0) + leg(13.5, 22.4, -30, 1.2) + leg(7.5, 22, 42, 2.4) + leg(5.5, 21.6, 34, 3.6) +
        (i === n - 1 ? '<circle class="nose" cx="26.6" cy="11.8" r="1.25" stroke="none" fill="#ff2a2a"/>' : '') +
        '</g></g>';
    }
    return { html: h, W: W };
  }

  // Un passage du traineau : meme trajectoire et meme one-shot qu'_etPass. Pattes et
  // tangage = cycles courts repetes un nombre FINI de fois, rien ne tourne apres.
  _noelPass(delay) {
    const svg = this._elNoel;
    if (!svg || !svg.animate) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    clearTimeout(this._noelTimer);
    this._noelTimer = setTimeout(() => {
      this._noelTimer = null;
      const Wc = this._elCard ? this._elCard.getBoundingClientRect().width : 0;
      if (!Wc) return;
      const c = this._config, R = c.fx_lune_taille / 2;
      const n = Math.max(1, Math.min(9, Math.round(c.fx_noel_rennes)));
      if (svg._n !== n) {
        const s = this._noelSil(n);
        svg.innerHTML = s.html; svg.setAttribute('viewBox', '0 0 ' + s.W + ' 40');
        svg._n = n; svg._W = s.W;
      }
      const nose = svg.querySelector('.nose');
      if (nose) {
        nose.style.opacity = c.fx_noel_nez;
        nose.style.filter = c.fx_noel_nez > 0 ? 'drop-shadow(0 0 ' + (1.5 * c.fx_noel_nez).toFixed(2) + 'px #ff2a2a)' : 'none';
      }
      const cx = Wc - (16 + R), cy = 8 + R;
      const w = c.fx_noel_echelle * 2 * R, h = w * 40 / svg._W;
      svg.style.width = w + 'px'; svg.style.height = h + 'px';
      const D = c.fx_noel_duree, N = Math.max(24, Math.ceil(D * 24)), body = [];
      for (let i = 0; i <= N; i++) {
        const p = i / N;
        const x = cx + (p * 2 - 1) * c.fx_noel_etendue * R;
        const y = cy + c.fx_noel_passage * R + (0.5 - p) * c.fx_noel_montee * R
                - 4 * p * (1 - p) * c.fx_noel_arc * R;
        const dx = 2 * c.fx_noel_etendue * R;
        const dy = -c.fx_noel_montee * R - 4 * (1 - 2 * p) * c.fx_noel_arc * R;
        const ang = Math.atan2(dy, dx) * 180 / Math.PI + c.fx_noel_cabre;
        body.push({ opacity: 1, transform: 'translate(' + (x - w / 2).toFixed(2) + 'px,' +
          (y - h / 2).toFixed(2) + 'px) rotate(' + ang.toFixed(2) + 'deg)' });
      }
      this._noelStop(true);
      this._noelAnim = [svg.animate(body, { duration: D * 1000, easing: 'linear' })];
      // un cycle echantillonne, rejoue jusqu'a couvrir la duree du passage
      const loop = (el, omega, f) => {
        const T = 2 * Math.PI / omega, K = 12, kf = [];
        for (let k = 0; k <= K; k++) kf.push({ transform: f(k / K * T) });
        this._noelAnim.push(el.animate(kf, { duration: T * 1000, iterations: Math.ceil(D / T), easing: 'linear' }));
      };
      if (c.fx_noel_galop > 0) for (const l of svg.querySelectorAll('.leg')) {
        const hx = +l.dataset.hx, hy = +l.dataset.hy, b = +l.dataset.b, ph = +l.dataset.ph;
        loop(l, 11, t => 'translate(' + hx + 'px,' + hy + 'px) rotate(' +
          (b + c.fx_noel_galop * 22 * Math.sin(t * 11 + ph)).toFixed(1) + 'deg) translate(' + (-hx) + 'px,' + (-hy) + 'px)');
      } else for (const l of svg.querySelectorAll('.leg')) {
        const hx = +l.dataset.hx, hy = +l.dataset.hy;
        l.setAttribute('transform', 'rotate(' + l.dataset.b + ' ' + hx + ' ' + hy + ')');
      }
      if (c.fx_noel_houle > 0) svg.querySelectorAll('.bob').forEach((g, i) =>
        loop(g, 5.5, t => 'translate(0px,' + (c.fx_noel_houle * 2.2 * Math.sin(t * 5.5 - i * 0.9)).toFixed(2) + 'px)'));
    }, delay || 0);
  }

  _noelStop(keepTimer) {
    if (!keepTimer) { clearTimeout(this._noelTimer); this._noelTimer = null; }
    if (this._noelAnim) { for (const a of this._noelAnim) a.cancel(); this._noelAnim = null; }
  }

  // Une salve de feu d'artifice (mode 1 = tricolore, 2 = Nouvel An), simulation du
  // banc a pas fixe 1/60 s. Boucle RAF tant qu'il reste une fusee ou une etincelle.
  _feuSalve(delay, mode) {
    const cv = this._elFeu;
    if (!cv || !cv.getContext) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    clearTimeout(this._feuTimer);
    this._feuTimer = setTimeout(() => {
      this._feuTimer = null;
      const W = cv.offsetWidth, H = cv.offsetHeight;
      if (!W || !H) return;
      const c = this._config, dpr = WNC_IS_LOW_POWER ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pal = mode === 2
        ? ['#ffc933', '#ffe9a8', '#ffc933', '#ff3df0', '#33e1ff', '#7dff5a']
        : (String(c.fx_feu_couleurs || '').match(/#[0-9a-f]{3,8}\b/gi) || ['#2f6bff', '#f4f7ff', '#ff2a3a']);
      const Hs = Math.min(H, 240), n = Math.max(1, Math.round(c.fx_feu_fusees));
      const plan = [], rk = [], pt = [];
      for (let k = 0; k < n; k++) plan.push({
        at: n === 1 ? 0 : k / (n - 1) * c.fx_feu_duree * (0.85 + 0.15 * Math.random()),
        x: W * (0.12 + 0.76 * Math.random()),
        y: Hs * (c.fx_feu_hauteur + (Math.random() - 0.5) * 0.22), ci: Math.floor(Math.random() * 99) });
      plan.sort((a, b) => a.at - b.at);
      const DT = 1 / 60, drag = Math.exp(-2.6 * DT);
      let t = 0;
      const step = () => {
        t += DT;
        while (plan.length && plan[0].at <= t) {
          const p = plan.shift();
          rk.push({ x: p.x + (Math.random() - 0.5) * 30, y: H + 4, tx: p.x, ty: p.y, age: 0, ci: p.ci });
        }
        for (let i = rk.length - 1; i >= 0; i--) {
          const k = rk[i];
          k.age += DT;
          const u = Math.min(k.age / 0.9, 1), e = 1 - (1 - u) * (1 - u);
          k.px = k.cx; k.py = k.cy;
          k.cx = k.x + (k.tx - k.x) * e; k.cy = k.y + (k.ty - k.y) * e;
          if (u < 1) continue;
          rk.splice(i, 1);
          const base = pal[k.ci % pal.length], m = Math.round(c.fx_feu_particules);
          for (let j = 0; j < m; j++) {
            const a = Math.random() * 6.2832, sp = c.fx_feu_rayon * 2.6 * (Math.sqrt(Math.random()) * 0.6 + 0.4);
            pt.push({ x: k.tx, y: k.ty, px: k.tx, py: k.ty, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, age: 0,
              vie: c.fx_feu_vie * (0.75 + 0.5 * Math.random()), f: Math.random() * 6.28,
              c: Math.random() < c.fx_feu_melange ? pal[Math.floor(Math.random() * pal.length)] : base });
          }
        }
        for (let i = pt.length - 1; i >= 0; i--) {
          const p = pt[i];
          p.age += DT;
          if (p.age >= p.vie) { pt.splice(i, 1); continue; }
          p.px = p.x; p.py = p.y;
          p.vx *= drag; p.vy = p.vy * drag + c.fx_feu_gravite * DT;
          p.x += p.vx * DT; p.y += p.vy * DT;
        }
      };
      // traine = effacement partiel de ce qui est deja peint (canvas transparent sur le ciel)
      const draw = () => {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0,0,0,' + (1 - c.fx_feu_trainee).toFixed(3) + ')';
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        if (c.fx_feu_fusee > 0) for (const k of rk) {
          if (k.px == null) continue;
          ctx.globalAlpha = 0.9 * c.fx_feu_fusee; ctx.strokeStyle = '#ffdcaa'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(k.px, k.py); ctx.lineTo(k.cx, k.cy); ctx.stroke();
        }
        for (const p of pt) {
          const u = p.age / p.vie;
          let a = 1 - u * u;
          if (c.fx_feu_crepite > 0 && u > 0.5) a *= 1 - c.fx_feu_crepite * (0.5 + 0.5 * Math.sin(p.age * 38 + p.f));
          if (a <= 0.01) continue;
          if (c.fx_feu_eclat > 0) {
            ctx.globalAlpha = a * 0.22 * Math.min(c.fx_feu_eclat, 1.5); ctx.fillStyle = p.c;
            ctx.beginPath(); ctx.arc(p.x, p.y, 1.2 + 2.6 * c.fx_feu_eclat, 0, 6.2832); ctx.fill();
          }
          ctx.globalAlpha = a; ctx.strokeStyle = p.c; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x + 0.01, p.y); ctx.stroke();
        }
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      };
      this._feuStop(true);
      ctx.clearRect(0, 0, W, H);
      let last = performance.now();
      const tick = now => {
        let k = Math.min(Math.round((now - last) / (DT * 1000)), 4);
        if (k > 0) last = now;
        while (k-- > 0) { step(); draw(); }
        if (plan.length || rk.length || pt.length) this._feuRAF = requestAnimationFrame(tick);
        else { this._feuRAF = null; ctx.clearRect(0, 0, W, H); }
      };
      this._feuRAF = requestAnimationFrame(tick);
    }, delay || 0);
  }

  _feuStop(keepTimer) {
    if (!keepTimer) { clearTimeout(this._feuTimer); this._feuTimer = null; }
    if (this._feuRAF) { cancelAnimationFrame(this._feuRAF); this._feuRAF = null; }
    const cv = this._elFeu;
    if (cv && cv.width) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
  }

  // Poisson d'avril : condition et temperature absurdes 3 s, puis l'aveu, puis le vrai.
  // On ne restaure que si le render n'a pas deja reecrit les elements entre-temps.
  _avrilPrank(delay) {
    clearTimeout(this._avrilTimer);
    this._avrilTimer = setTimeout(() => {
      const cond = this._elInner && this._elInner.querySelector('.wcond');
      const temp = this._elInner && this._elInner.querySelector('.wtemp');
      if (!cond || !temp) { this._avrilTimer = null; return; }
      const FAUX = ['Pluie de grenouilles', 'Averses de confettis', 'Brouillard de guimauve',
        'Neige au chocolat', 'Tornade de chats', 'Grêle de croquettes'];
      const DEG = ['451', '-273', '9000', '42', '3,14'];
      const c0 = cond.textContent, d0 = temp.getAttribute('data-t');
      const t0 = Array.from(temp.childNodes, n => n.cloneNode(true));
      const unit = (temp.querySelector('small') || {}).textContent || '°';
      const deg = DEG[Math.floor(Math.random() * DEG.length)];
      cond.textContent = _t(FAUX[Math.floor(Math.random() * FAUX.length)]);
      const sm = document.createElement('small');
      sm.textContent = unit;
      temp.replaceChildren(document.createTextNode(deg), sm);
      temp.setAttribute('data-t', deg + unit);
      const fake = cond.textContent;
      this._avrilTimer = setTimeout(() => {
        if (cond.isConnected && cond.textContent === fake) cond.textContent = _t("Poisson d'avril !") + ' 🐟';
        this._avrilTimer = setTimeout(() => {
          this._avrilTimer = null;
          if (!cond.isConnected) return;
          cond.textContent = c0; temp.replaceChildren(...t0);
          if (d0 != null) temp.setAttribute('data-t', d0);
        }, 1400);
      }, 3000);
    }, delay || 0);
  }

  _avrilStop() { clearTimeout(this._avrilTimer); this._avrilTimer = null; }

  _aurMoonLit() { return (1 - Math.cos(moonPhase() * 2 * Math.PI)) / 2; }

  _aurInit() {
    const cv = this._elAurGl;
    if (!cv || this._aurGl) return;
    const gl = WNC_GL.get();   // v3.2.0 : contexte partage
    if (!gl) return;   // pas de WebGL : pas d'aurore, et rien de casse

    const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}';
    const FS = `
precision highp float;
uniform vec2  uRes;
uniform float uTime,uBase,uAmp,uSigma,uPlis,uFin,uDerive,uOndul,uVert,uRouge,uBleu,
              uNappes,uLargeur,uCentre,uOpacity,uPulse;

float h11(float x){return fract(sin(x*127.1)*43758.5453);}
float n11(float x){
  float i=floor(x),f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(h11(i),h11(i+1.0),f);
}
float fbm11(float x){
  float s=0.0,a=0.5;
  for(int k=0;k<5;k++){ s+=a*n11(x); x*=2.03; a*=0.5; }
  return s;
}

// ── UNE nappe ────────────────────────────────────────────────────────────────
// Rendu en espace ECRAN, pas en volume : on n a pas les moyens d un ray-march
// dans une card meteo. La dissymetrie du profil suffit a vendre le volume.
vec3 nappe(vec2 uv, float seed){
  float ph = seed*13.77;

  // Ligne de base : le "S" du ruban. Elle ondule LENTEMENT (uOndul), sinon on
  // obtient un drapeau qui claque -- le vrai truc derive, il ne s agite pas.
  float base = uBase + 0.07*uAmp*(fbm11(uv.x*1.7+ph+uTime*uOndul*0.09)-0.5)
                     + 0.05*uAmp*(h11(seed+7.1)-0.5);
  // Crenelage du bord inferieur : le pied d une aurore n est JAMAIS une ligne
  // lisse, il est decoupe en dents par les plis. Deplacer la base (plutot que
  // de moduler la luminosite) est ce qui donne le pli, pas la tache.
  base += 0.055*uAmp*(fbm11(uv.x*uPlis*2.7+ph*3.1+uTime*uDerive*0.6)-0.5);
  float amp  = uAmp*(0.72+0.55*h11(seed+3.3));

  // Hauteur le long du faisceau, normalisee. <=0 : on est SOUS le bord inferieur,
  // et la il n y a rien du tout -- c est ce bord franc qui fait la signature.
  float hgt = (uv.y-base)/max(amp,1e-3);
  if(hgt<=0.0) return vec3(0.0);

  // Profil LOGNORMAL (cf entete). Normalise par son propre pic pour que uSigma
  // ne pilote QUE la dispersion et pas la luminosite -- sinon les deux curseurs
  // se battent et plus personne ne sait lequel regler.
  float l    = log(max(hgt,1e-4));
  float g    = exp(-(l*l)/(2.0*uSigma*uSigma))/(max(hgt,1e-4)*uSigma*2.5066);
  float pic  = exp(0.5*uSigma*uSigma)/(uSigma*2.5066);
  g = clamp(g/pic,0.0,1.0);

  // Plis : la structure verticale en rayons. Deux echelles -- les gros paquets
  // (uPlis) et les stries fines (uFin) qui donnent le grain de rideau.
  float ray  = fbm11(uv.x*uPlis + ph + uTime*uDerive);
  ray = pow(clamp(ray,0.0,1.0),1.6)*1.35;
  // Stries : phase BRUITEE (pas un sinus regulier, qui ferait rideau de theatre)
  // et exposant pilote par uFin -> des rayons FINS et contrastes, pas une ondulation.
  float st = 0.5+0.5*sin(uv.x*(8.0+52.0*uFin) + fbm11(uv.x*3.1+ph)*12.5
                         + uTime*uDerive*2.1);
  st = pow(st,1.0+4.0*uFin);
  // Elles se dissolvent vers le haut : en altitude le milieu est trop tenu pour
  // garder la structure des lignes de champ.
  ray *= mix(1.0,st,0.72*(1.0-smoothstep(0.10,1.10,hgt))*step(0.001,uFin));

  // Fenetre horizontale : une aurore n occupe pas toute la largeur du cadre.
  float w = smoothstep(uLargeur,uLargeur*0.35,abs(uv.x-uCentre));

  // Pulsation d ensemble, tres douce. Le writeup Stanford ne modelise AUCUNE
  // variation temporelle ; on en met un soupcon parce qu une aurore figee sur
  // un dashboard qui reste affiche 12 h a l air d un sticker.
  float pu = 1.0 + uPulse*(fbm11(uTime*0.33+seed*5.0)-0.5);

  float env = ray*w*max(pu,0.0);   // tout ce qui ne depend pas de l altitude

  // ── COULEUR PAR ALTITUDE : les trois raies, chacune a son etage ────────────
  const vec3 BLEU  = vec3(0.66,0.26,1.00);   // 427.8 nm, pied  (violet, cf plus bas)
  const vec3 VERT  = vec3(0.16,1.00,0.52);   // 557.7 nm, corps
  const vec3 ROUGE = vec3(1.00,0.20,0.26);   // 630.0 nm, sommet
  float wv = uVert  * (smoothstep(0.05,0.38,hgt)*(1.0-smoothstep(0.55,1.60,hgt)));
  float wr = uRouge * smoothstep(0.45,1.80,hgt);

  // ⚠️ LE BLEU NE SUIT PAS LE PROFIL DU FAISCEAU : en le ponderant par le
  // meme lognormal que le vert, il n existait que la ou le rideau n emet presque
  // rien -- le curseur marchait, il n eclairait pas. Or physiquement l azote ionise
  // emet dans une couche MINCE vers 100 km, pas le long des 200 km du faisceau :
  // c est un LISERE au bord inferieur, coupe net en bas (hgt<=0 est deja sorti).
  // D ou sa propre gaussienne etroite, independante de g.
  // Teinte violette et pas bleu franc : en mix-blend-mode:screen sur un ciel deja
  // bleu nuit, un bleu pur n a nulle part ou ressortir -- c est le canal rouge qui
  // le rend visible. C est aussi la couleur qu on lui voit sur les photos.
  float pied = exp(-(hgt*hgt)/(2.0*0.13*0.13));

  return env*((VERT*wv + ROUGE*wr)*g + BLEU*uBleu*pied);
}

void main(){
  vec2 uv = gl_FragCoord.xy/uRes;   // y vers le HAUT

  vec3 col = vec3(0.0);
  // Boucle a borne CONSTANTE : GLSL ES 1.0 l exige. uNappes coupe a l interieur.
  for(int k=0;k<4;k++){
    if(float(k)>=uNappes) break;
    col += nappe(uv,float(k)+1.0);
  }
  col *= clamp(uOpacity,0.0,1.0);
  col  = max(col,vec3(0.0));

  // Alpha derivee du CONTENU (meme doctrine que sky_shader) : la ou l aurore
  // n emet rien, alpha=0 et le ciel passe intact. La couche est en
  // mix-blend-mode:screen cote CSS -> les etoiles restent visibles a travers,
  // ce qui est le comportement d un milieu purement emissif.
  float a = clamp(max(col.r,max(col.g,col.b)),0.0,1.0);
  gl_FragColor = vec4(col*a,a);   // premultiplie
}
`;
    const P = WNC_GL.prog('aur', VS, FS,
      ['uRes', 'uTime', 'uBase', 'uAmp', 'uSigma', 'uPlis', 'uFin',
       'uDerive', 'uOndul', 'uVert', 'uRouge', 'uBleu', 'uNappes',
       'uLargeur', 'uCentre', 'uOpacity', 'uPulse'], 'aurore');
    if (!P) return;
    WNC_GL.hold(this);
    this._aurGl = gl; this._aurP = P; this._aurU = P.U;
    // perte de contexte : geree par WNC_GL (_glLost) ; l'aurore se fige dans son canvas 2D.

    this.setAttribute('aurgl', '');   // c'est CA qui rend le canvas visible (cf CSS)
    this._aurT0 = performance.now();
    this._aurLoop();
  }

  // hard=true : extinction VOLONTAIRE (verdict tombe, demontage) -> on efface.
  // hard=false : le contexte partage est perdu -> l'aurore reste figee a l'ecran.
  _aurStop(hard = true) {
    if (this._aurRAF) { cancelAnimationFrame(this._aurRAF); this._aurRAF = null; }
    if (hard) this._glWipe(this._elAurGl);
    this._aurGl = null; this._aurP = null; this._aurU = null;
    if (hard) this.removeAttribute('aurgl');
  }

  // Le seul point d'entree : allume, eteint, ou rattrape un contexte evince.
  // Appele par le verdict de _render et par connectedCallback.
  _aurEnsure() {
    if (this._aurOn) { if (!this._aurGl) this._aurInit(); }
    // hasAttribute : une aurore FIGEE (contexte perdu, _aurGl null) doit s'eteindre aussi
    else if (this._aurGl || this.hasAttribute('aurgl')) this._aurStop();
  }

  _aurLoop() {
    this._aurRAF = requestAnimationFrame(() => this._aurLoop());
    const gl = this._aurGl, cv = this._elAurGl;
    if (!gl || !cv) return;
    // ⚠️ On ne recree RIEN ici. Un contexte perdu detecte en pleine boucle et
    // reconstruit sur place donnerait, si la reconstruction echoue elle aussi, une
    // recreation par frame a 60 Hz. On s'eteint, et c'est _aurEnsure (au prochain
    // _render, donc dans la minute) qui retentera une fois.
    if (gl.isContextLost()) { this._aurStop(false); return; }   // figee ; WNC_GL relancera
    if (this._fxOff) return;            // hors ecran : l'IntersectionObserver du moteur FX
    const now = performance.now();
    const step = WNC_IS_LOW_POWER ? 66 : 33;   // 30 fps ; 15 sur iPad/low-power
    if (this._aurLast && now - this._aurLast < step) return;
    this._aurLast = now;

    if (!this._fitCanvas(cv)) return;
    // contexte partage : begin() pose viewport + blend et efface (cf _skyLoop)
    if (WNC_GL.begin(cv.width, cv.height) !== gl) return;
    WNC_GL.use(this._aurP);
    const c = this._config, U = this._aurU, t = (now - this._aurT0) / 1000;
    const u1 = (n, v) => { if (U[n] != null) gl.uniform1f(U[n], v); };
    gl.uniform2f(U.uRes, cv.width, cv.height);
    u1('uTime', t);
    u1('uBase', c.fx_aurore_base);
    u1('uAmp', c.fx_aurore_amplitude);
    u1('uSigma', c.fx_aurore_sigma);
    u1('uPlis', c.fx_aurore_plis);
    u1('uFin', c.fx_aurore_fin);
    u1('uDerive', c.fx_aurore_derive);
    u1('uOndul', c.fx_aurore_ondulation);
    u1('uVert', c.fx_aurore_vert);
    u1('uRouge', c.fx_aurore_rouge);
    u1('uBleu', c.fx_aurore_bleu);
    u1('uNappes', c.fx_aurore_nappes);
    u1('uLargeur', c.fx_aurore_largeur);
    u1('uCentre', c.fx_aurore_centre);
    u1('uPulse', c.fx_aurore_pulse);
    // fondu d'apparition : une aurore qui surgit d'un coup au chargement de la page
    // se voit comme un sticker. 6 s pour monter, c'est le temps d'un regard.
    u1('uOpacity', c.fx_aurore_opacite * Math.min(1, t / 6));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    WNC_GL.blit(cv);
  }


  // Rattache : on RECONSTRUIT. Copie de l'idiome de neon-dual-thermo-card-webgl
  // (_wglGraft au connectedCallback), la seule de la famille qui n'ait jamais eu ce bug.
  connectedCallback() {
    this._fetchForecast();
    if (!this._built || !this._config) return;   // le premier montage passe par _render()
    if (!this._ro) this._observeSize();
    if (this._config.sky && !this._gl) this._skyInit();
    // idem : au rattachement on ne REOUVRE pas d'office, on redemande a _fxGlEnsure.
    // (Le ciel, lui, se reinitialise inconditionnellement juste au-dessus : c'est le
    // fond de la card, il doit repeindre des le retour.)
    this._fxCapable = !!this._config.fx_gl;
    this._fxGlEnsure();
    this._skyLast = 0;              // la prochaine frame repeint tout de suite
    this._fxMixUp = null;           // invalide la mixmap de givre (taille possiblement changee)
    this._ensureFxLoop();
    // PAS `if (this._moonGl)` : au retour d'une autre vue le contexte lune a justement
    // ete evince, donc _moonGl est null -- la garde empechait la seule chose utile ici.
    this._moonEnsure();
    // meme raison pour l'aurore : son contexte a pu etre evince pendant l'absence.
    // _aurEnsure ne rallume que si le verdict de la derniere passe etait vrai.
    this._aurEnsure();
  }

  getGridOptions() { return { columns: 12, min_columns: 6 }; }
  getCardSize() { return 4; }
  static getConfigElement() { return document.createElement('weather-neon-card-webgl-editor'); }
  static getStubConfig(hass) {
    const states = hass?.states || {};
    const w = Object.keys(states).find(e => e.startsWith('weather.'));
    const al = Object.keys(states).find(e => e.includes('weather_alert'));
    const cfg = { entity: w || 'weather.home', forecast_type: 'daily', forecast_count: 5 };
    if (al) cfg.alert_entity = al;
    return cfg;
  }
}

WeatherNeonCardWebgl.styles = `
  /* fond = celui du thème (sombre semi-opaque comme les cartes natives) → lisible,
     ET laisse passer le glow néon du card-mod. PAS transparent (sinon on voit le dashboard).
     --acc = accent de la card : couleur météo (mood_accent) OU accent du thème. */
  :host { display:flow-root; }
  .wscale { transform-origin: top left; transform: scale(var(--wsc, 1));
            width: var(--wsc-w, 100%); margin-bottom: var(--wsc-mb, 0); }
  ha-card { position:relative; overflow:hidden; border-radius:var(--ha-card-border-radius,18px); color:#eef2f7;
    --acc: var(--wnc-acc, var(--accent-color, #00e5ff));
    background:var(--ha-card-background, var(--card-background-color, rgba(18,20,30,.78))); }
  .wsky { position:absolute; inset:0; z-index:0; transition:background 1.2s ease; }
  /* ciel WebGL : entre le fond .wsky (z0) et le faisceau .wbeam (z1). Jamais cliquable. */
  .wskygl { position:absolute; inset:0; width:100%; height:100%; z-index:0;
            pointer-events:none; display:block; }
  /* AURORE (easter egg) : au-dessus du ciel, SOUS les etoiles. mix-blend-mode
     screen parce que
     l'aurore est un milieu purement emissif -- elle s'ajoute, elle ne masque pas. */
  .waurgl { position:absolute; inset:0; width:100%; height:100%; z-index:0;
            pointer-events:none; display:none; mix-blend-mode:screen; }
  :host([aurgl]) .waurgl { display:block; }
  /* faisceau diagonal au coin haut-droit (règle "faisceau, pas boule") — suit l'accent */
  .wbeam { position:absolute; right:0; top:0; width:46%; height:74px; z-index:1; pointer-events:none;
    background:linear-gradient(225deg, color-mix(in srgb, var(--acc) 22%, transparent), transparent 62%);
    -webkit-mask-image:linear-gradient(to bottom,#000 35%,transparent 100%);
    mask-image:linear-gradient(to bottom,#000 35%,transparent 100%);
    transition:background .8s ease; }
  .winner { position:relative; z-index:2; padding:10px 14px 9px; }
  .whero { display:flex; align-items:center; gap:10px; }
  /* bandeau horloge (show_clock) : filet sous le bandeau, couleur = accent */
  .wclock { display:flex; align-items:baseline; gap:10px; margin:0 2px 9px; padding-bottom:10px;
    border-bottom:1px solid color-mix(in srgb, var(--acc) 24%, transparent); }
  /* le <svg> de defs (filtre canicule) est en ligne dans ha-card (display:block) : il ouvre
     une bande vide de ~21 px au-dessus de .winner, qui decentre l'heure dans le bandeau */
  ha-card.wck-on .wheat-defs { position:absolute; }
  .wck-left { justify-content:flex-start; }
  .wck-center { justify-content:center; }
  .wck-d { font-size:10px; font-weight:600; letter-spacing:1.4px; text-transform:uppercase; opacity:.62;
    white-space:nowrap; }
  .wck-t { font-size:calc(var(--wck-size, 18) * 1px); font-weight:700; letter-spacing:1.5px; line-height:1;
    font-variant-numeric:tabular-nums; color:#fff;
    text-shadow:0 0 3px rgba(255,255,255,.85), 0 0 10px var(--acc),
      0 0 24px color-mix(in srgb, var(--acc) 45%, transparent); }
  .wicon { flex:none; }
  /* temp : glow multi-couches (calé sur dual-thermo-card), couleur = accent */
  /* 50px -> 44px (vu sur telephone) : la temperature poussait la
     colonne de droite au point de tronquer le nom de la commune. On lui rend ~15 px sans qu'elle cesse d'etre l'element
     dominant de la zone hero. */
  .wtemp { flex:none; font-size:44px; font-weight:900; letter-spacing:-2.5px; line-height:.95;
    color:#fff; mix-blend-mode:screen;
    text-shadow:
      0 0 3px rgba(255,255,255,.9),
      0 0 12px var(--acc),
      0 0 30px var(--acc),
      0 0 60px color-mix(in srgb, var(--acc) 40%, transparent); }
  .wtemp small { font-size:.5em; vertical-align:super; margin-left:2px; opacity:.85; font-weight:500; }
  .wnow { flex:1; min-width:0; position:relative; }
  .wicon .wico { filter:drop-shadow(0 0 10px color-mix(in srgb, var(--acc) 28%, transparent)); }
  /* CANICULE : heat-haze sur l'icône hero. Le filtre SVG (#wheat-haze) distord l'icône ;
     la turbulence dérive via JS (_startHeat). N'affecte QUE l'icône. */
  .winner.wheat-on .wicon { filter:url(#wheat-haze); will-change:filter; }
  /* condition en cartouche néon (uppercase + liseré accent) */
  .wcond { display:inline-block; font-size:10.5px; font-weight:600; letter-spacing:1.6px;
    text-transform:uppercase; padding:3px 9px; border-radius:4px; max-width:100%;
    overflow:hidden; text-overflow:ellipsis; white-space:nowrap; box-sizing:border-box;
    border:1px solid color-mix(in srgb, var(--acc) 40%, transparent);
    border-left:3px solid var(--acc);
    background:color-mix(in srgb, var(--acc) 10%, transparent);
    text-shadow:0 0 8px color-mix(in srgb, var(--acc) 60%, transparent); }
  .waside { flex:none; display:flex; flex-direction:column; gap:8px; align-items:flex-end;
    font-size:11.5px; opacity:.92;
    /* décalé sous le disque lunaire (.wmoon / .wmoongl, ancré en haut à droite) */
    position:relative; top:42px; }
  .war { display:flex; align-items:center; gap:6px; white-space:nowrap; }
  .war b { font-weight:600; }
  .wari { display:flex; }
  .wvigi { font-size:11px; font-weight:600; margin-top:3px; letter-spacing:.3px;
    text-shadow:0 0 8px currentColor; }
  .wloc { font-size:10px; opacity:.62; margin-top:4px; letter-spacing:1.2px; text-transform:uppercase;
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .wstats { display:flex; align-items:center; justify-content:space-between; gap:6px; margin:9px 2px 0; font-size:12.5px; flex-wrap:wrap; }
  .watmo-sun { flex-direction:column; align-items:center; justify-content:center; gap:1px; padding:4px 10px; border-radius:12px; }
  .wsun-top { display:inline-flex; align-items:center; gap:5px; line-height:1.15; }
  .wsun-sub { font-size:9.5px; font-weight:600; opacity:.82; letter-spacing:.3px; line-height:1.1; }
  /* pastilles Atmo (qualité air / pollens) — couleur Atmo via la var inline color: */
  .watmo { display:inline-flex; align-items:center; gap:5px; padding:2px 9px;
    border-radius:11px; font-size:11.5px; cursor:pointer; white-space:nowrap;
    border:1px solid color-mix(in srgb, currentColor 45%, transparent);
    background:color-mix(in srgb, currentColor 12%, transparent);
    box-shadow:0 0 8px color-mix(in srgb, currentColor 28%, transparent);
    text-shadow:0 0 6px color-mix(in srgb, currentColor 60%, transparent);
    transition:filter .15s, box-shadow .15s; }
  .watmo:hover { filter:brightness(1.2); box-shadow:0 0 12px color-mix(in srgb, currentColor 45%, transparent); }
  .watmo:active { filter:brightness(.9); }
  .watmo-i { display:inline-flex; filter:drop-shadow(0 0 4px color-mix(in srgb, currentColor 70%, transparent)); }
  .watmo b { font-weight:700; letter-spacing:.2px; }
  .watmo-tr { font-size:9px; opacity:.85; margin-left:1px; }
  /* pastilles stats (humidité/vent/pression) : même style, couleur accent, non cliquables */
  .watmo-stat { color:var(--acc); cursor:default; }
  .watmo-stat:hover { filter:none; box-shadow:0 0 8px color-mix(in srgb, currentColor 28%, transparent); }

  /* ─── FORECAST : rail néon + tuiles + barre thermique min/max ─── */
  .wforecast { display:flex; justify-content:space-between; gap:6px; margin-top:9px;
    padding-top:9px; position:relative; }
  /* rail : la ligne de séparation (remplace le border-top) */
  .wforecast::before { content:""; position:absolute; top:0; left:0; right:0; height:1px;
    background:linear-gradient(90deg, transparent, rgba(255,255,255,.16) 12%, rgba(255,255,255,.16) 88%, transparent); }
  /* comète : petit segment lumineux qui parcourt lentement le rail */
  .wforecast::after { content:""; position:absolute; top:-1px; left:0; height:3px; width:64px;
    border-radius:3px; opacity:.8; filter:blur(.6px);
    background:linear-gradient(90deg, transparent, var(--acc), transparent);
    animation:wcomet 6.5s linear infinite; }
  .wday { flex:1; text-align:center; min-width:0; padding:5px 4px 7px; border-radius:10px;
    border:1px solid color-mix(in srgb, var(--acc) 16%, transparent);
    background:color-mix(in srgb, var(--acc) 4%, transparent); }
  .wday.today { border-color:color-mix(in srgb, var(--acc) 42%, transparent);
    background:color-mix(in srgb, var(--acc) 9%, transparent);
    box-shadow:inset 0 0 12px color-mix(in srgb, var(--acc) 10%, transparent); }
  .wday.today .wd { color:var(--acc); opacity:1;
    text-shadow:0 0 8px color-mix(in srgb, var(--acc) 60%, transparent); }
  .wday .wd { font-size:10.5px; opacity:.7; margin-bottom:1px; letter-spacing:.8px; }
  .wmini { display:flex; justify-content:center; margin:1px 0; }
  .wmini .wico { filter:drop-shadow(0 0 7px color-mix(in srgb, var(--acc) 28%, transparent)); }
  .whl { display:flex; justify-content:center; align-items:baseline; gap:5px; }
  .whi { font-size:14px; font-weight:600; }
  .wlo { font-size:11px; opacity:.58; }
  /* barre thermique : fourchette lo→hi du jour dans la fourchette de la semaine */
  .wrange { position:relative; height:4px; border-radius:2px; background:rgba(255,255,255,.10);
    margin:5px 3px 0; }
  .wrange i { position:absolute; top:0; bottom:0; border-radius:2px;
    box-shadow:0 0 6px rgba(255,255,255,.22); }

  /* ─── CANVAS FX (moteur unique vent/pluie/brouillard/éclairs) + givre ─── */
  /* effets meteo WebGL : meme boite et meme masque que le canvas 2D qu'il remplace. */
  .wfxgl { position:absolute; top:0; left:0; z-index:1; pointer-events:none;
    width:100%; height:100%; display:block;
    -webkit-mask:linear-gradient(90deg, transparent 0, #000 6%, #000 94%, transparent 100%);
            mask:linear-gradient(90deg, transparent 0, #000 6%, #000 94%, transparent 100%); }
  /* quand le GL tient la barre, le 2D reste dessine mais n'est plus affiche. */
  :host([fxgl]) .wfxmain { visibility:hidden; }
  /* IDEM POUR LE GIVRE. .wfrost-canvas est en z-index 2, donc
     AU-DESSUS du GL (z1) : sans cette regle le dessin bleu de dendrites du 2D
     recouvre la glace du shader -- on voyait le volet 'Actuel' du banc peint
     par-dessus le 'Propose'. Le canvas reste DESSINE : _fxFrostMap() en derive
     la mixmap (Sobel), c est la meme donnee ; il cesse juste d etre AFFICHE.
     Comme pour .wfxmain, [fxgl] retombe des que le GL ne dessine plus, donc le
     2D reprend la main tout seul : jamais d ecran sans givre. */
  :host([fxgl]) .wfrost-canvas { visibility:hidden; }
  .wfxmain { position:absolute; top:0; left:0; z-index:1; pointer-events:none;
    width:100%; height:100%;
    -webkit-mask:linear-gradient(90deg, transparent 0, #000 6%, #000 94%, transparent 100%);
            mask:linear-gradient(90deg, transparent 0, #000 6%, #000 94%, transparent 100%); }
  /* givre : couvre toute la card (cristaux des 4 coins), au-dessus des particules. */
  .wfrost-canvas { position:absolute; top:0; left:0; z-index:2; pointer-events:none;
    width:100%; height:100%; }
  /* flash d'orage : overlay piloté par le moteur d'éclairs (opacity inline, pas de CSS anim) */
  .wflash { position:absolute; top:0; left:0; right:0; height:var(--fx-h, 100%); z-index:1;
    opacity:0; pointer-events:none; mix-blend-mode:screen; transition:opacity .07s linear;
    background:linear-gradient(180deg, rgba(220,240,255,.9) 0%, rgba(150,200,255,.4) 45%, transparent 80%); }

  /* ─── PARTICULES & DÉCORS CSS (calque plein écran) ─── */
  /* LUNE WebGL : plein cadre, le shader ne peint que le disque et son halo. */
  /* ⚠️ display:none par DEFAUT. Un canvas WebGL plein cadre dont le contexte est
     mort ne compose pas 'rien' : il compose une surface OPAQUE qui ecrase le ciel
     (fond blanc + halo sombre a la place du soleil). Or ce canvas est pose en dur
     dans le DOM, donc present meme en plein jour ou la lune ne sert a rien, et
     :host([moongl]) .wmoon ne masque que le SPRITE SVG, jamais le canvas.
     On le rend visible UNIQUEMENT quand [moongl] est la -- l'attribut n'est pose
     qu'apres un _moonInit() reussi et _moonStop() le retire. Meme idiome que fxgl. */
  .wmoongl { position:absolute; inset:0; width:100%; height:100%; z-index:1;
             pointer-events:none; display:none; }
  :host([moongl]) .wmoongl { display:block; }
  /* E.T. : au-dessus de la lune (meme z-index, plus loin dans le DOM), invisible au
     repos -- seule l'animation one-shot le fait apparaitre (fill:none au retour). */
  .wfeu { position:absolute; inset:0; width:100%; height:100%; z-index:1; pointer-events:none; }
  .wnoel { position:absolute; left:0; top:0; z-index:1; overflow:visible; opacity:0;
           transform-origin:50% 50%; pointer-events:none; }
  .wnoel g { transform-origin:0 0; }
  .wet { position:absolute; left:0; top:0; z-index:1; overflow:visible; opacity:0;
         transform-origin:50% 50%; pointer-events:none; }
  /* le sprite SVG ne s'efface que si la lune GL est REELLEMENT vivante */
  :host([moongl]) .wmoon { display:none; }
  .wfxlayer { position:absolute; inset:0; z-index:1; overflow:hidden; pointer-events:none; }
  .wfx { position:absolute; inset:0; }
  .wfx-rain { position:absolute; top:-12%; width:1.5px; height:16px;
    background:linear-gradient(transparent, rgba(125,249,255,.6)); animation:wrain linear infinite; }
  /* NEIGE PARALLAXE : la tuile de radial-gradients (--snow-grad, posée inline) défile en
     background-position. 3 calques (élément + :before + :after) à 3 vitesses/blurs/opacités
     → profondeur. Limitée à la zone hero via --fx-h, comme les canvas. */
  .wsnowfield, .wsnowfield::before, .wsnowfield::after {
    content:""; position:absolute; top:0; left:0; right:0; height:var(--fx-h, 100%);
    background-image:var(--snow-grad); background-repeat:repeat;
    background-size:600px 600px; animation:wsnowfall 3s linear infinite; }
  .wsnowfield::after  { opacity:.4;  filter:blur(3px);   animation-duration:6s; margin-left:-200px; }
  .wsnowfield::before { opacity:.65; filter:blur(1.5px); animation-duration:9s; margin-left:-300px; }
  .wfx-dust { position:absolute; width:3px; height:3px; border-radius:50%;
    background:#ffe9a8; opacity:.5; animation:wdust ease-in-out infinite; }
  /* god-rays : 3 faisceaux inclinés qui respirent (base d'inclinaison via --ra) */
  .wray { position:absolute; top:-40%; width:120px; height:150%; pointer-events:none;
    background:linear-gradient(180deg, rgba(255,214,90,.16), transparent 75%);
    filter:blur(9px); transform-origin:top center; transform:rotate(var(--ra,14deg));
    animation:wraybreathe 6s ease-in-out infinite; }
  /* nuit étoilée : étoiles qui scintillent + lune (phase réelle) + filantes one-shot */
  .wstar { position:absolute; border-radius:50%; background:#dfeeff;
    animation:wtwinkle ease-in-out infinite; }
  /* Voie lactée : sous les étoiles (z-index 0), comme le ciel GL .wskygl */
  .wmilky { position:absolute; inset:0; z-index:0; pointer-events:none; }
  .wmoon { position:absolute; right:16px; top:8px;
    filter:drop-shadow(0 0 8px rgba(210,230,255,.5)); }
  .wshoot { position:absolute; width:52px; height:1.5px; border-radius:2px; pointer-events:none;
    background:linear-gradient(90deg, transparent, #fff); opacity:0;
    animation:wshootA .9s ease-out forwards; }

  /* ─── SCANLINES NÉON (Neo Tokyo) ─── */
  .wscan { position:absolute; inset:0; z-index:3; pointer-events:none; mix-blend-mode:overlay;
    background:repeating-linear-gradient(0deg, rgba(0,229,255,.08) 0px, rgba(0,229,255,.08) 1px, transparent 2px, transparent 4px);
    animation:wscanmove 9s linear infinite; }

  /* ─── iPad/mobile (.low-power) : coupe TOUT ce qui anime en continu ───
     Posé via JS (WNC_IS_LOW_POWER) → n'affecte que l'iPad, jamais le PC.
     Les canvas tournent en version allégée ; ici on coupe scanline + glitch +
     toutes les animations CSS résiduelles (drift nuages, comète, twinkle, etc.). */
  :host(.low-power) .wscan { display:none; }
  :host(.low-power) .wcatband { display:none; }   /* GLITCH off */
  :host(.low-power) .wforecast::after { display:none; }   /* comète figée sinon */
  :host(.low-power) * { animation:none !important; }
  /* …MAIS on garde le minimum d'animation météo voulu sur Companion :
     pluie/neige CSS de secours + étoile filante (one-shot court). */
  :host(.low-power) .wfx-rain  { animation-name:wrain !important; }
  :host(.low-power) .wsnowfield          { animation:wsnowfall 3s linear infinite !important; }
  :host(.low-power) .wsnowfield::after   { animation:wsnowfall 6s linear infinite !important; }
  :host(.low-power) .wsnowfield::before  { animation:wsnowfall 9s linear infinite !important; }
  :host(.low-power) .wshoot { animation:wshootA .9s ease-out forwards !important; }

  /* typo Orbitron optionnelle (config orbitron: true) */
  :host(.wnc-orbitron) .wtemp, :host(.wnc-orbitron) .wd, :host(.wnc-orbitron) .whi {
    font-family:'Orbitron','Segoe UI',sans-serif; letter-spacing:0; }

  /* glitch : superpose le split RGB AU glow multi-couches (au lieu de l'écraser) */
  .wtemp-glitch { text-shadow:
      0 0 3px rgba(255,255,255,.9),
      0 0 12px var(--acc),
      0 0 30px var(--acc),
      0 0 60px color-mix(in srgb, var(--acc) 40%, transparent),
      1.5px 0 rgba(255,45,107,.7),
      -1.5px 0 rgba(0,229,255,.7);
    animation:wtglitch 5s steps(1) infinite; }

  /* ─── ANTI-BROUILLARDS (v3.2.1) ───
     En brouillard, l'accent passe a #9fb2c9 (gris-bleu pale) sur le degrade gris du
     ciel 'fog', que les nappes billboards eclaircissent encore. Du pale sur du pale :
     les textes s'y noient. Le brouillard est valide du premier coup, on n'y touche
     PAS : on detache les textes. .wfog-on est pose par _render ; --wfk = fx_antibrouillard.
     - Contre-halo sombre : herite par tous les textes via .winner. Il est EN TETE de
       liste la ou un element a deja son glow, parce que la 1re ombre est peinte
       au-dessus des suivantes : liseré net, neon conserve.
     - .wtemp quitte mix-blend-mode:screen. Un screen ne fait qu'eclaircir : il
       annulerait le contre-halo, et c'est lui qui fond le chiffre dans le voile.
     - Opacites des textes secondaires remontees : l'opacite eteint aussi le halo.
     - Cartouche, pastilles et tuiles de prevision : plaque sombre sous le texte. La
       bande du bas est sous la nappe basse (fogx_ground), la plus dense.
     Rien de tout ca ne s'applique hors brouillard et neige (v3.3.0 : la neige
     couvre toute la card) : la classe ne se pose pas. */
  .winner.wfog-on {
    --wfo:  rgb(0 0 0 / calc(var(--wfk, .7) * .85));
    --wfo2: rgb(0 0 0 / calc(var(--wfk, .7) * .5));
    --wfp:  rgb(6 10 18 / calc(var(--wfk, .7) * .42));
    text-shadow:0 0 2px var(--wfo), 0 0 6px var(--wfo2); }
  .winner.wfog-on .wtemp { mix-blend-mode:normal; text-shadow:
      0 0 2px var(--wfo), 0 1px 7px var(--wfo2),
      0 0 3px rgba(255,255,255,.9), 0 0 12px var(--acc), 0 0 30px var(--acc),
      0 0 60px color-mix(in srgb, var(--acc) 40%, transparent); }
  .winner.wfog-on .wtemp-glitch { text-shadow:
      0 0 2px var(--wfo), 0 1px 7px var(--wfo2),
      0 0 3px rgba(255,255,255,.9), 0 0 12px var(--acc), 0 0 30px var(--acc),
      0 0 60px color-mix(in srgb, var(--acc) 40%, transparent),
      1.5px 0 rgba(255,45,107,.7), -1.5px 0 rgba(0,229,255,.7); }
  .winner.wfog-on .wcond { background:var(--wfp);
    text-shadow:0 0 2px var(--wfo), 0 0 8px color-mix(in srgb, var(--acc) 60%, transparent); }
  .winner.wfog-on .wvigi { text-shadow:0 0 2px var(--wfo), 0 0 8px currentColor; }
  .winner.wfog-on .waside { opacity:1; }
  .winner.wfog-on .wloc { opacity:calc(.62 + .33 * var(--wfk, .7)); }
  .winner.wfog-on .watmo { background:var(--wfp);
    text-shadow:0 0 2px var(--wfo), 0 0 6px color-mix(in srgb, currentColor 60%, transparent); }
  .winner.wfog-on .wicon .wico { filter:drop-shadow(0 0 1.5px var(--wfo))
      drop-shadow(0 0 10px color-mix(in srgb, var(--acc) 28%, transparent)); }
  .winner.wfog-on .wmini .wico { filter:drop-shadow(0 0 1.5px var(--wfo))
      drop-shadow(0 0 7px color-mix(in srgb, var(--acc) 28%, transparent)); }
  .winner.wfog-on .wday { background:var(--wfp); }
  .winner.wfog-on .wday.today {
    background:linear-gradient(color-mix(in srgb, var(--acc) 12%, transparent),
      color-mix(in srgb, var(--acc) 12%, transparent)) var(--wfp); }
  .winner.wfog-on .wday .wd { opacity:calc(.7 + .3 * var(--wfk, .7)); }
  .winner.wfog-on .wday.today .wd { opacity:1;
    text-shadow:0 0 2px var(--wfo), 0 0 8px color-mix(in srgb, var(--acc) 60%, transparent); }
  .winner.wfog-on .wlo { opacity:calc(.58 + .35 * var(--wfk, .7)); }
  .winner.wfog-on .wrange { background:rgba(255,255,255,.22); box-shadow:0 0 0 1px var(--wfo2); }
  .winner.wfog-on .wforecast::before { background:linear-gradient(90deg, transparent,
      rgba(255,255,255,.32) 12%, rgba(255,255,255,.32) 88%, transparent); }

  /* ─── GLITCH émerge du DIVIDER du forecast (principe glitch-header.js) ───
        .wcatband = bande ancrée sur la ligne de séparation, clippée vers le haut ;
        le chat est planqué SOUS la ligne (translateY 100%) et pop par rafales (JS). */
  .wcatband { position:absolute; left:0; right:0; bottom:100%; height:60px;
    overflow:hidden; pointer-events:none; z-index:4; }
  /* X aléatoire le long du divider via --pop-x (posé par le JS), opacité réduite (discret) */
  .wcat { width:58px; height:52px; position:absolute; bottom:0; left:var(--pop-x,42%);
    transform:translateY(110%);  /* caché sous le divider au repos */
    opacity:.62; mix-blend-mode:screen; filter:drop-shadow(0 0 7px var(--cat-glow,#4af2a1)); }
  .wcat svg { position:absolute; left:0; top:0; width:58px; height:52px; }
  /* POP : émerge, joue, replonge (JS pose .wcat-pop le temps de l'apparition) */
  .wcat.wcat-pop { animation:wcatpop var(--pop-dur,2800ms) ease-in-out; }
  /* card trop étroite (portrait serré) → pas de pop */
  .winner.w-narrow .wcatband { display:none; }
  .wcat-r { animation:wcatr 2.8s steps(2) infinite; }
  .wcat-c { animation:wcatc 2.8s steps(2) infinite; }
  .wcat-shiver { animation:wcatshiver .25s steps(2) infinite; }
  .wcat-crazy .wcat-r { animation:wcatr 1s steps(2) infinite; }
  .wcat-crazy .wcat-c { animation:wcatc 1s steps(2) infinite; }
  /* brique d'anim jouée PENDANT le pic du pop (sur le calque principal interne) */
  .wcat-do-nod  .wcat-m { animation:wcatnod 1.2s ease-in-out; }
  .wcat-do-wink .wcat-lid { animation:wcatwink .42s ease-in-out .6s; }
  .wcat-do-vib  .wcat-m { animation:wcatvib .4s steps(2) 3; }
  .wcat-lid { transform-box:fill-box; transform-origin:center top; transform:scaleY(0); }
  .wcat.wcat-out { transform:translateY(0); }
  .wcat svg { overflow:visible; }
  .wcat-lidl { transform-box:fill-box; transform-origin:center top; transform:scaleY(0); }
  .wcat-lid, .wcat-lidl { transition:transform .08s linear; }
  .wcat-fog .wcat-lid, .wcat-fog .wcat-lidl { transform:scaleY(var(--plisse,.55)); }
  .wcat-sleep .wcat-lid, .wcat-sleep .wcat-lidl,
  .wcat-blink .wcat-lid, .wcat-blink .wcat-lidl { transform:scaleY(1); animation:none; }
  .wcat-scarf rect { animation:wcatscarf var(--edur,.6s) steps(2) infinite; }
  .wcat-scarf rect:nth-child(2) { animation-delay:calc(var(--edur,.6s) * -.33); }
  .wcat-scarf rect:nth-child(3) { animation-delay:calc(var(--edur,.6s) * -.66); }
  @keyframes wcatscarf { 0%,100%{transform:translateY(calc(var(--eamp,2.5px) * -.5))} 50%{transform:translateY(calc(var(--eamp,2.5px) * .5))} }
  .wcat-sleep svg { transform-origin:50% 82%; animation:wcatbreathe 3.2s ease-in-out infinite; }
  .wcat-sleep .wcat-r { animation:wcatr 2.8s steps(2) infinite, wcatbreathe 3.2s ease-in-out infinite; }
  .wcat-sleep .wcat-c { animation:wcatc 2.8s steps(2) infinite, wcatbreathe 3.2s ease-in-out infinite; }
  @keyframes wcatbreathe { 0%,100%{ scale:1.04 var(--boule,.85); }
    50%{ scale:1 calc(var(--boule,.85) + var(--souffle,.04)); } }
  .wcat-z text { font:700 var(--zs,8px) monospace; opacity:0; animation:wcatz var(--zdur,2.6s) linear infinite; }
  .wcat-z text:nth-child(2) { animation-delay:calc(var(--zdur,2.6s) * -.33); }
  .wcat-z text:nth-child(3) { animation-delay:calc(var(--zdur,2.6s) * -.66); }
  @keyframes wcatz { 0%{opacity:0; transform:translate(0,0)} 15%{opacity:1}
    100%{opacity:0; transform:translate(7px,-14px)} }

  @keyframes wdrift { 0%,100%{transform:translateX(0)} 50%{transform:translateX(4px)} }
  @keyframes wrain { to { transform:translateY(260px); } }
  /* neige parallaxe : la tuile (600px) défile d'une hauteur complète → boucle invisible */
  @keyframes wsnowfall { to { background-position-y:600px; } }
  @keyframes wdust { 0%,100%{transform:translateY(0);opacity:.4} 50%{transform:translateY(-12px);opacity:.85} }
  @keyframes wraybreathe { 0%,100% { opacity:.65; transform:rotate(var(--ra,14deg)); }
    50% { opacity:1; transform:rotate(calc(var(--ra,14deg) + 1.5deg)) scaleY(1.05); } }
  @keyframes wtwinkle { 0%,100%{opacity:var(--tw-lo,.25)} 50%{opacity:var(--tw-hi,1)} }
  @keyframes wshootA { 0% { transform:rotate(var(--sa,24deg)) translateX(0); opacity:0; }
    12% { opacity:.95; } 100% { transform:rotate(var(--sa,24deg)) translateX(120px); opacity:0; } }
  @keyframes wcomet { 0% { left:0; transform:translateX(-110%); } 100% { left:100%; transform:translateX(10%); } }
  @keyframes wscanmove { to { background-position:0 220px; } }
  @keyframes wtglitch { 0%,92%,100%{transform:translate(0)} 93%{transform:translate(-2px,1px)} 95%{transform:translate(2px,-1px)} 97%{transform:translate(-1px,0)} }
  @keyframes wcatr { 0%,80%{transform:translate(0)} 85%{transform:translate(-4px,1px)} 91%{transform:translate(3px,-1px)} 97%{transform:translate(-2px,0)} }
  @keyframes wcatc { 0%,80%{transform:translate(0)} 85%{transform:translate(4px,-1px)} 91%{transform:translate(-3px,1px)} 97%{transform:translate(2px,0)} }
  /* propriété translate (et non transform) : se compose avec le translateY du pop, sinon
     le grelottement écrase la position cachée et GLITCH reste sorti en permanence */
  @keyframes wcatshiver { 0%,100%{translate:0 0} 25%{translate:calc(var(--grelot,1.2px) * -1) 0} 75%{translate:var(--grelot,1.2px) .4px} }
  @keyframes wcatnod { 0%,100%{transform:translateY(0)} 30%{transform:translateY(4px)} 60%{transform:translateY(0)} 80%{transform:translateY(2px)} }
  @keyframes wcatvib { 0%,100%{transform:translate(0)} 50%{transform:translate(1.2px,-.6px)} }
  /* wink : la paupière descend (0→1, ferme l'œil) puis remonte (1→0, rouvre) */
  @keyframes wcatwink { 0%,100%{transform:scaleY(0)} 45%,55%{transform:scaleY(1)} }
  /* POP : émerge du divider (110%→0, sort la tête+corps), tient un instant, replonge */
  @keyframes wcatpop {
    0%   { transform:translateY(110%); }
    18%  { transform:translateY(-2%); }   /* sort entièrement avec un léger dépassement */
    24%  { transform:translateY(2%); }
    80%  { transform:translateY(0%); }    /* reste visible pendant le numéro */
    100% { transform:translateY(110%); }  /* replonge sous le divider */
  }
`;


WeatherNeonCardWebgl.FX_VS = `attribute vec2 p;varying vec2 vUv;
void main(){ vUv=p*0.5+0.5; gl_Position=vec4(p,0.0,1.0); }`;
WeatherNeonCardWebgl.FX_FS = `precision highp float;
varying vec2 vUv;
uniform sampler2D uSharp,uBlur,uMix,uInk;
uniform vec2 uRes;
uniform float uTime,uCap;
uniform float uHeatLvl,uHeatAmp,uHeatFreq,uHeatSquash,uHeatRise,uHeatChurn,uHeatSrc,uHeatFall,uHeatAniso,uHeatMir,uHeatGlow,uHeatTint,uHeatSat,uHeatGrain;
uniform float uWindWarp,uWindTurb,uWindSwirl,uWindTint,uWindTimeScale;
uniform float uRainLvl,uRainSize,uRainDens,uRainRefr,uRainFog,uRainSlide,uRainSpec;
uniform float uFrAmt,uFrSteep,uFrStr,uFrThick,uFrSpec,uFrRelief,uFrTile,uFrTint,uFrSpark,uFrDens,uFrCouv,uFrLis,uFrSeuil;
uniform float uFogAmt;
uniform sampler2D uFog;
uniform sampler2D uSnow;
float h21(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
// ── Micro-relief de glace ────────────────────────────────────────────────────
//    Tient lieu du _IceTex de Riccardi. VU SEULEMENT dans les branches, et STATIQUE :
//    aucun uTime ici, le givre ne respire pas.
float frH21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float frVn(vec2 p){
  vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(frH21(i),frH21(i+vec2(1.0,0.0)),u.x),
             mix(frH21(i+vec2(0.0,1.0)),frH21(i+vec2(1.0,1.0)),u.x), u.y);
}
float icH(vec2 p){ return frVn(p)*0.6 + frVn(p*2.3+7.1)*0.3 + frVn(p*5.1+3.3)*0.1; }
vec3 iceNormal(vec2 q){
  vec2 p = q*uFrTile*vec2(uRes.x/uRes.y,1.0);
  float e = 0.06;
  vec2 g = vec2(icH(p+vec2(e,0.0))-icH(p-vec2(e,0.0)),
                icH(p+vec2(0.0,e))-icH(p-vec2(0.0,e)))/(2.0*e);
  return normalize(vec3(-g*uFrRelief, 1.0));
}
float vnoise(vec3 p){
  vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float a=h21(i.xy+i.z*37.0), b=h21(i.xy+vec2(1.0,0.0)+i.z*37.0);
  float c=h21(i.xy+vec2(0.0,1.0)+i.z*37.0), d=h21(i.xy+vec2(1.0,1.0)+i.z*37.0);
  float e=h21(i.xy+(i.z+1.0)*37.0), g=h21(i.xy+vec2(1.0,0.0)+(i.z+1.0)*37.0);
  float h=h21(i.xy+vec2(0.0,1.0)+(i.z+1.0)*37.0), k=h21(i.xy+vec2(1.0,1.0)+(i.z+1.0)*37.0);
  return mix(mix(mix(a,b,f.x),mix(c,d,f.x),f.y), mix(mix(e,g,f.x),mix(h,k,f.x),f.y), f.z);
}
float fbm(vec3 p){ return vnoise(p)*0.58+vnoise(p*2.07)*0.28+vnoise(p*4.11)*0.14; }
#ifdef FX_RAIN
float rainH(vec2 uv){
  float t=uTime*uRainSlide;
  float h=0.0;
  for(int L=0;L<2;L++){
    float sc = mix(9.0,17.0,float(L))/max(0.35,uRainSize);
    vec2 g=vec2(uv.x*sc*(uRes.x/uRes.y), uv.y*sc);
    vec2 id=floor(g), f=fract(g)-0.5;
    float r1=h21(id+float(L)*17.0), r2=h21(id+vec2(3.7,9.1)+float(L)*17.0);
    if(r1 > 1.0-uRainDens*uRainLvl){
      float sp=0.35+r2*0.65;
      float yy=fract(r2-t*0.16*sp);
      vec2 c=vec2((r2-0.5)*0.55, yy-0.5);
      float rad=(0.13+r1*0.15);
      h += smoothstep(rad,0.0,length((f-c)*vec2(1.0,0.9)))*(0.65+0.35*r1);
      float above=clamp((f.y-c.y)/0.55,0.0,1.0);
      h += smoothstep(rad*0.40,0.0,abs(f.x-c.x))*above*0.35;
    }
  }
  return h;
}
#endif
void main(){
  vec2 uv=vUv;
  vec2 air=vec2(0.0);
  vec2 glass=vec2(0.0);
  float wet=0.0, glint=0.0;
#ifdef FX_HEAT
  float hm=exp(-max(0.0,uv.y-uHeatSrc)/max(0.02,uHeatFall*0.5));
  hm*=smoothstep(0.0,max(0.001,uHeatSrc),uv.y);
  float hdrive=hm*uHeatLvl;
  vec3 hq=vec3(uv.x*uHeatFreq, uv.y*uHeatFreq/uHeatSquash - uTime*uHeatRise, uTime*uHeatChurn);
  float hn1=fbm(hq)*2.0-1.0, hn2=fbm(hq+vec3(11.7,5.3,2.1))*2.0-1.0;
  air += vec2(hn2*(1.0-uHeatAniso), hn1*uHeatAniso)*uHeatAmp*hdrive;
  air.y += (fbm(vec3(uv*uHeatFreq*5.5,uTime*3.1))*2.0-1.0)*uHeatGrain*uHeatAmp*0.35*hdrive;
#endif
#ifdef FX_WIND
  vec3 wq=vec3(uv.x*uWindTurb*0.45 - uTime*0.45, uv.y*uWindTurb*0.45, uTime*uWindTimeScale);
  float wn=fbm(wq)*2.0-1.0;
  float bend=fbm(wq+vec3(4.4,1.2,0.0))*2.0-1.0;
  vec2 wdir=normalize(vec2(1.0, clamp(bend*uWindSwirl*0.8,-1.2,1.2)));
  air += vec2(wdir.x*0.25, wdir.y+wn*0.5)*uWindWarp;
#endif
  float al=length(air);
  if(al>uCap) air*=uCap/al;
#ifdef FX_FROST
  vec4 mm=texture2D(uMix,uv);
  vec2 fn=(mm.rg-0.5)*2.0;
  float density=clamp(mm.b*uFrDens,0.0,1.0);
  float opacity=clamp(mm.a*uFrCouv,0.0,1.0);
  float frLum=dot(texture2D(uInk,uv).rgb, vec3(0.299,0.587,0.114));
  float clear=smoothstep(uFrSeuil,uFrSeuil+0.18,frLum)*uFrLis;
  density*=1.0-clear; opacity*=1.0-clear;
  float gradient=pow(max(opacity,1e-4), max(uFrSteep-(uFrAmt*uFrSteep),0.0))*uFrAmt;
  gradient*=smoothstep(0.0,0.02,opacity);
  // /!\ LA ligne qui fait la PLAQUE. Sans elle on garde la magnitude brute du Sobel,
  // nulle partout sauf sur le trait : la scene n est refractee que sur les nervures et
  // le givre lit "toile d araignee". Normalisee, la normale n est plus qu une DIRECTION
  // et c est opacity seule qui dose -- toute la zone gelee devient du verre.
  fn=normalize(fn+vec2(1e-5));
  density*=gradient; opacity*=gradient;
  density=mix(density*density*density*density*density, density, uFrThick)*mix(3.0,0.75,uFrThick);
  // Chez Riccardi thickness pilote AUSSI l amplitude de la normale, donc la REFRACTION :
  // sans cette ligne le curseur ne touche que la densite et parait mort a l oeil.
  fn*=mix(0.2,1.0,uFrThick);
  fn*=opacity;
  glass += fn*uFrStr;
#endif
#ifdef FX_RAIN
  float e=1.5/uRes.y;
  float h0=rainH(uv);
  float hx=rainH(uv+vec2(e,0.0)), hy=rainH(uv+vec2(0.0,e));
  vec2 rn=vec2(h0-hx,h0-hy)*40.0;
  glass += rn*uRainRefr*2.6;
  wet=clamp(h0*2.2,0.0,1.0);
  vec3 N=normalize(vec3(rn*0.5,1.0));
  glint=pow(max(dot(N,normalize(vec3(-0.5,0.7,0.6))),0.0),26.0)*uRainSpec*wet;
#endif
  vec2 off=(air+glass)/uRes;
  vec2 suv=clamp(uv+off,0.002,0.998);
  vec4 s4=texture2D(uSharp,suv);
  vec3 col=s4.rgb;
  // Sur un canvas plein, gl_FragColor.a=1.0 serait sans effet.
  // Dans la card le canvas d'effets est MAJORITAIREMENT TRANSPARENT (il se superpose
  // a la card) -- garder a=1 rendrait le calque opaque et masquerait tout. On part
  // donc de l'alpha de la source, et chaque effet AJOUTE sa propre couverture.
  float alpha=s4.a;
  // Lumiere ADDITIVE pure (billboards du fog) : la sortie finale fait *alpha sur col,
  // donc tout ce qui passe par col est ecrase par un alpha faible. fogAdd contourne
  // ce *alpha -- trouve par calcul sur la mesure (FBO a=27/255 -> contribution reelle
  // ~0.007 au lieu de 0.067 attendu).
  vec3 fogAdd=vec3(0.0);
#ifdef FX_SNOW
  // neige GL_POINTS (_snowFbo, PREMULTIPLIEE). Elle tombe DEHORS : lue a suv (la
  // coordonnee refractee, comme la scene) et posee AVANT tous les effets de vitre
  // -- gouttes, givre, brume passent par-dessus, comme quand elle etait peinte dans
  // la texture de scene. col est en couleur DROITE et la sortie fait col*alpha :
  // composition « over » en premultiplie, puis retour en couleur droite.
  vec4 sn=texture2D(uSnow,suv);
  float sna=sn.a+alpha*(1.0-sn.a);
  col=(sn.rgb+col*alpha*(1.0-sn.a))/max(sna,1e-4);
  alpha=sna;
#endif
#ifdef FX_RAIN
  vec4 b4=texture2D(uBlur,suv);
  col=mix(mix(col,b4.rgb,uRainFog*uRainLvl), col, wet);
  col+=vec3(0.85,0.93,1.0)*glint;
  // La goutte est de la MATIERE : elle existe meme la ou la scene est vide -- sinon
  // il ne pleut que devant les nuages et la vitre est seche partout ailleurs.
  // MAIS la ou la scene est vide, son rgb vaut 0 : lui donner de l'alpha sans lui
  // donner de couleur peint une GOUTTE NOIRE. Le verre mouille n'est pas noir, il est clair : on donne donc a cette
  // couverture propre sa propre teinte, ponderee par ce qu'elle ajoute au-dela de
  // la scene. Invisible quand la scene remplit tout le canvas.
  float drop=max(wet*0.55,glint);
  // /!\ INERTE des que la card fournit la PLAQUE de fond (uSharp opaque -> s4.a=1
  // -> sup=0). Ce bloc ne reste que comme filet : si la plaque ne peut pas etre
  // construite, mieux vaut une goutte gris-bleu qu'une goutte noire.
  float sup=max(drop-s4.a,0.0);              // couverture creee EX NIHILO
  col=mix(col, vec3(0.62,0.72,0.85), clamp(sup/max(drop,1e-4),0.0,1.0)*0.9);
  alpha=max(mix(mix(alpha,b4.a,uRainFog*uRainLvl), alpha, wet), drop);
#endif
#ifdef FX_HEAT
  if(uHeatMir>0.0){
    float band=smoothstep(uHeatSrc*1.9,0.0,uv.y);
    vec2 ruv=clamp(vec2(suv.x,2.0*uHeatSrc-suv.y+0.02),0.002,0.998);
    col=mix(col,texture2D(uSharp,ruv).rgb,band*uHeatMir*uHeatLvl*0.85);
  }
#endif
#ifdef FX_FROST
  // Modele d eclairage de Riccardi, repris ligne a ligne.
  // /!\ La lumiere DEPEND DE LA POSITION ECRAN : c est elle qui donne le galbe rond
  // a la plaque de glace. Une direction fixe rend la surface plate -- c etait le cas
  // avant.
  vec3 lsrc=normalize(vec3(uv*2.0-1.0,1.0));
  vec3 iceN=iceNormal(uv);
  float NdotL=clamp(dot(iceN,lsrc),0.0,1.0);
  // uFrSpec est l EXPOSANT speculaire (defaut 2.0), pas une intensite : un 18 en dur
  // concentrait le reflet en points minuscules au lieu de l etaler sur la plaque.
  float NdotV=pow(max(dot(reflect(lsrc,iceN),vec3(0.0,0.0,-1.0)),0.0),uFrSpec);
  float tw=1.0;
  if(uFrSpark>0.0){
    tw=1.0+uFrSpark*(sin(uTime*2.1+h21(floor(uv*uFrTile*0.9))*6.2831)*0.5+0.5);
  }
  vec3 col3=mix(vec3(0.80,0.82,0.90),vec3(0.55,0.78,1.0),uFrTint);
  // Le speculaire est DANS la glace epaisse, pas ajoute par-dessus : sinon il brille
  // aussi la ou il n y a pas de givre.
  vec3 thick=col3*NdotL + col3*NdotV*tw + col3*0.05;
  float aTex=clamp(icH(uv*uFrTile*vec2(uRes.x/uRes.y,1.0)),0.0,1.0);
  float k=clamp(density*opacity*mix(1.1,0.8,aTex*3.0),0.0,1.0);
  col=mix(col,thick,k);
  alpha=max(alpha,k);                       // la glace est du depot : elle couvre
#endif
#ifdef FX_FOG
  vec3 fogc=mix(vec3(0.62,0.74,0.84),vec3(0.60,0.55,0.82),0.30);
  float depth=smoothstep(0.75,0.05,uv.y);
  float fk=uFogAmt*0.55*(0.35+0.65*depth);
  col=mix(col,fogc,fk);
  alpha=max(alpha,fk);                      // la brume est un voile : elle a sa densite
  // nappes billboards : rendues a part dans _fogFbo en
  // additif ONE,ONE -- fp.rgb est deja de la lumiere PREMULTIPLIEE (FOG_FS sort hue*k,k).
  // uv non deforme (pas suv) : les billboards sont en espace ecran pur, la deformation
  // vitre (pluie/givre) ne doit pas les etirer.
  vec4 fp=texture2D(uFog,uv);
  // fogAdd contourne le *alpha de la sortie finale : mis dans col, fp.rgb*fp.a etait
  // ecrase deux fois (mix() par fpk PUIS *alpha en sortie) -> contribution ecran
  // ~0.007 au lieu de ~0.07, invisible. Ici il s'ajoute tel quel apres le *alpha.
  fogAdd+=fp.rgb;
#endif
#ifdef FX_HEAT
  float htLum=dot(col,vec3(0.299,0.587,0.114));
  col=mix(col,mix(vec3(htLum),vec3(1.0,0.86,0.55)*htLum*1.15,0.65),uHeatSat*hdrive);
  float hglow=uHeatGlow*hdrive*0.30;
  col+=mix(vec3(1.0,0.72,0.32),vec3(1.0,0.34,0.16),uHeatTint)*hglow;
  // le vent et le gros de la chaleur ne sont que des DISTORSIONS : ils deplacent des
  // pixels sans en creer, donc ils ne touchent pas l'alpha. Seul le glow ajoute
  // de la lumiere la ou il n'y avait rien.
  alpha=max(alpha,hglow);
#endif
  alpha=clamp(alpha,0.0,1.0);
  // sortie PREMULTIPLIEE : le contexte est cree en premultipliedAlpha:true et blende
  // en ONE/ONE_MINUS_SRC_ALPHA (meme convention que le shader du ciel). Sans le *alpha
  // les bords transparents laveraient le fond du theme au lieu de le laisser passer.
  // fogAdd s'ajoute APRES le *alpha : c'est de la lumiere pure deja premultipliee par
  // le FBO source (ONE,ONE), la passer par le *alpha du calque l'ecrasait a nouveau.
  gl_FragColor=vec4(clamp(col,0.0,1.0)*alpha + fogAdd, alpha);
}`;
WeatherNeonCardWebgl.FX_UNAMES = ["uSharp", "uBlur", "uMix", "uInk", "uRes", "uTime", "uCap", "uHeatLvl", "uHeatAmp", "uHeatFreq", "uHeatSquash", "uHeatRise", "uHeatChurn", "uHeatSrc", "uHeatFall", "uHeatAniso", "uHeatMir", "uHeatGlow", "uHeatTint", "uHeatSat", "uHeatGrain", "uWindWarp", "uWindTurb", "uWindSwirl", "uWindTint", "uRainLvl", "uRainSize", "uRainDens", "uRainRefr", "uRainFog", "uRainSlide", "uRainSpec", "uFrAmt", "uFrSteep", "uFrStr", "uFrThick", "uFrSpec", "uFrRelief", "uFrTile", "uFrTint", "uFrSpark", "uFrDens", "uFrCouv", "uFrLis", "uFrSeuil", "uFogAmt", "uFog", "uSnow"];

// ── BROUILLARD GL : nappes billboards additives, rendues dans un FBO a part puis
//    composees dans le shader vitre (cf bloc FX_FOG ci-dessus). Buffer STATIQUE de
//    quads (pas d'instancing -- ANGLE_instanced_arrays absent sur certains WebView
//    Android) : chaque sommet porte son coin + sa graine d'instance, toute l'anim
//    (derive, rotation, cycle de vie) se calcule dans le vertex shader via uTime.
WeatherNeonCardWebgl.FOG_N = 150;                // fallback si fogx_count absent de la config
                                                  // (cf fogx_*)
WeatherNeonCardWebgl.FOG_VS = `attribute vec2 aCorner;attribute vec2 aUv;attribute vec3 aRnd;
varying vec2 vUv;varying float vLife,vBlink,vHue;
uniform vec2 uRes;uniform float uTime,uSpin,uSize,uSpeed,uGround;
void main(){
  vUv=aUv;
  float t=fract(uTime*0.05*uSpeed*(0.6+aRnd.z*0.8)+aRnd.x);      // cycle de vie 0..1, dephase par nappe
  vLife=smoothstep(0.0,0.14,t)*smoothstep(1.0,0.86,t);
  vBlink=aRnd.y;
  vHue=aRnd.z;
  float yb=mix(aRnd.y, aRnd.y*aRnd.y, uGround);   // 0=uniforme, 1=densite tassee vers le bas
  float cy=yb*1.6-0.8;                            // plage pleine conservee (pas de troncature)
  vec2 cx=vec2(fract(aRnd.x*3.7+t*0.11*uSpeed)*2.0-1.0, cy);     // derive horizontale lente
  float ang=aRnd.x*6.2831+uTime*0.10*uSpin;
  float sz=(0.30+aRnd.y*0.22)*uSize;
  vec2 c=aCorner*sz;
  vec2 rc=vec2(c.x*cos(ang)-c.y*sin(ang), c.x*sin(ang)+c.y*cos(ang));
  // correction d'aspect : appliquee au COIN (offset), jamais au centre de la nappe --
  // c'etait le bug de l'artefact (pos.x*(uRes.y/uRes.x) scalait tout le quad).
  rc.x*=uRes.y/uRes.x;
  gl_Position=vec4(cx+rc,0.0,1.0);
}`;
WeatherNeonCardWebgl.FOG_FS = `precision highp float;
varying vec2 vUv;varying float vLife,vBlink,vHue;
uniform float uTime,uOpacity,uHue,uBlink;
uniform sampler2D uTex;
void main(){
  vec2 d=vUv*2.0-1.0;
  if(length(d)>1.0) discard;
  // alpha PAR TEXTURE (fBm, cf _fogMakePuffTex) au lieu d'un smoothstep radial : un
  // disque degrade a des isolignes circulaires parfaites, l'oeil y lit "un disque"
  // quel que soit le contenu -- 150 disques qui se chevauchent fusionnent en voile
  // continu. Le fBm a des zeros DURS a l'interieur du puff ("alpha
  // turbulent" ; verbatim du sketch ykob/sketch-threejs, fog.fs, qui
  // echantillonne une texture externe au lieu d'un gradient radial).
  float puff=texture2D(uTex,vUv).a;
  float blink=(1.0-uBlink)+uBlink*sin(uTime*3.0*max(0.1,vBlink)+vHue*6.2831);
  float k=puff*vLife*blink*uOpacity;
  vec3 hue=mix(vec3(0.60,0.68,0.78),vec3(0.60,0.55,0.82),step(0.5,vHue)*uHue+0.5*(1.0-uHue));
  // sortie PREMULTIPLIEE, accumulee en blend ONE,ONE (additif) dans le FBO --
  // meme convention que la sortie du shader vitre (cf FX_FS, gl_FragColor).
  gl_FragColor=vec4(hue*k,k);
}`;
WeatherNeonCardWebgl.FOG_UNAMES = ["uRes", "uTime", "uSpin", "uOpacity", "uSize", "uSpeed", "uGround", "uHue", "uBlink", "uTex"];

// ── NEIGE GL_POINTS (v3.3.0) : banc weather_snow_points_bench, d'apres le
//    shader-program de Bojan Sehovac (codepen GPwXxq). Rendue dans _snowFbo, posee
//    sous la vitre par FX_SNOW. Tout est divise par z, le plan du flocon.
WeatherNeonCardWebgl.SNOW_MAX = 5000;            // flocons semes ; on en dessine un prefixe
WeatherNeonCardWebgl.SNOW_VS = `precision highp float;
attribute vec3 aSeed;attribute vec3 aSpeed;attribute vec2 aRnd;attribute float aSize;
uniform float uTime,uWind,uGravity,uSize,uSway,uDepth,uFade,uTint,uBokeh,uMaxPt,uPx,uFallK,uYK;
varying float vRot,vA,vDof;varying vec3 vCol;
// uTime boucle a SNOW_P secondes (_snowFboDraw). Chaque vitesse est ARRONDIE pour
// qu'une periode en contienne un nombre entier de cycles : au bouclage chaque
// flocon retombe pile sur sa position, aucun saut (ecart de vitesse < 1 %).
#define SNOW_P 3600.0
#define TAU 6.2831853
float snowQ(float s,float cyc){ return max(1.0,floor(s*SNOW_P/cyc+0.5))*cyc/SNOW_P; }
void main(){
  float z=1.0+aSeed.z*uDepth;
  // CHUTE : le seul mouvement permanent. mod() sur 2.2 = la hauteur + une marge.
  // uFallK/uYK : la card n'a pas la forme du banc (700x500), cf _snowFboDraw.
  float fall=snowQ((0.35+aSpeed.x)*uGravity*uFallK/z,2.2);
  float v=mod(aSeed.y*2.2-uTime*fall,2.2)-1.1;
  // LATERAL : la rafale + le ballant propre. Aucune derive constante.
  float u=aSeed.x*2.2-1.1;
  u+=(uWind*aSpeed.z+sin(uTime*snowQ(aSpeed.y,TAU)+aRnd.y*6.2831)*aRnd.x*uSway)/z;
  u=mod(u+1.1,2.2)-1.1;
  gl_Position=vec4(u,v*uYK,0.0,1.0);
  gl_PointSize=clamp(aSize*uSize*130.0*uPx/z,1.0,uMaxPt);
  // angle BOUCLE ici (highp) : le fragment est en mediump, un angle de plusieurs
  // milliers de radians y perdrait toute precision.
  vRot=mod(aRnd.y*6.2831+uTime*snowQ(aSpeed.y*0.6,TAU),6.2831853);
  // bokeh : le premier plan est HORS FOCUS, comme dans la demo
  vDof=uBokeh*(1.0-smoothstep(1.0,1.0+uDepth*0.55,z));
  // les lointains s'effacent dans la nuit et tirent vers le cyan
  float far=clamp((z-1.0)/uDepth,0.0,1.0);
  vA=mix(1.0,1.0-far*0.85,uFade)*0.95;
  vCol=mix(vec3(1.0),vec3(0.49,0.98,1.0),uTint*(0.35+far*0.65));
}`;
WeatherNeonCardWebgl.SNOW_FS = `precision mediump float;
uniform sampler2D uTex,uSoft;
varying float vRot,vA,vDof;varying vec3 vCol;
void main(){
  vec2 c=gl_PointCoord-0.5;
  float s=sin(vRot),k=cos(vRot);
  vec2 uv=vec2(c.x*k-c.y*s,c.x*s+c.y*k)+0.5;   // rotation propre a chaque flocon
  if(uv.x<0.0||uv.x>1.0||uv.y<0.0||uv.y>1.0) discard;
  float a=mix(texture2D(uTex,uv).a,texture2D(uSoft,uv).a,vDof)*vA;
  if(a<0.004) discard;
  gl_FragColor=vec4(vCol*a,a);                  // premultiplie
}`;
WeatherNeonCardWebgl.SNOW_UNAMES = ["uTime", "uWind", "uGravity", "uSize", "uSway", "uDepth", "uFade", "uTint", "uBokeh", "uMaxPt", "uPx", "uFallK", "uYK", "uTex", "uSoft"];
WeatherNeonCardWebgl.MOON_VS = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;
WeatherNeonCardWebgl.MOON_FS = `precision highp float;
uniform vec2 uRes,uC; uniform float uR,uMode;
uniform float uPhase,uSoft,uRelief,uLimb,uEarth,uNight,uTint,uGain,uHalo,uHaloK,uIncl,uGrain,uTexel;
uniform float uRed,uFull,uDim,uSkK,uSkS,uSkY,uSkInv,uOpa;
uniform float uDsPh,uDsGain,uDsHalo,uDsHaloK;
uniform sampler2D uTex,uSk,uDs;
float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float dsA(vec2 uv){ if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.) return 0.; return texture2D(uDs,uv).a; }
void main(){
  vec2 px=gl_FragCoord.xy;
  vec2 d=(px-uC)/uR;
  float r=length(d);
  float a=uPhase*6.2831853, ti=radians(uIncl);
  vec3 L=vec3(sin(a),0.0,-cos(a));
  L=normalize(vec3(L.x*cos(ti),L.x*sin(ti),L.z));
  if(uMode>1.5){
    // Etoile de la Mort : l'image porte sa propre silhouette (encoche comprise), donc un
    // halo radial mentirait. Halo = alpha flouee, 24 prises autour du pixel.
    float halo=uDsHalo/uR;
    if(r>1.0+halo+0.05){ gl_FragColor=vec4(0.0); return; }
    vec2 uv=d*0.5+0.5;
    vec4 t=vec4(0.0);
    if(uv.x>=0.&&uv.x<=1.&&uv.y>=0.&&uv.y<=1.) t=texture2D(uDs,uv);
    float g=0.0;
    for(int i=0;i<12;i++){
      float an=float(i)*0.5235988; vec2 o=vec2(cos(an),sin(an))*0.5;
      g+=dsA(uv+o*halo*0.35)+dsA(uv+o*halo*0.85);
    }
    g=g/24.0;
    g=pow(g,1.4)*uDsHaloK*(1.0-t.a);
    vec3 gc=vec3(0.55,0.75,1.0)*g;
    vec3 N=vec3(d,sqrt(max(1.0-r*r,1e-4)));
    float lit=smoothstep(-0.06,0.06,dot(N,L));
    float sh=mix(1.0,mix(0.16,1.0,lit),uDsPh);
    vec3 c=t.rgb*uDsGain*sh;
    gl_FragColor=vec4(c*t.a+gc,t.a+g);
    return;
  }
  float halo=uHalo/uR;
  if(r>1.0+halo){ gl_FragColor=vec4(0.0); return; }
  vec3 tint=mix(vec3(0.80,0.87,1.00),vec3(1.00,0.95,0.85),uTint);
  if(uMode>0.5) tint=mix(tint,vec3(1.0,0.24,0.09),uRed);
  // halo : retombee quadratique, additive, HORS du disque uniquement.
  // Sans le facteur "rim", pow(...) vaut 1 partout dans le disque et deverse un gris
  // uniforme sous la part sombre : le croissant cesse de se lire.
  // (nom "rim" et pas "out" : out est RESERVE en GLSL ES 1.00 -> shader non compile.)
  float rim=smoothstep(1.0-1.5/uR,1.0,r);
  float gh=pow(clamp(1.0-(max(r,1.0)-1.0)/max(halo,1e-4),0.0,1.0),2.2)*uHaloK*0.85*rim;
  vec3 hc=tint*gh;
  float ha=gh;
  vec3 dc=vec3(0.0); float da=0.0;
  if(r<=1.0){
    // antialias du bord sur 1,5 px : sans lui un disque de 30 px a l ecran est un polygone
    float edge=smoothstep(1.0,1.0-1.5/uR,r);
    vec2 uv=d*0.5+0.5;
    float alb=texture2D(uTex,uv).r;
    float z=sqrt(max(1.0-r*r,1e-4));
    vec3 N=vec3(d,z);
    // Relief : normale DERIVEE de l albedo. Pas physique (l albedo n est pas une hauteur),
    // mais c est ce qui rallume les crateres en lumiere rasante pres du terminateur.
    float ax=texture2D(uTex,uv+vec2(uTexel,0.0)).r-texture2D(uTex,uv-vec2(uTexel,0.0)).r;
    float ay=texture2D(uTex,uv+vec2(0.0,uTexel)).r-texture2D(uTex,uv-vec2(0.0,uTexel)).r;
    N=normalize(N+uRelief*vec3(-ax,-ay,0.0)*3.0);
    float mu0=dot(N,L);
    float mu=max(dot(N,vec3(0.0,0.0,1.0)),1e-3);
    float lit=smoothstep(-uSoft,uSoft,mu0);
    // Lommel-Seeliger : c est LUI qui explique pourquoi la vraie pleine lune est un disque
    // PLAT et pas une boule. Lambert seul donne une bille en 3D, ce qui trahit tout de suite.
    float ls=max(mu0,0.0)/(max(mu0,0.0)+mu);
    float shade=mix(max(mu0,0.0),ls*2.0,uLimb)*lit;
    // Lumiere cendree : le clair de Terre, maximal au voisinage de la nouvelle lune.
    float ew=smoothstep(0.0,0.8,cos(a));
    float earth=uEarth*ew*(1.0-lit);
    float gain=uGain;
    // lune rouge : la face sombre se remplit (eclipse) et l'ensemble s'assombrit
    if(uMode>0.5){ shade=max(shade,uFull*0.6*alb*1.6); gain*=uDim; }
    vec3 c=alb*(shade*gain*tint+earth*vec3(0.42,0.60,1.00));
    if(uMode>0.5){
      float lm=dot(c,vec3(0.299,0.587,0.114));
      vec3 rc=vec3(1.0,0.27,0.11)*lm*1.5;
      rc=mix(rc,vec3(1.0,0.5,0.28)*lm,smoothstep(0.7,1.3,lm));
      c=mix(c,rc,uRed);
      // crane : masque 128 px, sombre comme une mer lunaire (uSkInv -> 1 = lumineux)
      vec2 su=(d-vec2(0.0,uSkY))/max(uSkS,0.05)*0.5+0.5;
      float m=0.0;
      if(su.x>=0.&&su.x<=1.&&su.y>=0.&&su.y<=1.) m=texture2D(uSk,su).r;
      c=c*(1.0-uSkK*m*(1.0-uSkInv))+vec3(1.0,0.34,0.14)*uSkK*m*uSkInv*(0.5+lm);
    }
    c+=(h21(px+uPhase)-0.5)*uGrain*0.055;
    c=max(c,vec3(0.0));
    float lum=dot(c,vec3(0.299,0.587,0.114));
    float vis=clamp(uNight+(1.0-uNight)*lum*5.0,0.0,1.0);
    if(uMode>0.5) vis=max(vis,uOpa);
    da=edge*vis;
    dc=c;
  }
  // composition disque SUR halo, en premultiplie (le canvas est transparent, le ciel dessous)
  vec3 o=dc*da+hc*(1.0-da);
  float oa=da+ha*(1.0-da);
  gl_FragColor=vec4(o,oa);
}`;
WeatherNeonCardWebgl.MOON_UN = ["uRes", "uC", "uR", "uPhase", "uSoft", "uRelief", "uLimb", "uEarth", "uNight", "uTint", "uGain", "uHalo", "uHaloK", "uIncl", "uGrain", "uTexel", "uTex",
  "uMode", "uRed", "uFull", "uDim", "uSkK", "uSkS", "uSkY", "uSkInv", "uOpa", "uDsPh", "uDsGain", "uDsHalo", "uDsHaloK", "uSk", "uDs"];
WeatherNeonCardWebgl.MOON_TEXSZ = 128;
/* Easter eggs de la lune, en data: URI comme MOON_TEX : masque de crane (PNG gris 128 px,
   issu d'un SVG) et Etoile de la Mort (WebP RGBA 192 px). Charges a la demande. */
WeatherNeonCardWebgl.MOON_SKULL = "data:image/png;base64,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";
WeatherNeonCardWebgl.MOON_DS = "data:image/webp;base64,UklGRtozAABXRUJQVlA4WAoAAAAQAAAAvwAAwQAAQUxQSNELAAABoIb/nyE5+v2rajf25XKxbfNs27ZtPnc527YZnG3bRnhWnOxU1f/3YhYzs931OiImAFlqrLOo3a7Wf/Jmux587Klnn3/+9LNOOWL3TSf2bW+QsmKdAIDpOmWv6Xe//NUfy9lQXfbbly/cemwnW2UkOcQ4AwBdNj595rfLWLfGGOqOytovBgDrJCHEOABYY6sr3lvCYg3eh6jKBqvG4P3Ku09bSwAYayUJjAOAUSe++D9JRh+isvzxy/v2qAYAY/NOrAEw/rxPlGT0QVmJGjxJfvrMfdt3BOBMjhkHYOCpn5CkD8oK1hgCSf5z71QBxEo+GQu03OWZVSR9VFZ+DCGS/Pj0CQCcM7ljLND3nF9I+sjGq0FJvrJNcwDW5IpYYORdy8kQlI08eiV/vurkgYDJD3HAxHNqSB+ZiSGSXHbbMFiTExZodyXJoMzM6D25ckfASQ4Yg5Ynz6cGZbaqJ+/pBdjMc8CO35GBGazKf0+ohpVMM0C/GaRXZnMgP94IMNklDvbY/xkjM1s9eUdH2KwygvFvkYGZHiPnTUZGO9gza+iVWe/53SGtJIPEYvAbZGD2a/xr384imWOAvRfRK/Mw8r622WPR5EYyMB+j7uwMMtahzzsMyrzURVOMzRaH9X+jZ34GHoVMEYsDCgzMUa35dnfY7BCD6dTIHFUtrD3YSGYYyK0MypzdBBZZadBkJj3zM/gQ4sJHBhuTFQYtX2CBOXtX36YGWWnQ+nV65qfy3ge/eLwNBFlp0OpNeuZo4H4ApMpIRhhp/io981RZeGQyio1kgYh7mgXm7vLr9520RgvAmMZnzN0sMHcDSS56e2Q7AKaROezBAnNYfVCSfz4/FpDGtkMMeVSsSjJ+OAoijUiszGTMK5IayJqj0Jgd9mZgrmsgvxjiqp00DoOB/wXNNzJqoTMaq1j3HgNzX1ddeNhl0/tDGoHDyfRMxKdaWFS+w/iVQZMgLJv7eU/rKs6h03xGJqEuP6gfKl/Q8Ul6pmEkF7x8zdrVlWVwyd+MTEPlrRPOu3XqhGYVZXEmGZmIy/57rT0q3WAUfWQaKpcOGtpuYlvTtDMEEJGKcLiWnqmofHiDXs8dhh7bD28Jh8oUqf6FMRmo5De/nO+6fnEdgDZtm1eCxdYMTMgQyQ9wIX+5+LE95/x5VzWkbCLvpAUZdPEtcyKLX0EFWkykMkXVh5pwyQbdIOVyuEZ9cqhXklTO+747TJnEyesMyVEcQw0f6dDEogLXWEhNEZIL2qDsRnrcZ3dZoUny/IyXXj54aqtyWdzHz5mkqh+1RtXoNXtDymIxJnhqikTOH9DEoPwWM+kjE1RVC1dPsGKMlMfKCK9MU+Xlaw5A+S1upU+UyBWvnjahWsok6LxYNUECZ3XvPXy3xxbs18pIeRxOoGeCKn+//4m3dkexM1akdOK+ZEyR2v0DO7WwKK/F2oxMUw0hkpz/w9zLX77zqOGQkt1GnyjFGgJXTp/1xZfTe0mJBG3/oiYMGcJHAJpP7owSOdmZgUkbeUyTakHpLWZq2kT9vDUAMVIig9UXUdOGT+63UzMISu2wMwPTt4+YklncoT51Cv4AQEolqP6RMXUCzx7UAaU2GB6VCRy+nGRNaRwOpk8gzxe6wFlrpGEW9yYRI29YGyUVuG8ZU4iR8Ybt1h/RFtIAg3411CRiZPEWsA1w2J6BiazeF06zggZdSJ9KZIxrwzXE4DmGhOI0NLzpPMZ0Ur1+QKcGDQjUhCIv3FCkAZszMqF11XmuQcfTJxV9SzTkxsTSpQ81g9RvJkNKUbm8c0NeTyyGJSe5KmetMVJL1XeMaaX8qwvqNBZY/W9qWpF8b/aN+2w0cVQbAYCRhfRS8sLNJm+zYQcMvMZgdGB6h8KPr28PYLU5HIOpNZpexT8B2J/hDhzDkGIaamY+9uZ3kZ/ilDSrU7ly7HnJFkKIVO5whaZarYFnH8CYcpHPN/+MMemew3H0CRf4oOyXeDdja4akuwTbJ96pOI4+4SL3x11Jp9wYLzCkm7IwFNfSp9wfnbAbQ7pFfmExJDLlvq9G0/mMyRb4BAyeZ0g2zwth8QB9wu0Jg5cYkk05AQ730KeacnFHONyQbpGfiTjcnW6eD8A63Jtyx8M5nJNuyqmwFpsyJlrkby0hBh0XUdPM835YwOAlhjQL3BkOcDiZPsmUy7rAAAZjVJMsxs+tCABUfc+YYp7HwQGAw3XqEyzo3a2NFFmsx5hgkWvBolik+ivG5FIu6y6mFjgcS59ckR8L6rQYT00uz5vg6hA0n8OYWoE71QMO0+kTS7m4E6Qug17LVdPK67MwqKfFw+rTKnAvuPptzJBUyr/bQeoDcZ8ypJTnnbCot8H4v6kJFbgbXP1gMGKJajopF/aBqR8cXtWQRlocf2gNaYjsxuRRHzQqi79vj4ZL1ccMyRI1kspa//t/6Z/xcriGWawdYrIUR/504/t//LLlap27Dl86XEzDRKoWakwUv+DvOStCzSVAm2YAcMP3EJTQ4myGlIjeh6gkA2e36Nh0zmF9WjkBjDVdeRRcKcTaZxnSIbLWEHVlOBVw13QAABE47O/bQ0oBh33pk0H50+GXzPwusHg9cQIYAQCRTvMegUVJDcZQc05DjEFJBn3WAnDD9vth6d2HNQFgBLU6nMJ1pUQQ95mGfKtdfYj86rSdWlkA03qigSJfLagSKZHF1sw15Zy9N976icUkGckf1hdjHGBdvawZxtPhUGqDZ+lzLPIjAOg8+aR3I/l/NxgAxqD+Dteu6CBSMitjSM0vKl9bH00AYMiWp4yHQQkNpvBUWJTe4JDlUfOLysJOgHUoFpRQpMUfc5oYKQMcjtGQY/Tx71N6i8BYZ1BKhx25JizKaUxfBs2xQC4+yAhKbvH8RXAorzH3Mr9C4Id3TYVByQXd72htpUwiTW9eSc2ZGGojr28KGJSjWysIKnDMItV8Iel90MLuawPOoMyC8lszpKDMU40fvk6ScdWpo5ygzCKoQIMhhah5EjgDa5551Rvk86dbSJkq1OJw+hyJ+szOKF7vpv4wyEaLW+lzJM7e8+TOrkoAWGSk2Or3GHKj1l4wsE6QmQY9/9KYE5EzRg3vL06QrRYbxKD5EPTmKmSxw5Es5AOVc47f+YgzOkGyBQ5Xs5APjCQXbddSskYsZtLnA7nk0HbIYDHN3qDPg8AZPSA2g2DQ7mP6HFD+cM30TV21s5I1MOj0GX0eFIYiqy1W/5A+86g17x507ZUnHbZF++yBRZsX6DMshuCDkuRTx137Ib9tJ5I1MKi6m0Ezq05dwmcBdBtWhQw2gvOpMZuivrLxHgduvdbYoT0nn7d7lUFGi8HBkSGTlH/tg3obk02Aw6b/02eQ8t9vbnZVzhpjrEOmO4z8noUQg2ZK9H4CctOh04ssjllC8qq2VXkBC3vCSZs/WGDIjhXvPfnEzdtLbkBQPPRtxoyIfHObwchXcc46tH0r+Gwo/u+zI8XmSK1VGEN6zYZAPt3eSN7AmOP/JINmgOf8zR0E9TeSAxB0vngxGbSR+ciPR0MEdYt1TpCPFuh73QoyaGOK5DFVcKhVrHUWxaP7Q3IAYoFBt6wggzaawNvWhQHEGEBQ3HLSqVfdd3A3yQXAWGDIzStIr43D806gGs0dgOYW1eO3O+/FlfzzrmnIUWOBgdf+T4bYCAJnoQkw9e2Wbbts1xl4keS8Oze0gJX8AIwFep67gFQfKyzqF3LYngNvXPHNE3/8+9t1236y5JHDugGAM8hZY4F2B79HMvpYScrXn+YizzqXP9UHAKwV5LCxAKZeO5ek+qCVUhwZVylrfr711I3bAtYaQV6LBdBykxt/IEn1IWoFaCysUpK8YUhLALAGOW8tgCaTTnnuTxZH70PUEmkM3kcWL5xx6CgA1llBAoq1ANB+7RMf/XYla9cQQqw7hBCisvbCjzMOm9gGgBhBOop1BgBsj/UOu/a5b/4JLGX879sXbz5u075VAGCdQXKKdRa1us5jtzryovufePrF1958582Xn55xzzVnH7b1+C5VqNU6K8hSAFZQOCDiJwAAEHwAnQEqwADCAD5hJo5FJCIhGDx+XEAGBLOAZxt8rgG9CQ8er6W/Km6NnO8+hz/B+ar6yPqa/s57AH6QenV7FH9s/7v7Z+zj/3usA/+vEJ/xT0Cd3P4X8kfMnxVe9/3L90Pfj+5cJfYNqTfNfx7/Y/xXoj3s/Hn/c9Qj8q/o/+39Kz5nsr9j/zH/p/zPsEe2H2L/n/5Hx7tS/wn7AP8//s3pJ/svDm/A/8D2Av6P/f//J94f0v/5X7Z+gn6v/+XuD/zX+3f9z15PaD+8vs5/rJ9/7qXGBM9oo1UtrrO3l6/FvpNfPxxiFDFXT+0SvEBuRYxdOk9yGgmnNeHPeizWYr3EB/nuGkpH27IOoeaFusnFnJUpCbipOEhHlYozRPdA7Tlv76Nrnwhn4MGniCwRWRQVhiwMwa5atXma1KDz7u0Ef+k9zTHLJDWgZQ6tv/osz9um3sRtNpDKna6W2/jfKcY+SNnFKWQzUEvKzjhURWCtN+4liNy5a0Do5OncLisHUz3NZUMnCmgPJwDpRVPaHuxdWGGn94B51RQ/wFlYnKSv8CL+rbkKvpt3e6An2Rx2gSdXq+8hu+jXOMCuxy2oRGELBkOf2xE1E0DJDtoECsbBz/o8ptLuKSbdhvmcoqWCW2B+qW8gmqTqqHNSoErAeGMPeA3obaUDEqj8L8iEsddKjfCHWN3Jiam9S8VwIxyeufkHzdVNcYdUgonW5Gz9S5ap+DmuqzBLS7QY2xMYI0ykanwY2W9DERU/rz5ApZC/0eVVL/Scqs/d/0AvAdkI+f2aHk/evZHmlWjDn//I3DLFddWCucQbV4vpqA3iETvWBqYN6zENLvV+5S029RGb/CoebQw0SzhyiJBASCRS/3n+ZcZZVQPG5ZoiVwQjAL8IYkBpFfdJ9Fvl+eA53v8rYNzgbcEXPssrAEwqzwftHyHDh4oyEEQTpbl8vtg2ZYC2NZSjxyhPiLUxZlv2ubfzNdjwSvETt8CYpwr+vAgan5ytRntM4ESlYECCWvnTlNQGTFFmmwJNgo9Bwj2tCKJ7NQXn8ChoLRtPlS6dolzazPTaPC/w+WxLNZ2v9o6J1stFB2fDmme2SiagKbZ3ReUGnz5FS4kjfzp7kkk5GIowN5W5nZuHubGmOrtmhHUTJ+Z9GydxrXKLeNnBHYo10dxThhGCiqmMTdwCD1u/17cE6i9aDd6sAXm0bX0mLU31kh0p6FZji7NdxzUnEpSWzlhqHYP6OAF0f3CPh1c3w+8ZZhZrgy6Nit5XGSpuTQH7R7jukyNHqP4rw7etvm/JJ8XEu/+ZWlja7o8Xq9xspRD9M/qiXTlvep0YpAAA/v7QHBQc2KjPz3TFZtGDNsAQfc8S9meTuobQD38+UuF6I6H09jj0/zyr+0/9gbXg/3+q2mgDpciH14CsP0xMhoZenXp1mDYmp7DaWQRGQZ/AcigDPVPfk9KAv+70/SmZ9HMbwxtNK5Drd0sl/hmvb/jDH/A8QlkvVkzbhLkAbomwFMJv4zu/3r/PHXmRz64sR2MhGeuSOwJ19GrD1i31yl+AENR16DAm0hT3c+vtKK847830JRZSHJFGHt7usKkiQe8bREPXMmMwYbmViJEV7g6XDBpuhUxqA0wFJ3VPvTatTRIFVzR546Z0SAULhhXu14U65JF9UrfFcdL+ezRZovEZyDTclOurpwMevY8i4NolDwb02IixzfGG6y2/5AeQhm0hm41H7JfdQNcGX+LTbuZ1K5D+zHD7EAKTnMsP4st8WdG0HAEKPOyYA27/98arQt6k8iej/4Xpm6ZuN+Iea2qDD0d5g/m6sJHLMU/T3jQBnYLVTofSNQMepw86VYGL0AYopTr+LtPnLNS7VFp4CvY7izKJaO1gSOmPY+7SGlUHfk5PXdkSrEKIh2uPo8d9KYBUCd6AEi0sVsnJr9ZQubi/vhPMkAvHf6mQVYrOEHheDWc2qwP3Mlb8CbH9Gf3S/v7XpeDyZEeyYOn+FLJzIlaEywNeuZ/CL2oASgzQT9RfegQHuYFn4JCnjX8Uh8PwrOd6VQF95qfoDTJU+MCl/hr5eS3VdtBMSa3iaUPfMegb7sz/fz//8nB//lB7//ycfhLzkfOTNyYAVmyK3q9Cb500nySx4L92aSIL3Uv24FlecOl3gDxNYH5Bv7Z+38F7S4Vq5mSsflMkx9vVXuXObdaz6GV8H/e/KizcA6/nlx4btS8p3H+aenYb6IjnVFZUEZBXd0Y8azY4m99jYKsPkhE/msIrDIxsG+8nnIGpTsg0otFE2/irbsyaIg4KPBDpdQrV8P76YfVWVSbVf0UOKWOQWnUDzbRLUOCNi32ELT7+6HBydI1B9Ejf9ugfRFBwg4Zm9Cqflm20M9MaH1ntsMpHZtepLAtN2pFKRGYbFOpDfxyf+ImIef38+knnwMeybBG2VheHjd4VGezHj3FoMzAigVbksbKPJLA490HWVfr8HsxG73uWFIsb29KQDWTOSxkTssjxb0w+nf6z/gvTrfuEEYKz3B8x3g5nK1usRmaIZ5OBxu24saePfjVrjKBJVMm3SVLvIlUx+lxlPOS8Cgqs/NXnAhTUauDhY0LIdjmFOIPyyI19Kjs8H/vwF5GR3LFZD9BdxWdsY8SVQ4clnybgqpUJ1Gshf7kNFjU2PwCBbrDg+3BTgortxzmcNZs8H1rOC2KZ6UwQp9fi/VCp+dmHRVIPKhRVit11x/fc/w7bvYIkYoQShyDxWkQCJ9OpA2HKAb7fCTzlL+9AREHYJzjbyxE6OXSfvJSnt2szcFDoiluolklfMGIyh4fkKj/v2XhY/hfm0Ekbs0i4YJPDf3BvxhheFeoNKTzDcFv1c0ZTVz4lMa4W7nLLyt7ftfHauWBxgudXVpu4lOzEnOIhI4OQMH/c23ao1cjZsFvsXuQ1AhC1Vw8OU9mfRh974ifaW8Rhu9Rv6++cufownbiU3sS3TTBwWNSW6+BVCU0TyW0vv9X+98ZCy6nvsO1l+UYboQ0fppjLLA1qmAtFWvMzr8WBKLiaTJIdg7aFspljCGXbqfl+kJhuntRvtCv0ux285U9aEr5An4+PiCAqjXUE2W4o6LYfPPuuzGyZnSbwkoLkVWuCalI8VT1RfAB2ynNmva2AJ10fu+Hql8QZi6ENiR2N42fbf32kxZa1KOCgLBRASGFW3kG1FN8taTl/O/wYALyJIDlhvxlnv6MHnDhB9EJBvcMPkJOhUylX/peTkkz1mo7NUP/C1D9atpWRp6ZU4Anubqh1qjnafvtxucLP3GnnSC48Tkh1GeVwcb3kcbstWg8GMYhdSNVwHM8mwpvAxmdLPLJAcjT44bmPz5A8hJnHiaGAsxm/+ethA2VClTZ+65qtvwTvCxdlYCNTE2jDeVs8u1iM8lVirNWtM9dxE9vHbADhkM3RAz2wCUVABRJ3sZnNfkLT6aP85/vI6C2Gu1z1REb4svaRD+2dJHgO1BQyNiU6S1gt2rNwOIbtA4AWNENmLx43N5JwXLPVWKsYaPLNNWliJmam5jr6wLbFOAJoWeshZrzHxt3PjK2JL5MuaiBygOxYqla3TspTdOGl/OeDQpeuPAhB2goPx8nQnL2BDGKf9bM2Yfbk9n+5ZIwASY7tMCQxqfhXrF/BlFXZ1A25skLEupirTF/whdyMsN8hnmJbXEC0i9cnuOklDXZ/UAjaHwBMdTAAv+XMBt2KSMmzRJ8p+Ae6GNws5IBLIrvwtSGL7gSX8/Dy7E+tQ4B5fhddJ9wPvmp+eON2SR2uAbvlCmFuuUGQ2ieNe9YU5FHF1dwhXhy/uCWh5u/mME/73+SeVdM6/C5squXIRHOO7/j1k7bvr/07BLZjnN4FPsrL8RDR693J7cIJrPMJvkgO5L2NmyaXl0McNDNCX4CAvxFQXp1st9PMMMIrS0BX4VffKFuuj9xNjB6eN+14lmFTQ/qMDaYSwqRc4kQJF7bqJ+PJcZtoHrtCR/ngqMKOBW4O5bivm+TIVlH8l0H0gz5sN9EFKteOYcOuQT+sVBettptVek3mf9PN0NieIm8ZdGdpplU5UHTlNt0rDjr8msQ37L+1ZiZG9tPNpt/WuirF9W2TGNe7Ef6FxXDUh8V9ZZh97M4HKpvTn8aJ0qL/YAkaz8SogDckPzG2K8wEpT0nlqrRaQuxKM3L8UFSWR8orgvO/XAoyqiPsU23L2SY4Hht7nJ39rqySPcndkp7CHoPfI+UFffIWUJ5Hbm8KyeMh+vOo/v9auJ41a+VzcNwgZ7bn5GXBETGFuMXQxz6whWys3x/rGbfsjJVbKOfLFhPOSmcLAMZ9PJXJXgvHRHJx9Gb9JqtWeONibDwvNjVOPEH0j3J7hANQmSGkCHTiP+nbUd25ak82N07cOIWPw1o+aMxW+TTAevzYucJSAAV2sO33YwhyalgAsaIs3XS/9bUs4KoohZtCSif5SZCEuE+RE5HGAjadDZ8NxM6F3dj+K6NNy2GC1wooeaPM8fHc19BQcL7T6vyf1LCdosQeL3oNT6Kn5esdbwofRXGAZ8fKfd7+d9Soj9rnvZ631NpnCexeQRt9TwtDWMqTIS/9efuFAXjmRba82VCbJl9L0pZQ8LKKDUSl+Jclw2WRY3OMXxPxF6bTCi/THO1p09DYgBgikZEvKemP/WN9sBH8XXL+TX846FwHvIkAHFw0dY1O6Rt4MJW5G4dmBzYp1vQsFK2PcWR1aS6PtGcWlSyps2eG4qMHQ9mRxEmFiDVuGkZfc3XStS/ByCCkqx4S3/lEBumLvlLsy+CUURjBr3IIo6chhCAnUDUmNOwfoVeLjLPbb+mo7apjBzwuDlDaZysVMdnJwMECfhMvPYiML5wOii4wLQFoPns9P4rHA5sVg61Z96B26exAmX4C0ExH8+XjThNy56kL2m7JSt/bBfH22JLCHzoTmSXNOeuh9YMQi6+RmGaf8hOmU7VPO6hIf6d1I0yz9PoWbgUzSCDK4RgOaZw0+hWLrmwdkCpZ4cN3zJ7CIr+xYfCRmin+0R81bO9g1RP1LdpkGokGvRmlMkNLe0yKqMQ80KxhmoeDvmW3osctOQUcWgi/b61nTIDnF2owORShTmaIUNYrk1NUQUwVNbsb97l2XQzIcz+O+sztJFdDkWxUIuiq0WSTPqH80TqD3QpALqnlyFa3kz/FYpZwJJ+iLAHR32H99GGaW2Y0KBPPbP/Cx46Z0ig5ku3c4TqZt26hZAIeZnb0c9jgtKUCPJ6ZSlCbwnBmoug5QqThgubEaGKP+jJECt3a/S1CdCTnMVR5GYzZHAPyE5HD9vY769A4QWAF+VIgPa5Hx6T+aEoLk0lyp+1StGXuQLD8PJX/isXV8ufygML+N3G3PsD8oSUp8KH9HWC1+dIvSSAQ40ySlQ33C/PZsOZEC5LXIXypAzk16uA8SFNit+QoLwgzCXw9HSOVK6xVI+LKal6B92nRHdNBNNskWbgrGRteellKQ3tEGTsLaxE2kZhv5lc9D1LkluI5SUrqwkmmOcSROrf/0Qp/LTJYH4IHbCjhseaRd+Ub4+PtEmyHfaUEEOZ4ZwhHfvyHtDUDOQeRa6OQNhgS5+ZtEbtcS5vBNOOS3qXJMh7rzvWWH3Q3inns0yTotG6BQcfihsjg/ZnMaBhdISnmLhtD8io8GX41LN/pk3km5xVXzvAeu9hqHz0x6T8gzzpw9/vL1H+qs+B9LcrJacAyP0ghoPyXNLLyTAZLBNPPNeOYUBvPrQG9Z8cjqAnBad8cwO9lLZwETMKnia2Nu7MF5SvNF5kMWI3cq8iUkTUyEg+oZ+sr6vWwpQay/QRe6xeweI6mjd12d5LL3JfsXZh/ttFX1DRdIQW8/vdk4U5DeFNhyxagFAY4RummbjYxighJ1lVF9Zoxq7AFHLaICYwY/8dty5RXS4Ocu41BxAp4bM7VHcyzGjWecHTCD7u7Yg3d+Z573LOWzIJr+hS398uHGUxBFRNsVZ00gS/xfNsDvoJZ61A8qAvyN3xoNx9KHLoN+dTpZU3LAyq6/QFYJ4nhRUwOc0jHEYIfqipfR/jvQrHAywhFz6qvrH9G+CXtn+6vX3wHUtzdCgmZwfLvM59SaMepvmOpq0/VHXXJ7XL0kvjm8NcW95a3EvciIGMT7wb3hiRDHJWNG9pzfpbm/0w5MYxS5BDzUiEECRpBAjsaT/AaAF9AV37dq7qoeXOAZvkOIuba6glkPuIPsEkOQWQIp7CkZlUnVd+mnkgoizS35cU3+pmcBwC5D+yobd4jFfNsYebO6WzApYPewXUt08VeBE699LZGYrekDWu6B5sob6uuXeQzExphCvIWa3QHReIfYv5zvCksufX6zpgXMkb2BjU3ARbWwOadp21QcxrDrrZTZgi8LdBYGJ2xLagVWdFh8DsR82MlPWoollf4oa/IZus+JEMA4YODFI4/fyY/dVbJt8WVYQKyGqpP+68yRbbF2R1dyDhm0vBPEUCU8HGPX/+F+oxDZZr5hUGHOQn0mwhBwUvSu6OJoRuqlZ2NuxQ1cVLrvE7fVKoQOF8XgLcWI5Dxi82NIZdiObEeoKTtpyKsjX2895nTCA1Cm1DCdjOH8v2LF3HQbjm0F8j4XEb6LX3G8JB9sgmIi1lwVS1gaCqxJ1qj4CWDx9d6FSIqEywcW5c424vGP073bBRzmOiIptAY0i66SjUYO2ijKRO7XDqMFMGSlwOQZ8t9TWEug7SAT+WAcbLLQMf/ZQGLeNLBteiDfwdbPXc98JVLVyiP+4ZKwcyjS3vOxs7/DcBj7QIY2d81yJw5G6OV1Pzd60t1YGOznv72HriGt5lNXu5jkZ9lw6WF7df7Ls9ajEG+IrwDbfGhrzOzoGRMuHyh+M5FeGJB2nyRMm/8jfzL73lyaVl8GZbFGAzRqfkHI+jICMQSIcyAMr4mNyWVKUVeDJ5kqqz/nc+VStcbBEfl6h+kDFZdsKpM6aliVw/I8DWXcFD/5hTjXzom/uDDXMo6oC6Mo1bNTYlvMbdI+zhzgGd5GEj4loSpxhqf+SKqEDwIey2sgiEW/Uw2jL9k4xJ8NiuOKHUAQz8kjtz6vrwNXJ6X1nQ8RrhDa0/4/3j6zkIJg7Ae6bLMIK3PE3xAkzkXL9p/aFf+WAoXFAJnAWSMJcpX574+dWgkVVCx1dLjWsThHawrCkjm4fRQMBX/ajTVJ3LpEoTPrikY3gSlXvkWlYu458+6NBX+iTL8eWgQcxjIfdLSNCvsBIT3Iq+XBjctTK1kfDHCYpcE+yvAMJ5kmBWwg1WND0XtXpnW2ozL4LWJejrDxXguv1KBS1F8E4XDx8sHAHlBIg7VQvICWtH0/XrBXq5uvSUChhDCaENbJ9I/Py60J0uhEyOS1BdRrBXPlKdV3/xjlnvbQryfhVUGGLOe9RlaRx5OLjrXzFk6A/U2qQLrWaz/SQHcabnEaKo35s0MPH7Vd/cHkT2hEFm/W6sWfrStAgmXipIoHhMpWuLf7Yyhn7buNFsMFbVR9UA2ZKnUU5FvGR99w2XiYwOyltdTuLrpkc8o6j2QcJt0JcyIADaJ9YJaolWbmemq+YUpCvCBDILA7TI9WX9k9tJV4ecCRhi086llIR4x6UNVCyQmOSap298ul9JLShb8a7bnQQn1RaL3rKMUSuQ6vMjggLnAvbmy82mKrUhtyahvgyhWEaRkbOEzS1zz5nN6SF+pxhNzjW1mE4beN3eAlhKz3TTa8Fol4LcgXDxEUbHL4TKESNas0w7b9+U8hfcpCVegpmBKlcHIpw8sZ6J2LdB8Ue+RISosTRkiIDrxgooQI6fTi2f6IeSxi1ywtWJxkBP74Wy5ZyCquQUB1+q5UVA4a7gi7mw00jKWA+D7X6UbaIgu+Ksg+qVvgYy6RaS6dXPhZwbXfymXJLibJJECPKH4inNY3XOs3n6rwKIRHWMnsskSqwENCTColm5F7zt4dSE57WKZBNKOgh47osdybr44AotWTkeZgAwGdOvwIIJMVLSDCRJwnoYkm3BSJAa0sx4wzBCJ6/Spu/utOPBcOf3w/M2unrasbRAQgGpzjTJL7Lwhm4Nl3o4wJzsVXI0aPwF4Mq/rcJFjdiS73bXQ28EUGtHLiw7pBzymtUoNmv3JIk0CmFbZEOILUphUfoGZ9VTrCfB+5/gAjpMYroLQiCmdWjN62d2viCzLMenCmMyU7GFUkTrgVSKjkKo9EzW02NsvCOGxGstgsDbbMHTX1g9TuZTuugofP3ITM3Zs3yWAeQ3f/mVV4g9pkTF6SIRtBtLAWISdBWWhh7Vyb0XNO9ev1bKu0a/9PHHigRKCMGDFjOc6M1auZxEH/Bh4nT3Cc7/m36vJbzwETrcoERs6/kfpW/Var8EqLZau74n5Y/fdr/JZB46fzD/0/WnVNb/lDwNDfQsvCFQsjByi7PJMAMiLCc8z/fyVMN/rc3YQeWw2s0CbYjAYQ/lpnVxpqE7r22ZfDuz+MAZMSk+RHXGplcgrQYl/L2QuI3rQ/JMYIbnlDQzJGT8xl9ovPgKXqRVQZlRJ6kXjsouflVrzTd9t+YayJkzbkszUARTzGSQUX8BTGirTI/NozJy6uFupi0Qxepm9+SsVGSG4RrM5VEj80Y8SCPJq2L0gDPPAsIandHeKNRND384p67GMaH5lR3seoUQ18ONBqfgIoPOr0vYpVb7FwOZnH6Py7U94KCcAY8XDWzHlUDVkoi8xNapPqwjaXjstDMgP10k6qyougzl81EQMhgY2IgfFkBqjOj7m6w28HY4N1irnZVFYMN21iIljWHG7qNwEXhaCoh510zsOcr853Z+8RAGPGWm2WCLT3wO+c3I6Of/vV5f0h/70Hisp/O3izQKEoFtp9WBkheCpqB9wEAkHyn5m+K/VpckB1NJuqJWwEYmtuCjrELzloVTky/+xldkYi747pSdQLZjMbeHf2qg3OsMgCDlkQVT2vcQRK9tunG+qc4YunfXaPXPyFNEG8fF607hbeyuFx2M7L5AgF5tc8DAptwj6yb+J1PFVVFtUl3eRCJVwJR+yWJksLIF5ez1l/pXivHNZlhlS3zDMfjhVIqi4Pw/dPsTf87Kigu7YHe80JZyM0e4m6WqYgJ9M/QufrEFmWdE20ARxQysUSAQsa/aBQVskcFg8BlryTPant0Qp2BzKE4IZSvR+osHW/IQknUXa9kSil37Bw72ai3nOT9IjSMs9cj5veMUhiCh0W/2okS4HtP/++0iKVeu6rQ/bA4p2TdZBcgbtPvlKHSBdT385u08DW/atinlV/9jZiZS7EdDQ9VEsJuLsXF71bdAjP/7FIK46JOl65dfK3fm6I/yW8VwqPyLkK1I3JVFUsSqm2fnpMfAjq3uLVNGQnH8DMHRfFsi+ftH42dr+CAeXTtIa6/09JSHrm6p/yjyq+9tVaTSjE7kVcPEUp5UbStU7AIPVzHFYDNwhouB6H4aLKmWDpijmQCFY0CUTA35CToF247aZPG9cOAkp4UfXDNBWSZjUnxb/M//c9vSCpbuxPbWUB0wssHQjWH3cubMlukPcP0os3Y8ae5VIyJYl4g9BwyJcvM8kwh4IlePhs9p4E3zipdMIpTUvxa4N/cpGPulhOyraDI8Xyw+vdR3FS9Q6l8A/VFAewfam7kfS7Eo9D3QwqX5dPv7i2kSjqew0HPyt2CERb1/YnUMQUW+9JEt38w/BMs1x3F3GTNCu1rxN8fFz3gGCzawkbHtJecRQnOWy+9AbgZrlZJQTDiVzJ332rgZR6lF76PCUlLOweEI98xHhIYscQ16ClzqFnIzPb1lQPLMnQL55CnBI0ALgDzq3/LUilSWBsTBj+637vCVOWkDyvCldqdlLbxaPLnYALffhdE2epKwlkeOgJxOaUVk2Z5Mmje3M9ULKQUHTipzhLBZMZ5K7ChHqdS30JgLYLBpaUJyPv36c/PzFsM/dbCo0GV0ni3J84/3E81BM5V64TSO+RoMzUlGaJnvyRp41IkxJX/2T4qwGnqWD0EFoITGgMYHMMO9xZ2dLSIAD7fNsMn0gMT38K27tq5roqD/ZvPyj5TFt1CF5vTE5Fp1b5fzY64TgZKQ1g+Nqbrr2f+56TAbusJtkh7epU/4yQKTTZqgoawCFtj6dEvgGlEHHoyGYcN/gCsEZFgTb4xuCPa8HoHVyN1eq2SMXd3sLtDGxCt9m8blG5RZXg7CTvjTyDtZd1UyxphGXauPm3PDetuw3jk76Z6A/ANtCYsB88Z2uJzB7u7dWdgLPsTSL3bAMiBj8i68t60WuG8DIr/dM8Yxvz8XTmT4l0ZLCccBktW6iS0AUm8OYpfJQWMBpXv5sT1YYmKpzhZjFbMtaDSd9zB3Pb2725itoyYT8Bf7C4b5zI68LZqAwMPrCNJCwMlZQGqSMHv3C76J1rMzpuHhv9drAyoXiewz5fjsBR97l1JB46C61eobrjLZs9eBE0FqwidqX6va/MtC6IxCgUqS5+Xpr55IInuD3FArdN6PuGnsNcd+N3w7A+InwVBoUbIEHfLzixc3jiP235p+2SjVTJysdj08FFWFvMmF54T+Y9q76h4KALQVANvVCRys8Rqj3dTN4zT4nOBuU+Y1PRgP+8QXyeHjpZLldGo83LUDVn4lwA01H2wDLmJVXc9SeqiUNg61hJvgfgdz7yYyePTedlJbJ2XjmG/EOhWMOPJ13P/l4jyr9cHg299nAB/qB3midikR/Vw6tAFXR6RbiZKGdmSTvgubqnjxzG49lH/EeshJb1hiEa6J90+V39ijQPzz+RBBf5bY64LYefyinVTVJQcnvP4/zlXqYUS22nLZLqNQnBmthvapJpJwomuqI/c7hTXFvJqYos0OpsEaIV2+mBFKZAXHb93X3eulfSkgzrxw2QvAziP/AoNOq/YZ1WmqCjXXIJSklr3fiIvxaaqWc+esf/xLH/x7ScPpi+lTdslmDZQmtXX8xL4QcviwqJuaLSwEU67Tw1ezOExvwf98q46EhybcwfRWi5BGdXClLp8oOsdOOew5X89RqK9C7UmttJfXcmG4ujH5fyIvzp83TEguGm4iMEX56K/MVfTlAfVYVfyp+uay3fXX/mdNH+ubFVIRVaNNoWuies2bRzHPC35NXQn63wpzDdhZkkyOxXSvWQiFCN2WuLdxfOvPYXm7VnM/kIwvIfUrm/zW1kKfnax4Gls/+YCTiB7okaiI7dvGY4Ap38+cLbjpmsVuwNOOy6ZM3sWk5mVSlHWlrQOdl0m+NTv8MYdGyvXCrMFys4TfIgB8Misg4za2uoBlhycjeEzoZ5DuM7eO9lHQwQkNBRkkqLeFRQ3X1+TwJJhrDqq/Qd+9RIDa3rjF0III6he8KVfJgm9CRB0K8HOJCELmpax6WoQw8on8fO3hRQL7wUTJ8FF4thKuGz4GplLD9CYaNH/mbeXvjsVUDtcDIrtd17NgBFGAFjAb4HFsppDi8+F+XKh/ecEw+d5gq/F2+dnMT0KnXZCPUn+wkd44XrrzGAj1jG6FDPToCyEWRXBucGoupivYrK+LpvPlcC7rSdlo7aive2FQT8U3mhfJRHE8pcpbxK3XFPUD2NY5Rnlz5hSPKyPGO1FDlbrwi5kftzerguYz8cmMxntoJssnYXyO7w1HOVsu/4KovGFm7uJ1nf/gg3GcAeXcTaKyl3v88a1LPN54i03F+fMbDyF5Y6c1SLvx7UJOpXq9vrBwl/MUKOAMxQb+3OWhwM6/bWY1tmOlkIL6ZvhiAAJMf3nArBtVw6SOw6OK9uHij3oxQqxLrbPfslJuHo3K+fdqTVzId08fO+a/8/2uqgy3nJFz8KV+covw7PxY/zQiWS+ompY5uVStO4fpDo5G/VHDstGJ42Cxyz+aUZC3tFWsVxLkws26iV1RAlvCmKNBnvWAtGbYG6q/xtaR6bbC8hqZhSwtNQzxu5ybloSfA063l5uiXvi0SOripfl80S4K/y91PU0uKiA17CUMPmEiNUAwpclhzDCJFfvg4Y89Mkv8S2e+xAFGS9n8UYk9dyD2tFUT4rzSqxp30jKVowcy/enR5C4JbRHhheT79/VUimToFYuMZ42LiDj61fefnWlvd7/AiYK7n+erlP+Gn0LCK47QwUDgT86ulMBOkiyChKzLPhqB8ZuHxQ/8eFn3xx9Qq/n0HaiQMmeGLCDeJL0PzvNbld3ebeZvEBaGv4BJp+/DI4Yg46YvkSjoyfT8idR9bx1v2iMnnmOPeiWqTSvyhMevu29PKFb/jp1oGsmafi1hTTbl3W1qjgKZBGga/WDH6iRqgcgOCeG8ZGwCFTLW1LXiywEugy5GYeeatKEXiH3+ZT1fNlJulU5l9oCoUITwA4ETBuFJ/ZLgcQAJYgjLaT3zOENfAi2zk1G06/5riobKeNttHIJz5/eq5iRhhzDfNetMpEtJx9xSSD16faF5/EMtiOqbd3WsZe5OOdfjFlqt7Xx2ZePCgZbSRmzbjt/WmNI4D9Hsh33je0YSi15sfkpcpJRq32DQ4kV/AeKJw5r9PykiPhHcYRDTY7JF7et+hvfbhkHHnbeypoLw5dhKFmWfs0eDIZpAnV3+Srzn29DrLvgtouPvgBFAZMigQUIHGbCFVNh5FMpKt5IFdazxN+p1oK3X/iNISoI8BRDutN//QzOesgABQ+oPZg4c3wTCx3fG93Ya2JkPke5XPaKPVr9hW2fdrRiSNkpyIsX4T33VFo3Pw6OpF8jKLDrBYTWgEtvxM+m9+VN/HdCzXMRo/X9NbUNOwp+DK7hXfL1JeynPvWW0rKn/38sk6f0BKAA8n2Q8Klt5Qd434kQnY9bRyaU8g+oHWJ0VPPhfNZJ59VHfHounxIsaDG63FSq/xo5VjksissTK/NlX1BG+JUA1R7vx6aXZem3Mt4RdiH40W9BxT8AUe1A1nHhN5gnKFkYlXRX2MxJmPVOO7WbfkuMBvqrkQWX28zzur1pqElpkD5c2gqKZ9EfhQH3ojnqsGDK57taIr80ry7PPLcNLzAcDgimRQVotgwYw4NFnGD+v8zKLRSA7/uL3HnDLW2Z44O5kjT2hiRPuEDplwFgbSZbVOuHzM8ImFA24+dQnHmqD8EsSOgi3VJgVtKKNuwy619MUOCQVapZQsI4+N2pzrYaZpVOrayjJKg5zA7+EloL/j/7Bv0v5iTb8725IreLrruFsHv/df1jqDaaaG9O725GtT11cA1gfc9/KifsY0a4D7MSwZ0t/mwm2/YD+QN7d4MAZzhTr124/owQojBR/fB+5xkUbwAjvJoQi1MlsmANSQT7AoP1lE3q0ifVmGL5WZAl3P7EWgl+b/hbfwb4OV6uQzYj2EsoxiyvTQyYpxqb5+4/Ao4faz5jxxEatPhW9ih78OpLM2HkxRWNtHcVk/FojHWxXrAw/c11H3arfAdGSUWhvtyvF4jXK4CNgB7Bdwk6jud5g6AAAAJ5EoA2kmNNAPWmY2JTk54qYsrHAZdxFRiUDv8Nlna3OnH7nkJefd+n4/u88+4d7xKBrUQty9+ImQuKhBLIhDnTy6Z5mNRo5Wd2iZbx/9UeJ9T8nUBdaauCGEAF0tKExMCmHBIBEHx9QEi544Nfn1AmrlTztLFYDl+8V2sd+SIEnVTbv1eByqm3fq8C+AAAAAA==";
/* Albedo lunaire aplati (moon_prep.py), JPEG q82 en niveaux de gris, embarque en
   data: URI : la card est UN fichier depose dans www/, elle ne peut pas dependre
   d'un asset a cote (chemin inconnu, et le cache HACS ne le versionnerait pas). */
WeatherNeonCardWebgl.MOON_TEX = "data:image/jpeg;base64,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";
customElements.define('weather-neon-card-webgl', WeatherNeonCardWebgl);
// the former canvas card (type weather-neon-card) was merged into this one: keep old configs working
if (!customElements.get('weather-neon-card')) customElements.define('weather-neon-card', class extends WeatherNeonCardWebgl {});

// ═══════════════════════════════════════════════════════
//  EDITOR :
//  build UNE seule fois, puis _syncValues() chirurgical avec guard
//  activeElement ; entités en <input>+<datalist> (PAS <select> brut qui se
//  réinitialise/perd le focus à chaque set hass → c'était LE bug habituel).
// ═══════════════════════════════════════════════════════
//  EDITOR — variante WebGL, pattern canonique (skill ha-neon-css,
//  strategie A sync in-place + _group() repliable). Ecrit directement
//  ici (genere), PAS derive de WeatherNeonCardEditor (source canvas 2D) :
//  ~75 des champs (sky_*/fx_*) n'existent QUE dans cette variante, les
//  ajouter a la source canvas 2D y creerait des champs morts.
//  Pas de bloc "header".
// ═══════════════════════════════════════════════════════
class WeatherNeonCardWebglEditor extends HTMLElement {
  constructor() { super(); this._config = {}; this._hass = null; this._rendered = false; }

  // ── Cycle de vie (NE PAS toucher) ──────────────────────────────────
  setConfig(c) {
    this._config = { ...(c || {}) };
    if (!this._rendered) { this._rendered = true; this._renderEditor(); }
    else this._syncValues();
  }
  set hass(h) { this._hass = h; _setLang(h); if (this._rendered && this._bl !== _lang) this._renderEditor(); else this._fillDatalists(); }   // JAMAIS de render ici
  disconnectedCallback() { this._rendered = false; }

  // ── Lecture / écriture config (clés imbriquées via ".") ────────────
  _read(key) {
    return key.includes('.')
      ? key.split('.').reduce((o, p) => (o && o[p] !== undefined ? o[p] : undefined), this._config)
      : this._config[key];
  }
  _set(key, value) {
    const empty = (value === undefined || value === '' || value === null);
    if (key.includes('.')) {
      const parts = key.split('.');
      let o = this._config;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
        o = o[parts[i]];
      }
      const last = parts[parts.length - 1];
      if (empty) delete o[last]; else o[last] = value;
      const parent = parts.slice(0, -1).reduce((a, k) => a && a[k], this._config);
      if (parent && typeof parent === 'object' && !Object.keys(parent).length) delete this._config[parts[0]];
    } else if (empty) { delete this._config[key]; }
    else { this._config[key] = value; }
    this.dispatchEvent(new CustomEvent('config-changed',
      { detail: { config: { ...this._config } }, bubbles: true, composed: true }));
  }

  // ── Sync in-place (guard focus + clés imbriquées) ──────────────────
  _syncValues() {
    const active = this.querySelector(':focus') || document.activeElement;
    this.querySelectorAll('[data-key]').forEach(el => {
      if (el === active) return;
      const v = this._read(el.dataset.key);
      if (el.type === 'checkbox') el.checked = el.dataset.defaultOn ? (v !== false) : !!v;
      else { el.value = (v == null ? '' : v); }
    });
  }

  // ── Groupe repliable (<ha-expansion-panel>) ─────────────────────────
  _group(title, expanded, buildFn) {
    const panel = document.createElement('ha-expansion-panel');
    panel.outlined = true;
    panel.header = _t(title);
    if (expanded) panel.expanded = true;
    (this._appendTo || this).appendChild(panel);
    const prevAppendTo = this._appendTo;
    this._appendTo = panel;
    buildFn();
    this._appendTo = prevAppendTo;
    return panel;
  }

  // ── Helpers de champ (signatures FIXES) ─────────────────────────────
  _section(t) { const d = document.createElement('div'); d.className = 'sec'; d.textContent = _t(t); (this._appendTo || this).appendChild(d); return d; }
  _hint(t)    { const d = document.createElement('div'); d.className = 'hint'; d.textContent = _t(t); (this._appendTo || this).appendChild(d); return d; }

  _text(key, label, ph = '') {
    const row = this._row(label);
    const inp = document.createElement('input');
    inp.type = 'text'; inp.placeholder = _t(ph); inp.dataset.key = key;
    inp.value = this._read(key) ?? '';
    inp.addEventListener('input', () => this._set(key, inp.value));
    row.wrap.appendChild(inp); return inp;
  }

  _number(key, label, { min, max, step = 1, ph = '' } = {}) {
    const row = this._row(label);
    const inp = document.createElement('input');
    inp.type = 'number'; if (min != null) inp.min = min; if (max != null) inp.max = max;
    inp.step = step; inp.placeholder = ph; inp.dataset.key = key;
    inp.value = this._read(key) ?? '';
    inp.addEventListener('input', () => { const n = parseFloat(inp.value); this._set(key, isNaN(n) ? undefined : n); });
    row.wrap.appendChild(inp); return inp;
  }

  _toggle(key, label, defaultOn = false) {
    const row = this._row(label);
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.dataset.key = key;
    if (defaultOn) cb.dataset.defaultOn = '1';
    const v = this._read(key);
    cb.checked = defaultOn ? (v !== false) : !!v;
    cb.style.cssText = 'width:38px;height:20px;cursor:pointer;accent-color:var(--primary-color);flex:none;';
    cb.addEventListener('change', () => this._set(key, cb.checked));
    row.wrap.appendChild(cb); return cb;
  }

  _select(key, label, options, emptyLabel = null) {
    const w = this._row(label).wrap;
    const sel = document.createElement('select'); sel.dataset.key = key;
    if (emptyLabel !== null) { const o = document.createElement('option'); o.value = ''; o.textContent = _t(emptyLabel); sel.appendChild(o); }
    options.forEach(opt => {
      const o = document.createElement('option');
      o.value = (typeof opt === 'object') ? opt.value : opt;
      o.textContent = (typeof opt === 'object') ? opt.label : opt;
      sel.appendChild(o);
    });
    sel.value = this._read(key) ?? '';
    sel.addEventListener('change', () => this._set(key, sel.value));
    w.appendChild(sel); return sel;
  }

  // Entité : input + datalist (rempli par _fillDatalists quand hass arrive).
  // `placeholder` : surcharge le repli générique ("sensor.…") par le nom REEL
  // auto-devine par la card (entityBase + suffixe) quand le champ est vide —
  // pour que ce ne soit pas lu comme "hardcodé" alors que c'est un vrai repli.
  _entity(key, label, prefix = '', placeholder = '') {
    const row = this._row(label);
    const inp = document.createElement('input'); inp.type = 'text'; inp.autocomplete = 'off';
    inp.placeholder = _t(placeholder) || (prefix || 'domain') + '.…'; inp.dataset.key = key; inp.dataset.prefix = prefix;
    inp.setAttribute('list', `weathergl-ent-${(prefix || 'all').replace(/[^a-z]/g, '')}`);
    inp.value = this._read(key) ?? '';
    inp.addEventListener('input', () => this._set(key, inp.value.trim()));
    row.wrap.appendChild(inp); return inp;
  }

  // ── Mécanique commune ────────────────────────────────────────────────
  _row(labelHtml, isHtml = false) {
    const row = document.createElement('div'); row.className = 'row';
    const lbl = document.createElement('label');
    if (isHtml) lbl.innerHTML = _t(labelHtml); else lbl.textContent = _t(labelHtml);
    const wrap = document.createElement('div'); wrap.className = 'field-wrap';
    row.appendChild(lbl); row.appendChild(wrap); (this._appendTo || this).appendChild(row);
    return { row, wrap };
  }

  _fillDatalists() {
    if (!this._hass) return;
    this.querySelectorAll('input[data-prefix]').forEach(inp => {
      const id = inp.getAttribute('list'); if (!id) return;
      let dl = this.querySelector('#' + id);
      if (!dl) { dl = document.createElement('datalist'); dl.id = id; this.appendChild(dl); }
      const ids = Object.keys(this._hass.states).filter(e => e.startsWith(inp.dataset.prefix || '')).sort();
      if (dl.childElementCount === ids.length) return;   // déjà à jour
      dl.textContent = '';
      const frag = document.createDocumentFragment();
      ids.forEach(id2 => { const o = document.createElement('option'); o.value = id2;
        const fn = this._hass.states[id2].attributes?.friendly_name; if (fn && fn !== id2) o.label = fn; frag.appendChild(o); });
      dl.appendChild(frag);
    });
  }

  // ── CSS commun (identique aux autres cartes néon) ───────────────────
  _css() {
    return `
      :host { display:block; padding:14px; font-family:var(--primary-font-family,Roboto,sans-serif); }
      weather-neon-card-webgl-editor { --ned-label:color-mix(in srgb,var(--primary-text-color) 82%,transparent);--ned-dim:color-mix(in srgb,var(--primary-text-color) 60%,transparent);--ned-accent:color-mix(in srgb,var(--primary-color) 55%,var(--primary-text-color));--ned-line:color-mix(in srgb,var(--primary-color) 55%,transparent); }
      .sec { font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--ned-accent);margin:16px 0 6px;padding-bottom:4px;border-bottom:1px solid var(--ned-line); }
      .sec:first-child { margin-top:0; }
      .row { display:flex;align-items:center;gap:8px;margin-bottom:6px;padding:0 4px; }
      .row label { flex:0 0 160px;font-size:12px;color:var(--ned-label); }
      .field-wrap { flex:1;min-width:0;display:flex; }
      input[type=text],input[type=number],select { flex:1;width:100%;padding:4px 8px;border:1px solid var(--ned-line);border-radius:4px;background:var(--card-background-color);color:var(--primary-text-color);font-size:12px;outline:none;box-sizing:border-box; }
      select { cursor:pointer; }
      input:focus,select:focus { box-shadow:0 0 0 1px var(--primary-color); }
      ha-expansion-panel { display:block; margin-bottom:8px; --ha-card-border-radius:8px; --outline-color:var(--ned-line); --expansion-panel-summary-padding:0 12px; color:var(--primary-text-color); }
      .hint { font-size:11px;color:var(--ned-dim);font-style:italic;margin:-2px 4px 6px 168px; }
    `;
  }

  // ── Render : on vide, on pose le style, on déroule le schéma ────────
  _renderEditor() {
    this._bl = _lang;
    this.innerHTML = '';
    const st = document.createElement('style'); st.textContent = this._css(); this.appendChild(st);
    this._schema();
    this._fillDatalists();
  }

  // ╔════════════════════════════════════════════════════════════════╗
  // ║  SCHÉMA                                                          ║
  // ╚════════════════════════════════════════════════════════════════╝
  _schema() {
    this._entity('entity', 'Entité météo', 'weather');
    this._text('name', 'Nom affiché', 'ex: Maison');

    // Repli auto de la card (weather-neon-card.js, entityBase()+pick()) : si
    // ces champs restent vides, elle devine sensor.<base>_<suffixe> a partir
    // de `entity`. On l'affiche en placeholder pour que ce ne soit pas pris
    // pour du hardcode -- c'est le nom REELLEMENT utilise en repli.
    const base = (this._read('entity') || '').replace(/^weather\./, '');
    const guess = (suffix) => base ? `sensor.${base}_${suffix} (auto)` : 'sensor.…';

    this._group('Entités additionnelles', false, () => {
      this._entity('alert_entity', 'Vigilance (Météo-France)', 'sensor');
      this._entity('sun_entity', 'Soleil (lever/coucher)', 'sun', 'sun.sun (défaut)');
      this._entity('lux_entity', 'Luminosité (jour/nuit)', 'sensor', 'sensor.outdoor_illuminance');
      this._entity('wind_entity', 'Vent (rafales)', 'sensor', guess('wind_speed'));
      this._entity('rain_chance_entity', 'Chance de pluie', 'sensor', guess('rain_chance'));
      this._entity('snow_chance_entity', 'Chance de neige', 'sensor', guess('snow_chance'));
      this._entity('condition_label_entity', 'Libellé condition custom', 'sensor', guess('original_condition'));
      this._entity('air_entity', 'Qualité air (jour)', 'sensor');
      this._entity('air_entity_next', 'Qualité air (J+1)', 'sensor');
      this._entity('pollen_entity', 'Pollens (jour)', 'sensor');
      this._entity('pollen_entity_next', 'Pollens (J+1)', 'sensor');
    });

    this._group('Prévisions & affichage', false, () => {
      this._select('forecast_type', 'Type de prévision', ['daily', 'hourly', 'twice_daily'], null);
      this._number('forecast_count', 'Nb de jours/créneaux', { min: 1, max: 10, step: 1, ph: '5' });
      this._toggle('show_name', 'Afficher le nom', true);
      this._toggle('show_aside', 'Colonne lever/coucher/rafales', true);
      this._toggle('condition_label', 'Libellé condition', true);
      this._toggle('show_humidity', 'Humidité', true);
      this._toggle('show_wind', 'Vent', true);
      this._toggle('show_pressure', 'Pression', true);
      this._toggle('show_atmo', 'Bloc air/pollens', true);
    });

    this._group('Horloge', false, () => {
      this._toggle('show_clock', "Afficher l'heure (bandeau en haut)", false);
      this._select('clock_align', 'Position', [{ value: 'left', label: _t('À gauche') }], 'Centré (défaut)');
      this._select('clock_format', 'Format', [{ value: '12h', label: '12 h' }, { value: '24h', label: '24 h' }], 'Auto (réglage HA)');
      this._toggle('clock_date', 'Afficher la date', true);
      this._toggle('clock_seconds', 'Afficher les secondes', false);
      this._number('clock_size', "Taille de l'heure (px)", { min: 10, max: 60, step: 1, ph: '18' });
    });

    this._group('Effets généraux', false, () => {
      this._toggle('neon_fx', 'Scanlines + temp glitchée', true);
      this._toggle('glitch', 'GLITCH le chat', true);
      this._toggle('orbitron', 'Typo Orbitron', false);
      this._toggle('mood_accent', 'Accent couleur = condition', true);
      this._toggle('reactive_bg', 'Fond réactif (écrase card-mod)', false);
      this._toggle('night_from_sun', "Nuit déduite du soleil (sinon lux)", true);
      this._toggle('particles', 'Particules CSS/canvas', true);
      this._toggle('frost', 'Cristaux de givre', true);
      this._number('frost_below', 'Seuil givre (°C)', { min: -20, max: 15, step: 1, ph: '3' });
      this._toggle('fx_gl', 'Post-process WebGL (pluie/givre/chaleur/neige)', true);
    });

    this._group('GLITCH le chat 🐱', false, () => {
      this._hint("GLITCH réagit à la météo : plisse les yeux au brouillard, écharpe au-delà du seuil de vent, dort en boule la nuit claire, grelotte au gel, ferme les yeux aux éclairs. Par pluie, orage ou neige, il sort plus souvent.");
      this._number('fx_glitch_plisse', 'Brouillard : yeux plissés (0-1)', { min: 0, max: 1, step: 0.05, ph: '0.55' });
      this._number('fx_glitch_vent_seuil', "Vent : seuil de l'écharpe (km/h)", { min: 0, max: 150, step: 1, ph: '35' });
      this._number('fx_glitch_echarpe_amp', 'Écharpe : amplitude', { min: 0, max: 6, step: 0.1, ph: '2.5' });
      this._number('fx_glitch_echarpe_per', 'Écharpe : période (s)', { min: 0.2, max: 2, step: 0.05, ph: '0.6' });
      this._toggle('fx_glitch_nuit_dehors', 'Nuit : dort dehors', true);
      this._number('fx_glitch_boule', 'Nuit : en boule', { min: 0.6, max: 1, step: 0.01, ph: '0.85' });
      this._number('fx_glitch_souffle', 'Nuit : respiration', { min: 0, max: 0.12, step: 0.005, ph: '0.04' });
      this._number('fx_glitch_z_taille', 'Nuit : taille des z', { min: 4, max: 16, step: 0.5, ph: '8' });
      this._number('fx_glitch_z_periode', "Nuit : montée d'un z (s)", { min: 1, max: 6, step: 0.1, ph: '2.6' });
      this._number('fx_glitch_grelot', 'Gel : grelottement (px)', { min: 0, max: 4, step: 0.1, ph: '1.2' });
      this._number('fx_glitch_clin_delai', "Éclair : délai du clin d'œil (ms)", { min: 0, max: 800, step: 10, ph: '120' });
      this._number('fx_glitch_clin_duree', 'Éclair : yeux fermés (ms)', { min: 100, max: 1500, step: 10, ph: '450' });
      this._number('fx_glitch_sortie_min', 'Météo active : sortie min (s)', { min: 1, max: 15, step: 0.5, ph: '4' });
      this._number('fx_glitch_sortie_max', 'Météo active : sortie max (s)', { min: 2, max: 25, step: 0.5, ph: '8' });
    });

    this._group('Ciel WebGL', false, () => {
      this._toggle('sky', 'Couche ciel WebGL', true);
      this._hint('sky_* : opacite/couverture/saturation/brume/profondeur = GAINS (1.00 = neutre), pas des absolus.');
      this._number('sky_opacite', 'Opacité (maître-volume)', { min: 0, max: 2, step: 0.05, ph: '0.55' });
      this._number('sky_fond', 'Fond (dégradé)', { min: 0, max: 1, step: 0.05, ph: '0.00' });
      this._number('sky_horizon', 'Hauteur horizon', { min: 0, max: 1, step: 0.02, ph: '0.86' });
      this._number('sky_couverture', 'Couverture (gain)', { min: 0, max: 2, step: 0.05, ph: '1.00' });
      this._number('sky_echelle', 'Échelle des nuages', { min: 0.2, max: 6, step: 0.1, ph: '2.20' });
      this._number('sky_epaisseur', 'Épaisseur', { min: 0, max: 2, step: 0.05, ph: '0.90' });
      this._number('sky_vitesse', 'Vitesse défilement', { min: 0, max: 1, step: 0.02, ph: '0.22' });
      this._number('sky_direction', 'Direction (degrés)', { min: -360, max: 360, step: 1, ph: '-110' });
      this._number('sky_relief', 'Relief (doublure argentée)', { min: 0, max: 3, step: 0.05, ph: '1.10' });
      this._number('sky_crepuscule', 'Intensité crépuscule', { min: 0, max: 3, step: 0.05, ph: '1.20' });
      this._number('sky_halo', 'Halo', { min: 0, max: 3, step: 0.05, ph: '0.90' });
      this._number('sky_brume', 'Brume (gain)', { min: 0, max: 2, step: 0.05, ph: '1.00' });
      this._number('sky_profondeur', 'Profondeur (gain)', { min: 0, max: 2, step: 0.05, ph: '1.00' });
      this._number('sky_saturation', 'Saturation (gain)', { min: 0, max: 2, step: 0.05, ph: '1.00' });
      this._number('sky_grain', 'Grain (tramage)', { min: 0, max: 1, step: 0.02, ph: '0.40' });
      this._number('sky_nuit_reflet', 'Nuit — reflet lunaire', { min: 0, max: 3, step: 0.05, ph: '3.00' });
      this._number('sky_nuit_plancher', 'Nuit — plancher opacité', { min: 0, max: 1, step: 0.02, ph: '0.35' });
      this._number('sky_nuit_portee', 'Nuit — portée du halo', { min: 0, max: 3, step: 0.05, ph: '1.80' });
    });

    this._group('Pluie sur vitre', false, () => {
      this._toggle('fx_pluie_toujours', 'Toujours visible (démo)', false);
      this._number('fx_pluie', 'Intensité', { min: 0, max: 2, step: 0.05, ph: '0.70' });
      this._number('fx_pluie_taille', 'Taille des gouttes', { min: 0, max: 3, step: 0.05, ph: '1.00' });
      this._number('fx_pluie_dens', 'Densité', { min: 0, max: 2, step: 0.05, ph: '0.55' });
      this._number('fx_pluie_refr', 'Réfraction', { min: 0, max: 3, step: 0.05, ph: '1.20' });
      this._number('fx_pluie_buee', 'Buée', { min: 0, max: 2, step: 0.05, ph: '0.85' });
      this._number('fx_pluie_glisse', 'Glissement (rack focus)', { min: 0, max: 3, step: 0.05, ph: '1.50' });
      this._number('fx_pluie_spec', 'Spéculaire', { min: 0, max: 2, step: 0.05, ph: '0.75' });
      this._number('fx_pluie_fond', "Averse en fond (derrière vitre)", { min: 0, max: 2, step: 0.05, ph: '0.80' });
    });

    this._group('Givre', false, () => {
      this._toggle('fx_givre_toujours', 'Toujours visible (démo)', false);
      this._number('fx_givre', 'Intensité', { min: 0, max: 2, step: 0.05, ph: '1.00' });
      this._number('fx_givre_pente', 'Pente cristaux', { min: 0, max: 20, step: 0.5, ph: '5.00' });
      this._number('fx_givre_force', 'Force', { min: 0, max: 30, step: 0.5, ph: '14.00' });
      this._number('fx_givre_epais', 'Épaisseur', { min: 0, max: 2, step: 0.02, ph: '0.46' });
      this._number('fx_givre_spec', 'Spéculaire', { min: 0, max: 5, step: 0.1, ph: '2.00' });
      this._number('fx_givre_relief', 'Relief', { min: 0, max: 2, step: 0.05, ph: '0.60' });
      this._number('fx_givre_tuile', 'Taille tuilage', { min: 1, max: 40, step: 1, ph: '16.00' });
      this._number('fx_givre_teinte', 'Teinte', { min: 0, max: 1, step: 0.02, ph: '0.35' });
      this._number('fx_givre_paill', 'Paillettes', { min: 0, max: 1, step: 0.02, ph: '0.35' });
      this._number('fx_givre_dens', 'Densité', { min: 0, max: 10, step: 0.1, ph: '3.20' });
      this._number('fx_givre_couv', 'Couverture', { min: 0, max: 5, step: 0.1, ph: '2.40' });
      this._hint('Clairières : le givre s\'écarte du contenu. Lisibilité = à quel point ça dégèle, seuil = à partir de quelle densité d\'encre, halo = jusqu\'où ça déborde autour de chaque texte.');
      this._number('fx_givre_lis', 'Clairières : lisibilité', { min: 0, max: 2, step: 0.05, ph: '0.80' });
      this._number('fx_givre_seuil', 'Clairières : seuil', { min: 0, max: 1, step: 0.01, ph: '0.06' });
      this._number('fx_givre_halo', 'Clairières : halo (px)', { min: 0, max: 60, step: 1, ph: '18' });
      this._hint('finesse/barbes/trait/grain/sinu : cache la mixmap (pas envoyés au shader), changer invalide le cache.');
      this._number('fx_givre_finesse', 'Finesse (mixmap)', { min: 1, max: 20, step: 1, ph: '6' });
      this._number('fx_givre_barbes', 'Barbes (mixmap)', { min: 1, max: 20, step: 1, ph: '5' });
      this._number('fx_givre_trait', 'Trait (mixmap)', { min: 0, max: 2, step: 0.05, ph: '0.55' });
      this._number('fx_givre_grain', 'Grain (mixmap)', { min: 0, max: 2, step: 0.05, ph: '0.55' });
      this._number('fx_givre_sinu', 'Sinuosité (mixmap)', { min: 0, max: 2, step: 0.05, ph: '0.45' });
    });

    this._group('Vent & brouillard', false, () => {
      this._number('fx_brouillard', 'Brouillard', { min: 0, max: 2, step: 0.05, ph: '0.80' });
      this._toggle('fx_vent_toujours', 'Vent toujours visible (démo)', false);
      this._number('fx_vent_warp', 'Vent — déformation', { min: 0, max: 20, step: 0.5, ph: '7.00' });
      this._number('fx_vent_turb', 'Vent — turbulence', { min: 0, max: 10, step: 0.1, ph: '2.40' });
      this._number('fx_vent_swirl', 'Vent — tourbillon', { min: 0, max: 2, step: 0.05, ph: '0.40' });
      this._number('fx_vent_teinte', 'Vent — teinte', { min: 0, max: 1, step: 0.02, ph: '0.55' });
      this._toggle('fx_brouillard_toujours', 'Brouillard toujours visible (démo)', false);
      this._number('fx_antibrouillard', 'Anti-brouillards — lisibilité des textes en brouillard ou neige (0 = éteints)', { min: 0, max: 1, step: 0.05, ph: '0.70' });
      this._hint('Brouillard billboards (nappes WebGL).');
      this._number('fogx_level', 'Brouillard billboards — niveau', { min: 0, max: 1, step: 0.05, ph: '0.80' });
      this._number('fogx_count', 'Brouillard billboards — nombre', { min: 0, max: 400, step: 10, ph: '150' });
      this._number('fogx_size', 'Brouillard billboards — taille', { min: 0, max: 3, step: 0.05, ph: '1.30' });
      this._number('fogx_opacity', 'Brouillard billboards — opacité', { min: 0, max: 1, step: 0.01, ph: '0.09' });
      this._number('fogx_speed', 'Brouillard billboards — vitesse', { min: 0, max: 2, step: 0.05, ph: '0.70' });
      this._number('fogx_spin', 'Brouillard billboards — rotation', { min: 0, max: 2, step: 0.05, ph: '0.60' });
      this._number('fogx_hue', 'Brouillard billboards — teinte', { min: 0, max: 1, step: 0.02, ph: '0.30' });
      this._number('fogx_blink', 'Brouillard billboards — scintillement', { min: 0, max: 1, step: 0.02, ph: '0.25' });
      this._number('fogx_ground', 'Brouillard billboards — nappe basse', { min: 0, max: 1, step: 0.02, ph: '0.45' });
    });

    this._group('Lune', false, () => {
      this._toggle('fx_lune', 'Lune photo-réaliste (WebGL)', true);
      this._toggle('fx_lune_toujours', 'Toujours visible (démo)', false);
      this._number('fx_lune_taille', 'Taille (px)', { min: 20, max: 200, step: 1, ph: '96' });
      this._number('fx_lune_doux', 'Douceur terminateur', { min: 0, max: 0.3, step: 0.005, ph: '0.045' });
      this._number('fx_lune_relief', 'Relief cratères', { min: 0, max: 2, step: 0.05, ph: '0.60' });
      this._number('fx_lune_limbe', 'Assombrissement limbe', { min: 0, max: 2, step: 0.05, ph: '0.70' });
      this._number('fx_lune_cendree', 'Lumière cendrée', { min: 0, max: 1, step: 0.02, ph: '0.16' });
      this._number('fx_lune_nuit', 'Face nuit', { min: 0, max: 1, step: 0.02, ph: '0.35' });
      this._number('fx_lune_teinte', 'Teinte', { min: 0, max: 1, step: 0.02, ph: '0.30' });
      this._number('fx_lune_eclat', 'Éclat', { min: 0, max: 3, step: 0.05, ph: '1.05' });
      this._number('fx_lune_halo', 'Halo (px)', { min: 0, max: 60, step: 1, ph: '20' });
      this._number('fx_lune_halok', 'Halo (intensité)', { min: 0, max: 2, step: 0.02, ph: '0.40' });
      this._number('fx_lune_incl', 'Inclinaison (degrés)', { min: -90, max: 90, step: 1, ph: '-18' });
      this._number('fx_lune_grain', 'Grain', { min: 0, max: 1, step: 0.02, ph: '0.25' });
    });

    this._group('Neige', false, () => {
      this._toggle('fx_neige_toujours', 'Toujours visible (démo)', false);
      this._number('fx_neige', 'Intensité (nombre effectif)', { min: 0, max: 1, step: 0.05, ph: '0.75' });
      this._number('fx_neige_nb', 'Nombre de flocons (plafond)', { min: 100, max: 5000, step: 100, ph: '1500' });
      this._number('fx_neige_taille', 'Taille', { min: 0.2, max: 2, step: 0.05, ph: '0.40' });
      this._number('fx_neige_grav', 'Chute', { min: 0.1, max: 3, step: 0.05, ph: '1.00' });
      this._number('fx_neige_vent', 'Vent (rafales)', { min: 0, max: 1.2, step: 0.05, ph: '0.55' });
      this._number('fx_neige_balanc', 'Ballant', { min: 0, max: 3, step: 0.05, ph: '2.35' });
      this._number('fx_neige_prof', 'Profondeur (écart des plans)', { min: 0.5, max: 8, step: 0.1, ph: '6.6' });
      this._number('fx_neige_bokeh', 'Flou premier plan', { min: 0, max: 1, step: 0.05, ph: '0.90' });
      this._number('fx_neige_fondu', 'Fondu des lointains', { min: 0, max: 1, step: 0.05, ph: '0.50' });
      this._number('fx_neige_teinte', 'Teinte cyan', { min: 0, max: 1, step: 0.05, ph: '0.20' });
    });

    this._group('Canicule', false, () => {
      this._toggle('fx_chaleur_toujours', 'Toujours visible (démo)', false);
      this._number('fx_chaleur', 'Intensité', { min: 0, max: 2, step: 0.05, ph: '0.95' });
      this._number('fx_chaleur_amp', 'Amplitude', { min: 0, max: 40, step: 0.5, ph: '18.00' });
      this._number('fx_chaleur_freq', 'Fréquence', { min: 0, max: 20, step: 0.5, ph: '7.00' });
      this._number('fx_chaleur_agl', 'Angle', { min: 0, max: 20, step: 0.5, ph: '5.50' });
      this._number('fx_chaleur_mont', 'Montée', { min: 0, max: 2, step: 0.05, ph: '0.55' });
      this._number('fx_chaleur_brass', 'Brassage', { min: 0, max: 2, step: 0.05, ph: '0.60' });
      this._number('fx_chaleur_src', 'Source', { min: 0, max: 1, step: 0.02, ph: '0.10' });
      this._number('fx_chaleur_dec', 'Décalage', { min: 0, max: 3, step: 0.05, ph: '1.30' });
      this._number('fx_chaleur_aniso', 'Anisotropie', { min: 0, max: 2, step: 0.05, ph: '0.75' });
      this._number('fx_chaleur_mir', 'Mirage', { min: 0, max: 1, step: 0.02, ph: '0.30' });
      this._number('fx_chaleur_glow', 'Glow', { min: 0, max: 2, step: 0.05, ph: '0.65' });
      this._number('fx_chaleur_teint', 'Teinte', { min: 0, max: 1, step: 0.02, ph: '0.45' });
      this._number('fx_chaleur_sat', 'Saturation', { min: 0, max: 1, step: 0.02, ph: '0.30' });
      this._number('fx_chaleur_grain', 'Grain', { min: 0, max: 1, step: 0.02, ph: '0.25' });
    });

    this._group('Lune — easter eggs (lune rouge, Étoile de la Mort)', false, () => {
      this._hint("Dates fixes, la nuit : 31/10 et vendredi 13 → lune rouge, 4 mai → Étoile de la Mort. La lune suit sa phase réelle. Les interrupteurs « toujours » = démo, jamais en prod ; l'Étoile l'emporte si les deux sont actifs.");
      this._toggle('fx_lune_dates', 'Dates fixes (31/10, vendredi 13, 4 mai)', true);
      this._toggle('fx_lune_rouge_toujours', 'Lune rouge + crâne — toujours (démo)', false);
      this._toggle('fx_lune_etoile_toujours', 'Étoile de la Mort — toujours (démo)', false);
      this._number('fx_lune_rouge', 'Lune rouge — teinte sang', { min: 0, max: 1, step: 0.01, ph: '0.90' });
      this._number('fx_lune_eclipse', 'Lune rouge — éclipse (face sombre visible)', { min: 0, max: 1, step: 0.01, ph: '0.60' });
      this._number('fx_lune_clarte', 'Lune rouge — clarté', { min: 0.3, max: 1.5, step: 0.01, ph: '0.85' });
      this._number('fx_lune_opacite', 'Lune rouge — opacité du disque', { min: 0.3, max: 1, step: 0.01, ph: '0.90' });
      this._number('fx_lune_crane', 'Crâne — force', { min: 0, max: 1, step: 0.01, ph: '0.75' });
      this._number('fx_lune_crane_taille', 'Crâne — taille (x diamètre)', { min: 0.3, max: 1.2, step: 0.01, ph: '0.72' });
      this._number('fx_lune_crane_y', 'Crâne — décalage vertical', { min: -0.3, max: 0.3, step: 0.01, ph: '0.02' });
      this._number('fx_lune_crane_inv', 'Crâne — 0 sombre / 1 lumineux', { min: 0, max: 1, step: 0.01, ph: '0.14' });
      this._number('fx_lune_etoile_phase', 'Étoile de la Mort — suit la phase', { min: 0, max: 1, step: 0.01, ph: '0.00' });
      this._number('fx_lune_etoile_eclat', 'Étoile de la Mort — éclat', { min: 0.5, max: 1.6, step: 0.01, ph: '1.00' });
      this._number('fx_lune_etoile_halo', 'Étoile de la Mort — halo (px)', { min: 0, max: 60, step: 1, ph: '25' });
      this._number('fx_lune_etoile_halok', 'Étoile de la Mort — intensité du halo', { min: 0, max: 1, step: 0.01, ph: '0.80' });
    });

    this._group('Aurore boréale (easter egg)', false, () => {
      this._hint("Ne se déclenche que lune noire + ciel dégagé + nuit. fx_aurore_toujours = mode démo, jamais en prod.");
      this._toggle('fx_aurore', 'Activer', true);
      this._toggle('fx_aurore_toujours', 'Toujours visible (démo)', false);
      this._number('fx_aurore_lune', 'Seuil disque lunaire éclairé', { min: 0, max: 0.5, step: 0.01, ph: '0.07' });
      this._number('fx_aurore_base', 'Position de base', { min: 0, max: 1, step: 0.01, ph: '0.563' });
      this._number('fx_aurore_amplitude', 'Amplitude', { min: 0, max: 1, step: 0.01, ph: '0.24' });
      this._number('fx_aurore_sigma', 'Épaisseur (sigma)', { min: 0, max: 2, step: 0.02, ph: '0.90' });
      this._number('fx_aurore_plis', 'Plis', { min: 0, max: 10, step: 0.1, ph: '3.40' });
      this._number('fx_aurore_fin', 'Finesse', { min: 0, max: 1, step: 0.02, ph: '0.20' });
      this._number('fx_aurore_derive', 'Dérive', { min: 0, max: 1, step: 0.01, ph: '0.14' });
      this._number('fx_aurore_ondulation', 'Ondulation', { min: 0, max: 1, step: 0.02, ph: '0.40' });
      this._number('fx_aurore_vert', 'Canal vert', { min: 0, max: 2, step: 0.05, ph: '1.00' });
      this._number('fx_aurore_rouge', 'Canal rouge', { min: 0, max: 2, step: 0.05, ph: '1.45' });
      this._number('fx_aurore_bleu', 'Canal bleu', { min: 0, max: 2, step: 0.05, ph: '1.85' });
      this._number('fx_aurore_nappes', 'Nombre de nappes', { min: 1, max: 6, step: 1, ph: '3' });
      this._number('fx_aurore_largeur', 'Largeur', { min: 0, max: 1, step: 0.02, ph: '0.66' });
      this._number('fx_aurore_centre', 'Centre', { min: 0, max: 1, step: 0.02, ph: '0.55' });
      this._number('fx_aurore_pulse', 'Pulsation', { min: 0, max: 2, step: 0.05, ph: '0.90' });
      this._number('fx_aurore_opacite', 'Opacité', { min: 0, max: 1, step: 0.02, ph: '0.80' });
    });

    this._group('E.T. pleine lune (easter egg)', false, () => {
      this._hint("Pleine lune + ciel dégagé + nuit : un passage à l'affichage, puis à chaque tap sur la lune. fx_et_toujours = mode démo, jamais en prod.");
      this._toggle('fx_et', 'Activer', true);
      this._toggle('fx_et_toujours', 'Toujours actif (démo)', false);
      this._number('fx_et_lune', 'Seuil disque lunaire éclairé', { min: 0.5, max: 1, step: 0.01, ph: '0.93' });
      this._number('fx_et_echelle', 'Taille du vélo (x diamètre)', { min: 0.1, max: 0.6, step: 0.01, ph: '0.29' });
      this._number('fx_et_duree', 'Durée du passage (s)', { min: 1, max: 12, step: 0.1, ph: '4.5' });
      this._number('fx_et_etendue', 'Étendue (x rayon)', { min: 1, max: 3, step: 0.05, ph: '1.60' });
      this._number('fx_et_passage', 'Hauteur de passage (x rayon)', { min: -1, max: 1, step: 0.01, ph: '0.05' });
      this._number('fx_et_montee', 'Montée (x rayon)', { min: -1, max: 1.5, step: 0.01, ph: '0.45' });
      this._number('fx_et_arc', 'Arc (x rayon)', { min: -0.5, max: 0.5, step: 0.01, ph: '0.12' });
      this._number('fx_et_cabre', 'Cabré (°)', { min: -30, max: 30, step: 1, ph: '-6' });
      this._number('fx_et_ondule', 'Battement de la cape', { min: 0, max: 1.5, step: 0.05, ph: '0.50' });
    });

    this._group('Père Noël en décembre (easter egg)', false, () => {
      this._hint("Toutes les nuits de décembre, le traîneau passe devant la lune (à la place d'E.T.) : un passage à l'affichage, puis à chaque tap sur la lune. fx_noel_toujours = mode démo, jamais en prod.");
      this._toggle('fx_noel', 'Activer', true);
      this._toggle('fx_noel_toujours', 'Toujours actif (démo)', false);
      this._number('fx_noel_echelle', 'Largeur du cortège (x diamètre)', { min: 0.1, max: 2.5, step: 0.01, ph: '0.40' });
      this._number('fx_noel_rennes', 'Nombre de rennes', { min: 1, max: 9, step: 1, ph: '4' });
      this._number('fx_noel_duree', 'Durée du passage (s)', { min: 1.5, max: 15, step: 0.1, ph: '6.0' });
      this._number('fx_noel_etendue', 'Étendue (x rayon)', { min: 1, max: 4, step: 0.05, ph: '2.20' });
      this._number('fx_noel_passage', 'Hauteur de passage (x rayon)', { min: -0.8, max: 0.8, step: 0.02, ph: '0.00' });
      this._number('fx_noel_montee', 'Montée (x rayon)', { min: 0, max: 1.5, step: 0.02, ph: '0.35' });
      this._number('fx_noel_arc', 'Arc (x rayon)', { min: 0, max: 0.8, step: 0.02, ph: '0.32' });
      this._number('fx_noel_cabre', 'Cabré (°)', { min: -20, max: 20, step: 1, ph: '0' });
      this._number('fx_noel_galop', 'Galop des rennes', { min: 0, max: 1.5, step: 0.05, ph: '0.80' });
      this._number('fx_noel_houle', "Tangage de l'attelage", { min: 0, max: 1, step: 0.05, ph: '1.00' });
      this._number('fx_noel_nez', 'Nez de Rudolph (0 = ombre pure)', { min: 0, max: 1, step: 0.05, ph: '1.00' });
    });

    this._group("Feu d'artifice (easter egg)", false, () => {
      this._hint("La nuit des dates de fête (MM-JJ, plusieurs séparées par des virgules, 07-14 par défaut) aux couleurs choisies, et du Nouvel An (or) : une salve à l'affichage puis à chaque tap sur la lune. Le 31/12, le traîneau passe d'abord. fx_feu_toujours = mode démo (true ou 'nouvel_an'), jamais en prod.");
      this._toggle('fx_feu', 'Activer', true);
      this._toggle('fx_feu_toujours', 'Toujours actif (démo)', false);
      this._text('fx_feu_dates', 'Dates de fête (MM-JJ)', '07-14');
      this._text('fx_feu_couleurs', 'Couleurs de la fête', '#2f6bff,#f4f7ff,#ff2a3a');
      this._number('fx_feu_fusees', 'Fusées par salve', { min: 1, max: 16, step: 1, ph: '6' });
      this._number('fx_feu_duree', 'Durée de la salve (s)', { min: 1, max: 12, step: 0.1, ph: '3.0' });
      this._number('fx_feu_particules', 'Particules par gerbe', { min: 12, max: 160, step: 1, ph: '100' });
      this._number('fx_feu_rayon', 'Rayon de la gerbe (px)', { min: 15, max: 120, step: 1, ph: '75' });
      this._number('fx_feu_hauteur', 'Hauteur des éclatements', { min: 0.1, max: 0.8, step: 0.01, ph: '0.20' });
      this._number('fx_feu_gravite', 'Gravité', { min: 0, max: 200, step: 1, ph: '55' });
      this._number('fx_feu_vie', "Vie d'une étincelle (s)", { min: 0.4, max: 3.5, step: 0.05, ph: '2.50' });
      this._number('fx_feu_trainee', 'Traînée', { min: 0, max: 0.97, step: 0.01, ph: '0.80' });
      this._number('fx_feu_eclat', 'Halo', { min: 0, max: 2, step: 0.05, ph: '1.00' });
      this._number('fx_feu_melange', 'Mélange des couleurs', { min: 0, max: 1, step: 0.05, ph: '0.50' });
      this._number('fx_feu_crepite', 'Crépitement', { min: 0, max: 1, step: 0.05, ph: '0.85' });
      this._number('fx_feu_fusee', 'Trace de la fusée', { min: 0, max: 1, step: 0.05, ph: '0.60' });
    });

    this._group("Poisson d'avril (easter egg)", false, () => {
      this._hint("Le 1er avril, une météo absurde s'affiche 3 s, puis l'aveu. fx_avril_toujours = mode démo, jamais en prod.");
      this._toggle('fx_avril', 'Activer', true);
      this._toggle('fx_avril_toujours', 'Toujours actif (démo)', false);
    });

    this._group("Transverses (cumuls d'effets)", false, () => {
      this._number('fx_plafond', 'Plafond cumul vitre', { min: 0, max: 2, step: 0.05, ph: '1.00' });
      this._number('fx_partage_vitre', 'Partage vitre entre effets', { min: 0, max: 1, step: 0.02, ph: '0.50' });
      this._number('fx_recul_brume', 'Recul brume (cumul)', { min: 0, max: 1, step: 0.02, ph: '0.60' });
      this._number('fx_recul_givre', 'Recul givre (cumul)', { min: 0, max: 1, step: 0.02, ph: '0.70' });
      this._number('fx_recul_givre_neige', 'Recul givre si neige', { min: 0, max: 1, step: 0.02, ph: '0.45' });
      this._number('largeur_ref', 'Largeur de référence (px)', { min: 200, max: 800, step: 10, ph: '380' });
    });
  }
}
customElements.define('weather-neon-card-webgl-editor', WeatherNeonCardWebglEditor);


window.customCards = window.customCards || [];
window.customCards.push({
  type: 'weather-neon-card-webgl',
  name: 'Weather Neon Card (WebGL)',
  description: 'Carte météo néon Neo Tokyo — icônes SVG animées, accent par météo, FX canvas',
  preview: true,
});

console.info(`%c WEATHER-NEON-CARD %c v${VERSION} `, 'background:#00e5ff;color:#000;font-weight:bold', 'background:#222;color:#7df9ff');
