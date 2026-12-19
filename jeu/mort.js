/* ==========================================================
   Le labyrinthe du code — mort en court-circuit (J6).

   Le héros touché grille pendant DUREE_MORT secondes avant l'écran de fin.
   0 → 0,65 s, le choc : bras levés, secousses, alternance avec un éclair
   blanc, arcs électriques. 0,65 → 1,3 s, le grillé : noir d'un coup, puis
   affaissement vers les pieds et fumée. Puis l'épitaphe : l'écran
   s'assombrit sur une phrase propre à la cause de la mort, avant l'écran de fin.

   Chargé après personnages.js, dont il reprend dessiner et TAILLE_DESSIN.
   Script classique (pas de module ES), pour rester ouvrable en file://.
   La chronologie (etatMort) est pure : interface/src/tests/mort.test.ts la teste.
   ========================================================== */
(function (racine) {
  'use strict';

  const P = racine.LabyPersonnages;
  const DUREE_MORT = 1.3;
  const FIN_CHOC = 0.65;

  /** Chronologie de la mort, t en secondes depuis le contact (fonction pure). */
  function etatMort(t) {
    const choc = t < FIN_CHOC;
    return {
      secousse: choc ? 2.2 : 0,
      eclair: choc && Math.floor(t * 16) % 2 === 0,
      arcs: choc,
      carbonise: choc ? 0 : 1,
      affaissement: choc ? 0 : Math.min(1, (t - FIN_CHOC) / (DUREE_MORT - FIN_CHOC)),
      fini: t >= DUREE_MORT,
    };
  }

  /* Épitaphe : après le court-circuit, l'écran s'assombrit et une phrase tirée
     de la cause de la mort reste DUREE_EPITAPHE secondes (passable après
     PASSER_APRES, le temps qu'elle apparaisse), puis vient l'écran de fin. */
  const DUREE_EPITAPHE = 3.5;
  const PASSER_APRES = 1;
  const NBSP = '\u202f'; // espace fine insécable avant ? et ! : jamais de ponctuation seule en début de ligne
  const ATTENTION = 'L’attention, une ressource à protéger';
  const EPITAPHES = Object.freeze({
    bug: `Un bug${NBSP}? Débogue${NBSP}!`,
    virus: `La cybersécurité${NBSP}? À garder à l’œil quand on vibe code${NBSP}!`,
    pop: ATTENTION,
    tir: ATTENTION, // le projectile vient du Pop-up
    trou: `Eh oui… Tout cela consomme de l’énergie dans le monde réel${NBSP}!`, // grillé par le courant
    front: `La fenêtre de contexte, une limitation à surveiller${NBSP}!`,
  });

  /** Phase de la mort, t en secondes depuis le contact (fonction pure). */
  function phaseMort(t) {
    if (t < DUREE_MORT) return 'court-circuit';
    return t < DUREE_MORT + DUREE_EPITAPHE ? 'epitaphe' : 'fin';
  }

  /** Phrase affichée pour une cause de mort (celles de LabyReleve.ISSUES). */
  function epitaphe(cause) {
    return Object.hasOwn(EPITAPHES, cause) ? EPITAPHES[cause] : 'Le labyrinthe t’a eu…';
  }

  // Toile hors écran où la figure est dessinée puis teintée (éclair blanc ou
  // charbon) : la teinte ne recouvre que la figure, pas le décor derrière.
  let toile = null;

  /** Trois arcs autour du corps, chacun doublé d'un halo bleu plus large. */
  function dessinerArcs(ctx, cx, cy, largeur, hauteur) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const departs = [0, 1, 2].map(() => {
      const a = Math.random() * Math.PI * 2;
      return [cx + (Math.random() - 0.5) * largeur * 0.6, cy + (Math.random() - 0.5) * hauteur * 0.6,
        cx + Math.cos(a) * hauteur * 0.55, cy + Math.sin(a) * hauteur * 0.55];
    });
    for (const [epaisseur, couleur] of [[4, 'rgba(159,230,255,0.3)'], [1.4, '#dff7ff']]) {
      ctx.lineWidth = epaisseur; ctx.strokeStyle = couleur;
      for (const [x1, y1, x2, y2] of departs) arc(ctx, x1, y1, x2, y2);
    }
    ctx.restore();
  }

  /** Un arc électrique en zigzag entre deux points, redessiné au hasard à chaque image. */
  function arc(ctx, x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    for (let k = 1; k < 5; k++) {
      const f = k / 5;
      ctx.lineTo(x1 + (x2 - x1) * f + (Math.random() - 0.5) * 8, y1 + (y2 - y1) * f + (Math.random() - 0.5) * 8);
    }
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  /** Dessine le joueur en train de mourir, t secondes après le contact. */
  function dessinerMort(ctx, p, j, t) {
    const m = etatMort(t);
    const h = j.h * P.TAILLE_DESSIN;
    const marge = 16;
    const lw = Math.ceil(j.w + 2 * marge), lh = Math.ceil(h + marge);
    if (!toile) toile = document.createElement('canvas');
    if (toile.width !== lw || toile.height !== lh) { toile.width = lw; toile.height = lh; }
    const g = toile.getContext('2d');
    g.clearRect(0, 0, lw, lh);
    g.globalCompositeOperation = 'source-over';
    // Pendant le choc, bras levés (pose de saut montant) ; grillé, il retombe droit.
    const options = m.arcs ? { pose: 'saut', phase: 0, vy: -1, face: j.face } : { pose: 'repos', phase: 0, vy: 0, face: j.face };
    P.dessiner(g, p, { x: marge, y: marge, w: j.w, h }, options);
    if (m.eclair || m.carbonise > 0) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = m.eclair ? 'rgba(232,251,255,0.9)' : 'rgba(52,36,26,0.92)';
      g.fillRect(0, 0, lw, lh);
      g.globalCompositeOperation = 'source-over';
    }

    const pieds = j.y + j.h;
    const dx = (Math.random() - 0.5) * 2 * m.secousse;
    ctx.save();
    // Affaissement : la figure s'écrase vers ses pieds et s'efface sur la fin.
    ctx.translate(0, pieds);
    ctx.scale(1, 1 - 0.8 * m.affaissement);
    ctx.translate(0, -pieds);
    ctx.globalAlpha = 1 - Math.max(0, (m.affaissement - 0.55) / 0.45);
    ctx.drawImage(toile, j.x - marge + dx, pieds - lh);
    ctx.restore();

    const cx = j.x + j.w / 2, cy = pieds - h / 2;
    if (m.arcs) {
      dessinerArcs(ctx, cx, cy, j.w, h);
    } else {
      const s = t - FIN_CHOC;
      ctx.save();
      // Braises incrustées : des points orange qui scintillent sur la silhouette et pâlissent.
      const hauteurVisible = h * (1 - 0.8 * m.affaissement);
      ctx.globalAlpha = 1 - m.affaissement;
      for (let k = 0; k < 7; k++) {
        ctx.fillStyle = k % 3 ? '#ff7a2f' : '#ffd36b';
        ctx.fillRect(cx + (Math.random() - 0.5) * j.w * 0.55, pieds - Math.random() * hauteurVisible * 0.9, 2, 2);
      }
      // Fumée : quelques volutes grises qui montent et grossissent.
      for (let k = 0; k < 5; k++) {
        const montee = s * 46 + k * 7;
        ctx.globalAlpha = Math.max(0, 0.45 - s * 0.55 - k * 0.04);
        ctx.fillStyle = k % 2 ? '#5d5a55' : '#3e3b37';
        ctx.beginPath();
        ctx.arc(cx + Math.sin(k * 2.1 + s * 3) * 7, pieds - h * 0.35 - montee, 5 + s * 10 + k, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  racine.LabyMort = Object.freeze({ DUREE_MORT, FIN_CHOC, etatMort, dessinerMort,
    DUREE_EPITAPHE, PASSER_APRES, phaseMort, epitaphe });
})(globalThis);
