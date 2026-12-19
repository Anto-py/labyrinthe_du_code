/* ==========================================================
   decor.js : l'habillage du Labyrinthe du code (J4), direction
   « salle des machines sur carte mère ». Murs en plaques de
   circuit bordées de laiton, pistes de cuivre qui luisent près du
   joueur, fond de baies, tubes à vide et écran ambré, échelles de
   laiton, trous en courts-circuits, porte PUBLIER en écran
   cathodique, disquettes.

   Script classique chargé par index.html après moteur.js, dont il
   lit l'objet LabyMoteur ; il expose LabyDecor. Les cases de roche
   sont dessinées une seule fois, au premier rendu, dans une planche
   de vignettes (atlas) : chaque image ne fait ensuite que recopier
   des vignettes, ce qui tient 60 images par seconde.

   Règle des Hallucinations : un leurre reçoit exactement la vignette
   de la roche (même bordure, même motif). La partie pure de ce
   fichier (hacher, masqueBords, cleTuile) ne touche pas au DOM : le
   test vitest (interface/src/tests/decor.test.ts) le vérifie hors
   navigateur sur des niveaux générés.
   ========================================================== */
(function (global) {
  'use strict';

  const M = global.LabyMoteur;
  const { TILE, TROU, VIDE } = M;

  const PALETTE = Object.freeze({
    nuit: '#060d0a',
    circuit: '#0d3524', circuitClair: '#145238', circuitSombre: '#07231a',
    laiton: '#c9a24a', laitonClair: '#f0d385', laitonSombre: '#6e5118',
    cuivre: '#6a4426', cuivreVif: '#ffb46b', etain: '#8c8360',
    ambre: '#ffb000', ambreDoux: '#ffcf70',
    phosphore: '#7ee0a3', arc: '#9fe6ff', danger: '#ff5a6e',
  });

  /* ---------- Partie pure : quelle vignette pour quelle case ---------- */

  /** Mélange d'entiers : même case, même tirage, à chaque image (pas de scintillement). */
  function hacher(a, b) {
    let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }

  /** Bords d'une case pleine qui donnent sur l'air : 1 dessus, 2 droite, 4 dessous, 8 gauche. */
  function masqueBords(niv, c, r) {
    const plein = (cc, rr) => M.estSolide(M.tuileCode(niv, cc, rr));
    return (plein(c, r - 1) ? 0 : 1) | (plein(c + 1, r) ? 0 : 2) |
      (plein(c, r + 1) ? 0 : 4) | (plein(c - 1, r) ? 0 : 8);
  }

  // Motifs de circuit imprimé, coordonnées dans la case (8 à 40 : la bordure de laiton ne les couvre jamais).
  // Pistes à angles de 45°, comme sur une vraie carte, terminées par des pastilles d'étain.
  // Près de la moitié des plaques restent nues : un motif sur chaque case faisait papier peint.
  const MOTIFS = [
    { pistes: [[[9, 16], [25, 16], [33, 24], [39, 24]]], vias: [[16, 34]] },
    { pistes: [[[12, 39], [12, 27], [20, 19], [38, 19]], [[22, 36], [38, 36]]] },
    { pistes: [[[9, 27], [39, 27]], [[9, 34], [26, 34], [32, 40]]] },
    { puce: [18, 14, 12, 20], pistes: [[[9, 18], [18, 18]], [[30, 30], [39, 30]]] },
    { pistes: [[[30, 10], [30, 21], [21, 30], [9, 30]]], vias: [[38, 38], [38, 13]] },
    { vias: [[15, 22], [24, 22], [33, 22]], texte: 'R12' },
    { pistes: [[[9, 22], [39, 22]]] },
    { vias: [[30, 30]] },
    {}, {}, {}, {},
  ];
  const NB_MOTIFS = MOTIFS.length;
  const motifDe = (c, r) => hacher(c, r) % NB_MOTIFS;

  /**
   * Vignette d'une case : index dans la planche (masque × motif), null si la
   * case n'est pas pleine. Le leurre compte comme plein : il reçoit la clé de la roche.
   */
  function cleTuile(niv, c, r) {
    if (!M.estSolide(M.tuileCode(niv, c, r))) return null;
    return masqueBords(niv, c, r) * NB_MOTIFS + motifDe(c, r);
  }

  /* ---------- Planches de vignettes (navigateur seulement) ---------- */

  let planches = null;
  let motifFond = null, contexteFond = null;

  function toile(l, h) {
    const t = document.createElement('canvas');
    t.width = l; t.height = h;
    return t;
  }

  function pastille(g, x, y, couleur) {
    g.fillStyle = couleur;
    g.beginPath(); g.arc(x, y, 2.8, 0, Math.PI * 2); g.fill();
    g.fillStyle = PALETTE.circuitSombre;
    g.beginPath(); g.arc(x, y, 1.1, 0, Math.PI * 2); g.fill();
  }

  function rivet(g, x, y) {
    g.fillStyle = PALETTE.laitonSombre;
    g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = PALETTE.laitonClair;
    g.fillRect(x - 1, y - 1, 1, 1);
  }

  /** Pistes, vias et puce d'un motif ; `vif` : version lumineuse, pistes seules. */
  function dessinerMotif(g, ox, oy, motif, vif) {
    g.lineWidth = 2.5;
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = vif ? PALETTE.cuivreVif : PALETTE.cuivre;
    if (vif) { g.shadowColor = 'rgba(255,150,70,0.9)'; g.shadowBlur = 6; }
    for (const piste of motif.pistes || []) {
      g.beginPath();
      piste.forEach(([x, y], i) => (i ? g.lineTo(ox + x, oy + y) : g.moveTo(ox + x, oy + y)));
      g.stroke();
    }
    const couleurPastille = vif ? PALETTE.ambreDoux : PALETTE.etain;
    for (const piste of motif.pistes || []) {
      for (const [x, y] of [piste[0], piste[piste.length - 1]]) pastille(g, ox + x, oy + y, couleurPastille);
    }
    for (const [x, y] of motif.vias || []) pastille(g, ox + x, oy + y, couleurPastille);
    g.shadowBlur = 0;
    if (vif) return;
    if (motif.puce) {
      const [x, y, l, h] = motif.puce;
      g.fillStyle = PALETTE.etain;
      for (let k = y + 3; k < y + h - 1; k += 4) { g.fillRect(ox + x - 3, oy + k, 3, 1.5); g.fillRect(ox + x + l, oy + k, 3, 1.5); }
      g.fillStyle = '#111613';
      g.fillRect(ox + x, oy + y, l, h);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.beginPath(); g.arc(ox + x + 3, oy + y + 3, 1.3, 0, Math.PI * 2); g.fill();
    }
    if (motif.texte) {
      g.fillStyle = 'rgba(220,240,228,0.35)';
      g.font = '7px ui-monospace, Menlo, monospace';
      g.textAlign = 'left';
      g.fillText(motif.texte, ox + 12, oy + 36);
    }
  }

  /** Bordure de laiton sur chaque face qui donne sur l'air ; le dessus porte des rivets (c'est là qu'on marche). */
  function dessinerBords(g, ox, oy, m) {
    if (m & 4) {
      g.fillStyle = PALETTE.laitonSombre; g.fillRect(ox, oy + TILE - 3, TILE, 3);
      g.fillStyle = PALETTE.laiton; g.fillRect(ox, oy + TILE - 3, TILE, 1);
    }
    if (m & 8) {
      g.fillStyle = PALETTE.laiton; g.fillRect(ox, oy, 3, TILE);
      g.fillStyle = PALETTE.laitonClair; g.fillRect(ox, oy, 1, TILE);
    }
    if (m & 2) {
      g.fillStyle = PALETTE.laitonSombre; g.fillRect(ox + TILE - 3, oy, 3, TILE);
      g.fillStyle = PALETTE.laiton; g.fillRect(ox + TILE - 3, oy, 1, TILE);
    }
    if (m & 1) {
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(ox, oy + 6, TILE, 3);
      g.fillStyle = PALETTE.laiton; g.fillRect(ox, oy, TILE, 6);
      g.fillStyle = PALETTE.laitonClair; g.fillRect(ox, oy, TILE, 1);
      g.fillStyle = PALETTE.laitonSombre; g.fillRect(ox, oy + 5, TILE, 1);
      for (const x of [8, 24, 40]) rivet(g, ox + x, oy + 3);
    }
  }

  /** Planche des cases pleines : une colonne par motif, une rangée par masque de bords (16). */
  function plancheRoche() {
    const t = toile(NB_MOTIFS * TILE, 16 * TILE), g = t.getContext('2d');
    for (let m = 0; m < 16; m++) for (let k = 0; k < NB_MOTIFS; k++) {
      const ox = k * TILE, oy = m * TILE;
      g.fillStyle = PALETTE.circuit; g.fillRect(ox, oy, TILE, TILE);
      for (let i = 0; i < 7; i++) { // grain du vernis, fixe
        const h = hacher(k * 31 + i, m);
        g.fillStyle = i % 2 ? 'rgba(0,0,0,0.22)' : 'rgba(80,160,120,0.12)';
        g.fillRect(ox + (h % TILE), oy + ((h >>> 8) % TILE), 2, 1);
      }
      dessinerMotif(g, ox, oy, MOTIFS[k], false);
      dessinerBords(g, ox, oy, m);
    }
    return t;
  }

  /** Planche des pistes allumées, une case par motif, posée par-dessus la roche près du joueur. */
  function plancheLumiere() {
    const t = toile(NB_MOTIFS * TILE, TILE), g = t.getContext('2d');
    MOTIFS.forEach((motif, k) => dessinerMotif(g, k * TILE, 0, motif, true));
    return t;
  }

  /** Deux vignettes d'échelle de laiton : le corps, puis le sommet (planche à fleur du sol). */
  function plancheEchelles() {
    const t = toile(2 * TILE, TILE), g = t.getContext('2d');
    for (const sommet of [0, 1]) {
      const ox = sommet * TILE;
      for (const x of [10, TILE - 14]) {
        g.fillStyle = PALETTE.laitonSombre; g.fillRect(ox + x, 0, 4, TILE);
        g.fillStyle = PALETTE.laiton; g.fillRect(ox + x, 0, 3, TILE);
        g.fillStyle = PALETTE.laitonClair; g.fillRect(ox + x, 0, 1, TILE);
      }
      for (let y = 9; y < TILE; y += 12) {
        g.fillStyle = PALETTE.laitonSombre; g.fillRect(ox + 13, y + 2, TILE - 26, 1);
        g.fillStyle = PALETTE.laiton; g.fillRect(ox + 13, y, TILE - 26, 2);
      }
      if (sommet) {
        g.fillStyle = PALETTE.laiton; g.fillRect(ox, 0, TILE, 5);
        g.fillStyle = PALETTE.laitonClair; g.fillRect(ox, 0, TILE, 1);
        g.fillStyle = PALETTE.laitonSombre; g.fillRect(ox, 4, TILE, 1);
        for (const x of [6, TILE - 6]) rivet(g, ox + x, 2.5);
      }
    }
    return t;
  }

  /** Disquette 3,5 pouces, avec sa lueur verte, centrée dans une vignette de 32 px. */
  function plancheDisquette() {
    const t = toile(32, 32), g = t.getContext('2d');
    const lueur = g.createRadialGradient(16, 16, 2, 16, 16, 16);
    lueur.addColorStop(0, 'rgba(126,224,163,0.4)');
    lueur.addColorStop(1, 'rgba(126,224,163,0)');
    g.fillStyle = lueur; g.fillRect(0, 0, 32, 32);
    g.fillStyle = '#1f3a5c';
    g.beginPath(); g.moveTo(7, 7); g.lineTo(23, 7); g.lineTo(25, 9); g.lineTo(25, 25); g.lineTo(7, 25); g.closePath(); g.fill();
    g.fillStyle = '#c3c9d1'; g.fillRect(11, 7, 10, 7);           // volet métallique
    g.fillStyle = '#5a6470'; g.fillRect(17, 8, 2, 5);
    g.fillStyle = '#e9f5ec'; g.fillRect(10, 16, 12, 8);          // étiquette
    g.fillStyle = PALETTE.phosphore; g.fillRect(10, 16, 12, 2);
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(12, 20, 8, 1); g.fillRect(12, 22, 6, 1);
    return t;
  }

  /**
   * Fond qui se répète tous les 384 px, en deux moitiés différentes pour que la
   * répétition se voie moins : baie de serveurs, tubes à vide et écran ambré,
   * puis câbles pendants, manomètre et seconde baie. Voilé pour rester au fond.
   */
  function plancheFond() {
    const L = 384, H = 192;
    const t = toile(L, H), g = t.getContext('2d');
    g.fillStyle = '#09130f'; g.fillRect(0, 0, L, H);
    // Seconde moitié : baie étroite, manomètre de laiton, câbles qui pendent du plafond.
    g.fillStyle = '#16221c'; g.fillRect(204, 0, 5, H); g.fillRect(250, 0, 5, H);
    for (let y = 10; y < H; y += 26) {
      g.fillStyle = '#101b16'; g.fillRect(210, y, 39, 20);
      g.fillStyle = hacher(y, 11) % 3 ? 'rgba(126,224,163,0.45)' : 'rgba(255,176,0,0.55)';
      g.fillRect(215, y + 8, 3, 3);
      g.fillStyle = '#0a120e'; g.fillRect(224, y + 6, 20, 2); g.fillRect(224, y + 11, 20, 2);
    }
    g.strokeStyle = 'rgba(201,162,74,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.arc(310, 128, 17, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#16140c'; g.beginPath(); g.arc(310, 128, 15, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,207,112,0.5)'; g.lineWidth = 1;
    for (let k = 0; k <= 6; k++) {
      const a = Math.PI * (0.8 + k * 0.233);
      g.beginPath(); g.moveTo(310 + Math.cos(a) * 11, 128 + Math.sin(a) * 11); g.lineTo(310 + Math.cos(a) * 14, 128 + Math.sin(a) * 14); g.stroke();
    }
    g.strokeStyle = 'rgba(255,90,110,0.7)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(310, 128); g.lineTo(319, 120); g.stroke();
    for (const [x0, x1, creux, teinte] of [[266, 372, 70, '#1a2a22'], [280, 350, 46, '#22180f'], [300, 384, 92, '#14201a']]) {
      g.strokeStyle = teinte; g.lineWidth = 4;
      g.beginPath(); g.moveTo(x0, 0); g.bezierCurveTo(x0, creux, x1, creux, x1, 0); g.stroke();
    }
    // Première moitié.
    // Baie de serveurs
    for (const x of [6, 82]) {
      g.fillStyle = '#16221c'; g.fillRect(x, 0, 6, H);
      g.fillStyle = '#0b1210';
      for (let y = 0; y < H; y += 8) g.fillRect(x + 2, y + 3, 2, 2);
    }
    for (let y = 4; y < H; y += 20) {
      g.fillStyle = '#101b16'; g.fillRect(14, y, 66, 16);
      g.strokeStyle = '#1e2d25'; g.lineWidth = 1; g.strokeRect(14.5, y + 0.5, 65, 15);
      g.fillStyle = '#0a120e';
      for (let k = 0; k < 6; k++) g.fillRect(40 + k * 6, y + 5, 3, 6);
      const h = hacher(y, 7);
      g.fillStyle = h % 3 === 0 ? 'rgba(255,176,0,0.6)' : 'rgba(126,224,163,0.55)';
      g.fillRect(20, y + 6, 3, 3);
      if (h % 2) { g.fillStyle = 'rgba(126,224,163,0.35)'; g.fillRect(26, y + 6, 3, 3); }
    }
    // Tubes à vide
    for (let k = 0; k < 3; k++) {
      const x = 104 + k * 28, y = 20;
      const halo = g.createRadialGradient(x + 8, y + 32, 1, x + 8, y + 32, 18);
      halo.addColorStop(0, 'rgba(255,140,40,0.28)');
      halo.addColorStop(1, 'rgba(255,140,40,0)');
      g.fillStyle = halo; g.fillRect(x - 12, y + 10, 40, 44);
      g.strokeStyle = 'rgba(190,215,205,0.25)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x, y + 50); g.lineTo(x, y + 12); g.arc(x + 8, y + 12, 8, Math.PI, 0); g.lineTo(x + 16, y + 50); g.stroke();
      g.strokeStyle = 'rgba(255,170,80,0.65)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x + 5, y + 44); g.lineTo(x + 5, y + 26); g.lineTo(x + 8, y + 22); g.lineTo(x + 11, y + 26); g.lineTo(x + 11, y + 44); g.stroke();
      g.fillStyle = '#1d1a12'; g.fillRect(x - 3, y + 50, 22, 8);
    }
    // Écran cathodique ambré
    g.fillStyle = '#1b1810';
    g.beginPath(); g.roundRect(104, 104, 78, 62, 6); g.fill();
    g.fillStyle = '#140d02';
    g.beginPath(); g.roundRect(110, 110, 66, 46, 8); g.fill();
    for (let k = 0; k < 5; k++) {
      g.fillStyle = 'rgba(255,176,0,0.45)';
      g.fillRect(116, 117 + k * 7, 12 + (hacher(k, 3) % 40), 3);
    }
    g.fillStyle = 'rgba(0,0,0,0.3)';
    for (let y = 110; y < 156; y += 2) g.fillRect(110, y, 66, 1);
    // Voile : le fond reste au fond.
    g.fillStyle = 'rgba(4,8,6,0.5)'; g.fillRect(0, 0, L, H);
    return t;
  }

  function preparer() {
    if (!planches) {
      planches = {
        roche: plancheRoche(), lumiere: plancheLumiere(), echelles: plancheEchelles(),
        disquette: plancheDisquette(), fond: plancheFond(),
      };
    }
    return planches;
  }

  /* ---------- Dessin, en coordonnées du monde (caméra déjà appliquée) ---------- */

  /** Fond en parallaxe (moitié de la vitesse de la caméra), sur tout l'écran. */
  function fond(ctx, camera, largeur, hauteur) {
    const p = preparer();
    if (!motifFond || contexteFond !== ctx) { motifFond = ctx.createPattern(p.fond, 'repeat'); contexteFond = ctx; }
    motifFond.setTransform(new DOMMatrix([1, 0, 0, 1, camera.x * 0.5, camera.y * 0.5]));
    ctx.fillStyle = motifFond;
    ctx.fillRect(camera.x, camera.y, largeur, hauteur);
  }

  /** Case pleine (roche ou leurre) ; `dx` : décalage du tremblement d'un leurre foulé. */
  function roche(ctx, niv, c, r, dx) {
    const cle = cleTuile(niv, c, r);
    if (cle === null) return;
    const p = preparer();
    const k = cle % NB_MOTIFS, m = (cle - k) / NB_MOTIFS;
    ctx.drawImage(p.roche, k * TILE, m * TILE, TILE, TILE, c * TILE + dx, r * TILE, TILE, TILE);
  }

  /** Pistes de cuivre allumées autour du point (cx, cy), sur `portee` px, avec un léger souffle. */
  function lueurPistes(ctx, niv, cx, cy, portee, t, decalage) {
    const p = preparer();
    const souffle = 0.85 + 0.15 * Math.sin(t * 3);
    const c0 = Math.floor((cx - portee) / TILE), c1 = Math.floor((cx + portee) / TILE);
    const r0 = Math.floor((cy - portee) / TILE), r1 = Math.floor((cy + portee) / TILE);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (!M.estSolide(M.tuileCode(niv, c, r)) || r < 0 || c < 0 || r >= niv.rows || c >= niv.cols) continue;
      const d = Math.hypot((c + 0.5) * TILE - cx, (r + 0.5) * TILE - cy);
      const alpha = (1 - d / portee) * souffle;
      if (alpha <= 0) continue;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.drawImage(p.lumiere, motifDe(c, r) * TILE, 0, TILE, TILE, c * TILE + decalage(c, r), r * TILE, TILE, TILE);
    }
    ctx.globalAlpha = 1;
  }

  function echelle(ctx, niv, c, r) {
    const sommet = M.estSommetEchelle(niv, c, r) ? 1 : 0;
    ctx.drawImage(preparer().echelles, sommet * TILE, 0, TILE, TILE, c * TILE, r * TILE, TILE, TILE);
  }

  /**
   * Trou = court-circuit : pistes coupées sur les bords, arc électrique qui
   * crépite entre elles (sur la rangée du haut du trou), étincelles qui
   * tombent, braises rouges au fond pour dire « mortel ».
   */
  function trou(ctx, niv, c, r, t) {
    const x = c * TILE, y = r * TILE;
    ctx.fillStyle = '#030605';
    ctx.fillRect(x, y, TILE, TILE);
    const braises = ctx.createLinearGradient(0, y + TILE * 0.35, 0, y + TILE);
    braises.addColorStop(0, 'rgba(255,90,110,0)');
    braises.addColorStop(1, 'rgba(255,90,110,0.4)');
    ctx.fillStyle = braises;
    ctx.fillRect(x, y, TILE, TILE);
    if (M.tuileCode(niv, c, r - 1) === TROU) return; // l'arc ne court que sur la rangée du haut

    const ya = y + 12;
    const bordG = M.estSolide(M.tuileCode(niv, c - 1, r)), bordD = M.estSolide(M.tuileCode(niv, c + 1, r));
    const xa = bordG ? x + 9 : x, xb = bordD ? x + TILE - 9 : x + TILE;
    ctx.strokeStyle = PALETTE.cuivre; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath();
    if (bordG) { ctx.moveTo(x, ya); ctx.lineTo(xa, ya); }
    if (bordD) { ctx.moveTo(xb, ya); ctx.lineTo(x + TILE, ya); }
    ctx.stroke();
    ctx.fillStyle = '#2a1a10';
    if (bordG) { ctx.beginPath(); ctx.arc(xa, ya, 3, 0, Math.PI * 2); ctx.fill(); }
    if (bordD) { ctx.beginPath(); ctx.arc(xb, ya, 3, 0, Math.PI * 2); ctx.fill(); }

    const tic = Math.floor(t * 24);
    if (hacher(tic, c) % 10 < 7) { // l'arc saute une image sur trois en moyenne : il crépite
      const graine = hacher(c * 7 + r, tic);
      ctx.beginPath(); ctx.moveTo(xa, ya);
      for (let k = 1; k < 6; k++) ctx.lineTo(xa + (k * (xb - xa)) / 6, ya + (hacher(graine, k) % 17) - 8);
      ctx.lineTo(xb, ya);
      ctx.save();
      ctx.shadowColor = PALETTE.arc; ctx.shadowBlur = 10;
      ctx.strokeStyle = PALETTE.arc; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = PALETTE.ambreDoux;
    for (let k = 0; k < 4; k++) {
      const h = hacher(c * 13 + k, r);
      const phase = (t * 1.4 + (h % 1000) / 1000) % 1;
      ctx.globalAlpha = 1 - phase;
      ctx.fillRect(x + 10 + ((h >>> 10) % 28), ya + phase * (TILE - 16), 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  // Boîte de la porte autour de sa case (le meuble dépasse d'une demi-case vers le haut).
  const BOITE_PORTE = Object.freeze({ dx: 3, dy: -26, w: 42, h: 74 });

  /** Porte PUBLIER : un terminal à écran cathodique vert, curseur clignotant. */
  function porte(ctx, sortie, t) {
    const b = BOITE_PORTE;
    const X = sortie.c * TILE + b.dx, Y = sortie.r * TILE + b.dy;
    ctx.save();
    ctx.fillStyle = '#231d12';
    ctx.beginPath(); ctx.roundRect(X, Y, b.w, b.h, 6); ctx.fill();
    ctx.strokeStyle = PALETTE.laiton; ctx.lineWidth = 2; ctx.stroke();
    const ex = X + 4, ey = Y + 6, el = b.w - 8, eh = 32;
    ctx.fillStyle = '#04170c';
    ctx.beginPath(); ctx.roundRect(ex, ey, el, eh, 5); ctx.fill();
    ctx.shadowColor = PALETTE.phosphore; ctx.shadowBlur = 8;
    ctx.fillStyle = PALETTE.phosphore;
    ctx.font = 'bold 8px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PUBLIER', ex + el / 2, ey + 15, el - 4);
    if (Math.floor(t * 2) % 2 === 0) ctx.fillRect(ex + el / 2 - 3, ey + 21, 6, 2);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let k = ey + 1; k < ey + eh; k += 2) ctx.fillRect(ex, k, el, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(ex + 3, ey + 2, el - 6, 6);
    ctx.fillStyle = '#14100a';
    for (let k = 0; k < 5; k++) ctx.fillRect(X + 7, Y + 44 + k * 4, b.w - 22, 2);
    ctx.fillStyle = PALETTE.phosphore;
    ctx.beginPath(); ctx.arc(X + b.w - 8, Y + 48, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PALETTE.laitonSombre;
    ctx.fillRect(X + 4, Y + b.h - 4, 8, 4); ctx.fillRect(X + b.w - 12, Y + b.h - 4, 8, 4);
    ctx.restore();
  }

  /** Disquette posée en (x, y) : y est le bas de l'objet, comme pour un butin. */
  function disquette(ctx, x, y) {
    ctx.drawImage(preparer().disquette, x - 16, y - 24);
  }

  /* ---------- Écrans allumés (essai de J6) ---------- */

  const ECART_ECRANS = 16;  // colonnes au moins entre deux écrans distants de moins de 4 rangées
  const PRES_PORTE = 3;     // aucun écran à moins de 3 cases de la porte, qui brille déjà

  /**
   * Cases où accrocher un écran au mur du fond : air, air dessous, sol deux
   * cases plus bas, si bien que l'écran pend juste au-dessus de la tête du
   * personnage. Pur et déterministe (hachage, pas de tirage) : même niveau,
   * mêmes écrans, sans rien changer au hasard de la génération.
   */
  function placerEcrans(niv) {
    const ecrans = [];
    const air = (c, r) => M.tuileCode(niv, c, r) === VIDE;
    // Trop près d'un écran déjà posé sur le même étage (une plateforme compte dans l'étage).
    const serre = (c, r) => ecrans.some((e) => Math.abs(e.r - r) <= 3 && Math.abs(e.c - c) < ECART_ECRANS + (hacher(e.c, e.r) % 5));
    for (let r = 0; r + 2 < niv.rows; r++) {
      for (let c = 1 + (hacher(r, niv.cols) % 6); c < niv.cols; c++) {
        if (!air(c, r) || !air(c, r + 1) || !M.estSolide(M.tuileCode(niv, c, r + 2))) continue;
        if (Math.abs(c - niv.sortie.c) <= PRES_PORTE && Math.abs(r - niv.sortie.r) <= PRES_PORTE) continue;
        if (!serre(c, r)) ecrans.push({ c, r });
      }
    }
    return ecrans;
  }

  /* Profil de lumière d'un îlot, partagé par le dessin (index.html) et le
     sonar : pleine lumière au centre de l'écran, `lumiere` à PENOMBRE du
     rayon, rien au bord. Un ennemi qui reçoit SEUIL_ECLAIRE au moins se voit :
     le sonar se tait pour lui (décision du 2026-12-04, J7). */
  const PENOMBRE = 0.2;
  const SEUIL_ECLAIRE = 0.2;

  /** Centre de l'écran (px), là où le moniteur est dessiné. */
  function centreEcran(e) {
    return { x: e.c * TILE + TILE / 2, y: e.r * TILE + 27 };
  }

  /**
   * Part du noir effacée en (x, y) par les écrans (0 rien, 1 tout), la plus
   * forte de tous les îlots. `reglage` : { lumiere, portee en tuiles }.
   * Sans scintillement : le sonar n'a pas à hésiter quand la tension baisse.
   */
  function lumiereEcrans(x, y, ecrans, reglage) {
    let max = 0;
    for (const e of ecrans) {
      const centre = centreEcran(e);
      const f = Math.hypot(x - centre.x, y - centre.y) / (reglage.portee * TILE);
      if (f >= 1) continue;
      const l = f <= PENOMBRE
        ? 1 - (1 - reglage.lumiere) * (f / PENOMBRE)
        : reglage.lumiere * (1 - (f - PENOMBRE) / (1 - PENOMBRE));
      if (l > max) max = l;
    }
    return max;
  }

  /** Intensité d'un écran entre 0 et 1 : léger souffle, et parfois une brève chute de tension. */
  function scintillement(e, t) {
    const chute = hacher(Math.floor(t * 12), e.c * 131 + e.r) % 97 === 0 ? 0.45 : 1;
    return (0.9 + 0.1 * Math.sin(t * 7 + e.c)) * chute;
  }

  /** Petit moniteur ambré accroché au mur, qui fait défiler des lignes de code. */
  function ecran(ctx, e, t) {
    const L = 34, H = 26;
    const X = e.c * TILE + (TILE - L) / 2, Y = e.r * TILE + 14;
    const k = scintillement(e, t);
    ctx.save();
    ctx.fillStyle = PALETTE.laitonSombre;
    ctx.fillRect(X + 6, Y - 6, 3, 6); ctx.fillRect(X + L - 9, Y - 6, 3, 6); // pattes de fixation
    ctx.fillStyle = '#231d12';
    ctx.beginPath(); ctx.roundRect(X, Y, L, H, 4); ctx.fill();
    ctx.strokeStyle = PALETTE.laiton; ctx.lineWidth = 1.5; ctx.stroke();
    const ex = X + 3, ey = Y + 3, el = L - 6, eh = H - 6;
    ctx.fillStyle = '#1c1000';
    ctx.fillRect(ex, ey, el, eh);
    ctx.globalAlpha = k;
    ctx.shadowColor = PALETTE.ambre; ctx.shadowBlur = 6;
    ctx.fillStyle = PALETTE.ambreDoux;
    const defile = Math.floor(t * 2);
    for (let i = 0; i < 4; i++) {
      const indent = (hacher(i + defile, e.c) % 3) * 3;
      const l = 5 + (hacher(i + defile, e.r * 7 + e.c) % (el - 9 - indent));
      ctx.fillRect(ex + 2 + indent, ey + 2 + i * 5, l, 2);
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let y = ey + 1; y < ey + eh; y += 2) ctx.fillRect(ex, y, el, 1);
    ctx.restore();
  }

  global.LabyDecor = Object.freeze({
    PALETTE, NB_MOTIFS, BOITE_PORTE,
    hacher, masqueBords, cleTuile,
    ECART_ECRANS, placerEcrans, scintillement,
    PENOMBRE, SEUIL_ECLAIRE, centreEcran, lumiereEcrans,
    fond, roche, lueurPistes, echelle, trou, porte, disquette, ecran,
  });
})(globalThis);
