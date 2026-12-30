/* ── neon-climate-card-webgl v1.10.1 ────────────────────────────────────────────
 * Variante WEBGL de neon-climate-card : le souffle sous la grille n'est plus une
 * animation 2D scriptée mais un vrai fluide (Navier-Stokes stable, lignée Stam /
 * PavelDoGreat) rendu par shaders. Chaque fente de la grille est un jet à part
 * entière ; la vorticité, la dissipation et le débit de teinte sont réglables.
 *
 * La card SOUS-CLASSE la prod (`neon-climate-card`) : tout le DOM, les services
 * et l'éditeur viennent d'elle. Cette variante n'ajoute qu'une feuille de style
 * posée par-dessus + quelques éléments injectés. La prod n'est pas modifiée, et
 * les deux cards cohabitent sur le même dashboard.
 *
 * Habillage propre à cette variante :
 *   · lattes en CREUX (dégradé + lèvre claire) et vraie inclinaison par swing_mode
 *   · pilule cible supprimée de la ligne du haut → la cible descend dans le
 *     display et se règle en GLISSANT dessus (ou à la molette)
 *   · OFF quitte la rangée de chips : la LED du boîtier devient l'interrupteur
 *     (verte en marche, rouge à l'arrêt)
 *   · bouton VOLET (absent de la prod) : ouverture en POURCENTAGE, pas en "3/5"
 *   · plusieurs clims dans UNE card : `extra_climates` ajoute des clims à la
 *     principale, et un sélecteur dans l'en-tête bascule de l'une à l'autre
 *     (choix mémorisé par navigateur)
 *   · ventilation : hélice + jauge 3 barres ; en AUTO les barres respirent en
 *     cascade au lieu d'afficher le mot
 *   · les deux boutons machine ne suivent plus la couleur du mode (la barre
 *     virait au monochrome) : ils tirent leur teinte des « gaz rares &
 *     radiations » de Neo Tokyo, et cette teinte MONTE avec le réglage.
 *
 * Réglages : 19 clés flow_* + 4 couleurs, toutes exposées dans l'éditeur UI.
 * Les défauts sont des valeurs ajustées visuellement, pas des valeurs théoriques.
 *
 * Prérequis : la ressource /local/neon-climate-card.js doit être chargée AVANT
 * celle-ci (elle définit la classe de base).
 * ────────────────────────────────────────────────────────────────────────────*/
(function () {
  'use strict';

  /* Polices embarquees (woff2 latin, licence OFL 1.1, texte dans NOTICE.md du depot) : aucune requete vers Google Fonts.
   * Orbitron (c) 2018 The Orbitron Project Authors, SIL OFL 1.1 */
  if (!document.getElementById('neon-font-orbitron')) {
    const s = document.createElement('style');
    s.id = 'neon-font-orbitron';
    s.textContent = "@font-face{font-family:'Orbitron';font-style:normal;font-weight:400 900;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}";
    document.head.appendChild(s);
  }

  /* ── Socle rapatrié de neon-climate-card.js ──
   * Cette card ne dépend plus d'aucune autre ressource. */
  const NCC_IS_IPAD = /iPad/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const NCC_IS_LOW_POWER = NCC_IS_IPAD || /iPhone|iPad|iPod|Android|Mobile|HomeAssistant/i.test(navigator.userAgent);
  const MODE_DEFAULTS = {
    off:      '#6a7aaa',
    heat:     '#FF2D6B',
    cool:     '#5B7CFF',
    dry:      '#00E0C0',
    fan_only: '#00FFAA',
  };
  const PILL_DEFAULT = '#B400FF';
  function rgba(hex, a) { const c = hexRgb(hex); return `rgba(${c.r},${c.g},${c.b},${a})`; }
  const NEON_FONTS = [
    'Orbitron','Rajdhani','Share Tech Mono','Exo 2','Roboto','Montserrat',
    'Oswald','Bebas Neue','Inter','Poppins','Space Grotesk','Syne',
    'DM Sans','Playfair Display','Cinzel',
  ];

  const CARD_VERSION = '1.10.1';

  function _nccEsc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* Défauts ajustés visuellement : ce sont eux la référence (les valeurs
   * théoriques donnaient un panache anémique). */
  const FLOW_DEFAULTS = {
    count: 5,          // nombre de fentes — un faisceau par fente
    fan: 21,           // évasement total en degrés
    wobble: 0.50,      // oscillation latérale des faisceaux
    speed: 1.00,       // vitesse de cette oscillation
    taper: 1.00,       // finesse du jet — >1 sépare les faisceaux
    alpha: 0.39,       // exposition générale
    glow: 0.00,        // halo autour des faisceaux
    smoke: 2.32,       // débit de teinte — ×fan_mode
    smoke_scale: 30.0, // décalage des bouffées entre fentes
    smoke_speed: 0.25, // cadence des bouffées
    hue: -1,           // -1 = teinte auto depuis hvac_mode
    louver: 5,         // repli si l'entité n'expose pas swing_mode
    force: 1,          // repli si l'entité n'expose pas fan_mode
    curl: 19,          // vorticité — turbulence dans le flux
    v_dissip: 1.70,    // dissipation de la vélocité
    d_dissip: 0.45,    // dissipation de la teinte
    sparkle: 0.30,     // densité des poussières
    sparkle_size: 0.5, // taille des poussières
    fade: 0.22,        // hauteur du fondu au noir en bas
  };

  /* Couleurs des deux boutons machine, piochées dans la section
   * « GAZ RARES & RADIATIONS » du thème Neo Tokyo v3. Deux familles distinctes,
   * sinon les boutons se ressemblent : la ventilation vire au vert, le volet au
   * bleu-violet. `lo` = réglage au minimum, `hi` = à fond. */
  const COLOR_DEFAULTS = {
    color_fan_lo:   '#CCFF00',  // radio-uranium   — vert vaseline
    color_fan_hi:   '#39FF14',  // radio-plutonium — vert toxique
    color_swing_lo: '#00D4FF',  // gas-xenon       — bleu franc
    color_swing_hi: '#9D00FF',  // plasma-void     — violet réacteur
  };

  /* Réglette de consigne « Neon-Knob ». Constantes ajustées visuellement :
   * ne pas les modifier sans revérifier le rendu. */
  const KNOB_DEFAULTS = {
    hotel_glow:  0.6,        // halo de la fibre et du bouton
    hotel_ticks: 0.45,       // opacité des graduations
    hotel_cold:  '#2b8cff',  // bout froid de l'échelle
    hotel_hot:   '#ff3b3b',  // bout chaud
    knob_size:   27,         // diamètre du bouton, px
    knob_wave:   2.2,        // taille de l'onde au relâché, ×
  };
  /* L'échelle s'arrête à 16–26 : au-delà, un seul cran MAX (= max_temp),
   * en deçà un cran MIN (= min_temp). Personne ne règle une clim à 29 °C. */
  const KNOB_LO = 16, KNOB_HI = 26;


  // -- Solveur de fluide (embarque) --------------------------------------
  /**
   * Solveur de flux d'air v2 — pour neon-climate-card
   *
   * Différence de fond avec la v1 : *rien* n'est codé en UV en dur. Toute la
   * géométrie (largeur de la grille, ligne d'émission, écartement des fentes)
   * arrive en PIXELS du backing-store et n'est convertie en UV qu'au dernier
   * moment. C'est ce qui plantait la v1 : des constantes calibrées sur un canvas
   * carré, recopiées sur une bande 8:1, écrasaient l'injection à ~10x2 px.
   *
   * Esthétique visée (réf. vecteezy 12816522) : la grille s'allume, N faisceaux
   * distincts en sortent et s'évasent, des poussières scintillent dedans, le tout
   * fond au noir en bas. Le fluide (Navier-Stokes) porte le volume, les faisceaux
   * portent la structure.
   */
  (function () {
    'use strict';

    /* Une clim n'a pas un potentiomètre : elle a trois vitesses + auto, et cinq
     * positions de volet. Les réglages sont donc des CRANS, pas des continuums. */
    const FAN_STEPS    = [0.55, 0.95, 1.45];              // vitesses 1 / 2 / 3
    const LOUVER_STEPS = [0.20, 0.40, 0.60, 0.80, 1.00];  // volet 1 → 5

    // ─── Shaders ────────────────────────────────────────────────────────────────

    const SIM_VERT = `
      attribute vec2 aPos;
      varying vec2 vUv, vL, vR, vT, vB;
      uniform vec2 texelSize;
      void main(){
        vUv = aPos*0.5 + 0.5;
        vL = vUv - vec2(texelSize.x, 0.0);
        vR = vUv + vec2(texelSize.x, 0.0);
        vT = vUv + vec2(0.0, texelSize.y);
        vB = vUv - vec2(0.0, texelSize.y);
        gl_Position = vec4(aPos, 0.0, 1.0);
      }
    `;

    /* Splat elliptique générique. radiusU/radiusV sont des DEMI-AXES EN UV,
     * calculés côté JS depuis des pixels : plus aucune correction d'aspect
     * bricolée dans le shader, donc plus rien à recalibrer quand la card change
     * de largeur. */
    const FRAG_SPLAT = `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uTarget;
      uniform vec2 point, radiusUV;
      uniform vec3 value;
      void main(){
        vec2 p = (vUv - point) / radiusUV;
        float d = exp(-dot(p,p));
        gl_FragColor = vec4(texture2D(uTarget, vUv).xyz + value*d, 1.0);
      }
    `;

    /* Injection de vélocité d'UNE fente : ellipse orientée, direction imposée.
     * La v1 faisait une seule grosse gaussienne pour toute la grille et déduisait
     * l'angle de la position — d'où le "un seul jet flou". Ici chaque fente est
     * un jet à part entière, ce qui donne les faisceaux distincts de la réf. */
    const FRAG_SPLAT_JET = `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uTarget;
      uniform vec2 point, radiusUV, dir;
      uniform float mag;
      void main(){
        vec2 p = (vUv - point) / radiusUV;
        float d = exp(-dot(p,p));
        gl_FragColor = vec4(texture2D(uTarget, vUv).xy + dir*mag*d, 0.0, 1.0);
      }
    `;

    const FRAG_ADVECT = `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uVelocity, uSource;
      uniform float dt, dissipation;
      void main(){
        vec2 vel = texture2D(uVelocity, vUv).xy;
        vec4 result = texture2D(uSource, vUv - dt*vel);
        gl_FragColor = vec4(result.rgb/(1.0 + dissipation*dt), 1.0);
      }
    `;

    const FRAG_DIVERGENCE = `
      precision highp float;
      varying vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uVelocity;
      void main(){
        float L = texture2D(uVelocity, vL).x, R = texture2D(uVelocity, vR).x;
        float T = texture2D(uVelocity, vT).y, B = texture2D(uVelocity, vB).y;
        vec2 c = texture2D(uVelocity, vUv).xy;
        /* Conditions aux limites — LE point qui bloquait tout. Avec des murs
         * (v1 : -c sur les 4 bords, v2a : mur en haut), l'air soufflé vers le bas
         * n'a aucune masse pour le remplacer : le solveur de pression annule le
         * jet et la teinte s'empile à l'ouverture en grosses boules. Le domaine
         * est donc OUVERT sur les quatre bords (gradient nul) : la clim aspire
         * par le haut ce qu'elle souffle par le bas, et le jet survit. */
        if (vL.x < 0.0)  L = c.x;
        if (vR.x > 1.0)  R = c.x;
        if (vT.y > 1.0)  T = c.y;
        if (vB.y < 0.0)  B = c.y;
        gl_FragColor = vec4(0.5*(R-L+T-B), 0.0, 0.0, 1.0);
      }
    `;

    const FRAG_PRESSURE = `
      precision highp float;
      varying vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uPressure, uDivergence;
      void main(){
        float L = texture2D(uPressure, vL).x, R = texture2D(uPressure, vR).x;
        float T = texture2D(uPressure, vT).x, B = texture2D(uPressure, vB).x;
        gl_FragColor = vec4((L+R+T+B - texture2D(uDivergence, vUv).x)*0.25, 0.0, 0.0, 1.0);
      }
    `;

    const FRAG_GRADIENT = `
      precision highp float;
      varying vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uPressure, uVelocity;
      void main(){
        float L = texture2D(uPressure, vL).x, R = texture2D(uPressure, vR).x;
        float T = texture2D(uPressure, vT).x, B = texture2D(uPressure, vB).x;
        vec2 vel = texture2D(uVelocity, vUv).xy - vec2(R-L, T-B)*0.5;
        gl_FragColor = vec4(vel, 0.0, 1.0);
      }
    `;

    const FRAG_CURL = `
      precision highp float;
      varying vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uVelocity;
      void main(){
        float L = texture2D(uVelocity, vL).y, R = texture2D(uVelocity, vR).y;
        float T = texture2D(uVelocity, vT).x, B = texture2D(uVelocity, vB).x;
        gl_FragColor = vec4(0.5*((R-L) - (T-B)), 0.0, 0.0, 1.0);
      }
    `;

    const FRAG_VORTICITY = `
      precision highp float;
      varying vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uVelocity, uCurl;
      uniform float curlStrength, dt;
      void main(){
        float L = texture2D(uCurl, vL).x, R = texture2D(uCurl, vR).x;
        float T = texture2D(uCurl, vT).x, B = texture2D(uCurl, vB).x;
        float C = texture2D(uCurl, vUv).x;
        vec2 force = 0.5*vec2(abs(T)-abs(B), abs(R)-abs(L));
        force /= length(force)+0.0001;
        force *= curlStrength*C;
        force.y *= -1.0;
        gl_FragColor = vec4(texture2D(uVelocity, vUv).xy + force*dt, 0.0, 1.0);
      }
    `;

    const FRAG_CLEAR = `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uTexture;
      uniform float value;
      void main(){ gl_FragColor = value * texture2D(uTexture, vUv); }
    `;

    /* Affichage : cœur + halo (comme v1) MAIS avec deux ajouts qui viennent
     * directement de la réf — un fondu au noir en bas (plus de bord net) et une
     * surbrillance à la ligne de grille (la lumière naît à l'ouverture). */
    const FRAG_DISPLAY = `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uTexture;
      uniform vec2 texelSize;
      uniform float exposure, glow, apertureV, fadeStart;
      /* Rayon du halo EN UV, calcule cote JS. Il etait exprime en texels
       * (texelSize*4.0) : sur un ecran fin la grille de teinte est plus dense,
       * donc 4 texels couvrent une fraction d'ecran plus petite et le halo —
       * qui porte l'essentiel de la lumiere — rétrécissait d'autant. */
      uniform vec2 haloUV;

      void main(){
        vec3 c = texture2D(uTexture, vUv).rgb;
        float dens = max(max(c.r, c.g), c.b);
        vec3 hueDir = c / max(dens, 0.0008);

        vec3 h = vec3(0.0);
        h += texture2D(uTexture, vUv+vec2(haloUV.x, 0.0)).rgb;
        h += texture2D(uTexture, vUv-vec2(haloUV.x, 0.0)).rgb;
        h += texture2D(uTexture, vUv+vec2(0.0, haloUV.y)).rgb;
        h += texture2D(uTexture, vUv-vec2(0.0, haloUV.y)).rgb;
        h *= 0.25;
        float densH = max(max(h.r,h.g),h.b);

        float core = smoothstep(0.03, 0.24, dens);
        float halo = smoothstep(0.01, 0.28, densH);
        vec3 col = hueDir * core * exposure + hueDir * halo * exposure * (0.35 + glow*0.9);

        // fondu au noir vers le bas : la réf n'a aucun bord franc
        col *= smoothstep(0.0, fadeStart, vUv.y);
        // la grille rayonne : petit surcroît juste sous l'ouverture
        col *= 1.0 + 0.85*smoothstep(apertureV - 0.10, apertureV, vUv.y);

        float a = clamp(max(max(col.r,col.g),col.b) * 1.2, 0.0, 1.0);
        gl_FragColor = vec4(col, a);
      }
    `;

    // Poussières : gl.POINTS, additif. aSeed = (x, y, life01, size)
    const PART_VERT = `
      precision highp float;
      attribute vec4 aPart;
      varying float vLife;
      uniform float uSize;
      void main(){
        vLife = aPart.z;
        gl_Position = vec4(aPart.xy*2.0 - 1.0, 0.0, 1.0);
        gl_PointSize = max(1.0, aPart.w * uSize);
      }
    `;
    const PART_FRAG = `
      precision highp float;
      varying float vLife;
      uniform vec3 uColor;
      uniform float uAlpha;
      void main(){
        vec2 d = gl_PointCoord - 0.5;
        float m = exp(-dot(d,d)*14.0);
        // scintillement : brillant à la naissance, s'éteint en fin de vie
        float f = vLife*vLife*(3.0-2.0*vLife);
        /* alpha = 1 : le blend est SRC_ALPHA,ONE, donc mettre l'atténuation à la
         * fois dans rgb ET dans alpha la comptait deux fois — poussières quasi
         * invisibles. Tout est prémultiplié dans rgb, alpha reste neutre. */
        gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.55) * m * f * uAlpha, 1.0);
      }
    `;

    // ─── Plomberie GL ───────────────────────────────────────────────────────────

    function compile(gl, src, type){
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(sh));
      return sh;
    }
    function link(gl, vs, fs){
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl, vs, gl.VERTEX_SHADER));
      gl.attachShader(p, compile(gl, fs, gl.FRAGMENT_SHADER));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
      return p;
    }

    /**
     * @param canvas  le .wind-canvas, backing-store déjà dimensionné
     * @param geom    géométrie MESURÉE, en px du backing-store :
     *                { apX0, apX1, apY }  bornes et ligne d'émission de la grille
     */
    let _flowGL2Support;
    function flowGL2Supported(OPTS){
      if (_flowGL2Support !== undefined) return _flowGL2Support;
      const probe = document.createElement('canvas');
      probe.width = probe.height = 2;
      const p2 = probe.getContext('webgl2', OPTS);
      _flowGL2Support = !!(p2 && p2.getExtension('EXT_color_buffer_float'));
      if (p2) {
        const lose = p2.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
      return _flowGL2Support;
    }

    window.setupFlowSolver = function setupFlowSolver(canvas, geom){
      const OPTS = {alpha:true, depth:false, stencil:false,
                    antialias:false, preserveDrawingBuffer:false};

      /* Choix de l'API AVANT de toucher au vrai canvas : un canvas ne donne qu'UN
       * seul type de contexte a vie, donc on ne peut pas essayer webgl2 dessus
       * puis se rabattre sur webgl. On sonde sur un canvas jetable.
       *
       * WebView de l'app HA (Mali-G715, Chrome 150) : WebGL 1
       * n'y expose NI OES_texture_half_float NI OES_texture_float — le solveur
       * mourait a la creation avec « texture flottante indisponible », d'ou une
       * card parfaitement vivante mais vide, alors que le meme code tourne dans
       * Chrome sur le meme telephone. En WebGL 2 le demi-flottant est un format
       * du coeur, et EXT_color_buffer_float le rend RENDABLE : mesure sur
       * l'appareil, RGBA16F/HALF_FLOAT = framebuffer COMPLET.
       *
       * Les 12 shaders restent en GLSL ES 1.00 : sans directive #version, WebGL 2
       * les compile tels quels. Rien d'autre a porter ici — aucune extension
       * WebGL 1 (instanciation, derivees) n'est utilisee par ce solveur. */
      let gl = null, isGL2 = false;
      /* L'extension doit etre demandee AVANT tout checkFramebufferStatus, sinon le
       * format n'est pas encore rendable et le FBO se declare incomplet. Piege
       * paye une fois : premier diagnostic sur l'appareil conclu a tort au refus. */
      if (flowGL2Supported(OPTS)){
        gl = canvas.getContext('webgl2', OPTS);
        isGL2 = !!gl;
        if (gl) gl.getExtension('EXT_color_buffer_float');
      }
      if (!gl){
        gl = canvas.getContext('webgl', OPTS) || canvas.getContext('experimental-webgl', OPTS);
      }
      if (!gl) throw new Error('WebGL indisponible');
      /* Marque le contexte SUR le canvas, avant tout echec possible : la card s'en sert
       * pour le liberer quand elle abandonne ce canvas, et pour savoir s'il est mort. */
      canvas._nccGl = gl;

      /* Format interne SIZE en WebGL 2 (RGBA16F), non size en WebGL 1 (RGBA) :
       * texImage2D refuse le couple inverse sur chacune des deux API. */
      let texInternal, texType, filtering;
      if (isGL2){
        texInternal = gl.RGBA16F;
        texType = gl.HALF_FLOAT;
        /* Le filtrage lineaire du demi-flottant fait partie du coeur de WebGL 2. */
        filtering = gl.LINEAR;
      } else {
        texInternal = gl.RGBA;
        const halfFloat = gl.getExtension('OES_texture_half_float');
        gl.getExtension('EXT_color_buffer_half_float');
        if (halfFloat){
          texType = halfFloat.HALF_FLOAT_OES;
          filtering = gl.getExtension('OES_texture_half_float_linear') ? gl.LINEAR : gl.NEAREST;
        } else {
          if (!gl.getExtension('OES_texture_float')) throw new Error('texture flottante indisponible');
          texType = gl.FLOAT;
          filtering = gl.getExtension('OES_texture_float_linear') ? gl.LINEAR : gl.NEAREST;
        }
      }

      const W = canvas.width, H = canvas.height;

      /* Grille de simulation à TEXELS CARRÉS. La v1 mettait 96x96 sur une bande
       * 8:1 : pression et vorticité résolues dans un espace étiré, donc un fluide
       * qui ne ressemble à rien quelles que soient les valeurs. */
      const simH = 56;
      const simW = Math.max(32, Math.min(320, Math.round(simH * W / H)));

      const quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);

      function useProgram(p){
        gl.useProgram(p);
        const aPos = gl.getAttribLocation(p, 'aPos');
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      }
      function U(p, names){ const o={}; names.forEach(n => o[n]=gl.getUniformLocation(p,n)); return o; }

      const fboResources = [];
      function createFBO(w, h){
        gl.activeTexture(gl.TEXTURE0);
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filtering);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filtering);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, texInternal, w, h, 0, gl.RGBA, texType, null);
        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO incomplet 0x'+st.toString(16));
        gl.viewport(0,0,w,h); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT);
        const resource = { tex, fbo, w, h, texelX:1/w, texelY:1/h };
        fboResources.push(resource);
        return resource;
      }
      function bindFBO(t){
        gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
        gl.viewport(0, 0, t ? t.w : W, t ? t.h : H);
      }
      function doubleFBO(w,h){
        let a = createFBO(w,h), b = createFBO(w,h);
        return { w,h, texelX:1/w, texelY:1/h,
                 get read(){return a;}, get write(){return b;}, swap(){const t=a;a=b;b=t;} };
      }
      function blit(t){ bindFBO(t); gl.drawArrays(gl.TRIANGLES, 0, 3); }

      const pSplat = link(gl, SIM_VERT, FRAG_SPLAT);
      const pJet   = link(gl, SIM_VERT, FRAG_SPLAT_JET);
      const pAdv   = link(gl, SIM_VERT, FRAG_ADVECT);
      const pDiv   = link(gl, SIM_VERT, FRAG_DIVERGENCE);
      const pPres  = link(gl, SIM_VERT, FRAG_PRESSURE);
      const pGrad  = link(gl, SIM_VERT, FRAG_GRADIENT);
      const pCurl  = link(gl, SIM_VERT, FRAG_CURL);
      const pVort  = link(gl, SIM_VERT, FRAG_VORTICITY);
      const pClr   = link(gl, SIM_VERT, FRAG_CLEAR);
      const pDisp  = link(gl, SIM_VERT, FRAG_DISPLAY);
      const pPart  = link(gl, PART_VERT, PART_FRAG);
      const programs = [pSplat, pJet, pAdv, pDiv, pPres, pGrad, pCurl, pVort, pClr, pDisp, pPart];

      const uSplat = U(pSplat, ['uTarget','point','radiusUV','value']);
      const uJet   = U(pJet,   ['uTarget','point','radiusUV','dir','mag']);
      const uAdv   = U(pAdv,   ['texelSize','uVelocity','uSource','dt','dissipation']);
      const uDiv   = U(pDiv,   ['texelSize','uVelocity']);
      const uPres  = U(pPres,  ['texelSize','uPressure','uDivergence']);
      const uGrad  = U(pGrad,  ['texelSize','uPressure','uVelocity']);
      const uCurl  = U(pCurl,  ['texelSize','uVelocity']);
      const uVort  = U(pVort,  ['texelSize','uVelocity','uCurl','curlStrength','dt']);
      const uClr   = U(pClr,   ['texelSize','uTexture','value']);
      const uDisp  = U(pDisp,  ['texelSize','uTexture','exposure','glow','apertureV','fadeStart','haloUV']);
      const uPart  = U(pPart,  ['uSize','uColor','uAlpha']);

      const velocity   = doubleFBO(simW, simH);
      const pressure   = doubleFBO(simW, simH);
      const divergence = createFBO(simW, simH);
      const curl       = createFBO(simW, simH);
      /* Grille de TEINTE decouplee du backing-store. Piege mesure sur Pixel
       * (DPR 2.625, canvas 766x220 contre ~290x45 sur PC) : l'advection
       * echantillonne en UV normalises, donc un meme deplacement traverse 2.6x
       * plus de texels quand la texture est plus fine -> l'interpolation lisse
       * le panache et le dyeRate se dilue sur 4x plus de surface. Le flux
       * devenait "tres tres leger" sur mobile alors que le GPU suit sans peine.
       * On plafonne donc la hauteur de teinte : au-dela, on rend la meme
       * simulation, seulement etiree a l'affichage. */
      const DYE_H_MAX = 132;
      const dyeH = Math.max(48, Math.min(H, DYE_H_MAX));
      const dyeW = Math.max(64, Math.round(dyeH * W / H));
      const dye        = doubleFBO(dyeW, dyeH);

      // ─── Géométrie mesurée → UV. Fait UNE fois, pas de constante magique. ─────
      // v=1 en haut de la texture (le splat pousse vers -y), donc on inverse.
      const apU0 = geom.apX0 / W;
      const apU1 = geom.apX1 / W;
      /* UNE ligne d'émission PAR LATTE. La card en a trois : n'émettre que depuis
       * celle du haut laissait les deux autres inertes, d'où un flux qui semblait
       * sortir d'un seul endroit au lieu de toute la grille. */
      const apVs = (geom.apYs && geom.apYs.length ? geom.apYs : [geom.apY]).map(y => 1 - y/H);
      const apV  = Math.max.apply(null, apVs);   // la plus haute : sert au display
      const apWidthU = Math.max(1/W, apU1 - apU0);

      // ─── Poussières (CPU : quelques centaines, le GPU n'a rien à y gagner) ────
      const MAXP = 260;
      const part = new Float32Array(MAXP*4);      // x, y, life01, size
      const pvel = new Float32Array(MAXP*2);
      const plife = new Float32Array(MAXP);       // temps restant, en s
      const partBuf = gl.createBuffer();
      let pcount = 0;

      function spawnParticle(i, uv, dir, speed){
        part[i*4+0] = uv[0]; part[i*4+1] = uv[1];
        part[i*4+2] = 1.0;
        part[i*4+3] = 0.5 + Math.random()*1.4;
        pvel[i*2+0] = dir[0]*speed*(0.6 + Math.random()*0.8);
        pvel[i*2+1] = dir[1]*speed*(0.6 + Math.random()*0.8);
        plife[i] = 0.9 + Math.random()*1.5;
      }

      function splatDye(uv, radiusUV, color){
        useProgram(pSplat);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dye.read.tex);
        gl.uniform1i(uSplat.uTarget, 0);
        gl.uniform2f(uSplat.point, uv[0], uv[1]);
        gl.uniform2f(uSplat.radiusUV, radiusUV[0], radiusUV[1]);
        gl.uniform3f(uSplat.value, color[0], color[1], color[2]);
        blit(dye.write); dye.swap();
      }
      function splatJet(uv, radiusUV, dir, mag){
        useProgram(pJet);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, velocity.read.tex);
        gl.uniform1i(uJet.uTarget, 0);
        gl.uniform2f(uJet.point, uv[0], uv[1]);
        gl.uniform2f(uJet.radiusUV, radiusUV[0], radiusUV[1]);
        gl.uniform2f(uJet.dir, dir[0], dir[1]);
        gl.uniform1f(uJet.mag, mag);
        blit(velocity.write); velocity.swap();
      }

      let lastT = null;

      function step(t, P){
        gl.disable(gl.BLEND);
        const dt = Math.min(lastT === null ? 1/60 : (t - lastT), 1/30);
        lastT = t;

        const n = Math.max(1, Math.round(P.count));
        const [cr, cg, cb] = P.rgb;

        /* Volet : la clim a CINQ positions de swing, pas un continuum. */
        const li = Math.min(LOUVER_STEPS.length-1, Math.max(0, Math.round(P.louver)-1));
        const openness = LOUVER_STEPS[li];
        const aperture = 0.35 + 0.65*openness;

        /* Ventilateur : TROIS vitesses + auto. Le cran 4 (auto) respire lentement
         * entre la plus basse et la plus haute. */
        const fi = Math.round(P.force);
        const fanMul = fi >= 4
          ? FAN_STEPS[0] + (FAN_STEPS[2]-FAN_STEPS[0]) * (0.5 + 0.5*Math.sin(t*0.32))
          : FAN_STEPS[Math.min(FAN_STEPS.length-1, Math.max(0, fi-1))];

        // Écartement : demi-angle total, dérivé du curseur en degrés.
        const spread = P.fan * Math.PI/180 * 0.5;
        const vDiss  = Math.max(P.v_dissip, 0.05);
        const speed  = 1.3 * 0.78 * fanMul * aperture;
        const mag    = speed * vDiss * dt;

        // Une fente = une part de la LARGEUR RÉELLE de la grille. C'est tout le
        // sujet : plus de 0.30 en dur, plus de [0.5, 0.93].
        const pitchU  = apWidthU / n;
        const jetHalfU = Math.max(0.6/W, pitchU * 0.5 / Math.max(0.5, P.taper));
        /* Deux géométries d'injection RADICALEMENT différentes, et c'est le nerf
         * de l'affaire :
         *  - la VÉLOCITÉ est forcée sur un tuyau ALLONGÉ vers le bas. Poussée sur
         *    une bande fine, la projection de pression convertit tout le jet en
         *    une paire de tourbillons (on voyait des arcs qui s'étalent sur les
         *    côtés au lieu d'un souffle) : le champ à divergence nulle le plus
         *    proche d'une ligne poussée vers le bas, c'est une recirculation.
         *    Un tuyau soutient le jet sur toute sa course, comme un ventilateur.
         *  - la TEINTE reste injectée finement à l'ouverture, pour des faisceaux
         *    nets qui se dessinent en descendant plutôt qu'un bloc peint. */
        const velHalfV = 0.42;
        const velCtrV  = Math.max(0.05, apV - velHalfV*0.62);
        /* Epaisseur de la bande d'injection : 3 TEXELS DE TEINTE, donc rapportee
         * a dyeH et non au backing-store. Sur un ecran DPR 2.6, 3.0/H etait une
         * bande 2.6x plus fine en proportion -> moins de matiere injectee. */
        const dyeBandV = 3.0/dyeH;
        /* Le débit de teinte suit la VITESSE. Sans ça, on injectait la même
         * quantité par image quelle que soit la vitesse : à fond, le flux la
         * balayait si vite que la densité stationnaire (∝ 1/vitesse) tombait à
         * rien et le souffle disparaissait au moment où il aurait dû être le plus
         * marqué. Un ventilateur qui accélère pousse PLUS d'air, pas le même air
         * étalé plus loin. Normalisé sur le cran 2 pour que `smoke` garde le même
         * sens qu'avant. */
        const dyeRate  = P.smoke * 0.6 * dt * aperture * (fanMul / FAN_STEPS[1]);

        /* Le débit total est réparti entre les lattes : trois lignes qui soufflent
         * chacune un tiers, pas trois fois le même souffle. */
        const nL = apVs.length;
        const share = 1 / nL;

        for (let l = 0; l < nL; l++){
          const lv = apVs[l];
          const velCtrL = Math.max(0.05, lv - velHalfV*0.62);

          for (let i = 0; i < n; i++){
            const frac = n > 1 ? i/(n-1) : 0.5;
            const off  = (frac - 0.5);                     // -0.5 .. +0.5
            const u    = apU0 + (frac*(n-1)+0.5)/n * apWidthU;

            // Oscillation latérale : les lames bougent, le faisceau suit. Chaque
            // latte est légèrement déphasée, sinon les trois battent au garde-à-vous.
            const wob = P.wobble * Math.sin(t*P.speed*1.6 + i*1.7 + l*0.9);
            const ang = (off*2.0 + wob) * spread;
            const dir = [Math.sin(ang), -Math.cos(ang)];

            /* Le tuyau de forçage suit la direction du jet. Le décalage vertical est
             * en UV « v » ; le décalage horizontal correspondant doit passer par le
             * rapport H/W, sinon il est étiré comme tout le reste sur une bande. */
            const reach = lv - velCtrL;
            const jx = u + dir[0] * reach * (H / W) / Math.max(0.15, -dir[1]);
            splatJet([jx, velCtrL], [jetHalfU*1.7, velHalfV], dir, mag*share);

            // Densité modulée le long du temps → le faisceau "respire" au lieu
            // d'être un tube uniforme (smoke_scale / smoke_speed, enfin branchés).
            const puff = 1 + 0.45*Math.sin(t*P.smoke_speed*3.0 + i*P.smoke_scale*0.31 + l*1.3);
            const k = dyeRate * puff * share;
            splatDye([u, lv], [jetHalfU*1.05, dyeBandV], [cr*k, cg*k, cb*k]);

            if (pcount < MAXP && Math.random() < P.sparkle*dt*22*share){
              spawnParticle(pcount++, [u, lv], dir, speed*0.55);
            }
          }

          // La latte rayonne : fine nappe sur toute la largeur de l'ouverture.
          const gk = dyeRate * 0.5 * share;
          splatDye([(apU0+apU1)*0.5, lv], [apWidthU*0.42, dyeBandV*0.8], [cr*gk, cg*gk, cb*gk]);
        }

        // ── Navier-Stokes (inchangé sur le fond : c'est la partie qui marchait) ──
        useProgram(pCurl);
        gl.uniform2f(uCurl.texelSize, velocity.texelX, velocity.texelY);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, velocity.read.tex);
        gl.uniform1i(uCurl.uVelocity, 0);
        blit(curl);

        useProgram(pVort);
        gl.uniform2f(uVort.texelSize, velocity.texelX, velocity.texelY);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, velocity.read.tex);
        gl.uniform1i(uVort.uVelocity, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, curl.tex);
        gl.uniform1i(uVort.uCurl, 1);
        gl.uniform1f(uVort.curlStrength, P.curl);
        gl.uniform1f(uVort.dt, dt);
        blit(velocity.write); velocity.swap();

        useProgram(pDiv);
        gl.uniform2f(uDiv.texelSize, velocity.texelX, velocity.texelY);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, velocity.read.tex);
        gl.uniform1i(uDiv.uVelocity, 0);
        blit(divergence);

        useProgram(pClr);
        gl.uniform2f(uClr.texelSize, pressure.texelX, pressure.texelY);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pressure.read.tex);
        gl.uniform1i(uClr.uTexture, 0);
        gl.uniform1f(uClr.value, 0.8);
        blit(pressure.write); pressure.swap();

        useProgram(pPres);
        gl.uniform2f(uPres.texelSize, pressure.texelX, pressure.texelY);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, divergence.tex);
        gl.uniform1i(uPres.uDivergence, 1);
        for (let k = 0; k < 20; k++){
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pressure.read.tex);
          gl.uniform1i(uPres.uPressure, 0);
          blit(pressure.write); pressure.swap();
        }

        useProgram(pGrad);
        gl.uniform2f(uGrad.texelSize, velocity.texelX, velocity.texelY);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pressure.read.tex);
        gl.uniform1i(uGrad.uPressure, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, velocity.read.tex);
        gl.uniform1i(uGrad.uVelocity, 1);
        blit(velocity.write); velocity.swap();

        useProgram(pAdv);
        gl.uniform2f(uAdv.texelSize, velocity.texelX, velocity.texelY);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, velocity.read.tex);
        gl.uniform1i(uAdv.uVelocity, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, velocity.read.tex);
        gl.uniform1i(uAdv.uSource, 1);
        gl.uniform1f(uAdv.dt, dt); gl.uniform1f(uAdv.dissipation, P.v_dissip);
        blit(velocity.write); velocity.swap();

        useProgram(pAdv);
        gl.uniform2f(uAdv.texelSize, dye.texelX, dye.texelY);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, velocity.read.tex);
        gl.uniform1i(uAdv.uVelocity, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, dye.read.tex);
        gl.uniform1i(uAdv.uSource, 1);
        gl.uniform1f(uAdv.dt, dt); gl.uniform1f(uAdv.dissipation, P.d_dissip);
        blit(dye.write); dye.swap();

        // ── Poussières : intégration analytique (pas de readback GPU, qui
        //    stallerait le pipeline pour 260 points). ──
        for (let i = pcount - 1; i >= 0; i--){
          plife[i] -= dt;
          if (plife[i] <= 0){                     // swap-remove
            pcount--;
            part.copyWithin(i*4, pcount*4, pcount*4+4);
            pvel.copyWithin(i*2, pcount*2, pcount*2+2);
            plife[i] = plife[pcount];
            continue;
          }
          pvel[i*2+1] -= 0.02*dt;                 // légère chute
          part[i*4+0] += pvel[i*2+0]*dt;
          part[i*4+1] += pvel[i*2+1]*dt;
          part[i*4+2] = Math.min(1, plife[i]/1.2);
        }
      }

      function render(P){
        bindFBO(null);
        gl.clearColor(0,0,0,0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

        useProgram(pDisp);
        gl.uniform2f(uDisp.texelSize, dye.texelX, dye.texelY);
        /* Halo en FRACTION D'ECRAN, pas en texels : 4 texels d'une grille de
         * reference 132px de haut. Ainsi le halo garde la meme ampleur visuelle
         * quelle que soit la finesse de l'ecran. */
        gl.uniform2f(uDisp.haloUV, 4.0/(DYE_H_MAX*W/H), 4.0/DYE_H_MAX);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dye.read.tex);
        gl.uniform1i(uDisp.uTexture, 0);
        gl.uniform1f(uDisp.exposure, P.alpha*2.2);
        gl.uniform1f(uDisp.glow, P.glow);
        gl.uniform1f(uDisp.apertureV, apV);
        gl.uniform1f(uDisp.fadeStart, Math.max(0.05, P.fade));
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        if (pcount > 0 && P.sparkle > 0){
          gl.useProgram(pPart);
          gl.bindBuffer(gl.ARRAY_BUFFER, partBuf);
          gl.bufferData(gl.ARRAY_BUFFER, part.subarray(0, pcount*4), gl.DYNAMIC_DRAW);
          const a = gl.getAttribLocation(pPart, 'aPart');
          gl.enableVertexAttribArray(a);
          gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 0, 0);
          gl.uniform1f(uPart.uSize, P.sparkle_size);
          gl.uniform3f(uPart.uColor, P.rgb[0], P.rgb[1], P.rgb[2]);
          gl.uniform1f(uPart.uAlpha, Math.min(1, P.alpha*1.8));
          gl.drawArrays(gl.POINTS, 0, pcount);
        }
      }

      /* `api` remonte jusqu'au panneau de diagnostic : sur un appareil sans
       * console, savoir sur quel chemin on est tombe evite de re-deviner. */
      let onContextLost = null;
      let onContextRestored = null;
      let api = null;
      const contextLostHandler = (event) => {
        event.preventDefault();
        if (onContextLost) onContextLost(api);
      };
      const contextRestoredHandler = () => {
        if (onContextRestored) onContextRestored(api);
      };
      canvas.addEventListener('webglcontextlost', contextLostHandler, false);
      canvas.addEventListener('webglcontextrestored', contextRestoredHandler, false);

      api = {
        step, render,
        info: { W, H, simW, simH, apU0, apU1, apV, api: isGL2 ? 'webgl2' : 'webgl1' },
        setContextHandlers(lost, restored){
          onContextLost = lost;
          onContextRestored = restored;
        },
        dispose(){
          canvas.removeEventListener('webglcontextlost', contextLostHandler);
          canvas.removeEventListener('webglcontextrestored', contextRestoredHandler);
          programs.forEach((program) => gl.deleteProgram(program));
          gl.deleteBuffer(quadBuf);
          gl.deleteBuffer(partBuf);
          fboResources.forEach((resource) => {
            gl.deleteFramebuffer(resource.fbo);
            gl.deleteTexture(resource.tex);
          });
        },
      };
      return api;
    };
  })();


/* ── i18n FR/EN : la clé est la chaîne française (le français s'affiche tel quel) ── */
let _lang = /^fr/i.test(document.documentElement.lang || '') ? 'fr' : 'en';   // HA pose <html lang> ; hass.language fait foi ensuite
const _EN = {
 "Typographie": "Typography",
 "Glow & gradient": "Glow & gradient",
 "nombre de fentes — un faisceau par fente": "number of vents — one beam per vent",
 "évasement total du souffle, en degrés": "total spread of the airflow, in degrees",
 "oscillation latérale des faisceaux": "sideways sway of the beams",
 "vitesse de cette oscillation": "speed of that sway",
 "finesse du jet — au-dessus de 1, les faisceaux se séparent": "jet thinness — above 1, the beams separate",
 "exposition générale du flux": "overall exposure of the flow",
 "halo autour des faisceaux": "halo around the beams",
 "débit de teinte — multiplié par la vitesse de ventilation": "tint output — multiplied by the fan speed",
 "décalage des bouffées d'une fente à l'autre": "offset of the puffs from one vent to the next",
 "cadence des bouffées": "puff rate",
 "-1 = teinte reprise du mode (froid bleu, chaud rouge…)": "-1 = hue taken from the mode (cool blue, heat red…)",
 "position du volet — utilisée SEULEMENT si l'entité n'a pas de swing_mode": "louver position — used ONLY if the entity has no swing_mode",
 "vitesse ventilateur — utilisée SEULEMENT si l'entité n'a pas de fan_mode": "fan speed — used ONLY if the entity has no fan_mode",
 "vorticité — turbulence dans le flux": "vorticity — turbulence in the flow",
 "dissipation de la vélocité": "velocity dissipation",
 "dissipation de la teinte": "tint dissipation",
 "densité des poussières en suspension": "density of floating dust",
 "taille des poussières": "dust size",
 "hauteur du fondu au noir en bas du flux": "height of the fade to black at the bottom of the flow",
 "'entity' requis": "'entity' is required",
 "Animation air": "Air animation",
 "Augmenter": "Increase",
 "Auto — léger sur écran dense (recommandé)": "Auto — light on dense screens (recommended)",
 "Badge": "Badge",
 "Bout chaud (26° et MAX)": "Hot end (26° and MAX)",
 "Bout froid (16°)": "Cold end (16°)",
 "Boutons machine (ventilation / volet)": "Machine buttons (fan / swing)",
 "Boutons mode": "Mode buttons",
 "CIBLE": "TARGET",
 "Capteurs": "Sensors",
 "Complet — canvas jusqu'à 2×": "Full — canvas up to 2×",
 "Couleur de l'icône": "Icon colour",
 "Couleur display AC": "AC display colour",
 "Couleur du glow": "Glow colour",
 "Couleur glow": "Glow colour",
 "Couleur icône": "Icon colour",
 "Couleur pill température": "Temperature pill colour",
 "Couleur titre": "Title colour",
 "Couleurs": "Colours",
 "Couleurs boutons mode": "Mode button colours",
 "Dessus": "Top",
 "Diminuer": "Decrease",
 "Display AC": "AC display",
 "Dot-matrix / display": "Dot-matrix / display",
 "Double-clic : revenir au défaut": "Double-click: back to default",
 "Droite": "Right",
 "Double-clic sur une valeur pour revenir au défaut.": "Double-click a value to reset it to its default.",
 "Dégradé — arrivée": "Gradient — to",
 "Dégradé — départ": "Gradient — from",
 "Désactivé — aucune animation": "Off — no animation",
 "Effets avancés du titre": "Advanced title effects",
 "En-tête": "Header",
 "Entité climate *": "Climate entity *",
 "Entité humidité": "Humidity entity",
 "Entité principale": "Main entity",
 "Entité puissance": "Power entity",
 "Entité, capteurs & options": "Entity, sensors & options",
 "Espacement": "Spacing",
 "FAN (bouton cycle)": "FAN (cycle button)",
 "Facultatif — anime le flux d'air seulement si puissance ≥ seuil (sinon basé sur le mode seul)": "Optional — animates the airflow only if power ≥ threshold (otherwise based on the mode alone)",
 "Facultatif — sinon current_humidity de l'entité climate": "Optional — otherwise current_humidity of the climate entity",
 "Flux d'air (WebGL)": "Airflow (WebGL)",
 "Gauche": "Left",
 "Gaz rares & radiations — la teinte monte avec le réglage": "Noble gases & radiation — the hue rises with the setting",
 "Glow du titre": "Title glow",
 "Glow icône + titre": "Icon + title glow",
 "Gradient début": "Gradient start",
 "Gradient fin": "Gradient end",
 "Gradient titre": "Title gradient",
 "Graduations (opacité)": "Ticks (opacity)",
 "Halo": "Halo",
 "Icône (mdi)": "Icon (mdi)",
 "Italique": "Italic",
 "Léger — canvas 1×, moins gourmand": "Light — 1× canvas, less demanding",
 "Majuscules": "Uppercase",
 "Marche / arrêt": "On / off",
 "Mêmes réglages que la neon-entities-card. Text-shadow, si renseigné, remplace le glow.": "Same settings as neon-entities-card. Text-shadow, if set, replaces the glow.",
 "Nom affiché": "Display name",
 "Onde au relâché (×)": "Release wave (×)",
 "Options": "Options",
 "Ouverture du volet": "Vane opening",
 "Pill cible": "Target pill",
 "Pilule (entités à 2 consignes)": "Pill (dual-setpoint entities)",
 "Police": "Font",
 "Position icône": "Icon position",
 "Qualité": "Quality",
 "Réglages fins du flux (19 paramètres)": "Fine flow settings (19 parameters)",
 "Réglette de consigne": "Setpoint slider",
 "Scintillement du titre": "Title flicker",
 "Seuil puissance (W)": "Power threshold (W)",
 "Sous-titre": "Subtitle",
 "Sur mobile (écran dense), « léger » rend le flux PLUS visible et ~7× moins coûteux : à 2× la même matière est diluée sur 4× plus de pixels. L'animation se met aussi en veille dès que la card sort de l'écran.": "On mobile (dense screen), “light” makes the flow MORE visible and ~7× cheaper: at 2× the same material is spread over 4× more pixels. The animation also pauses as soon as the card leaves the screen.",
 "Taille de l'icône": "Icon size",
 "Taille du bouton (px)": "Knob size (px)",
 "Taille du glow": "Glow size",
 "Taille glow": "Glow size",
 "Taille icône (px)": "Icon size (px)",
 "Taille titre": "Title size",
 "Température de la pièce": "Room temperature",
 "Text-shadow": "Text-shadow",
 "Text-shadow (override manuel, prioritaire sur glow)": "Text-shadow (manual override, takes priority over glow)",
 "Titre": "Title",
 "Titre en dégradé": "Gradient title",
 "Triple neon glow": "Triple neon glow",
 "Ventilation — maxi": "Fan — max",
 "Ventilation — mini": "Fan — min",
 "Vide = friendly_name": "Empty = friendly_name",
 "FIXE": "FIXED",
 "Balayage du volet": "Vane sweep",
 "Clims supplémentaires": "Extra air conditioners",
 "Clim": "A/C",
 "Nom (puce de l'en-tête)": "Name (header chip)",
 "Volet — fermé": "Vane — closed",
 "Volet — grand ouvert": "Vane — wide open",
 "défaut : blanc cassé": "default: off-white",
 "défaut : couleur du titre": "default: title colour",
 "défaut : couleur primaire — ex rgb(var(--rgb-lavande))": "default: primary colour — e.g. rgb(var(--rgb-lavande))",
 "défaut : taille du titre": "default: title size",
 "ex: Climatisation": "e.g. Air conditioning",
 "optionnel": "optional",
 "optionnel — texte sous le titre": "optional — text under the title",
 "optionnel — étiquette courte à côté du titre, ex: AUTO": "optional — short label next to the title, e.g. AUTO",
 "parcourir": "browse",
 "Épaisseur": "Weight",
 "— thème HA —": "— HA theme —"
};
const _t = (fr) => {
  if (_lang === 'fr' || fr == null || fr === '') return fr;
  const k = String(fr).replace(/\s+/g, ' ').trim();
  return _EN[k] ?? fr;
};
const _setLang = (h, o) => {   // o = instance (card/éditeur) : true tant que LA LANGUE APPLIQUÉE À CETTE INSTANCE n'est pas la bonne
  const l = /^fr/i.test(String(h?.locale?.language || h?.language || '')) ? 'fr' : 'en';
  _lang = l;
  if (o) { if (o._li === l) return false; o._li = l; return true; }
  return false;
};

  class NeonClimateCardWebgl extends HTMLElement {

    /* Nos clés : les 19 flow_* et les 4 couleurs. Chaque flow_* est lu en nombre
     * — l'éditeur et le YAML rendent des chaînes — et retombe sur le défaut
     * si absent ou illisible.
     *
     * ORDRE CRITIQUE : this._setConfigBase() appelle _build(), qui appelle
     * _applyColors() → _applySkin() → _flowParams(). Tout doit donc être posé
     * AVANT le super, sinon la première construction lit un this._flow undefined
     * et la card ne s'affiche pas du tout. */
    setConfig(config) {
      const num = (v, d) => {
        const n = parseFloat(v);
        return Number.isFinite(n) ? n : d;
      };
      const flow = {};
      for (const k in FLOW_DEFAULTS) flow[k] = num(config['flow_' + k], FLOW_DEFAULTS[k]);
      /* `quality` est le SEUL reglage non numerique : le passer dans num() le
       * transformerait en NaN puis en defaut, donc silencieusement inoperant. */
      const okQ = ['auto', 'full', 'light', 'off'];
      flow.quality = okQ.indexOf(String(config.flow_quality || '').trim()) >= 0
                   ? String(config.flow_quality).trim() : 'auto';
      this._flow = flow;

      this._setConfigBase(config);

      // _config n'existe qu'après le super : les couleurs s'y greffent ensuite.
      for (const k in COLOR_DEFAULTS) {
        this._config[k] = config[k] || COLOR_DEFAULTS[k];
      }
      const knob = {};
      for (const k in KNOB_DEFAULTS) {
        const d = KNOB_DEFAULTS[k];
        knob[k] = typeof d === 'number' ? num(config[k], d) : (String(config[k] || '').trim() || d);
      }
      this._knobCfg = knob;
      if (this._hass && this.shadowRoot) this._applyColors();
    }

    static getConfigElement() { return document.createElement('neon-climate-card-webgl-editor'); }
    static getStubConfig()    { return { entity: 'climate.example' }; }


    // La v1.3.1 pose `margin-bottom: 0px !important` sur .ac-body.wind-on, ce qui
    // écrase les 58/66px des media queries : ha-card{overflow:hidden} rogne alors
    // près de la moitié du panache. On rend la place ici.
    _ensureRoom(px){
      let s = this.shadowRoot.getElementById('flow-room');
      if (!s){
        s = document.createElement('style');
        s.id = 'flow-room';
        this.shadowRoot.appendChild(s);
      }
      s.textContent = `.ac-body.wind-on { margin-bottom:${px}px !important; }
                       .wind-wrap { height:${px}px !important; }
                       .wind-canvas { filter: blur(1.4px) saturate(150%) brightness(1.25); }`;
    }

    /* ─── Habillage (points 1 à 4) ───────────────────────────────────────────
     * Tout est posé PAR-DESSUS le DOM de la prod, sans le toucher : une feuille
     * de style ajoutée au shadow root + un seul SVG injecté dans la pilule.
     * Objectif de la réf vecteezy : du RELIEF (les fentes sont des creux, pas
     * des traits) et de la HIERARCHIE (on doit voir le mode actif d'un coup). */
    _build(){
      this._buildBase();
      const sr = this.shadowRoot;

      const st = document.createElement('style');
      st.id = 'flow-skin';
      st.textContent = `
        /* 1 — Les lattes deviennent des CREUX : dégradé sombre en haut, lèvre
         * claire en bas, ombre portée interne. C'est ce qui fait "la lumière
         * tombe dedans" sur la réf. */
        .louvers { perspective: 260px; gap: 4px; padding-bottom: 2px; }
        .louver {
          height: 6px; border-radius: 3px;
          background: linear-gradient(180deg,
            #000                   0%,
            rgba(6,10,22,0.92)    38%,
            rgba(120,130,190,0.28) 82%,
            rgba(200,205,255,0.55) 100%);
          box-shadow: inset 0 3px 4px rgba(0,0,0,1),
                      0 1px 0 rgba(255,255,255,0.08);
          /* 2 — la latte s'incline vraiment : swing_mode pilote le volet ET le flux */
          transform: rotateX(var(--tilt, 0deg));
          transform-origin: top center;
          transition: transform .6s cubic-bezier(.4,0,.2,1),
                      height .5s ease, opacity .5s ease, margin .5s ease;
        }
        /* La lèvre inférieure du boîtier s'allume : c'est elle qui vend
         * "l'air sort d'ici". Intensité pilotée par la vitesse. */
        .ac-body::after {
          content: ''; position: absolute; left: 12px; right: 12px; bottom: -1px;
          height: 1px; border-radius: 1px; pointer-events: none;
          background: var(--lip-color, #00fff9);
          opacity: var(--lip, 0);
          box-shadow: 0 0 6px var(--lip-color, #00fff9),
                      0 0 16px var(--lip-color, #00fff9);
          transition: opacity .5s ease, background .3s;
        }

        /* 3 — v1.6 : la pilule « − 25° + » quitte la barre, la consigne se règle
         * sur la réglette du boîtier (cf .knob). La barre tient alors sur UNE
         * ligne jusqu'à 340 px : 4 modes à largeur égale + vitesse + volet.
         * Si l'entité n'a pas d'attribut temperature (mode range), la pilule revient
         * (.no-knob) : la réglette ne sait régler qu'une seule consigne. */
        .modes-group { flex: 1 1 auto !important; flex-wrap: nowrap !important;
                       min-width: 0; display: flex !important; }
        .modes-group .mode-btn:not([data-mode="off"]) { flex: 1 1 0 !important; justify-content: center; }
        .modes-row:not(.no-knob) .pill-wrap { display: none !important; }
        .modes-row.no-knob .modes-group { flex: 0 0 auto !important; }
        .pill-wrap   { flex: 1 1 160px !important; min-width: 160px !important; }
        .pill-value  { font-size: 20px !important; line-height: 1.1; }

        /* Interrupteurs néon : fond de verre sombre bombé, le mode actif se
         * reconnaît à son contour lumineux INTÉRIEUR, pas à un soulèvement.
         * _applyColors pose fond/bordure en inline : !important obligatoire. */
        .modes-group > button {
          background: radial-gradient(circle at 50% 38%, #1c2140 0%, #0b0d18 75%) !important;
          border: 1px solid rgba(255,255,255,.10) !important;
          box-shadow: inset 0 2px 4px rgba(0,0,0,.6) !important;
          transform: none !important;
        }
        .modes-group .mode-btn.active {
          border-color: currentColor !important;
          box-shadow: inset 0 0 8px currentColor, 0 0 10px currentColor !important;
        }
        .modes-group > button:active { transform: translateY(1px) !important; }
        .modes-row.is-off .mode-btn { opacity: .35; }

        /* Réglette : piste sombre creusée, fibre optique allumée de 16° jusqu'au
         * bouton, bouton rond qui porte la valeur. Géométrie posée en JS
         * (_layoutKnob) car elle dépend de knob_size. */
        .knob { position: relative; margin: 4px 6px 34px; touch-action: pan-y;
                user-select: none; cursor: pointer; }
        .knob[hidden] { display: none; }
        .knob.off { cursor: not-allowed; }
        .knob-trk { position: relative; height: 8px; border-radius: 99px; background: #070a12;
                    box-shadow: inset 0 1px 3px rgba(0,0,0,.9), 0 0 0 1px rgba(255,255,255,.06); }
        .knob-fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 99px;
                     transition: width .28s cubic-bezier(.34,1.56,.64,1); }
        .knob-fill::after { content: ''; position: absolute; left: 4px; right: 2px; top: 50%; height: 2px;
                            transform: translateY(-50%); background: #fff; opacity: .85;
                            border-radius: 2px; box-shadow: 0 0 4px #fff; }
        .knob-tk { position: absolute; top: 100%; width: 1px; height: 5px; background: #fff; margin-top: 6px; }
        .knob-tk.big { height: 8px; }
        .knob-tl { position: absolute; top: 100%; margin-top: 15px; transform: translateX(-50%);
                   font: 9px 'Orbitron', sans-serif; color: #8fa0c0; }
        .knob-room { position: absolute; width: 0; height: 0; border: 4px solid transparent;
                     border-top-color: #9fb4d8; transform: translateX(-50%); }
        .knob-th { position: absolute; transform: translate(-50%,-50%); border-radius: 50%;
                   background: radial-gradient(circle at 50% 35%, #1d2336, #070910 80%);
                   border: 2px solid var(--kcol); display: flex; align-items: center; justify-content: center;
                   transition: left .28s cubic-bezier(.34,1.56,.64,1), transform .2s cubic-bezier(.34,1.56,.64,1), box-shadow .2s; }
        .knob-tv { font: 700 11px 'Orbitron', sans-serif; color: #fff; text-shadow: 0 0 6px var(--kcol); }
        .knob.drag .knob-th { transform: translate(-50%,-50%) scale(1.18); }
        .knob-ring { position: absolute; border-radius: 50%; border: 2px solid var(--kcol); opacity: 0;
                     pointer-events: none; transform: translate(-50%,-50%); }
        .knob.slam .knob-ring { animation: knob-ring .65s ease-out; }
        .knob.slam .knob-th   { animation: knob-slam .5s cubic-bezier(.34,1.56,.64,1); }
        @keyframes knob-ring { 0% { opacity: .9; transform: translate(-50%,-50%) scale(1); }
                               100% { opacity: 0; transform: translate(-50%,-50%) scale(var(--kwave)); } }
        @keyframes knob-slam { 0% { transform: translate(-50%,-50%) scale(1.18); }
                               45% { transform: translate(-50%,-50%) scale(.9); }
                               100% { transform: translate(-50%,-50%) scale(1); } }
        /* Clim à l'arrêt : charbon froid qui couve un pouls rouge. */
        .knob.off .knob-fill { display: none; }
        .knob.off .knob-th { background: #14161b; border-color: #3b2a30; box-shadow: none !important;
                             animation: knob-coal 3.2s ease-in-out infinite; }
        .knob.off .knob-tv { color: #5a5f6a; text-shadow: none; }
        .knob.off .knob-tk, .knob.off .knob-tl { opacity: .12 !important; }
        @keyframes knob-coal { 0%,100% { box-shadow: 0 0 0 rgba(255,45,85,0); }
                               50% { box-shadow: 0 0 14px rgba(255,45,85,.6), inset 0 0 6px rgba(255,45,85,.35); } }
        @media (prefers-reduced-motion: reduce) {
          .knob *, .modes-group * { transition: none !important; animation: none !important; }
        }

        /* 4 — Barre de contrôle unique : modes à gauche, machine à droite.
         * On garde les pastilles CARREES A COINS ARRONDIS et la couleur par
         * mode de l'ancienne card : les ronds gris uniformes gagnaient en
         * compacité mais vidaient la barre de sa couleur. */
        .modes-row   { align-items: center; gap: 5px; }
        /* NE PAS remettre flex/flex-wrap ici : c'est la règle du bloc 3
         * (flex:0 0 auto + nowrap) qui fait tenir la pilule. Une 2e déclaration
         * plus bas dans la même feuille l'écrasait et la pilule se tassait. */
        .modes-group { gap: 5px; }
        /* Plus AUCUN libellé sur les chips : le mode courant est déjà écrit en
         * toutes lettres dans la colonne MODE du display. Le libellé est un
         * noeud texte nu (pas de <span>), on le masque via font-size:0 et on
         * rend sa taille à l'icône. */
        .mode-btn {
          border-radius: 9px; font-size: 0 !important; padding: 6px 9px !important;
          transition: transform .2s, box-shadow .2s, border-color .2s, background .2s;
        }
        .mode-btn .ico { font-size: 16px !important; display: flex; }
        /* le SVG n'hérite pas d'une taille de font-size:0 : on la lui donne */
        .mode-btn .ico svg { width: 16px; height: 16px; display: block; }
        .mode-btn.active { transform: translateY(-1px) scale(1.06); }
        /* OFF quitte la barre : il est passé sur la LED du boîtier. */
        .mode-btn[data-mode="off"] { display: none !important; }

        /* La LED devient l'interrupteur : vert = en marche, rouge = à l'arrêt.
         * 9px c'est petit pour le doigt, d'où la zone de clic élargie en ::after. */
        .ac-led { width: 9px; height: 9px; cursor: pointer; position: relative; }
        .ac-led::after {
          content: ''; position: absolute; inset: -9px; border-radius: 50%;
        }
        .ac-led.off {
          background: #ff2d55 !important;
          box-shadow: 0 0 8px #ff2d55, 0 0 16px rgba(255,45,85,0.45) !important;
        }
        .ac-led:hover { filter: brightness(1.3); }

        /* Les deux boutons machine : ventilateur et volet, même gabarit. */
        .fan-btn, .swing-btn {
          border-radius: 9px; padding: 6px 9px; flex-direction: row; gap: 5px;
          align-items: center; min-width: 0 !important; flex: 0 0 auto;
          background: transparent; border: 1px solid rgba(184,184,255,0.18);
          font-family: 'Orbitron', var(--primary-font-family, sans-serif);
          font-size: 8px; letter-spacing: .5px; cursor: pointer;
          display: flex; justify-content: center;
          -webkit-tap-highlight-color: transparent; user-select: none;
          transition: border-color .2s, background .2s, color .2s;
        }
        .swing-btn svg { width: 20px; height: 20px; display: block; }
        /* hélice + jauge 3 barres : viewBox 36×24, donc pas carré.
         * Plus de libellé AUTO à loger → la place va à l'icône. */
        .fan-btn svg { width: 30px; height: 20px; display: block; }
        .fan-bar { transition: opacity .3s ease; }
        /* AUTO : au lieu d'écrire le mot, les barres respirent en cascade —
         * la machine cherche son régime toute seule. */
        @keyframes fan-auto {
          0%, 100% { opacity: 0.18; }
          50%      { opacity: 1; }
        }
        /* emoji de la prod, calé sur la taille des icônes de mode */
        .fan-btn .ico { display: flex; font-size: 15px; line-height: 1; }
        .fan-btn #fan-lbl:empty { display: none; }
        /* La latte pivote autour de sa charnière (bord gauche), comme la vraie. */
        .swing-slat {
          transition: transform .5s cubic-bezier(.4,0,.2,1);
          transform-origin: 4.5px 10px;
        }
        .swing-air  { transition: opacity .4s ease; }
        .fan-btn #fan-lbl { font-size: 7px; letter-spacing: .6px; }
        .swing-btn #swing-lbl { font-size: 10px; letter-spacing: .3px; }

        /* 5 — Le display retrouve ses trois colonnes de même hauteur : la cible
         * est remontée dans la barre, il n'y a plus de ligne en trop à gauche. */
        .display-label { line-height: 1; }
        .display-value { font-size: clamp(12px, 5.2cqi, 22px) !important; }
        .display-value.sm { font-size: clamp(10px, 4.2cqi, 18px) !important; }
        .display-sep { height: 38px; }

        /* 6 — Compactage vertical demandé : la barre de pastilles respirait
         * pour des chips à libellé qui n'existent plus. On resserre au-dessus
         * (padding de la card) et en dessous (gap avant le boîtier). */
        .card { padding: 10px 12px 8px !important; gap: 7px !important; }
        .ac-display { padding: 5px 8px !important; }
      `;
      sr.appendChild(st);

      const NS = 'http://www.w3.org/2000/svg';
      const svg = (vb, inner) => {
        const s = document.createElementNS(NS, 'svg');
        s.setAttribute('viewBox', vb);
        s.innerHTML = inner;
        return s;
      };

      this._svg = svg;

      /* L'hélice mdi:fan, réutilisée par le mode FAN et par le bouton vitesse. */
      const FAN_PATH = 'M12,11A1,1 0 0,0 11,12A1,1 0 0,0 12,13A1,1 0 0,0 13,12A1,1 0 0,0 12,11M12.5,2C17,2 17.11,5.57 14.75,6.75C13.76,7.24 13.32,8.29 13.13,9.22C13.61,9.42 14.03,9.73 14.35,10.13C18.05,8.13 22.03,8.92 22.03,12.5C22.03,17 18.46,17.1 17.28,14.75C16.78,13.75 15.72,13.31 14.79,13.12C14.59,13.61 14.28,14.03 13.88,14.36C15.87,18.05 15.08,22.03 11.5,22.03C7,22.03 6.91,18.46 9.26,17.28C10.25,16.79 10.69,15.73 10.88,14.8C10.4,14.6 9.98,14.29 9.65,13.89C5.96,15.88 1.98,15.09 1.98,11.51C1.98,7 5.55,6.91 6.73,9.26C7.22,10.25 8.28,10.69 9.21,10.88C9.41,10.4 9.72,9.98 10.12,9.65C8.13,5.96 8.92,1.98 12.5,1.98V2Z';
      this._fanPath = FAN_PATH;

      /* Mode FAN : une hélice, pas un 〜. Fixe — c'est un mode, pas un réglage. */
      const fanIcoMode = sr.querySelector('.mode-btn[data-mode="fan_only"] .ico');
      if (fanIcoMode){
        fanIcoMode.textContent = '';
        fanIcoMode.appendChild(svg('0 0 24 24',
          '<path fill="currentColor" d="' + FAN_PATH + '"/>'));
      }

      /* Bouton VOLET : il manquait purement et simplement. L'icône montre la
       * bouche d'aération vue de profil — le capot fixe en haut, la latte qui
       * bascule en dessous — et le libellé donne l'ouverture en POURCENTAGE :
       * "1/5" ne dit rien, "50%" se lit sans mode d'emploi. */
      const group = sr.querySelector('.modes-group');
      const fanBtn = sr.getElementById('fan-cycle-btn');
      if (group){
        const sw = document.createElement('button');
        sw.className = 'swing-btn';
        sw.id = 'swing-cycle-btn';
        sw.title = _t('Ouverture du volet');
        sw.appendChild(svg('0 0 24 24',
          '<g fill="none" stroke="currentColor" stroke-linecap="round">' +
          // le caisson : deux montants, la bouche est entre les deux
          '<path d="M3 4.5h18" stroke-width="2.6"/>' +
          // la latte, pivotant sur sa charnière gauche
          '<path class="swing-slat" d="M4.5 10h15" stroke-width="2.6"/>' +
          // le souffle qui sort, d'autant plus marqué que c'est ouvert
          '<path class="swing-air" d="M8 20.5c2-2.5 6-2.5 8 0" stroke-width="1.8"/></g>'));
        const lbl = document.createElement('span');
        lbl.id = 'swing-lbl';
        sw.appendChild(lbl);
        sw.addEventListener('click', e => {
          e.stopPropagation();
          const s = this._hass && this._hass.states[this._config.entity];
          const modes = (s && s.attributes.swing_modes) || [];
          if (!modes.length) return;
          const i = modes.indexOf(s.attributes.swing_mode);
          this._callService('set_swing_mode', { swing_mode: modes[(i+1) % modes.length] });
        });
        group.insertBefore(sw, fanBtn ? fanBtn.nextSibling : null);
        this._swingBtn = sw;
      }

      /* OFF quitte la barre de chips : la LED verte du boîtier devient
       * l'interrupteur (vert = en marche, rouge = à l'arrêt). Un bouton de
       * moins dans la rangée, et le geste est celui d'un vrai appareil. */
      const led = sr.querySelector('.ac-led');
      if (led){
        led.title = _t('Marche / arrêt');
        led.addEventListener('click', e => {
          e.stopPropagation();
          const s = this._hass && this._hass.states[this._config.entity];
          const cur = (s && s.state) || 'off';
          if (cur === 'off'){
            const modes = (s && s.attributes.hvac_modes) || [];
            const back = this._lastOnMode && modes.includes(this._lastOnMode)
                       ? this._lastOnMode
                       : (modes.find(m => m !== 'off') || 'cool');
            this._callService('set_hvac_mode', { hvac_mode: back });
          } else {
            this._lastOnMode = cur;
            this._callService('set_hvac_mode', { hvac_mode: 'off' });
          }
        });
      }

      this._buildKnob();
    }

    /* ─── Réglette de consigne « Neon-Knob » (v1.6) ─────────────────────────
     * UN SEUL envoi, au RELÂCHÉ : glisser de 18 à 25 ne doit pas émettre sept
     * commandes. Et rien du tout quand la clim est à l'arrêt (cf _adjustTemp).
     * Pas de molette non plus. */
    _knobRange(){
      const a = (this._hass && this._hass.states[this._config.entity] || {}).attributes || {};
      const isF = a.temperature_unit === '°F' || (this._hass?.config?.unit_system?.temperature === '°F') || parseFloat(a.max_temp) > 45;
      return isF ? { lo: 62, hi: 84, stepLbl: 4 } : { lo: KNOB_LO, hi: KNOB_HI, stepLbl: 2 };
    }
    _knobSlots(){
      const a = (this._hass && this._hass.states[this._config.entity] || {}).attributes || {};
      const { lo, hi } = this._knobRange();
      const mn = parseFloat(a.min_temp), mx = parseFloat(a.max_temp), o = [];
      if (mn < lo) o.push(mn);
      for (let t = lo; t <= hi; t++) o.push(t);
      if (mx > hi) o.push(mx);
      return o;
    }
    _knobPos(v){
      const sl = this._knobSlots();
      const { lo, hi } = this._knobRange();
      let i = v > hi ? sl.length-1 : v < lo ? 0 : sl.indexOf(Math.round(v));
      if (i < 0) i = 0;
      return i / (sl.length-1);
    }
    _buildKnob(){
      const sr = this.shadowRoot, disp = sr.querySelector('.ac-display');
      if (!disp) return;
      const el = document.createElement('div');
      el.className = 'knob';
      el.innerHTML = '<div class="knob-room" title="' + _t('Température de la pièce') + '"></div>' +
                     '<div class="knob-trk"><div class="knob-fill"></div></div>' +
                     '<div class="knob-ring"></div><div class="knob-th"><span class="knob-tv"></span></div>';
      disp.after(el);
      this._knob = el; this._knobDrag = null; this._knobScale = '';
      const trk = el.querySelector('.knob-trk');
      const at = ev => {
        const r = trk.getBoundingClientRect(), sl = this._knobSlots();
        const f = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
        return sl[Math.round(f * (sl.length-1))];
      };
      const st = () => this._hass && this._hass.states[this._config.entity];
      // Doigt : pan-y laisse le scroll vertical à la page (le navigateur émet alors
      // pointercancel, donc aucun envoi). La réglette ne s'arme qu'après un glissé
      // nettement horizontal ; un simple toucher n'envoie rien.
      let arm = null;
      const grab = ev => {
        this._knobDrag = at(ev);
        el.classList.add('drag');
        try { el.setPointerCapture(ev.pointerId); } catch (e) { /* pointeur déjà parti */ }
        this._layoutKnob();
      };
      el.addEventListener('pointerdown', ev => {
        ev.stopPropagation();
        const s = st();
        if (!s || s.state === 'off') return;
        if (ev.pointerType === 'touch') { arm = { x: ev.clientX, y: ev.clientY }; return; }
        grab(ev);
      });
      el.addEventListener('pointermove', ev => {
        if (arm) {
          const dx = Math.abs(ev.clientX - arm.x), dy = Math.abs(ev.clientY - arm.y);
          if (dx < 8 || dx < dy * 1.5) return;
          arm = null; grab(ev); return;
        }
        if (this._knobDrag == null) return;
        const v = at(ev);
        if (v !== this._knobDrag) { this._knobDrag = v; this._layoutKnob(); }
      });
      const up = ev => {
        arm = null;
        if (this._knobDrag == null) return;
        const v = this._knobDrag, s = st();
        this._knobDrag = null;
        el.classList.remove('drag');
        if (ev.type === 'pointerup') {
          el.classList.remove('slam'); void el.offsetWidth; el.classList.add('slam');
          if (s && s.state !== 'off' && v !== parseFloat(s.attributes.temperature))
            this._callService('set_temperature', { temperature: v });
        }
        this._layoutKnob();
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      // le clic ne doit pas remonter jusqu'au more-info de .ac-body
      el.addEventListener('click', e => e.stopPropagation());
      this._layoutKnob();
    }
    _layoutKnob(){
      const el = this._knob, sr = this.shadowRoot;
      if (!el) return;
      const s = this._hass && this._hass.states[this._config.entity];
      const a = (s && s.attributes) || {};
      const row = sr.querySelector('.modes-row');
      const has = a.temperature != null && a.temperature !== '';
      el.hidden = !has;
      if (row) row.classList.toggle('no-knob', !has);
      const off = !s || s.state === 'off';
      if (row) row.classList.toggle('is-off', off);
      if (!has) return;
      const K = this._knobCfg || KNOB_DEFAULTS;
      const { lo: kLo, hi: kHi, stepLbl } = this._knobRange();
      const sl = this._knobSlots();
      // graduations : reconstruites seulement si min/max_temp changent
      const scale = sl.join(',');
      if (scale !== this._knobScale) {
        this._knobScale = scale;
        const trk = el.querySelector('.knob-trk');
        trk.querySelectorAll('.knob-tk,.knob-tl').forEach(n => n.remove());
        for (const t of sl) {
          const x = this._knobPos(t) * 100;
          const lab = t > kHi ? 'MAX' : t < kLo ? 'MIN' : ((t - kLo) % stepLbl === 0 ? t : null);
          const k = document.createElement('div');
          k.className = 'knob-tk' + (lab != null ? ' big' : ''); k.style.left = x + '%';
          trk.appendChild(k);
          if (lab != null) {
            const l = document.createElement('div');
            l.className = 'knob-tl'; l.style.left = x + '%'; l.textContent = lab;
            trk.appendChild(l);
          }
        }
      }
      const v = this._knobDrag != null ? this._knobDrag : parseFloat(a.temperature);
      const f = this._knobPos(v);
      const col = `color-mix(in srgb, ${K.hotel_cold} ${Math.round((1-f)*100)}%, ${K.hotel_hot})`;
      const g = K.hotel_glow, k = K.knob_size, pad = Math.round(k/2 - 4) + 4;
      el.classList.toggle('off', off);
      el.style.setProperty('--kcol', col);
      el.style.setProperty('--kwave', K.knob_wave);
      el.style.paddingTop = pad + 'px';
      el.querySelectorAll('.knob-tk').forEach(n => n.style.opacity = K.hotel_ticks);
      el.querySelectorAll('.knob-tl').forEach(n => n.style.opacity = Math.min(1, K.hotel_ticks * 1.6));
      const fill = el.querySelector('.knob-fill');
      fill.style.width = `calc(${f*100}% + 2px)`;
      fill.style.background = `linear-gradient(90deg, ${K.hotel_cold}, ${col})`;
      fill.style.boxShadow = g > 0 ? `0 0 ${Math.round(8*g)}px ${col}, 0 0 ${Math.round(18*g)}px color-mix(in srgb, ${col} 45%, transparent)` : 'none';
      const top = (pad + 4) + 'px';
      const th = el.querySelector('.knob-th');
      th.style.left = (f*100) + '%'; th.style.top = top;
      th.style.width = th.style.height = k + 'px';
      th.style.boxShadow = off ? '' : `0 0 ${Math.round((this._knobDrag != null ? 16 : 9) * Math.max(.3, g))}px ${col}, inset 0 0 6px color-mix(in srgb, ${col} 50%, transparent)`;
      const tv = el.querySelector('.knob-tv');
      tv.textContent = v > kHi ? 'MAX' : v < kLo ? 'MIN' : v + '°';
      tv.style.fontSize = Math.round(k * .32) + 'px';
      const ring = el.querySelector('.knob-ring');
      ring.style.left = (f*100) + '%'; ring.style.top = top;
      ring.style.width = ring.style.height = k + 'px';
      const room = el.querySelector('.knob-room');
      const rt = parseFloat(a.current_temperature);
      room.hidden = !Number.isFinite(rt);
      if (Number.isFinite(rt)) {
        const lo = sl[0] < kLo ? 1 : 0;
        room.style.left = ((lo + Math.min(kHi, Math.max(kLo, rt)) - kLo) / (sl.length-1) * 100) + '%';
        room.style.top = (pad - k/2 - 2) + 'px';
      }
    }

    _applyColors(){
      // On laisse la prod colorer les chips : chaque mode garde sa teinte et son
      // fond, comme sur l'ancienne card. La hiérarchie ne passe plus par le gris
      // mais par la bordure 2px + le halo + le léger relief de l'actif.
      this._applyColorsBase();
      this._applySkin();
    }

    _update(){
      this._updateBase();
      this._applySkin();
    }

    /* Traduit l'état (mode, volet, vitesse, cible) en variables CSS. */
    _applySkin(){
      const sr = this.shadowRoot;
      const s  = this._hass && this._hass.states[this._config.entity];
      const attrs = (s && s.attributes) || {};
      const mode  = (s && s.state) || 'off';
      const P = this._flowParams();
      const color = this._modeColor(mode) || '#00fff9';
      // mémorisé pour que la LED rallume sur le mode d'avant, pas sur un défaut
      if (mode !== 'off') this._lastOnMode = mode;

      // Volet : 5 crans → 8° (presque fermé) à 55° (grand ouvert).
      const open = (Math.max(1, Math.min(5, P.louver)) - 1) / 4;
      sr.querySelectorAll('.louver').forEach((el, i) => {
        el.style.setProperty('--tilt', (8 + 47*open).toFixed(1) + 'deg');
        el.style.transitionDelay = (i * 0.06) + 's';
      });

      // Lèvre allumée ∝ vitesse, éteinte à l'arrêt ET au repos : elle suit le
      // même _airFlowing que le flux (clim ON mais sous le seuil de puissance =
      // rien ne souffle, donc pas de lèvre).
      const body = sr.querySelector('.ac-body');
      if (body){
        const f = Math.max(1, Math.min(4, P.force));
        const lip = (mode === 'off' || this._airFlowing === false) ? 0
                  : (f >= 4 ? 0.70 : 0.30 + 0.28*(f-1));
        body.style.setProperty('--lip', lip.toFixed(2));
        body.style.setProperty('--lip-color', color);
      }

      /* Ventilation : une hélice qui SE REMPLIT par le bas, un tiers par cran.
       * La jauge est dans l'icône elle-même — pas de chiffre à décoder. AUTO
       * n'est pas une vitesse : l'hélice se remplit entièrement et "AUTO"
       * s'écrit à côté. Le _update() de la prod réécrit #fan-ico.textContent à
       * chaque rafraîchissement et détruit le SVG : on le (re)pose ICI, après
       * this._updateBase(), pas une fois pour toutes au build. */
      const fanIco = sr.getElementById('fan-ico');
      if (fanIco && this._svg && !fanIco.querySelector('svg')){
        fanIco.textContent = '';
        /* L'hélice mdi est trop ajourée pour servir de jauge : la remplir "au
         * tiers" ne découpe qu'une pale isolée, illisible. La vitesse passe donc
         * par trois barres montantes à côté de l'hélice — jauge classique, lue
         * d'un coup d'oeil. AUTO n'est pas une vitesse : on éteint les barres et
         * on écrit AUTO. */
        fanIco.appendChild(this._svg('0 0 36 24',
          '<path fill="currentColor" d="' + this._fanPath + '"/>' +
          '<g fill="currentColor">' +
            '<rect class="fan-bar" data-lvl="1" x="26"   y="16" width="2.4" height="6"  rx="1.2"/>' +
            '<rect class="fan-bar" data-lvl="2" x="29.6" y="12" width="2.4" height="10" rx="1.2"/>' +
            '<rect class="fan-bar" data-lvl="3" x="33.2" y="8"  width="2.4" height="14" rx="1.2"/>' +
          '</g>'));
      }
      const fanBtn = sr.getElementById('fan-cycle-btn');

      /* Boutons MACHINE : ils ne suivent PLUS la couleur du mode — ils prenaient
       * le bleu de COOL et la barre virait au monochrome triste. Ils tirent
       * maintenant leur couleur des « gaz rares & radiations » de Neo Tokyo, et
       * cette couleur MONTE avec le réglage : plus on pousse, plus ça irradie.
       *   ventilation : uranium (vaseline) → plutonium (toxique)
       *   volet       : cherenkov (réacteur) → plutonium à pleine ouverture   */
      const rgba = (c, a) => {
        const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(String(c).trim());
        if (!m) return c;
        return `rgba(${parseInt(m[1],16)},${parseInt(m[2],16)},${parseInt(m[3],16)},${a})`;
      };
      const hex2 = c => {
        const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(String(c).trim());
        return m ? [parseInt(m[1],16), parseInt(m[2],16), parseInt(m[3],16)] : [255,255,255];
      };
      const mix = (a, b, t) => {
        const A = hex2(a), B = hex2(b);
        return '#' + A.map((v,i) => Math.round(v + (B[i]-v)*t)
          .toString(16).padStart(2,'0')).join('');
      };
      /* Les couleurs sont posees APRES this._setConfigBase() (voir setConfig) : au
       * tout premier _build() elles ne sont pas encore la. On retombe donc sur
       * les defauts plutot que de propager des undefined dans les styles. */
      const C = this._config || {};
      const URANIUM   = C.color_fan_lo   || COLOR_DEFAULTS.color_fan_lo;
      const PLUTONIUM = C.color_fan_hi   || COLOR_DEFAULTS.color_fan_hi;
      /* Volet : famille à part, sinon les deux boutons se ressemblent.
       * Xénon (bleu franc) → magnétique/plasma (bleu-violet) à pleine ouverture. */
      const XENON  = C.color_swing_lo || COLOR_DEFAULTS.color_swing_lo;
      const PLASMA = C.color_swing_hi || COLOR_DEFAULTS.color_swing_hi;

      /* La teinte est portée par le bouton ; l'intensité (t = 0..1) dit le
       * niveau. À l'arrêt tout retombe dans le gris de la card. */
      const tint = (el, hue, t) => {
        if (!el) return;
        const on = mode !== 'off';
        el.style.color       = on ? hue : 'rgba(184,184,255,0.35)';
        el.style.borderColor = on ? rgba(hue, 0.30 + 0.40*t) : 'rgba(184,184,255,0.16)';
        el.style.background  = on ? rgba(hue, 0.06 + 0.10*t) : 'transparent';
        el.style.boxShadow   = on && t > 0.5 ? `0 0 ${(6 + 10*t).toFixed(0)}px ${rgba(hue, 0.30*t)}` : 'none';
      };

      /* Jauge : 1, 2 ou 3 barres allumées. En AUTO aucun cran fixe n'a de sens
       * (la machine choisit en continu) : les barres se mettent à respirer en
       * cascade — c'est ça, "auto", sans avoir à l'écrire. */
      const fm     = String(attrs.fan_mode || '').toLowerCase();
      const isAuto = fm === 'auto';
      const lvl = mode === 'off' ? 0
                : isAuto ? 3
                : ({ low:1, min:1, quiet:1, silence:1,
                     medium:2, mid:2,
                     high:3, max:3, turbo:3 }[fm] ?? 2);
      sr.querySelectorAll('.fan-bar').forEach(b => {
        const on = +b.dataset.lvl <= lvl;
        b.style.opacity   = isAuto ? '' : (on ? '1' : '0.22');
        b.style.animation = isAuto
          ? `fan-auto 1.5s ease-in-out ${(+b.dataset.lvl - 1) * 0.18}s infinite`
          : 'none';
      });
      const fanLbl = sr.getElementById('fan-lbl');
      if (fanLbl) fanLbl.textContent = '';
      // AUTO = pleine intensité : la machine peut tout donner
      const fanT = isAuto ? 1 : (lvl ? (lvl - 1) / 2 : 0);
      tint(fanBtn, mix(URANIUM, PLUTONIUM, fanT), fanT);

      /* Volet : la latte de l'icône bascule, et le libellé donne l'ouverture en
       * pourcentage — 0% fermé → 100% ouvert — au lieu d'un "3/5" abstrait. */
      /* Clim sans crans de volet (swing_mode on/off) : le bouton dit « balayage
       * en cours » ou « volet fixe » au lieu d'un pourcentage qui ne bougerait pas. */
      const hasSwingModes = !!(attrs.swing_modes && attrs.swing_modes.length);
      if (this._swingBtn) this._swingBtn.style.display = hasSwingModes ? '' : 'none';
      const SWING_DIR_MAP = {
        off:        { lbl: _t('FIXE'),  open: 0.20, x: 0.15 },
        on:         { lbl: _t('SWING'), open: 0.60, x: 0.85 },
        vertical:   { lbl: 'VERT',      open: 0.65, x: 0.65 },
        horizontal: { lbl: 'HORIZ',     open: 0.45, x: 0.45 },
        both:       { lbl: 'BOTH',      open: 0.90, x: 1.00 },
      };
      const swDir  = SWING_DIR_MAP[String(attrs.swing_mode || '').toLowerCase()];
      const swOpen = swDir ? swDir.open : open;
      const slats = sr.querySelectorAll('.swing-slat');
      slats.forEach(el => { el.style.transform = `rotate(${(4 + 34*swOpen).toFixed(1)}deg)`; });
      const air = sr.querySelector('.swing-air');
      if (air) air.style.opacity = (0.15 + 0.5*swOpen).toFixed(2);
      const swLbl = sr.getElementById('swing-lbl');
      if (swLbl) swLbl.textContent = swDir ? swDir.lbl : Math.round(open * 100) + '%';
      const swX = swDir ? swDir.x : open;
      tint(this._swingBtn, mix(XENON, PLASMA, swX), swX);
      if (this._swingBtn) this._swingBtn.title = _t(swDir ? 'Balayage du volet' : 'Ouverture du volet');

      /* Cible : la réglette la porte (la pilule ne revient qu'en mode range). */
      const pill = sr.querySelector('.temp-pill');
      if (pill) pill.style.opacity = mode === 'off' ? 0.4 : 1;
      this._layoutKnob();
    }

    _startWind(){
      let canvas = this.shadowRoot.querySelector('.wind-canvas');
      if (!canvas) return;

      if (this._animFrame) { cancelAnimationFrame(this._animFrame); this._animFrame = null; }
      if (this._windObserver) { this._windObserver.disconnect(); this._windObserver = null; }
      if (this._windVis) { this._windVis.disconnect(); this._windVis = null; }
      if (this._windDocVis) {
        document.removeEventListener('visibilitychange', this._windDocVis);
        this._windDocVis = null;
      }
      if (this._windMotionQuery && this._windMotionListener) {
        if (this._windMotionQuery.removeEventListener) this._windMotionQuery.removeEventListener('change', this._windMotionListener);
        else if (this._windMotionQuery.removeListener) this._windMotionQuery.removeListener(this._windMotionListener);
      }
      this._windMotionQuery = null;
      this._windMotionListener = null;
      if (this._windSolver && this._windSolver.dispose) this._windSolver.dispose();
      if (this._windLostSolver && this._windLostSolver.dispose) this._windLostSolver.dispose();
      this._windSolver = null;
      this._windLostSolver = null;
      this._windSolverToken = null;

      /* Canvas jete par _build (setConfig, donc chaque frappe dans l'editeur) : son
       * contexte restait VIVANT jusqu'au GC. Mesure : 3 setConfig = 8 contextes, le
       * plafond Android (8) a elle seule, qui evince nixie ou la meteo. */
      if (this._windCanvas && this._windCanvas !== canvas) this._windRelease(this._windCanvas);
      /* Un canvas garde A VIE le contexte qu'il a cree : perdu (libere au disconnect,
       * ou evince par Android pendant que la clim etait coupee), getContext() le
       * rendrait MORT et la creation du solveur echouerait. -> canvas neuf. */
      if (canvas._nccGl && canvas._nccGl.isContextLost()){
        this._windRelease(canvas);
        const fresh = canvas.cloneNode(false);
        canvas.replaceWith(fresh);
        canvas = fresh;
      }
      this._windCanvas = canvas;
      /* Generation : le setTimeout(resize) et le ResizeObserver d'un _startWind
       * PRECEDENT tiraient encore apres coup et creaient un contexte sur LEUR canvas,
       * deja jete (setConfig en rafale) -> seule la derniere generation cree. */
      const gen = this._windGen = (this._windGen || 0) + 1;

      let solver = null, key = '';
      const motionQuery = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
      this._windMotionQuery = motionQuery;
      this._windReduced = !!(motionQuery && motionQuery.matches);
      this._windMotionListener = () => {
        this._windReduced = !!motionQuery.matches;
        if (this._windReduced) {
          this._windRun = false;
          if (this._animFrame) { cancelAnimationFrame(this._animFrame); this._animFrame = null; }
        } else if (this._windWake) {
          this._windWake();
        }
      };
      if (motionQuery) {
        if (motionQuery.addEventListener) motionQuery.addEventListener('change', this._windMotionListener);
        else if (motionQuery.addListener) motionQuery.addListener(this._windMotionListener);
      }

      const resize = () => {
        if (this._windGen !== gen) return;
        const lous   = this.shadowRoot.querySelectorAll('.louver');
        const wrap   = this.shadowRoot.querySelector('.wind-wrap');
        const acBody = this.shadowRoot.querySelector('.ac-body');
        if (!lous.length || !wrap || !acBody) return;
        /* v1.6.3 — flux MASQUÉ (clim coupée, show_wind faux, pas de flux d'air) :
         * aucun contexte (Android plafonne à 8 contextes WebGL) :
         * _build lance _startWind sans condition, la clim coupée tenait donc 1
         * contexte sur 8 à CHAQUE construction, pour un flux invisible.
         * _applyWindVisibility rappelle _startWind quand le flux apparaît, et le
         * resize de cette génération-là crée le contexte. */
        if (wrap.classList.contains('hidden')) return;

        const bodyR = acBody.getBoundingClientRect();
        const firstR = lous[0].getBoundingClientRect();
        const lastR  = lous[lous.length-1].getBoundingClientRect();
        if (!bodyR.width || !firstR.width) return;   // louvers fermés (mode off)

        /* Hauteur de flux sous la grille. Rabotée de 15px (60 → 45) : le bas du
         * panache était surtout du fondu au noir, on compacte la card sans
         * perdre de matière visible. Le fondu (flow_fade) est relatif à la
         * hauteur, il se resserre donc tout seul. */
        const RUNWAY = 45;
        /* Marge tampon AU-DESSUS de la latte haute. Emettre pile sur le bord de
         * la texture est un piege : l advection semi-lagrangienne remonte le
         * courant, tape le bord en CLAMP_TO_EDGE et re-echantillonne la source
         * elle-meme -> la teinte s accumule sans fin (moyenne 234/255 mesuree).
         * Quelques pixels de rab suffisent, et ils servent aussi de halo sur la
         * grille, ce que fait la reference. */
        const HEADROOM = 10;
        const topOffset = firstR.top - bodyR.top - HEADROOM;
        const grilleH   = lastR.bottom - firstR.top;
        const H = HEADROOM + grilleH + RUNWAY;
        const W = bodyR.width;

        this._ensureRoom(Math.round(RUNWAY - (bodyR.bottom - lastR.bottom)));

        wrap.style.top = topOffset + 'px';
        wrap.style.left = '0'; wrap.style.right = '0'; wrap.style.width = '100%';
        canvas.style.width = W + 'px';
        canvas.style.height = H + 'px';

        /* Qualite du flux. MESURE (Pixel 8, Mali-G715, DPR 2.625) : a plafond 2,
         * le backing-store passe de 496x79 a 992x157, soit 4x plus de pixels a
         * simuler, et la luminosite moyenne du panache s'effondre de 47.8 a 15.6
         * — le flux devient "tres tres leger" alors que le GPU n'a aucun mal.
         * Plafonner le canvas a 1 device-pixel par pixel CSS remet donc l'ecran
         * fin dans la configuration exacte du PC : PLUS visible ET ~7x moins de
         * pixels a calculer. Le mode light n'est pas un repli degrade, c'est le
         * bon reglage pour un ecran dense.
         *   auto  : light des que l'ecran est dense (le cas iPad/Android)
         *   full  : plafond 2 (l'ancien comportement)
         *   light : plafond 1
         * Le rendu reste net : c'est un flou lumineux, pas du texte. */
        const q = this._flow.quality || 'auto';
        const rawDpr = window.devicePixelRatio || 1;
        const cap = q === 'full' ? 2 : q === 'light' ? 1 : (rawDpr > 1.5 ? 1 : 2);
        const dpr = Math.min(rawDpr, cap);
        const rw = Math.max(64, Math.round(W*dpr));
        const rh = Math.max(48, Math.round(H*dpr));

        // Géométrie de l'ouverture, EN PIXELS du backing-store, mesurée sur les
        // vraies lattes — c'est le point qui manquait entièrement en v1.
        const geom = {
          apX0: Math.round((firstR.left  - bodyR.left) * dpr),
          apX1: Math.round((firstR.right - bodyR.left) * dpr),
          // Depart du flux sur la latte du HAUT, comme la prod : le canvas
          // commence a firstR.top, donc la ligne d emission est a 0.
          apY:  Math.round(HEADROOM * dpr),
          // Une ordonnee par LATTE, mesuree sur les vraies .louver : les trois
          // lignes de la grille soufflent, pas seulement celle du haut.
          apYs: Array.from(lous).map(el => {
            const r = el.getBoundingClientRect();
            return Math.round((r.top + r.height*0.5 - firstR.top + HEADROOM) * dpr);
          }),
        };

        if (q === 'off') {
          if (solver && solver.dispose) solver.dispose();
          solver = null;
          this._windSolver = null;
          this._windSolverToken = null;
          canvas.style.opacity = '0';
          return;
        }

        const k = [rw, rh, geom.apX0, geom.apX1, geom.apY, geom.apYs.join(',')].join(':');
        if (solver && k === key) return;
        if (solver && solver.dispose) solver.dispose();
        solver = null;
        this._windSolver = null;
        this._windSolverToken = null;
        canvas.width = rw; canvas.height = rh;
        try {
          const created = window.setupFlowSolver(canvas, geom);
          solver = created;
          this._windSolver = created;
          this._windSolverToken = created;
          created.setContextHandlers(
            () => {
              if (this._windSolverToken !== created) return;
              this._windLostSolver = created;
              solver = null;
              this._windSolver = null;
              key = '';
              canvas.style.opacity = '0';
              this._windErr = 'contexte WebGL perdu';
            },
            () => {
              if (this._windSolverToken !== created || !this.isConnected) return;
              this._windLostSolver = null;
              solver = created;
              this._windSolver = created;
              canvas.style.opacity = '1';
              key = '';
              resize();
            }
          );
          canvas.style.opacity = '1';
          key = k;
          this._windErr = '';
        }
        catch (e){
          console.error('[neon-climate-webgl]', e); solver = null;
          this._windSolver = null;
          this._windSolverToken = null;
          canvas.style.opacity = '0';
          /* On RETIENT le message : dans la WebView de l'app mobile il n'y a
           * aucune console, et un solveur mort-ne y est indiscernable d'un
           * solveur qui tourne sans rien afficher. */
          this._windErr = 'creation: ' + String((e && e.message) || e);
        }
      };

      setTimeout(resize, 60);
      if (window.ResizeObserver){
        if (this._windObserver) this._windObserver.disconnect();
        this._windObserver = new ResizeObserver(resize);
        this._windObserver.observe(this.shadowRoot.querySelector('ha-card') || canvas.parentElement);
      }

      /* Mise en veille quand la card n'est pas regardee. Sans ca, la simulation
       * tourne en permanence — onglet en arriere-plan, autre vue du dashboard,
       * telephone dans la poche — pour un panache que personne ne voit. Sur
       * mobile c'est le poste de depense le plus betement gaspille.
       * On coupe le rAF au lieu de le laisser tourner a vide : une boucle qui
       * "return" tot reveille quand meme le GPU 60 fois par seconde. */
      /* L'etat de la boucle vit sur `this`, PAS dans une closure : avec un
       * `let running` local, disconnectedCallback annulait bien le rAF mais ne
       * pouvait pas remettre le drapeau a false ; au retour dans le DOM, kick()
       * voyait running===true et ne relancait rien. Flux mort definitivement.
       * HA deplace les cards en permanence (masonry, changement de vue, app
       * mobile), donc ce chemin est la norme, pas un cas limite. */
      this._windRun = false;
      this._windOn  = true;
      this._windLastDraw = 0;
      const t0 = performance.now();

      const draw = () => {
        if (!this._windVisible() || this._flow.quality === 'off'){
          this._windRun = false; return;
        }
        this._animFrame = requestAnimationFrame(draw);
        /* Relire this._windSolver, PAS la variable locale `solver` : c'est elle
         * que disconnectedCallback() met a null au dispose. `solver` (fermeture
         * de _startWind) ne le sait jamais, donc un rAF deja planifie au moment
         * du dispose continuait a appeler step()/render() sur des objets GL deja
         * supprimes (cascade "attempt to use a deleted object" en console). */
        const active = this._windSolver;
        if (this._windMode === 'off' || !active) return;
        const now = performance.now();
        const capFps = NCC_IS_LOW_POWER ? 24 : 30;
        if (now - this._windLastDraw < 1000 / capFps) return;
        this._windLastDraw = now;
        try {
          const P = this._flowParams();
          active.step((now-t0)/1000, P);
          active.render(P);
        } catch (e){
          console.error('[neon-climate-webgl]', e); solver = null;
          this._windSolver = null;
          this._windErr = 'rendu: ' + String((e && e.message) || e);
        }
      };

      /* Demarrage seul — idempotent, sans effet de bord sur les observateurs.
       * C'est ce que les observateurs appellent : les faire passer par _windWake
       * les ferait se recreer depuis leur propre callback, en boucle. */
      const kick = () => {
        if (!this._windRun && this._windVisible() && this._flow.quality !== 'off'){
          this._windRun = true; draw();
        }
      };

      /* Re-arme TOUT : observateurs + boucle. Appele a la construction et a
       * chaque retour dans le DOM — donc necessairement idempotent. */
      this._windWake = () => {
        if (!this.isConnected) return;
        /* Un observateur detache ne re-emet jamais : sans ce re-observe, _windOn
         * resterait fige sur sa derniere valeur (souvent false apres un
         * changement de vue) et le flux ne reviendrait plus. */
        if (this._windVis) this._windVis.disconnect();
        if (window.IntersectionObserver){
          this._windVis = new IntersectionObserver((es) => {
            this._windOn = es.some(e => e.isIntersecting); kick();
          }, { threshold: 0 });
          this._windVis.observe(canvas);
        } else {
          this._windOn = true;
        }
        if (this._windDocVis) document.removeEventListener('visibilitychange', this._windDocVis);
        this._windDocVis = kick;
        document.addEventListener('visibilitychange', this._windDocVis);
        kick();
      };

      this._windWake();
    }

    /* HA detruit et recree les cards a chaque changement de vue ou passage en
     * mode edition. Sans ce nettoyage, chaque cycle laissait derriere lui un
     * rAF, un ResizeObserver et (depuis la mise en veille) un ecouteur global
     * `visibilitychange` : au bout de quelques allers-retours, plusieurs
     * solveurs tournaient en parallele sur des canvas orphelins. */
    /* Deux conditions independantes : la card est-elle dans le viewport, et
     * l'onglet est-il au premier plan. */
    _windVisible(){ return this._windOn !== false && !this._windReduced && !document.hidden && this.isConnected; }

    /* Diagnostic embarque. Raison d'etre : l'app mobile HA affiche le dashboard
     * dans une WebView Android — moteur distinct de Chrome, mis a jour
     * separement, sans console ni devtools accessibles. Une page de test ouverte
     * dans Chrome n'y prouve donc rien. La card doit pouvoir dire elle-meme, sur
     * l'ecran ou elle echoue, pourquoi elle n'affiche rien. */

    disconnectedCallback(){
      this._cleanup();
      /* Remettre le drapeau a false est AUSSI important que d'annuler le rAF :
       * c'est lui qui autorise le redemarrage au reconnect. */
      this._windRun = false;
      if (this._animFrame) { cancelAnimationFrame(this._animFrame); this._animFrame = null; }
      if (this._windObserver){ this._windObserver.disconnect(); this._windObserver = null; }
      if (this._windVis){ this._windVis.disconnect(); this._windVis = null; }
      if (this._windDocVis){
        document.removeEventListener('visibilitychange', this._windDocVis);
        this._windDocVis = null;
      }
      if (this._windMotionQuery && this._windMotionListener) {
        if (this._windMotionQuery.removeEventListener) this._windMotionQuery.removeEventListener('change', this._windMotionListener);
        else if (this._windMotionQuery.removeListener) this._windMotionQuery.removeListener(this._windMotionListener);
        this._windMotionQuery = null;
        this._windMotionListener = null;
      }
      if (this._windSolver && this._windSolver.dispose) this._windSolver.dispose();
      if (this._windLostSolver && this._windLostSolver.dispose) this._windLostSolver.dispose();
      this._windSolver = null;
      this._windLostSolver = null;
      this._windSolverToken = null;
      /* Liberer le contexte, pas seulement ses objets : une card que HA jette (vue
       * reconstruite) le gardait vivant jusqu'au GC, et il comptait dans les 8. */
      this._windRelease(this._windCanvas);
      this._windReleased = true;
    }

    _windRelease(cv){
      const g = cv && cv._nccGl;
      if (!g) return;
      /* Evince par Android : le solveur avait appele preventDefault, Chromium peut
       * donc le RESTAURER plus tard sur ce canvas abandonne, ou il resterait vivant
       * jusqu'au GC. Ses ecouteurs sont retires (dispose) : on le reperd aussitot,
       * cette fois sans preventDefault, donc pour de bon. */
      if (g.isContextLost()){
        cv.addEventListener('webglcontextrestored', () => {
          const x = g.getExtension('WEBGL_lose_context');
          if (x) x.loseContext();
        }, { once: true });
        return;
      }
      const x = g.getExtension('WEBGL_lose_context');
      if (x) x.loseContext();
    }

    /* Au retour dans le DOM, la boucle a ete coupee par le disconnect : il faut
     * la relancer, sinon la card revient avec un flux fige. */
    connectedCallback(){
      /* Apres un disconnect, le solveur est jete et le contexte libere : relancer
       * la boucle ne suffit plus (v1.6.1 : flux fige, rAF a vide, jusqu'au F5).
       * _applyWindVisibility reconstruit tout (_startWind -> canvas neuf) si le
       * flux doit se voir, et ne fait rien s'il est masque (clim coupee). */
      if (this._windReleased){
        this._windReleased = false;
        this._applyWindVisibility();
        return;
      }
      if (this._windWake) this._windWake();
    }

    _flowParams(){
      const s     = this._hass && this._hass.states[this._config.entity];
      const attrs = (s && s.attributes) || {};
      const mode  = (s && s.state) || 'off';

      let rgb;
      if (this._flow.hue >= 0){
        rgb = hslToRgb(this._flow.hue, 0.85, 0.55);
      } else {
        const c = hexRgb(this._modeColor(mode) || '#00fff9');
        rgb = [c.r/255, c.g/255, c.b/255];
      }

      /* fan_mode et swing_mode sont deja des CRANS cote HA : on les mappe sur
       * les crans du solveur au lieu de les convertir en multiplicateurs
       * continus. Le debit de teinte suit maintenant la vitesse dans le
       * solveur lui-meme, il n y a plus rien a corriger ici. */
      const FAN_STEP = { low:1, medium:2, high:3, auto:4,
                         '1':1, '2':2, '3':3, quiet:1, silent:1, off:1 };
      const force = FAN_STEP[attrs.fan_mode] != null ? FAN_STEP[attrs.fan_mode] : this._flow.force;

      const SWING_STEP = { fully_closed:1, quarter_open:2, half_open:3,
                           three_quarters_open:4, fully_open:5,
                           off:2, horizontal:3, vertical:4, on:4, both:5 };
      const hasSwing = attrs.swing_modes && attrs.swing_modes.length && (attrs.swing_mode in SWING_STEP);
      const louver = hasSwing ? SWING_STEP[attrs.swing_mode] : this._flow.louver;

      return Object.assign({}, this._flow, { rgb, louver, force });
    }

    /* ── Socle card (ex-neon-climate-card) ──
     * Rapatrié de neon-climate-card.js : cette card est AUTONOME,
     * elle n'hérite plus de l'ancienne card CSS. */
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._hass       = null;
      this._config     = {};
      this._animFrame  = null;
      this._windCtx      = null;
      this._windSheets   = [];    // nappes volumétriques pleine largeur
      this._windWisps    = [];    // volutes fines, 1 par louver
      this._windParts    = [];    // particules d'air
      this._windSpd      = 1;     // multiplicateur vitesse (fan_mode)
      this._windOffscreen = false;
      this._windIO       = null;  // IntersectionObserver (pause hors écran)
      this._windLast     = 0;     // cap 30 fps
      this._windT        = 0;
      this._windColor    = null;
      this._windMode     = 'off';
      this._airFlowing   = true;  // pas de power_entity configuré = comportement mode-only
      this._windObserver = null;
      this._windW      = 300;
      this._windH      = 48;
      this._prevTemp   = null;
      this._prevHumid  = null;
    }
    _cleanup() {
      if (this._animFrame)    { cancelAnimationFrame(this._animFrame); this._animFrame = null; }
      if (this._windObserver) { this._windObserver.disconnect(); this._windObserver = null; }
      if (this._windIO)       { this._windIO.disconnect();       this._windIO = null; }
    }
    _haptic(t) { this.dispatchEvent(new CustomEvent('haptic', { detail: t, bubbles: true, composed: true })); }
    // light au geste, failure si HA refuse (rejet relancé : les .catch existants restent servis)
    _call(d, s, data) {
      this._haptic('light');
      return Promise.resolve(this._hass.callService(d, s, data)).catch(e => { this._haptic('failure'); throw e; });
    }
    getGridOptions() { return { columns: 12, min_columns: 6 }; }
    getCardSize()             { return 4; }
    _i18nStatic() {   /* textes fixes du gabarit : ré-appliqués quand la langue change (le gabarit est construit avant hass) */
    const sr = this.shadowRoot; if (!sr) return;
    const pl = sr.querySelector('.pill-label'); if (pl) pl.textContent = _t('CIBLE');
    const mi = sr.querySelector('.temp-minus'); if (mi) mi.setAttribute('aria-label', _t('Diminuer'));
    const pu = sr.querySelector('.temp-plus'); if (pu) pu.setAttribute('aria-label', _t('Augmenter'));
    const sw = sr.getElementById('swing-cycle-btn'); if (sw) sw.title = _t('Ouverture du volet');
    const ld = sr.querySelector('.ac-led'); if (ld) ld.title = _t('Marche / arrêt');
    const kr = sr.querySelector('.knob-room'); if (kr) kr.title = _t('Température de la pièce');
  }
  set hass(hass) { this._hass = hass; if (_setLang(hass, this)) this._i18nStatic(); this._update(); }
    _modeColor(mode) {
      const map = {
        off:      this._config.color_off,
        heat:     this._config.color_heat,
        cool:     this._config.color_cool,
        dry:      this._config.color_dry,
        fan_only: this._config.color_fan,
      };
      return map[mode] || MODE_DEFAULTS[mode] || '#ffffff';
    }
    _neonHeaderCss() {
      const hdr = (this._config.header && typeof this._config.header === 'object') ? this._config.header : {};
      const color  = hdr.color       || 'var(--primary-color)';
      // Nombre nu ('20') -> 'px' ajoute : sinon injecte dans clamp()/calc() -> valeur
      // invalide, propriete entiere rejetee par le navigateur, taille retombe sur
      // l'heritage (plus petite).
      const size   = hdr.title_size
        ? (/^[\d.]+$/.test(String(hdr.title_size)) ? `${hdr.title_size}px` : hdr.title_size)
        : 'clamp(14px, 2vw, 16px)';
      // MEME recette que neon-markdown-card/neon-entities-card : aucune police citee
      // en tete ne depend d'un chargement externe (Google Fonts) sans filet local.
      const font = hdr.font
        ? `'${hdr.font}', var(--primary-font-family, 'Rajdhani', 'Share Tech Mono', sans-serif)`
        : "var(--primary-font-family, 'Rajdhani', 'Share Tech Mono', sans-serif)";
      // Glow/gradient/flicker/typo : MEME moteur que neon-entities-card (copie du bloc
      // canonique documente dans la skill ha-neon-css §header canonique). Defauts
      // conserves identiques a avant (shadow 'none', uppercase force, spacing en dur)
      // quand les nouveaux champs ne sont pas renseignes -> pas de regression climate.
      const _neonGlow = (c, s) => {
        if (!c) return "";
        const sz = parseInt(s) || 10;
        return `text-shadow:0 0 ${Math.round(sz*0.2)}px #fff,0 0 ${Math.round(sz*0.4)}px ${c},0 0 ${Math.round(sz*0.8)}px ${c},0 0 ${sz}px ${c};`;
      };
      const hdrGlowColor = hdr.glow_color || 'var(--primary-color, #00E8FF)';
      const hdrGlowSize  = parseFloat(hdr.glow_size) || 12;
      const shadow = hdr.title_shadow
        ? hdr.title_shadow
        : hdr.glow
          ? _neonGlow(hdrGlowColor, hdrGlowSize).replace(/^text-shadow:/, '').replace(/;$/, '')
          : 'none';
      const hdrGradFrom = hdr.gradient_from || 'var(--primary-color, #00E8FF)';
      const hdrGradTo   = hdr.gradient_to   || 'var(--accent-color, #FF50A0)';
      const hdrGrad = hdr.gradient
        ? `background:linear-gradient(90deg,${hdrGradFrom},${hdrGradTo});-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;`
        : '';
      const hdrIconColor = hdr.icon_color || 'rgba(var(--rgb-primary-text-color),0.85)';   // défaut FIXE, indépendant de color (cf skill ha-neon-css)
      const hdrIconSize  = hdr.icon_size
        ? (/^[\d.]+$/.test(String(hdr.icon_size)) ? `${hdr.icon_size}px` : hdr.icon_size)
        : size;
      const hdrFlick = hdr.flicker
        ? `animation:nec-flicker ${this._flickDur || 3}s ease-in-out infinite ${this._flickOff || 0}s;`
        : '';
      const hdrWeight  = hdr.font_weight ?? 700;   // aligné sur neon-entities-card, la référence canon
      const hdrSpacing = hdr.letter_spacing || 'clamp(1px, 0.5cqi, 3px)';
      const hdrUpper   = hdr.uppercase === false ? 'none' : 'uppercase';
      const hdrItalic  = hdr.italic ? 'italic' : 'normal';
      const hdrIconGlow = hdr.glow
        ? `filter:drop-shadow(0 0 ${Math.round(hdrGlowSize*0.2)}px #fff) drop-shadow(0 0 ${Math.round(hdrGlowSize*0.4)}px ${hdrGlowColor}) drop-shadow(0 0 ${Math.round(hdrGlowSize*0.8)}px ${hdrGlowColor}) drop-shadow(0 0 ${hdrGlowSize}px ${hdrGlowColor});`
        : '';
      const badgeColor = hdr.badge_color || 'rgba(0,255,249,0.7)';
      return `
        .neon-hdr { display:flex; align-items:center; gap:8px; padding:12px 14px 12px; }
        .neon-hdr-icon { display:flex; align-items:center; flex-shrink:0; }
        .neon-hdr-icon ha-icon {
          --mdc-icon-size: ${hdrIconSize};
          color: ${hdrIconColor};
          filter: drop-shadow(0 0 8px color-mix(in srgb, currentColor, transparent 10%));
          ${hdrIconGlow}
          ${hdrFlick}
        }
        .neon-hdr-body { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
        .neon-hdr-title {
          font-family: ${font};
          font-size: ${size};
          ${hdrGrad || `color: ${color};`}
          padding-left: 8px;
          font-weight: ${hdrWeight};
          font-style: ${hdrItalic};
          letter-spacing: ${hdrSpacing};
          text-transform: ${hdrUpper};
          text-shadow: ${shadow}; line-height: 1.2;
          white-space: nowrap; overflow: visible; text-overflow: ellipsis;
          ${hdrFlick}
        }
        .neon-hdr-subtitle {
          font-family: ${font};
          font-size: clamp(10px, ${size} * 0.75, 12px);
          color: color-mix(in srgb, ${color} 55%, transparent);
          letter-spacing: 2px; text-transform: uppercase; line-height: 1.2;
        }
        .neon-hdr-badge {
          margin-left: auto; flex-shrink: 0;
          font-size: calc(${size} * 0.8); letter-spacing: 1.5px; text-transform: uppercase;
          color: ${badgeColor};
          border: 1px solid color-mix(in srgb, ${badgeColor} 40%, transparent);
          background: color-mix(in srgb, ${badgeColor} 8%, transparent);
          padding: 2px 7px; border-radius: 4px; white-space: nowrap;
        }
        /* Titre en nowrap + déborde visible : sans retour à la ligne les puces passeraient dessous. */
        .neon-hdr.multi { flex-wrap: wrap; row-gap: 6px; }
        .neon-hdr.multi .neon-hdr-body { flex: 1 1 auto; }
        .neon-hdr-sel { margin-left: auto; flex-shrink: 0; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
        .neon-hdr.chips-only .neon-hdr-sel { width: 100%; margin-left: 0; justify-content: space-between; }
        .neon-hdr-badge + .neon-hdr-sel { margin-left: 0; }
        .neon-hdr-chip {
          font-family: ${font}; font-size: calc(${size} * 0.8); letter-spacing: 1.5px; text-transform: uppercase;
          color: color-mix(in srgb, ${color} 55%, transparent);
          border: 1px solid color-mix(in srgb, ${color} 30%, transparent);
          background: transparent; padding: 4px 12px; border-radius: 999px;
          cursor: pointer; white-space: nowrap; line-height: 1.2;
          transition: color .2s, border-color .2s, background .2s, box-shadow .2s;
        }
        .neon-hdr-chip:hover { color: ${color}; border-color: color-mix(in srgb, ${color} 60%, transparent); }
        .neon-hdr-chip.active {
          color: ${color};
          border-color: color-mix(in srgb, ${color} 85%, transparent);
          background: color-mix(in srgb, ${color} 14%, transparent);
          box-shadow: 0 0 10px color-mix(in srgb, ${color} 35%, transparent);
        }
        /* Même divider que neon-entities-card : dégradé primaire/accent qui coule,
           bords fondus au masque. */
        .neon-main-div {
          height: 1px;
          background: linear-gradient(90deg, color-mix(in srgb, var(--primary-color, #00E8FF) 55%, transparent), color-mix(in srgb, var(--accent-color, #00fff9) 45%, transparent), color-mix(in srgb, var(--primary-color, #00E8FF) 55%, transparent));
          background-size: 200% 100%;
          animation: ncc-div-flow 7s linear infinite;
          margin: 0 14px 6px;
          -webkit-mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent);
          mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent);
        }
        .neon-main-div.top {
          margin: 14px 14px 0;
        }
        @keyframes ncc-div-flow { from { background-position: 0% 0; } to { background-position: 200% 0; } }
        @media (prefers-reduced-motion: reduce) { .neon-main-div { animation: none; } }
        :host(.low-power) .neon-main-div { animation: none; }
      `;
    }
    _buildNeonHeader() {
      const hdr = (this._config.header && typeof this._config.header === 'object') ? this._config.header : {};
      if (this._config.header === false || hdr.enabled === false) return '';
      const icon     = hdr.icon     || '';
      const title    = hdr.title    || '';
      const subtitle = hdr.subtitle || '';
      const badge    = hdr.badge    || '';
      const multi    = this._climates && this._climates.length > 1;
      if (!icon && !title && !multi) return '';
      const chipsOnly = multi && !icon && !title && !subtitle && !badge;
      const chips = multi ? `
          <div class="neon-hdr-sel" role="group" aria-label="${_nccEsc(_t('Clim'))}">
            ${this._climates.map((c, i) => `<button type="button" class="neon-hdr-chip${i === this._activeIdx ? ' active' : ''}" aria-pressed="${i === this._activeIdx}">${_nccEsc(this._climateLabel(c))}</button>`).join('')}
          </div>` : '';
      return `
        <div class="neon-main-div top"></div>
        <div class="neon-hdr${multi ? ' multi' : ''}${chipsOnly ? ' chips-only' : ''}">
          ${icon ? `<div class="neon-hdr-icon"><ha-icon icon="${_nccEsc(icon)}"></ha-icon></div>` : ''}
          ${(title || subtitle) ? `<div class="neon-hdr-body">
            ${title    ? `<span class="neon-hdr-title">${_nccEsc(title)}</span>`       : ''}
            ${subtitle ? `<span class="neon-hdr-subtitle">${_nccEsc(subtitle)}</span>` : ''}
          </div>` : ''}
          ${badge ? `<span class="neon-hdr-badge">${_nccEsc(badge)}</span>` : ''}
          ${chips}
        </div>
        <div class="neon-main-div"></div>`;
    }
    _climateLabel(c) {
      const st = this._hass && this._hass.states[c.entity];
      return c.name || (st && st.attributes.friendly_name) || c.entity.split('.').pop();
    }
    _applyWindVisibility() {
      const wrap = this.shadowRoot.querySelector('.wind-wrap');
      const body = this.shadowRoot.querySelector('.ac-body');
      if (!wrap || !body) return;
      // visible seulement si config activée ET mode != off ET flux d'air réel
      // (puissance ≥ seuil si un power_entity est configuré, sinon mode seul)
      const configOn = this._config.show_wind;
      const modeOn   = this._windMode !== 'off';
      const show     = configOn && modeOn && this._airFlowing;
      wrap.classList.toggle('hidden', !show);
      body.classList.toggle('wind-on',  show);
      body.classList.toggle('wind-off', !show);
      if (!show && this._animFrame) {
        cancelAnimationFrame(this._animFrame);
        this._animFrame = null;
      } else if (show && !this._animFrame) {
        this._startWind();
      }
    }
    _setupFlicker() {
      this.shadowRoot.querySelectorAll('.mode-btn, .fan-btn').forEach(btn => {
        btn.style.setProperty('--flicker-dur',   (4.5 + Math.random() * 4).toFixed(2) + 's');
        btn.style.setProperty('--flicker-delay', -(Math.random() * 9).toFixed(2) + 's');
      });
    }
    _triggerGlitch(wrapperId, text) {
      const sr   = this.shadowRoot;
      const wrap = sr.getElementById(wrapperId);
      if (!wrap) return;
      // copier le texte dans les layers fantômes
      wrap.querySelectorAll('.g1, .g2').forEach(el => el.textContent = text);
      wrap.classList.remove('playing');
      // forcer reflow
      void wrap.offsetWidth;
      wrap.classList.add('playing');
      // nettoyer après l'anim
      setTimeout(() => wrap.classList.remove('playing'), 400);
    }
    _setupHandlers() {
      const sr = this.shadowRoot;
      sr.querySelectorAll('.mode-btn').forEach(btn => {
        btn.addEventListener('click', () =>
          this._callService('set_hvac_mode', { hvac_mode: btn.dataset.mode })
        );
      });
      sr.querySelectorAll('.neon-hdr-chip').forEach((b, i) =>
        b.addEventListener('click', e => { e.stopPropagation(); this._pickClimate(i); }));
      sr.querySelector('.temp-minus').addEventListener('click', () => this._adjustTemp(-1));
      sr.querySelector('.temp-plus').addEventListener('click',  () => this._adjustTemp(+1));
      const fanBtn = sr.getElementById('fan-cycle-btn');
      if (fanBtn) fanBtn.addEventListener('click', () => {
        const s = this._hass?.states[this._config.entity];
        if (!s) return;
        const modes   = s.attributes.fan_modes || [];
        const current = s.attributes.fan_mode  || '';
        const idx     = modes.indexOf(current);
        const next    = modes[(idx + 1) % modes.length];
        if (next) this._callService('set_fan_mode', { fan_mode: next });
      });

      sr.querySelector('.ac-body').addEventListener('click', () => {
        this.dispatchEvent(new CustomEvent('hass-more-info', {
          detail: { entityId: this._config.entity },
          bubbles: true, composed: true,
        }));
      });
    }
    _adjustTemp(delta) {
      if (!this._hass) return;
      const s = this._hass.states[this._config.entity];
      if (!s) return;
      /* Garde-fou : jamais de consigne sur une clim éteinte — régler la
       * température ne doit pas être un interrupteur. On allume par la LED. */
      if (s.state === 'off') return;
      const min  = parseFloat(s.attributes.min_temp)         || 16;
      const max  = parseFloat(s.attributes.max_temp)         || 30;
      const step = parseFloat(s.attributes.target_temp_step) || 1;
      // mode range : target_temp_high/low présents, pas temperature
      if (s.attributes.target_temp_high !== undefined && s.attributes.temperature === undefined) {
        const hi = parseFloat(s.attributes.target_temp_high) || 20;
        const lo = parseFloat(s.attributes.target_temp_low)  || 20;
        const t  = Math.min(max, Math.max(min, hi + delta * step));
        this._callService('set_temperature', { target_temp_high: t, target_temp_low: Math.min(t, lo) });
      } else {
        const cur = parseFloat(s.attributes.temperature) || 20;
        this._callService('set_temperature', { temperature: Math.min(max, Math.max(min, cur + delta * step)) });
      }
    }
    _callService(svc, data) {
      if (!this._hass) return;
      this._call('climate', svc, { entity_id: this._config.entity, ...data });
    }
    _modeLabel(mode) {
      return { off:'OFF', heat:'HEAT', cool:'COOL', dry:'DRY', fan_only:'FAN' }[mode]
        || mode.toUpperCase();
    }
    _setWindMode(mode) {
      const c = {
        heat:     { r:255, g:45,  b:107 },
        cool:     { r:91,  g:124, b:255 },
        fan_only: { r:0,   g:255, b:170 },
        dry:      { r:0,   g:224, b:192 },
      };
      this._windColor = c[mode] || null;
      this._windMode  = mode;
    }
    _setConfigBase(config) {
      if (!config.entity) throw new Error("neon-climate-card: " + _t("'entity' requis"));
      // classe low-power posée ici (PAS dans le constructor : interdit de toucher
      // aux attributs/classes du host au constructor → NotSupportedError).
      if (NCC_IS_LOW_POWER) this.classList.add('low-power');
      this._cleanup();
      this._climates = this._readClimates(config);
      this._config = {
        entity:          config.entity,
        name:            config.name            || null,
        humidity_entity: config.humidity_entity || null,
        show_wind:       config.show_wind !== false,
        power_entity:    config.power_entity    || null,
        power_threshold: config.power_threshold != null ? parseFloat(config.power_threshold) : 10,
        // couleurs overridables
        color_off:       config.color_off       || MODE_DEFAULTS.off,
        color_heat:      config.color_heat      || MODE_DEFAULTS.heat,
        color_cool:      config.color_cool      || MODE_DEFAULTS.cool,
        color_dry:       config.color_dry       || MODE_DEFAULTS.dry,
        color_fan:       config.color_fan       || MODE_DEFAULTS.fan_only,
        color_pill:      config.color_pill      || PILL_DEFAULT,
        color_fan_btn:   config.color_fan_btn   || '#00FFAA',
        color_display:   config.color_display   || '#00fff9',  // couleur dot-matrix display AC
        neon_display_glow: config.neon_display_glow !== false,   // triple text-shadow ON/OFF
        header: config.header !== undefined ? config.header : {},
      };
      this._activeIdx = 0;
      this._prevTemp = this._prevHumid = null;
      this._lastOnMode = null;
      if (this._climates.length > 1) {
        let saved = null;
        try { saved = localStorage.getItem('ncc-active:' + this._climates[0].entity); } catch (e) { /* stockage indisponible */ }
        const i = this._climates.findIndex(c => c.entity === saved);
        if (i > 0) this._applyClimate(i);
      }
      this._build();
    }
    /* La clim principale (entity, name, humidity_entity, power_*) puis celles de
     * `extra_climates`, chacune avec ses propres capteurs. */
    _readClimates(config) {
      const th = v => (v != null && v !== '' ? parseFloat(v) : null);
      const one = o => ({
        entity: o.entity,
        name: o.name || null,
        humidity_entity: o.humidity_entity || null,
        power_entity: o.power_entity || null,
        power_threshold: th(o.power_threshold),
      });
      const list = [one(config)];
      const extra = Array.isArray(config.extra_climates) ? config.extra_climates : [];
      extra.forEach(o => {
        if (o && o.entity && !list.some(c => c.entity === o.entity)) list.push(one(o));
      });
      return list;
    }
    /* Pose la clim n° i comme clim active : tout le reste de la card lit
     * this._config.entity / humidity_entity / power_entity. */
    _applyClimate(i) {
      const c = this._climates[i];
      if (!c) return false;
      this._activeIdx = i;
      this._config.entity          = c.entity;
      this._config.name            = c.name;
      this._config.humidity_entity = c.humidity_entity;
      this._config.power_entity    = c.power_entity;
      this._config.power_threshold = c.power_threshold != null ? c.power_threshold : 10;
      return true;
    }
    _pickClimate(i) {
      if (i === this._activeIdx || !this._applyClimate(i)) return;
      this._prevTemp = this._prevHumid = null;   // pas de glitch d'une clim à l'autre
      this._lastOnMode = null;
      try { localStorage.setItem('ncc-active:' + this._climates[0].entity, this._climates[i].entity); } catch (e) { /* stockage indisponible */ }
      this.shadowRoot.querySelectorAll('.neon-hdr-chip').forEach((b, k) => {
        b.classList.toggle('active', k === i);
        b.setAttribute('aria-pressed', k === i ? 'true' : 'false');
      });
      this._update();
    }
    _buildBase() {
      this.shadowRoot.innerHTML = `
        <style>
          :host {
            display: block;
            font-family: 'Orbitron', var(--primary-font-family, 'Rajdhani', system-ui, sans-serif);
            border-radius: var(--ha-card-border-radius, 18px);
            overflow: hidden;
            -webkit-font-smoothing: antialiased;
            -moz-osx-font-smoothing: grayscale;
          }
          ha-card {
            background: var(--ha-card-background, var(--card-background-color));
            border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, rgba(98,0,234,0.38));
            border-radius: var(--ha-card-border-radius, 18px);
            box-shadow: var(--ha-card-box-shadow,
              0 4px 28px rgba(0,0,0,0.70),
              0 0 18px rgba(180,0,255,0.12),
              inset 0 1px 0 rgba(255,255,255,0.06)
            );
            overflow: hidden;
          }
          .card {
            padding: 14px;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            gap: 10px;
            width: 100%;
          }

          /* modes row */
          .modes-row   { display:flex; flex-wrap:wrap; gap:5px; align-items:stretch; }
          .modes-group { display:flex; gap:4px; align-items:stretch; flex:0 0 auto; min-width:0; }
          .pill-wrap   { flex:1 1 110px; min-width:110px; display:flex; align-items:stretch; }

          /* mode buttons — couleurs via JS inline style */
          .mode-btn {
            background: transparent;
            border-radius: 8px;
            font-family: 'Orbitron', var(--primary-font-family, sans-serif);
            font-size: 8px;
            letter-spacing: 1px;
            cursor: pointer;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 3px;
            padding: 5px 4px;
            transition: box-shadow .2s, background .2s, border-color .2s;
            -webkit-tap-highlight-color: transparent;
            user-select: none;
            border: 1px solid transparent;
          }
          .mode-btn .ico { font-size: 14px; line-height: 1; }

          @keyframes flicker {
            0%,100% { opacity:1; }
            91%  { opacity:1; }
            92%  { opacity:0.5; }
            93%  { opacity:1; }
            95%  { opacity:0.72; }
            96%  { opacity:1; }
          }
          .mode-btn, .fan-btn { animation: flicker var(--flicker-dur,6s) var(--flicker-delay,0s) infinite; }

          /* LOW_POWER : coupe le flicker (animation décorative en boucle) sur iPad/mobile.
             Via classe .low-power posée en JS (userAgent) — fiable en paysage, contrairement
             aux @media largeur/hauteur. + garde reduced-motion. */
          :host(.low-power) .mode-btn, :host(.low-power) .fan-btn { animation: none !important; }
          @media (prefers-reduced-motion: reduce) {
            .mode-btn, .fan-btn { animation: none !important; }
          }

          /* pill — couleurs via JS inline style */
          .temp-pill {
            width: 100%;
            display: flex;
            align-items: center;
            border-radius: 24px;
            overflow: hidden;
            border: 2px solid transparent;
          }
          .temp-pill button {
            background: transparent;
            border: none;
            font-size: 18px;
            font-family: inherit;
            cursor: pointer;
            padding: 0;
            width: 32px;
            flex-shrink: 0;
            align-self: stretch;
            line-height: 1;
            -webkit-tap-highlight-color: transparent;
            transition: background .15s;
          }
          .pill-center { flex:1; text-align:center; padding:3px 0; }
          .pill-label  { font-size:7px; letter-spacing:1.5px; font-family:'Orbitron',var(--primary-font-family,sans-serif); }
          .pill-value  { font-size:15px; font-weight:500; line-height:1.15; font-family:'Orbitron',var(--primary-font-family,sans-serif); }

          /* fan mode button */
          .fan-btn {
            background: transparent;
            border: 1px solid rgba(0,255,170,0.30);
            border-radius: 8px;
            font-family: 'Orbitron', var(--primary-font-family, sans-serif);
            font-size: 8px;
            letter-spacing: 1px;
            color: rgba(0,255,170,0.55);
            cursor: pointer;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 3px;
            padding: 5px 4px;
            transition: box-shadow .2s, background .2s, border-color .2s, color .2s;
            -webkit-tap-highlight-color: transparent;
            user-select: none;
            min-width: 36px;
          }
          .fan-btn .ico { font-size: 14px; line-height: 1; }
          .fan-btn.fan-active {
            color: #00FFAA;
            border-color: rgba(0,255,170,0.9);
            background: rgba(0,255,170,0.12);
            box-shadow: 0 0 14px rgba(0,255,170,0.40);
          }

          /* AC body */
          .ac-body {
            background: #0a0f1e;
            border: 1px solid rgba(184,184,255,0.22);
            border-radius: 8px 8px 14px 14px;
            padding: 8px 14px 10px;
            box-shadow: inset 0 2px 10px rgba(0,0,0,0.65);
            flex-shrink: 0;
            cursor: pointer;
            position: relative;
            overflow: visible;
            z-index: 1;
          }
          /* espace réservé sous ac-body quand wind visible */
          .ac-body.wind-on { margin-bottom: 0px !important; transition: margin-bottom .4s ease; }
          .ac-body.wind-off { margin-bottom: 0; transition: margin-bottom .4s ease; }
          .ac-header { display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; }
          .ac-name   { font-size:7px; color:rgba(184,184,255,0.45); letter-spacing:2px; font-family:'Orbitron',var(--primary-font-family,sans-serif); }
          .ac-led    { width:6px; height:6px; border-radius:50%; background:#00FFAA; box-shadow:0 0 8px #00FFAA,0 0 14px rgba(0,255,170,0.4); transition:background .5s,box-shadow .5s; }
          .ac-led.off { background:#1a2238; box-shadow:none; }

          .ac-display {
            background: radial-gradient(circle at 50% 45%,
              color-mix(in srgb, var(--display-color, #00fff9) 14%, #060a17) 0%,
              color-mix(in srgb, var(--display-color, #00fff9) 3%, #03050d) 70%,
              #020307 100%
            );
            border: 1px solid color-mix(in srgb, var(--display-color, #00fff9) 35%, transparent);
            border-radius: 6px;
            padding: 6px 14px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
            box-shadow:
              inset 0 0 15px color-mix(in srgb, var(--display-color, #00fff9) 18%, transparent),
              inset 0 0 4px color-mix(in srgb, var(--display-color, #00fff9) 30%, transparent),
              0 0 10px color-mix(in srgb, var(--display-color, #00fff9) 8%, transparent);
            position: relative;
            overflow: hidden;
            z-index: 10;
            container-type: inline-size;
            container-name: acdisplay;
          }
          .display-col       { display:flex; flex-direction:column; align-items:center; }
          .display-col.left  { align-items:flex-start; }
          .display-col.right { align-items:flex-end; }
          .display-label {
            font-size: 8px;
            color: rgba(0,255,249,0.45);
            letter-spacing: 2px;
            margin-bottom: 1px;
            font-family: 'Orbitron', var(--primary-font-family, sans-serif);
          }
          .display-value {
            font-family: 'Orbitron', var(--primary-font-family, sans-serif);
            font-size: clamp(13px, 6cqi, 26px);
            color: ${this._config.neon_display_glow !== false ? '#fff' : 'var(--display-color, #00fff9)'};
            letter-spacing: clamp(1px, 0.6cqi, 3px);
            font-weight: 700;
            line-height: 1;
            white-space: nowrap;
            text-shadow: ${this._config.neon_display_glow !== false
              ? `0 0 3px color-mix(in srgb, var(--display-color, #00fff9) 60%, white),
                 0 0 12px var(--display-color, #00fff9),
                 0 0 28px color-mix(in srgb, var(--display-color, #00fff9) 55%, transparent),
                 0 0 55px color-mix(in srgb, var(--display-color, #00fff9) 25%, transparent)`
              : `0 0 8px var(--display-color, #00fff9), 0 0 20px color-mix(in srgb, var(--display-color, #00fff9) 40%, transparent)`
            };
            transition: color 0.3s, text-shadow 0.3s;
          }
          .display-value.sm { font-size: clamp(11px, 5cqi, 22px); letter-spacing: clamp(0.5px, 0.4cqi, 2px); white-space: nowrap; }
          .display-sep { width:1px; height:36px; background:rgba(0,255,249,0.15); flex-shrink:0; }

          .louvers { display:flex; flex-direction:column; gap:3px; margin-top:7px; overflow:hidden; }
          .louver {
            height: 3px;
            background: rgba(184,184,255,0.12);
            border-radius: 2px;
            transform-origin: top center;
            transition: height .5s ease, opacity .5s ease, margin .5s ease;
          }
          .louver:nth-child(2) { opacity:.8; transition-delay:.06s; }
          .louver:nth-child(3) { opacity:.55; transition-delay:.12s; }
          /* fermé */
          .louvers.closed .louver          { height:0; opacity:0; margin:0; }
          .louvers.closed .louver:nth-child(2) { transition-delay:.04s; }
          .louvers.closed .louver:nth-child(3) { transition-delay:0s; }

          /* glitch */
          @keyframes glitch {
            0%   { clip-path:inset(0 0 95% 0); transform:translate(-3px,0) skewX(-2deg); opacity:1; }
            10%  { clip-path:inset(30% 0 50% 0); transform:translate(3px,0) skewX(2deg); }
            20%  { clip-path:inset(60% 0 20% 0); transform:translate(-2px,0); }
            30%  { clip-path:inset(10% 0 80% 0); transform:translate(2px,0) skewX(-1deg); }
            40%  { clip-path:inset(70% 0 5% 0);  transform:translate(-1px,0); }
            50%  { clip-path:inset(40% 0 40% 0); transform:translate(3px,0); }
            60%  { clip-path:inset(0 0 0 0);     transform:translate(0,0); opacity:1; }
            100% { clip-path:inset(0 0 0 0);     transform:translate(0,0); opacity:1; }
          }
          @keyframes glitch2 {
            0%   { clip-path:inset(50% 0 30% 0); transform:translate(4px,0) skewX(3deg); opacity:.7; color:#ff006e; }
            15%  { clip-path:inset(20% 0 60% 0); transform:translate(-4px,0); color:#00fff9; }
            30%  { clip-path:inset(80% 0 5% 0);  transform:translate(2px,0); color:#ff006e; }
            50%  { clip-path:inset(0 0 90% 0);   transform:translate(-2px,0); }
            70%  { clip-path:inset(0 0 0 0);     transform:translate(0,0); opacity:1; color:#00fff9; }
            100% { clip-path:inset(0 0 0 0);     transform:translate(0,0); opacity:1; color:#00fff9; }
          }
          .glitch-wrap { position:relative; display:inline-block; }
          .glitch-wrap .g1,
          .glitch-wrap .g2 {
            position: absolute;
            top: 0; left: 0;
            width: 100%;
            pointer-events: none;
            font-family: inherit;
            font-size: inherit;
            font-weight: inherit;
            letter-spacing: inherit;
            line-height: inherit;
            text-shadow: none;
            opacity: 0;  /* repos : les copies ne se voient que pendant .playing */
          }
          .glitch-wrap.playing .g1 { animation: glitch  0.35s steps(1) forwards; }
          .glitch-wrap.playing .g2 { animation: glitch2 0.35s steps(1) forwards 0.04s; }

          /* wind — sort des louvers, position absolute sous ac-body */
          .wind-wrap {
            position: absolute;
            top: 100%;
            margin-top: -3px;
            left: 0;
            right: 0;
            height: 50px;
            z-index: 30;
            pointer-events: none;
            display: flex;
            justify-content: center;
          }
        
          .wind-wrap.hidden {
            opacity: 0;
            height: 0;
            pointer-events: none;
          }
          .wind-canvas { 
            display: block; 
            /* PAS de contrast() ici : Chrome filtre en alpha prémultiplié et
             * écrase les traits translucides (invisible PC/Android). saturate
             * garde le punch néon sans tuer l'alpha. */
            filter: blur(2.5px) saturate(170%) brightness(1.9);
            mix-blend-mode: screen;
          }

          /* responsive iPad */
          @media (min-width:600px) {
            .card { padding:16px; gap:12px; }
            .mode-btn { font-size:9px; padding:6px 6px; }
            .mode-btn .ico { font-size:15px; }
            .pill-value { font-size:20px; }
            .wind-wrap { height:58px; bottom:-58px; }
            .ac-body.wind-on { margin-bottom:58px; }
          }
          @media (min-width:1100px) {
            .wind-wrap { height:66px; bottom:-66px; }
            .ac-body.wind-on { margin-bottom:66px; }
          }
          /* iPad landscape ≤ 1100px : display plus compact */
          @media (max-width:1100px) and (orientation:landscape) {
            .ac-display { gap:4px; padding:5px 8px; }
            .display-sep { height:28px; }
          }
        ${this._neonHeaderCss()}
        </style>

        <ha-card>
          ${this._buildNeonHeader()}
          <div class="card">

            <div class="modes-row">
              <div class="modes-group">
                <button class="mode-btn" data-mode="off"><span class="ico">⏻</span>OFF</button>
                <button class="mode-btn" data-mode="heat"><span class="ico">🔥</span>HEAT</button>
                <button class="mode-btn" data-mode="cool"><span class="ico">❄</span>COOL</button>
                <button class="mode-btn" data-mode="dry"><span class="ico">💧</span>DRY</button>
                <button class="mode-btn" data-mode="fan_only"><span class="ico">〜</span>FAN</button>
                <button class="fan-btn" id="fan-cycle-btn" style="display:none"><span class="ico" id="fan-ico">💨</span><span id="fan-lbl">AUTO</span></button>
              </div>
              <div class="pill-wrap">
                <div class="temp-pill">
                  <button class="temp-minus" aria-label="${_t('Diminuer')}">−</button>
                  <div class="pill-center">
                    <div class="pill-label">${_t('CIBLE')}</div>
                    <div class="pill-value">--°</div>
                  </div>
                  <button class="temp-plus" aria-label="${_t('Augmenter')}">+</button>
                </div>
              </div>
            </div>

            <div class="ac-body">
              <div class="ac-header">
                <span class="ac-name">CLIM</span>
                <div class="ac-led off"></div>
              </div>
              <div class="ac-display">
                <div class="display-col left">
                  <div class="display-label">ROOM</div>
                  <div class="display-value">
                    <div class="glitch-wrap" id="gw-temp">
                      <span class="val room-temp">--°F</span>
                      <span class="g1 room-temp-g1"></span>
                      <span class="g2 room-temp-g2"></span>
                    </div>
                  </div>
                </div>
                <div class="display-sep"></div>
                <div class="display-col">
                  <div class="display-label">HUMID</div>
                  <div class="display-value">
                    <div class="glitch-wrap" id="gw-humid">
                      <span class="val room-humid">--%</span>
                      <span class="g1 room-humid-g1"></span>
                      <span class="g2 room-humid-g2"></span>
                    </div>
                  </div>
                </div>
                <div class="display-sep"></div>
                <div class="display-col right">
                  <div class="display-label">MODE</div>
                  <div class="display-value sm mode-label">--</div>
                </div>
              </div>
              <div class="louvers">
                <div class="louver"></div>
                <div class="louver"></div>
                <div class="louver"></div>
              </div>
              <div class="wind-wrap">
                <canvas class="wind-canvas"></canvas>
              </div>
            </div>

          </div>
        </ha-card>
      `;

      this._setupHandlers();
      this._setupFlicker();
      this._applyColors();
      this._startWind();
      this._applyWindVisibility();
    }
    _applyColorsBase() {
      const sr   = this.shadowRoot;
      const pill    = this._config.color_pill;
      // Couleur display = mode courant (teinte dynamique) ou fallback config
      const entity  = this._hass?.states[this._config.entity];
      const curMode = entity?.state || 'off';
      const display = this._modeColor(curMode) || this._config.color_display || '#00fff9';

      // Injecter la couleur display comme CSS var sur ha-card ET ac-display
      const haCard = sr.querySelector('ha-card');
      if (haCard) haCard.style.setProperty('--display-color', display);

      // Labels et séparateurs
      sr.querySelectorAll('.display-label').forEach(el => {
        el.style.color = `${display}CC`;
      });
      sr.querySelectorAll('.display-sep').forEach(el => {
        el.style.background = `${display}25`;
      });
      const disp = sr.querySelector('.ac-display');
      if (disp) disp.style.setProperty('--display-color', display);
      // Glitch layers héritent de la couleur
      ['room-temp-g1','room-temp-g2','room-humid-g1','room-humid-g2'].forEach(cls => {
        const el = sr.querySelector(`.${cls}`);
        if (el) el.style.color = display;
      });

      // pill
      const tp = sr.querySelector('.temp-pill');
      if (tp) {
        tp.style.borderColor  = rgba(pill, 0.85);
        tp.style.boxShadow    = `0 0 12px ${rgba(pill, 0.22)}`;
        tp.style.background   = rgba(pill, 0.10);
      }
      sr.querySelectorAll('.temp-pill button').forEach(b => b.style.color = pill);
      const pv = sr.querySelector('.pill-value');
      if (pv) { pv.style.color = pill; pv.style.textShadow = `0 0 10px ${rgba(pill, 0.65)}`; }
      const pl = sr.querySelector('.pill-label');
      if (pl) pl.style.color = rgba(pill, 0.7);

      // boutons mode
      sr.querySelectorAll('.mode-btn').forEach(btn => {
        const mode  = btn.dataset.mode;
        const color = this._modeColor(mode);
        const isActive = btn.classList.contains('active');
        btn.style.color       = color;
        btn.style.borderColor = rgba(color, isActive ? 1 : 0.60);
        btn.style.borderWidth = isActive ? '2px' : '1px';
        btn.style.background  = rgba(color, isActive ? 0.16 : 0.07);
        btn.style.boxShadow   = isActive ? `0 0 14px ${rgba(color, 0.45)}` : 'none';
      });
    }
    _updateBase() {
      if (!this._hass || !this._config.entity) return;
      const sr = this.shadowRoot;
      if (!sr.querySelector('.card')) return;

      const state = this._hass.states[this._config.entity];
      if (!state) return;

      const mode    = state.state;
      const attrs   = state.attributes;
      const target  = attrs.temperature != null ? attrs.temperature
                  : attrs.target_temp_high != null ? attrs.target_temp_high : '--';
      const ambient = attrs.current_temperature != null ? attrs.current_temperature : '--';
      const name    = this._config.name || attrs.friendly_name || 'CLIM';

      let humid = '--';
      if (this._config.humidity_entity) {
        const hs = this._hass.states[this._config.humidity_entity];
        if (hs) humid = parseFloat(hs.state).toFixed(1);
      } else if (attrs.current_humidity != null) {
        humid = parseFloat(attrs.current_humidity).toFixed(1);
      }

      const tUnit    = attrs.temperature_unit || this._hass?.config?.unit_system?.temperature || '°F';
      const tempStr  = ambient !== '--' ? `${ambient}${tUnit}` : `--${tUnit}`;
      const humidStr = humid   !== '--' ? `${humid}%`    : '--%';

      // glitch si valeur change
      if (this._prevTemp  !== null && this._prevTemp  !== tempStr)  this._triggerGlitch('gw-temp',  tempStr);
      if (this._prevHumid !== null && this._prevHumid !== humidStr) this._triggerGlitch('gw-humid', humidStr);
      this._prevTemp  = tempStr;
      this._prevHumid = humidStr;

      sr.querySelector('.ac-name').textContent    = name.toUpperCase();
      if (this._climates.length > 1) {
        sr.querySelectorAll('.neon-hdr-chip').forEach((b, k) => {
          const t = this._climateLabel(this._climates[k]);
          if (b.textContent !== t) b.textContent = t;
        });
      }
      sr.querySelector('.room-temp').textContent  = tempStr;
      sr.querySelector('.room-humid').textContent = humidStr;
      sr.querySelector('.mode-label').textContent = this._modeLabel(mode);
      sr.querySelector('.pill-value').textContent = target !== '--' ? `${target}°` : '--°';

      sr.querySelector('.ac-led').classList.toggle('off', mode === 'off');
      sr.querySelector('.louvers').classList.toggle('closed', mode === 'off');

      const hvacModes = Array.isArray(attrs.hvac_modes) ? attrs.hvac_modes : null;
      sr.querySelectorAll('.mode-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
        if (hvacModes && btn.dataset.mode !== 'off') {
          btn.style.display = hvacModes.includes(btn.dataset.mode) ? '' : 'none';
        }
      });

      // fan mode — bouton cycle
      const fanModes  = attrs.fan_modes;
      const fanMode   = attrs.fan_mode || '';
      const fanCycleBtn = sr.getElementById('fan-cycle-btn');
      if (fanCycleBtn) {
        const hasFan = !!(fanModes && fanModes.length);
        this._windSpd = ({ quiet:0.45, silence:0.45, low:0.6, min:0.6, medium:1, mid:1, auto:1, high:1.6, max:1.8, turbo:1.8 })[String(fanMode).toLowerCase()] ?? 1;
        fanCycleBtn.style.display = hasFan ? '' : 'none';
        if (hasFan) {
          const FAN_ICO = { off:'⏻', low:'🌬', medium:'💨', high:'🌪', auto:'♾' };
          const ico   = FAN_ICO[fanMode] || '💨';
          const lbl   = fanMode.toUpperCase().slice(0, 4);
          const col   = this._config.color_fan_btn;
          const active = fanMode !== 'off';
          sr.getElementById('fan-ico').textContent = ico;
          sr.getElementById('fan-lbl').textContent = lbl;
          fanCycleBtn.classList.toggle('fan-active', active);
          fanCycleBtn.style.color       = active ? col : `${col}88`;
          fanCycleBtn.style.borderColor = active ? col : `${col}44`;
          fanCycleBtn.style.background  = active ? `${col}1e` : 'transparent';
          fanCycleBtn.style.boxShadow   = active ? `0 0 14px ${col}66` : 'none';
        }
      }

      // flux d'air réel : si un capteur de puissance est configuré, l'anim ne
      // joue que si la puissance dépasse le seuil (compresseur/ventilo actifs),
      // pas juste si hvac_mode != off (cf Shelly clim chambre : ON mais idle < 10W)
      if (this._config.power_entity) {
        const ps = this._hass.states[this._config.power_entity];
        const power = ps ? parseFloat(ps.state) : NaN;
        this._airFlowing = !isNaN(power) && power >= this._config.power_threshold;
      } else if (attrs.hvac_action) {
        this._airFlowing = !['off', 'idle'].includes(String(attrs.hvac_action).toLowerCase());
      } else {
        this._airFlowing = true;
      }

      this._applyColors();
      this._setWindMode(mode);
      this._applyWindVisibility();
    }
  }

  function hslToRgb(h, s, l){
    h = ((h % 360) + 360) % 360 / 360;
    const hue2 = (p,q,t) => { if(t<0)t+=1; if(t>1)t-=1;
      if(t<1/6) return p+(q-p)*6*t; if(t<1/2) return q;
      if(t<2/3) return p+(q-p)*(2/3-t)*6; return p; };
    if (s === 0) return [l,l,l];
    const q = l < 0.5 ? l*(1+s) : l+s-l*s, p = 2*l-q;
    return [hue2(p,q,h+1/3), hue2(p,q,h), hue2(p,q,h-1/3)];
  }

  /* #rgb / #rrggbb -> composantes. La prod garde son helper pour elle (portee
   * de module), on refait le notre : 6 lignes contre une dependance fragile. */
  function hexRgb(hex){
    let h = String(hex).trim().replace(/^#/, '');
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    const n = parseInt(h, 16);
    if (h.length !== 6 || isNaN(n)) return { r:0, g:255, b:249 };
    return { r:(n>>16)&255, g:(n>>8)&255, b:n&255 };
  }

  /* ── Éditeur ─────────────────────────────────────────────────────────────────
   * Dérive de l'éditeur de la prod : tout le cycle de vie (_read/_set/_syncValues,
   * config-changed, guard focus) est hérité tel quel. On ne surcharge que _schema,
   * qui est justement « LA SEULE PARTIE SPÉCIFIQUE À LA CARD » d'après la prod, et
   * on ajoute _slider — la prod n'avait aucun champ numérique.        */

  /* Métadonnées des 19 réglages : bornes, pas, et la note qui
   * dit à quoi sert le curseur. Sans elles l'éditeur afficherait 19 champs
   * numériques anonymes. */
  const FLOW_META = [
    ['count',        2,   20,  1,    0, 'nombre de fentes — un faisceau par fente'],
    ['fan',          0,   80,  1,    0, 'évasement total du souffle, en degrés'],
    ['wobble',       0,   1,   0.01, 2, 'oscillation latérale des faisceaux'],
    ['speed',        0,   3,   0.05, 2, 'vitesse de cette oscillation'],
    ['taper',        0.5, 5,   0.05, 2, 'finesse du jet — au-dessus de 1, les faisceaux se séparent'],
    ['alpha',        0,   1.5, 0.01, 2, 'exposition générale du flux'],
    ['glow',         0,   1.5, 0.01, 2, 'halo autour des faisceaux'],
    ['smoke',        0,   6,   0.01, 2, 'débit de teinte — multiplié par la vitesse de ventilation'],
    ['smoke_scale',  0,   30,  0.5,  1, 'décalage des bouffées d\'une fente à l\'autre'],
    ['smoke_speed',  0,   3,   0.05, 2, 'cadence des bouffées'],
    ['hue',          -1,  360, 1,    0, '-1 = teinte reprise du mode (froid bleu, chaud rouge…)'],
    ['louver',       1,   5,   1,    0, 'position du volet — utilisée SEULEMENT si l\'entité n\'a pas de swing_mode'],
    ['force',        1,   4,   1,    0, 'vitesse ventilateur — utilisée SEULEMENT si l\'entité n\'a pas de fan_mode'],
    ['curl',         0,   60,  1,    0, 'vorticité — turbulence dans le flux'],
    ['v_dissip',     0.05, 4,  0.05, 2, 'dissipation de la vélocité'],
    ['d_dissip',     0.05, 4,  0.05, 2, 'dissipation de la teinte'],
    ['sparkle',      0,   3,   0.05, 2, 'densité des poussières en suspension'],
    ['sparkle_size', 0.5, 8,   0.1,  1, 'taille des poussières'],
    ['fade',         0.05, 1,  0.01, 2, 'hauteur du fondu au noir en bas du flux'],
  ];

  class NeonClimateCardWebglEditor extends HTMLElement {

    /* Curseur + valeur lue à droite. Le champ est retiré de la config quand il
     * vaut le défaut (via _set, qui supprime sur chaîne vide) : le YAML ne se
     * remplit que des réglages réellement touchés. */
    _slider(key, label, min, max, step, dec, dflt, note) {
      const w = this._row(_t(label)).wrap;
      const box = document.createElement('div');
      box.style.cssText = 'display:flex;align-items:center;gap:8px;width:100%;';

      const r = document.createElement('input');
      r.type = 'range'; r.min = min; r.max = max; r.step = step;
      r.dataset.key = key;
      const cur = this._read(key);
      r.value = (cur == null || cur === '') ? dflt : cur;
      r.style.cssText = 'flex:1 1 auto;min-width:0;accent-color:var(--primary-color);cursor:pointer;';

      const out = document.createElement('span');
      out.style.cssText = 'flex:none;width:52px;text-align:right;font-variant-numeric:tabular-nums;' +
                          'font-size:12px;color:var(--ned-label);';
      const show = () => { out.textContent = parseFloat(r.value).toFixed(dec); };
      show();

      r.addEventListener('input', () => {
        show();
        // au défaut → on retire la clé plutôt que d'écrire une valeur redondante
        this._set(key, parseFloat(r.value) === dflt ? '' : parseFloat(r.value));
      });

      // remettre au défaut : double-clic sur la valeur
      out.title = _t('Double-clic : revenir au défaut');
      out.style.cursor = 'pointer';
      out.addEventListener('dblclick', () => { r.value = dflt; show(); this._set(key, ''); });

      box.appendChild(r); box.appendChild(out); w.appendChild(box);
      if (note) this._hint(note);
      return r;
    }

    /* Liste deroulante — le seul reglage de flux qui ne soit pas un nombre.
     * Comme les curseurs : la valeur par defaut n'est pas ecrite dans le YAML. */
    _select(key, label, options, dflt, note) {
      const w = this._row(_t(label)).wrap;
      const s = document.createElement('select');
      s.style.cssText = 'width:100%;padding:6px 8px;border-radius:6px;cursor:pointer;' +
                        'background:var(--secondary-background-color);color:var(--primary-text-color);' +
                        'border:1px solid var(--ned-line);';
      options.forEach(opt => {
        // accepte une string nue (ex: NEON_FONTS) ou un tuple [valeur, libellé] (ex: flow_quality)
        const [v, lbl] = Array.isArray(opt) ? opt : [opt, opt];
        const o = document.createElement('option');
        o.value = v; o.textContent = _t(lbl); s.appendChild(o);
      });
      const cur = this._read(key);
      s.value = (cur == null || cur === '') ? dflt : cur;
      s.addEventListener('change', () => this._set(key, s.value === dflt ? '' : s.value));
      w.appendChild(s);
      if (note) this._hint(note);
      return s;
    }

    _schema() {
      this._section('Entité principale');
      this._entity('entity', 'Entité climate *', 'climate');
      this._text('name', 'Nom affiché', 'Vide = friendly_name');

      this._group('Clims supplémentaires', false, () => {
        this._hint("Facultatif — chaque clim ajoutée apparaît comme une puce dans l'en-tête ; la card bascule de l'une à l'autre.");
        for (let i = 0; i < 3; i++) {
          this._group('Clim ' + (i + 2), false, () => {
            this._entity(`extra_climates.${i}.entity`, 'Entité climate', 'climate');
            this._text(`extra_climates.${i}.name`, "Nom (puce de l'en-tête)", 'Vide = friendly_name');
            this._entity(`extra_climates.${i}.humidity_entity`, 'Entité humidité', 'sensor');
            this._entity(`extra_climates.${i}.power_entity`, 'Entité puissance', 'sensor');
            this._text(`extra_climates.${i}.power_threshold`, 'Seuil puissance (W)', '10');
          });
        }
      });

      this._group('En-tête', false, () => {
        this._text('header.title', 'Titre', 'ex: Climatisation');
        this._text('header.subtitle', 'Sous-titre', 'optionnel — texte sous le titre');
        this._icon('header.icon', 'Icône (mdi)');
        this._text('header.badge', 'Badge', 'optionnel — étiquette courte à côté du titre, ex: AUTO');
        this._group('Typographie', false, () => {
          this._text('header.title_size', 'Taille titre', '16px');
          this._select('header.font', 'Police', NEON_FONTS, '— thème HA —');
          this._text('header.font_weight', 'Épaisseur', '400');
          this._text('header.letter_spacing', 'Espacement', 'clamp(1px, 0.5cqi, 3px)');
          this._toggle('header.uppercase', 'Majuscules', true);
          this._toggle('header.italic', 'Italique', false);
          this._color('header.color', 'Couleur titre', 'var(--primary-color)', 'défaut : couleur primaire — ex rgb(var(--rgb-lavande))');
          this._color('header.icon_color', "Couleur de l'icône", 'défaut : couleur du titre');
          this._text('header.icon_size', "Taille de l'icône", 'défaut : taille du titre');
        });
        this._group('Glow & gradient', false, () => {
          this._toggle('header.glow', 'Glow du titre');
          this._text('header.glow_size', 'Taille du glow', '12');
          this._color('header.glow_color', 'Couleur du glow', 'var(--primary-color)');
          this._toggle('header.gradient', 'Titre en dégradé');
          this._color('header.gradient_from', 'Dégradé — départ', 'var(--primary-color)');
          this._color('header.gradient_to', 'Dégradé — arrivée', 'var(--accent-color)');
          this._text('header.title_shadow', 'Text-shadow', '0 0 6px ...');
          this._toggle('header.flicker', 'Scintillement du titre');
          this._hint('Mêmes réglages que la neon-entities-card. Text-shadow, si renseigné, remplace le glow.');
        });
      });

      this._group('Capteurs', false, () => {
        this._entity('humidity_entity', 'Entité humidité', 'sensor');
        this._hint("Facultatif — sinon current_humidity de l'entité climate");
        this._entity('power_entity', 'Entité puissance', 'sensor');
        this._hint("Facultatif — anime le flux d'air seulement si puissance ≥ seuil (sinon basé sur le mode seul)");
        this._text('power_threshold', 'Seuil puissance (W)', '10');
        this._toggle('show_wind', 'Animation air', true);
      });

      this._group('Flux d\'air (WebGL)', false, () => {
        this._select('flow_quality', 'Qualité', [
          ['auto',  'Auto — léger sur écran dense (recommandé)'],
          ['full',  'Complet — canvas jusqu\'à 2×'],
          ['light', 'Léger — canvas 1×, moins gourmand'],
          ['off',   'Désactivé — aucune animation'],
        ], 'auto', 'Sur mobile (écran dense), « léger » rend le flux PLUS visible et ~7× moins coûteux : ' +
                   'à 2× la même matière est diluée sur 4× plus de pixels. L\'animation se met aussi en ' +
                   'veille dès que la card sort de l\'écran.');
        this._group('Réglages fins du flux (19 paramètres)', false, () => {
          this._hint('Double-clic sur une valeur pour revenir au défaut.');
          FLOW_META.forEach(([k, min, max, step, dec, note]) => {
            this._slider('flow_' + k, k, min, max, step, dec, FLOW_DEFAULTS[k], note);
          });
        });
      });

      this._group('Couleurs', false, () => {
        this._group('Boutons mode', false, () => {
          this._color('color_off', 'OFF', MODE_DEFAULTS.off);
          this._color('color_heat', 'HEAT', MODE_DEFAULTS.heat);
          this._color('color_cool', 'COOL', MODE_DEFAULTS.cool);
          this._color('color_dry', 'DRY', MODE_DEFAULTS.dry);
          this._color('color_fan', 'FAN ONLY', MODE_DEFAULTS.fan_only);
          this._color('color_fan_btn', 'FAN (bouton cycle)', '#00FFAA');
        });
        this._group('Réglette de consigne', false, () => {
          this._hint('Double-clic sur une valeur pour revenir au défaut.');
          this._slider('knob_size',   'Taille du bouton (px)',   20, 48, 1,    0, KNOB_DEFAULTS.knob_size);
          this._slider('knob_wave',   'Onde au relâché (×)',     1.2, 4, 0.1,  1, KNOB_DEFAULTS.knob_wave);
          this._slider('hotel_glow',  'Halo',                    0, 1.5, 0.05, 2, KNOB_DEFAULTS.hotel_glow);
          this._slider('hotel_ticks', 'Graduations (opacité)',   0, 1, 0.05,   2, KNOB_DEFAULTS.hotel_ticks);
          this._color('hotel_cold', 'Bout froid (16°)', KNOB_DEFAULTS.hotel_cold);
          this._color('hotel_hot',  'Bout chaud (26° et MAX)', KNOB_DEFAULTS.hotel_hot);
          this._color('color_pill', 'Pilule (entités à 2 consignes)', PILL_DEFAULT);
        });
        this._group('Display AC', false, () => {
          this._color('color_display', 'Dot-matrix / display', '#00fff9');
          this._toggle('neon_display_glow', 'Triple neon glow', true);
        });
        this._group('Boutons machine (ventilation / volet)', false, () => {
          this._hint('Gaz rares & radiations — la teinte monte avec le réglage');
          this._color('color_fan_lo',   'Ventilation — mini',  COLOR_DEFAULTS.color_fan_lo);
          this._color('color_fan_hi',   'Ventilation — maxi',  COLOR_DEFAULTS.color_fan_hi);
          this._color('color_swing_lo', 'Volet — fermé',       COLOR_DEFAULTS.color_swing_lo);
          this._color('color_swing_hi', 'Volet — grand ouvert', COLOR_DEFAULTS.color_swing_hi);
        });
      });
    }

    /* ── Socle éditeur (ex-neon-climate-card-editor) ──
     * Rapatrié de neon-climate-card.js : cette card est AUTONOME,
     * elle n'hérite plus de l'ancienne card CSS. */
    constructor() { super(); this._config = {}; this._hass = null; this._rendered = false; }
    /* HA appelle .setConfig() sur l'élément retourné par getConfigElement() — sans cet alias
     * public, _setConfigBase() ne se déclenche jamais et l'éditeur reste vide, sans erreur
     * console. */
    setConfig(c) { this._setConfigBase(c); }
    disconnectedCallback() { this._disconnectedBase(); }
    _setConfigBase(c) {
      this._config = { ...(c || {}) };
      if (!this._rendered) { this._rendered = true; this._render(); }
      else this._syncValues();
    }
    set hass(h) { this._hass = h; if (_setLang(h, this) && this._rendered) this._render(); this._fillDatalists(); }   // JAMAIS de render ici
    _disconnectedBase() { this._rendered = false; }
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
          if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = /^\d+$/.test(parts[i + 1]) ? [] : {};
          o = o[parts[i]];
        }
        const last = parts[parts.length - 1];
        if (empty) delete o[last]; else o[last] = value;
        if (Array.isArray(this._config[parts[0]])) {
          /* liste : trous comblés par {}, éléments vides de queue retirés */
          const arr = this._config[parts[0]];
          for (let k = 0; k < arr.length; k++) if (!arr[k]) arr[k] = {};
          while (arr.length && !Object.keys(arr[arr.length - 1]).length) arr.pop();
          if (!arr.length) delete this._config[parts[0]];
        } else {
          const parent = parts.slice(0, -1).reduce((a, k) => a && a[k], this._config);
          if (parent && typeof parent === 'object' && !Object.keys(parent).length) delete this._config[parts[0]];
        }
      } else if (empty) { delete this._config[key]; }
      else { this._config[key] = value; }
      this.dispatchEvent(new CustomEvent('config-changed',
        { detail: { config: { ...this._config } }, bubbles: true, composed: true }));
    }
    _syncValues() {
      const active = this.querySelector(':focus') || document.activeElement;
      this.querySelectorAll('[data-key]').forEach(el => {
        if (el === active) return;
        const v = this._read(el.dataset.key);
        if (el.type === 'checkbox') el.checked = el.dataset.defaultOn ? (v !== false) : !!v;
        else {
          el.value = (v == null ? '' : v);
          if (el._pick) el._pick.value = this._toHex(el.value) || (el._cssDefault ? this._resolveColor(el._cssDefault) : null) || '#6200EA';
        }
      });
      this._bindIconPreviews(true);
    }
    // Titre de section fixe (non repliable) — repère visuel plat, comme sur les autres cards néon.
    _section(t) {
      this._target = null; // les sections top-level reviennent s'ancrer directement sur `this`
      const d = document.createElement('div'); d.className = 'sec'; d.textContent = _t(t); this.appendChild(d);
      return d;
    }
    // Sous-groupe repliable (pattern storey-battery-card-gl.js / neon-solar-production-card.js) —
    // ha-expansion-panel natif HA. buildFn() ré-ancre les helpers dessus via _target, puis restaure
    // l'ancrage précédent (permet d'imbrer, même si on ne l'utilise pas ici).
    _group(title, expanded, buildFn) {
      const panel = document.createElement('ha-expansion-panel');
      panel.outlined = true;
      panel.header = _t(title);
      if (expanded) panel.expanded = true;
      (this._target || this).appendChild(panel);
      const prevTarget = this._target;
      this._target = panel;
      buildFn();
      this._target = prevTarget;
      return panel;
    }
    _hint(t) { const d = document.createElement('div'); d.className = 'hint'; d.textContent = _t(t); (this._target || this).appendChild(d); return d; }
    _text(key, label, ph = '') {
      const w = this._row(_t(label)).wrap;
      const inp = document.createElement('input');
      inp.type = 'text'; inp.placeholder = _t(ph); inp.dataset.key = key; inp.value = this._read(key) ?? '';
      inp.addEventListener('input', () => this._set(key, inp.value));
      w.appendChild(inp); return inp;
    }
    _toggle(key, label, defaultOn = false) {
      const w = this._row(_t(label)).wrap;
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.dataset.key = key;
      if (defaultOn) cb.dataset.defaultOn = '1';
      const v = this._read(key); cb.checked = defaultOn ? (v !== false) : !!v;
      cb.style.cssText = 'width:38px;height:20px;cursor:pointer;accent-color:var(--primary-color);flex:none;';
      cb.addEventListener('change', () => this._set(key, cb.checked));
      w.appendChild(cb); return cb;
    }
    _color(key, label, cssDefault = null, ph = 'ex: #FF3366 / rgb(var(--rgb-lavande)) / var(--primary-color)') {
      const w = this._row(_t(label)).wrap;
      const box = document.createElement('div'); box.className = 'color-row';
      const txt = document.createElement('input'); txt.type = 'text'; txt.placeholder = _t(ph); txt.dataset.key = key; txt.value = this._read(key) ?? '';
      const pick = document.createElement('input'); pick.type = 'color';
      txt._pick = pick; txt._cssDefault = cssDefault;
      const refresh = () => { pick.value = this._toHex(txt.value) || (cssDefault ? this._resolveColor(cssDefault) : null) || '#6200EA'; };
      txt.addEventListener('input', () => { this._set(key, txt.value); refresh(); });
      pick.addEventListener('input', () => { txt.value = pick.value; this._set(key, pick.value); });
      box.appendChild(txt); box.appendChild(pick); w.appendChild(box); refresh(); return txt;
    }
    _resolveColor(css) {
      try {
        const probe = document.createElement('span');
        probe.style.cssText = `color:${css};position:absolute;left:-9999px;top:-9999px`;
        this.appendChild(probe);
        const rgb = getComputedStyle(probe).color; probe.remove();
        const m = rgb.match(/(\d+),\s*(\d+),\s*(\d+)/);
        return m ? '#' + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('') : null;
      } catch { return null; }
    }
    _icon(key, label) {
      const w = this._row(`${_t(label)} — <a href="https://pictogrammers.com/library/mdi/" target="_blank" rel="noopener" class="mdi-link">${_t('parcourir')} ↗</a>`, true).wrap;
      const box = document.createElement('div'); box.className = 'icon-row';
      const inp = document.createElement('input'); inp.type = 'text'; inp.placeholder = 'mdi:home'; inp.dataset.key = key; inp.value = this._read(key) ?? '';
      const prev = document.createElement('div'); prev.className = 'icon-preview'; prev.dataset.preview = key;
      inp.addEventListener('input', () => this._set(key, inp.value));
      box.appendChild(inp); box.appendChild(prev); w.appendChild(box); return inp;
    }
    _entity(key, label, prefix = '') {
      const w = this._row(_t(label)).wrap;
      const inp = document.createElement('input'); inp.type = 'text'; inp.autocomplete = 'off';
      inp.placeholder = (prefix || 'domain') + '.…'; inp.dataset.key = key; inp.dataset.prefix = prefix;
      inp.setAttribute('list', `ncc-ent-${(prefix || 'all').replace(/[^a-z]/g, '')}`);
      inp.value = this._read(key) ?? '';
      inp.addEventListener('input', () => this._set(key, inp.value.trim()));
      w.appendChild(inp); return inp;
    }
    _row(labelHtml, isHtml = false) {
      const row = document.createElement('div'); row.className = 'row';
      const lbl = document.createElement('label');
      if (isHtml) lbl.innerHTML = labelHtml; else lbl.textContent = labelHtml;
      const wrap = document.createElement('div'); wrap.className = 'field-wrap';
      row.appendChild(lbl); row.appendChild(wrap); (this._target || this).appendChild(row);
      return { row, wrap };
    }
    _toHex(c) {
      if (!c) return null;
      if (/^#[0-9a-f]{6}$/i.test(c)) return c;
      const m = c.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i);
      return m ? '#' + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('') : null;
    }
    _bindIconPreviews(resyncOnly = false) {
      this.querySelectorAll('.icon-preview[data-preview]').forEach(prev => {
        const inp = this.querySelector(`input[data-key="${prev.dataset.preview}"]`);
        const upd = () => {
          const val = (inp && inp.value || '').trim();
          prev.innerHTML = '';
          if (/^mdi:[a-zA-Z0-9_-]+$/.test(val)) {
            const ico = document.createElement('ha-icon');
            ico.setAttribute('icon', val); ico.style.cssText = '--mdc-icon-size:20px';
            prev.appendChild(ico);
          }
        };
        if (!resyncOnly && inp && !inp._previewBound) { inp.addEventListener('input', upd); inp._previewBound = true; }
        upd();
      });
    }
    _fillDatalists() {
      if (!this._hass) return;
      this.querySelectorAll('input[data-prefix]').forEach(inp => {
        const id = inp.getAttribute('list'); if (!id) return;
        let dl = this.querySelector('#' + id);
        if (!dl) { dl = document.createElement('datalist'); dl.id = id; this.appendChild(dl); }
        const ids = Object.keys(this._hass.states).filter(e => e.startsWith(inp.dataset.prefix || '')).sort();
        if (dl.childElementCount === ids.length) return;
        dl.textContent = '';
        const frag = document.createDocumentFragment();
        ids.forEach(id2 => { const o = document.createElement('option'); o.value = id2;
          const fn = this._hass.states[id2].attributes?.friendly_name; if (fn && fn !== id2) o.label = fn; frag.appendChild(o); });
        dl.appendChild(frag);
      });
    }
    _css() {
      return `
        :host { display:block; padding:14px; font-family:var(--primary-font-family,Roboto,sans-serif); }
        neon-climate-card-webgl-editor { --ned-label:color-mix(in srgb,var(--primary-text-color) 82%,transparent); --ned-dim:color-mix(in srgb,var(--primary-text-color) 60%,transparent);
          --ned-accent:color-mix(in srgb,var(--primary-color) 55%,var(--primary-text-color)); --ned-line:color-mix(in srgb,var(--primary-color) 55%,transparent); }
        neon-climate-card-webgl-editor ha-expansion-panel { --outline-color:var(--ned-line); --expansion-panel-summary-padding:0 12px; color:var(--primary-text-color); }
        .sec { font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--ned-accent);margin:16px 0 6px;padding-bottom:4px;border-bottom:1px solid var(--ned-line); }
        .sec:first-child { margin-top:0; }
        ha-expansion-panel { display:block; margin:8px 0; --expansion-panel-content-padding:8px 12px 12px; }
        ha-expansion-panel .row:first-child { margin-top:2px; }
        .row { display:flex;align-items:center;gap:8px;margin-bottom:6px; }
        .row label { flex:0 0 160px;font-size:12px;color:var(--ned-label); }
        .row label .mdi-link { color:var(--ned-accent);font-size:9px;text-transform:none;letter-spacing:0; }
        .field-wrap { flex:1;min-width:0;display:flex; }
        input[type=text],input[type=number],select { flex:1;width:100%;padding:4px 8px;border:1px solid var(--ned-line);border-radius:4px;background:var(--card-background-color);color:var(--primary-text-color);font-size:12px;outline:none;box-sizing:border-box; }
        select { cursor:pointer; }
        input:focus,select:focus { box-shadow:0 0 0 1px var(--primary-color); }
        .color-row { display:flex;gap:8px;flex:1; }
        .color-row input[type=text] { flex:1; }
        .color-row input[type=color] { width:36px;height:28px;flex:none;padding:0;border:none;background:none;border-radius:4px;cursor:pointer; }
        .icon-row { display:flex;gap:8px;flex:1;align-items:center; }
        .icon-row input { flex:1; }
        .icon-preview { width:30px;height:28px;flex:none;display:flex;align-items:center;justify-content:center;border:1px solid var(--ned-line);border-radius:4px;color:var(--primary-text-color); }
        .hint { font-size:11px;color:var(--ned-dim);font-style:italic;margin:-2px 0 6px 168px; }
      `;
    }
    _render() {
      this.innerHTML = '';
      this._target = null;
      const st = document.createElement('style'); st.textContent = this._css(); this.appendChild(st);
      this._schema();
      this._fillDatalists();
      this._bindIconPreviews();
    }
  }

  customElements.define('neon-climate-card-webgl-editor', NeonClimateCardWebglEditor);
  // Une valeur de config interpolée dans un <style> ne doit pas pouvoir le refermer.
  function _nccCfgSafe(v, path) {
    if (typeof v === 'string') return v.replace(/<\/(style)/gi, '<\\/$1');
    if (!v || typeof v !== 'object') return v;
    const isArr = Array.isArray(v);
    let out = v;
    for (const k of Object.keys(v)) {
      const p = isArr ? path : (path ? path + '.' + k : k);
      const nv = _nccCfgSafe(v[k], p);
      if (nv !== v[k]) {
        if (out === v) out = isArr ? v.slice() : { ...v };
        out[k] = nv;
      }
    }
    return out;
  }
  {
    const _setCfg = NeonClimateCardWebgl.prototype.setConfig;
    NeonClimateCardWebgl.prototype.setConfig = function (c) { return _setCfg.call(this, _nccCfgSafe(c, '')); };
  }
  customElements.define('neon-climate-card-webgl', NeonClimateCardWebgl);

  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'neon-climate-card-webgl',
    name: 'Neon Climate Card (WebGL)',
    description: 'Neo Tokyo AC — airflow rendered by a real fluid solver',
    preview: true,
  });

  console.info('%c NEON-CLIMATE-CARD-WEBGL %c v' + CARD_VERSION + ' ',
               'background:#00D4FF;color:#000;font-weight:700',
               'background:#9D00FF;color:#fff');
})();
