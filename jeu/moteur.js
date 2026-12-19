/* ==========================================================
   moteur.js : tuiles, physique, Hallucinations et Fenêtre de contexte
   du Labyrinthe du code (la génération vit dans generation.js).

   Script classique, pas module ES : index.html le charge par
   <script src="moteur.js">, ce qui reste ouvrable en file://
   (un module ES y serait bloqué par le navigateur).
   Il n'expose qu'un objet global, LabyMoteur. Rien ici ne touche
   au DOM ni au canvas : le test vitest (interface/src/tests/
   moteur.test.ts) le charge hors navigateur et rejoue la physique
   pour prouver que chaque niveau se termine.
   ========================================================== */
(function (global) {
  'use strict';

  const TILE = 48;
  // LEURRE : une Hallucination. Solide et identique à la roche, jusqu'à ce
  // qu'on marche dessus ; il tremble alors, puis s'effondre (en trou ou en vide).
  const SOLIDE = 0, VIDE = 1, ECHELLE = 2, TROU = 3, LEURRE = 4;
  const GRAVITE = 2400, SAUT = 780, VITESSE = 265, VITESSE_ECHELLE = 210;
  const NIVEAU_FENETRE = 1;        // dès le niveau 1 (décision du 2026-12-04, J7), donc bien avant le pouvoir Plan
  const NIVEAU_HALLUCINATION = 3;

  /** Tuile qui porte le joueur : la roche, et le leurre tant qu'il tient. */
  const estSolide = (t) => t === SOLIDE || t === LEURRE;

  /* ========== Hallucinations ==========
     Un leurre ne se trahit qu'à l'usage : Vision et Plan le dessinent comme
     de la roche. Poser le pied dessus lance son tremblement ; à la fin,
     toutes ses cases deviennent trou ou vide, que le joueur soit encore là
     ou non. Rien ne le reconstruit. */

  const TREMBLEMENT = 1; // s, de la première foulée à l'effondrement (réglé par Antonin, 2026-12-04)

  /** Copie du niveau où chaque leurre est déjà effondré : ce que juge le solveur. */
  function sansLeurres(niv) {
    const grille = niv.grille.map((l) => l.slice());
    for (const l of niv.leurres || []) for (const k of l.cases) grille[k.r][k.c] = l.devient;
    return { ...niv, grille, leurres: [] };
  }

  /** Lance le tremblement des leurres sur lesquels le joueur se tient. */
  function foulerLeurres(j, niv, duree = TREMBLEMENT) {
    if (!j.auSol) return;
    const r = Math.round((j.y + j.h) / TILE);
    const c0 = Math.floor(j.x / TILE), c1 = Math.floor((j.x + j.w - EPS) / TILE);
    for (const l of niv.leurres || []) {
      if (l.minuteur >= 0 || l.tombe) continue;
      if (l.cases.some((k) => k.r === r && k.c >= c0 && k.c <= c1)) l.minuteur = duree;
    }
  }

  /** Fait avancer les tremblements ; renvoie les leurres qui viennent de s'effondrer. */
  function majLeurres(niv, dt) {
    const effondres = [];
    for (const l of niv.leurres || []) {
      if (l.minuteur < 0 || l.tombe) continue;
      l.minuteur -= dt;
      if (l.minuteur > 0) continue;
      l.tombe = true;
      for (const k of l.cases) niv.grille[k.r][k.c] = l.devient;
      effondres.push(l);
    }
    return effondres;
  }

  /* ========== Fenêtre de contexte ==========
     Un chrono, puis un front qui balaie le niveau de gauche à droite : ce
     qui sort de la fenêtre est oublié, le joueur rattrapé meurt. Le délai
     dépend des pouvoirs, pas du niveau (décision du 2026-12-04, J7, après
     le premier relevé, puis recalé le 2026-12-09 et le 2026-12-10) : 5 s sans
     pouvoir, 15 s avec Plan (la mémoire écrite) ou Compagnon (un agent qui
     travaille à côté), 45 s avec les deux. Le front avance à `fraction` de la
     vitesse de course (0,46, recalé +15 %, +5 %, +5 %, +10 % puis +10 % le 2026-12-10). */

  const FENETRE = Object.freeze({ paliers: Object.freeze([5, 15, 45]), fraction: 0.46 });
  const POUVOIRS_FENETRE = Object.freeze(['plan', 'compagnon']);

  /** Délai avant le front (s) selon le nombre de pouvoirs de POUVOIRS_FENETRE acquis. */
  function delaiFenetre(pouvoirs) {
    const n = POUVOIRS_FENETRE.filter((nom) => pouvoirs.includes(nom)).length;
    return FENETRE.paliers[n];
  }

  /** Paramètres du front pour le niveau n, ou null avant NIVEAU_FENETRE. */
  function reglerFenetre(n, pouvoirs, fraction = FENETRE.fraction) {
    if (n < NIVEAU_FENETRE) return null;
    return { delai: delaiFenetre(pouvoirs), vitesse: fraction * VITESSE };
  }

  /* Munitions (J7) : chaque disquette ramassée en donne 3 ; le tir du
     pouvoir Projectile et chaque frappe du drone de Compagnon en coûtent
     une, dans la même réserve. 0 au départ, gardée d'un niveau à l'autre. */
  const MUNITIONS_PAR_DISQUETTE = 3;

  /**
   * Vrai si le segment (x0, y0) → (x1, y1), en pixels, ne traverse aucune
   * case solide (roche, leurre qui tient). Sondé tous les quarts de tuile :
   * le drone de Compagnon ne tire que sur un ennemi qu'il voit.
   */
  function ligneDeVue(niv, x0, y0, x1, y1) {
    const pas = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (TILE / 4)));
    for (let i = 1; i < pas; i++) {
      const x = x0 + ((x1 - x0) * i) / pas, y = y0 + ((y1 - y0) * i) / pas;
      if (estSolide(tuileCode(niv, Math.floor(x / TILE), Math.floor(y / TILE)))) return false;
    }
    return true;
  }

  /** Abscisse du front (px) au temps t du niveau, ou null tant que le chrono court. */
  function positionFront(fenetre, t) {
    if (!fenetre || t < fenetre.delai) return null;
    return (t - fenetre.delai) * fenetre.vitesse;
  }

  /* ========== Physique du joueur ==========
     Saut à la manière de monster_tamer : hauteur fixe (relâcher la touche
     ne l'écourte pas), suspension au sommet, inertie horizontale en l'air
     (on accélère vers la direction tenue, jusqu'à la vitesse de course, et
     on freine quand on lâche). Au sol, la course reste instantanée : un
     labyrinthe demande de la précision.
     Échelles : on s'y accroche avec ↑ ou ↓, on y reste figé quand on lâche,
     on en sort par ← →. Le sommet d'une échelle est une plateforme à sens
     unique, à fleur du sol de l'étage : on marche dessus, ↓ la traverse. */

  const SUSPENSION_SEUIL = 110;   // |vy| sous lequel la gravité faiblit (sommet du saut)
  const SUSPENSION_GRAVITE = 0.45;
  const ACCEL_AIR = 1700;         // px/s², ← → tenus en vol
  const FREIN_AIR = 1100;         // px/s², rien de tenu en vol
  const CHUTE_MAX = 900;          // px/s : 15 px par sous-pas, moins qu'une tuile
  const PAS_MAX = 1 / 60;         // sous-pas : aucune dalle traversée, même à 10 images/s
  const TAMPON_SAUT = 0.14;       // appui de saut retenu un instant avant l'atterrissage
  const COYOTE = 0.12;            // saut encore permis juste après avoir quitté un bord
  const EPS = 0.001;              // bord droit et bas exclus des collisions

  /** Code de la tuile (c, r) ; hors carte = roche. */
  function tuileCode(niv, c, r) {
    return r < 0 || r >= niv.rows || c < 0 || c >= niv.cols ? SOLIDE : niv.grille[r][c];
  }

  /** Sommet d'échelle : une échelle sans échelle au-dessus (plateforme à sens unique). */
  function estSommetEchelle(niv, c, r) {
    return tuileCode(niv, c, r) === ECHELLE && tuileCode(niv, c, r - 1) !== ECHELLE;
  }

  /**
   * Le rectangle (x, y, w, h) touche-t-il une tuile qui vérifie `predicat` ?
   * Bords droit et bas exclus (x + w - 1), avec un pixel de tolérance :
   * un joueur posé à côté d'un trou, ou à demi au-dessus, ne meurt pas.
   */
  function rectToucheCellule(niv, x, y, w, h, predicat) {
    const c0 = Math.floor(x / TILE), c1 = Math.floor((x + w - 1) / TILE);
    const r0 = Math.floor(y / TILE), r1 = Math.floor((y + h - 1) / TILE);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (predicat(tuileCode(niv, c, r))) return true;
    return false;
  }

  function nouveauJoueur() {
    return {
      x: 0, y: 0, vx: 0, vy: 0, w: 30, h: 42, auSol: false, surEchelle: false, face: 1,
      invulnerable: 0, coyote: 0, tamponSaut: 0, monterAvant: false,
    };
  }

  /** Pose le joueur sur la case de départ, immobile. */
  function placerAuDepart(j, niv) {
    j.x = (niv.spawn.c + 0.15) * TILE;
    j.y = (niv.spawn.r + 1) * TILE - j.h;
    j.vx = 0; j.vy = 0; j.auSol = false; j.surEchelle = false;
    j.coyote = 0; j.tamponSaut = 0; j.monterAvant = false;
  }

  const colonneCentre = (j) => Math.floor((j.x + j.w / 2) / TILE);
  const rangeeHaut = (j) => Math.floor(j.y / TILE);
  const rangeeBas = (j) => Math.floor((j.y + j.h - EPS) / TILE);

  /** Une échelle traverse-t-elle le corps du joueur, dans sa colonne centrale ? */
  function echelleAuCorps(j, niv) {
    const c = colonneCentre(j);
    for (let r = rangeeHaut(j); r <= rangeeBas(j); r++) if (tuileCode(niv, c, r) === ECHELLE) return true;
    return false;
  }

  /** Le joueur se tient-il debout sur un sommet d'échelle ? */
  function surSommetEchelle(j, niv) {
    const r = Math.round((j.y + j.h) / TILE);
    return Math.abs(j.y + j.h - r * TILE) < 0.5 && estSommetEchelle(niv, colonneCentre(j), r);
  }

  function accrocher(j) {
    j.surEchelle = true;
    j.x = colonneCentre(j) * TILE + (TILE - j.w) / 2;
    j.vx = 0; j.vy = 0;
  }

  /**
   * Déplace le joueur sur un axe et le repousse hors de la roche. Vers le bas,
   * un sommet d'échelle porte aussi le joueur, sauf s'il est accroché à
   * l'échelle (c'est ainsi que ↓ la traverse).
   */
  function deplacer(j, niv, axe, delta) {
    if (delta === 0) return;
    const basAvant = j.y + j.h;
    if (axe === 'x') j.x += delta; else j.y += delta;
    const c0 = Math.floor(j.x / TILE), c1 = Math.floor((j.x + j.w - EPS) / TILE);
    const r0 = rangeeHaut(j), r1 = rangeeBas(j);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (!estSolide(tuileCode(niv, c, r))) continue;
      if (axe === 'x') {
        j.x = delta > 0 ? c * TILE - j.w : (c + 1) * TILE;
        j.vx = 0;
      } else {
        if (delta > 0) { j.y = r * TILE - j.h; j.auSol = true; j.coyote = COYOTE; }
        else j.y = (r + 1) * TILE;
        j.vy = 0;
      }
      return;
    }
    if (axe !== 'y' || delta < 0 || j.surEchelle) return;
    const dessus = r1 * TILE; // bord haut de la rangée où sont arrivés les pieds
    if (basAvant > dessus + 0.01 || j.y + j.h <= dessus) return;
    for (let c = c0; c <= c1; c++) {
      if (!estSommetEchelle(niv, c, r1)) continue;
      j.y = dessus - j.h; j.vy = 0; j.auSol = true; j.coyote = COYOTE;
      return;
    }
  }

  /** Un sous-pas de physique (dt ≤ PAS_MAX). */
  function pasJoueur(j, entrees, dt, niv, appuiHaut) {
    if (j.coyote > 0) j.coyote -= dt;
    if (j.tamponSaut > 0) j.tamponSaut -= dt;
    const etaitAuSol = j.auSol;
    const sens = (entrees.droite ? 1 : 0) - (entrees.gauche ? 1 : 0);
    if (sens !== 0) j.face = sens;
    const vertical = entrees.monter || entrees.descendre;

    // S'accrocher à une échelle, la quitter.
    if (!j.surEchelle) {
      if (entrees.monter && echelleAuCorps(j, niv)) accrocher(j);
      else if (entrees.descendre && etaitAuSol && surSommetEchelle(j, niv)) accrocher(j);
    } else if (sens !== 0 && !vertical) {
      j.surEchelle = false; // sortie latérale
    }
    // ↑ fait sauter quand aucune échelle n'est à portée (un appui, pas un maintien).
    if (appuiHaut && !j.surEchelle && !echelleAuCorps(j, niv)) j.tamponSaut = TAMPON_SAUT;

    // Saut, depuis le sol, le temps de coyote ou une échelle.
    if (j.tamponSaut > 0 && (etaitAuSol || j.coyote > 0 || j.surEchelle)) {
      j.vy = -SAUT;
      j.surEchelle = false;
      j.tamponSaut = 0;
      j.coyote = 0;
      if (j.vx === 0) j.vx = sens * VITESSE;
    }

    j.auSol = false;
    if (j.surEchelle) {
      j.vx = 0;
      j.vy = entrees.monter ? -VITESSE_ECHELLE : entrees.descendre ? VITESSE_ECHELLE : 0;
      deplacer(j, niv, 'y', j.vy * dt);
      if (j.vy < 0 && !echelleAuCorps(j, niv)) {
        // Les pieds ont dépassé le sommet : on se pose dessus.
        j.y = (rangeeBas(j) + 1) * TILE - j.h;
        j.surEchelle = false; j.auSol = true; j.vy = 0; j.coyote = COYOTE;
      } else if (!echelleAuCorps(j, niv)) {
        j.surEchelle = false; // plus d'échelle sous le joueur : il tombe
      }
      return rectToucheCellule(niv, j.x, j.y, j.w, j.h, (t) => t === TROU);
    }

    // Horizontal : instantané au sol, avec inertie en l'air.
    if (etaitAuSol) j.vx = sens * VITESSE;
    else if (sens !== 0) j.vx = Math.max(-VITESSE, Math.min(VITESSE, j.vx + sens * ACCEL_AIR * dt));
    else j.vx = Math.sign(j.vx) * Math.max(0, Math.abs(j.vx) - FREIN_AIR * dt);

    // Vertical : gravité, plus faible au sommet du saut ; chute plafonnée.
    const g = Math.abs(j.vy) < SUSPENSION_SEUIL && !etaitAuSol ? GRAVITE * SUSPENSION_GRAVITE : GRAVITE;
    j.vy = Math.min(CHUTE_MAX, j.vy + g * dt);

    deplacer(j, niv, 'x', j.vx * dt);
    deplacer(j, niv, 'y', j.vy * dt);
    return rectToucheCellule(niv, j.x, j.y, j.w, j.h, (t) => t === TROU);
  }

  /**
   * Avance le joueur de `dt` secondes, découpées en sous-pas d'au plus 1/60 s.
   * `entrees` = { gauche, droite, monter, descendre } (touches tenues) ;
   * Espace se signale à part, en posant j.tamponSaut = TAMPON_SAUT.
   * Renvoie true si le joueur touche un trou (mort), false sinon.
   */
  function avancerJoueur(j, entrees, dt, niv) {
    const n = Math.max(1, Math.ceil(dt / PAS_MAX - 1e-9));
    let appuiHaut = entrees.monter && !j.monterAvant;
    j.monterAvant = entrees.monter;
    for (let i = 0; i < n; i++) {
      if (pasJoueur(j, entrees, dt / n, niv, appuiHaut)) return true;
      appuiHaut = false;
    }
    return false;
  }

  /** Le joueur touche-t-il la porte PUBLIER ? */
  function touchePorte(j, niv) {
    const p = niv.sortie;
    return j.x + j.w > p.c * TILE && j.x < (p.c + 1) * TILE &&
      j.y + j.h > p.r * TILE && j.y < (p.r + 1) * TILE;
  }

  /** Le joueur touche-t-il l'ennemi `e` ? (même boîte que le contact en jeu) */
  function toucheEnnemi(j, e) {
    return j.x < e.x + 17 && j.x + j.w > e.x - 17 && j.y < e.y && j.y + j.h > e.y - TILE * 0.75;
  }

  global.LabyMoteur = Object.freeze({
    TILE, SOLIDE, VIDE, ECHELLE, TROU, LEURRE,
    GRAVITE, SAUT, VITESSE, VITESSE_ECHELLE, CHUTE_MAX, TAMPON_SAUT,
    NIVEAU_FENETRE, NIVEAU_HALLUCINATION, TREMBLEMENT, FENETRE,
    tuileCode, estSolide, estSommetEchelle, rectToucheCellule, nouveauJoueur, placerAuDepart,
    avancerJoueur, touchePorte, toucheEnnemi,
    sansLeurres, foulerLeurres, majLeurres, reglerFenetre, delaiFenetre, positionFront, MUNITIONS_PAR_DISQUETTE, ligneDeVue,
  });
})(globalThis);
