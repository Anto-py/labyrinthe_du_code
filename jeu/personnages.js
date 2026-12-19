/* ==========================================================
   Le labyrinthe du code — personnages jouables (J5).

   Les six enseignants de monster_tamer : même casting, mêmes carnations,
   mêmes accessoires cyberpunk. Leur dessin SVG (repère de 62 × 108 unités)
   est recopié au canvas : la figure est mise à l'échelle pour que ses
   92 unités de haut tiennent dans la boîte du joueur. Jambes et bras pivotent
   autour de la hanche et de l'épaule, ce qui donne les quatre poses.

   Script classique (pas de module ES), pour rester ouvrable en file://.
   La partie pure (données, choix de pose, mémorisation) ne touche ni au DOM
   ni au canvas : interface/src/tests/personnages.test.ts la teste.
   ========================================================== */
(function (racine) {
  'use strict';

  /** Données reprises de monster_tamer : carnation, couleur d'accessoire, cheveux. */
  const PERSONNAGES = [
    { id: 'amara', nom: 'Amara', desc: 'Français · 35 ans', peau: '#6B3520', acc: '#E4632E', cheveux: '#1a0800' },
    { id: 'lina', nom: 'Lina', desc: 'Anglais · 28 ans', peau: '#C68642', acc: '#E3A535', cheveux: '#3d2000' },
    { id: 'marc', nom: 'Marc', desc: 'Histoire-géographie · 50 ans', peau: '#F5D5B0', acc: '#127676', cheveux: '#888888' },
    { id: 'helene', nom: 'Hélène', desc: 'Éducation physique · 67 ans', peau: '#F5D5B0', acc: '#127676', cheveux: '#bbbbbb' },
    { id: 'james', nom: 'James', desc: 'Mathématiques · 42 ans', peau: '#3D1A00', acc: '#E3A535', cheveux: '#1a0800' },
    { id: 'karim', nom: 'Karim', desc: 'Restauration · 32 ans', peau: '#C68642', acc: '#127676', cheveux: '#3d2000' },
  ];
  const POSES = ['repos', 'course', 'saut', 'echelle'];
  const CLE_STOCKAGE = 'labyrinthe-code-personnage';

  const parId = (id) => PERSONNAGES.find((p) => p.id === id) || PERSONNAGES[0];

  /* ========== Partie pure ========== */

  /** Pose à dessiner, lue dans l'état que le moteur tient déjà. */
  function pose(j) {
    if (j.surEchelle) return 'echelle';
    if (!j.auSol) return 'saut';
    return Math.abs(j.vx) > 1 ? 'course' : 'repos';
  }

  /**
   * Avancement du cycle d'animation, en radians. La course et l'échelle suivent
   * la distance parcourue (le personnage s'arrête de pédaler quand il s'arrête) :
   * un pas complet tous les 100 px en course (0,38 s à pleine vitesse, la cadence
   * de monster_tamer), tous les 50 px à l'échelle. Le repos respire avec le temps.
   */
  function phase(j, laPose, secondes) {
    if (laPose === 'course') return j.x * (2 * Math.PI / 100);
    if (laPose === 'echelle') return j.y * (2 * Math.PI / 50);
    return secondes * 2.2;
  }

  /** Personnage mémorisé ; le premier si rien n'est mémorisé ou si le stockage est refusé. */
  function lireChoix(stockage) {
    try { return parId(stockage.getItem(CLE_STOCKAGE)).id; } catch { return PERSONNAGES[0].id; }
  }
  function sauverChoix(stockage, id) {
    try { stockage.setItem(CLE_STOCKAGE, parId(id).id); } catch { /* navigation privée : le choix vaut pour la session */ }
  }

  /* ========== Dessin ========== */

  /**
   * Angles des membres (0 = pendant vers le bas ; positif = l'extrémité part vers
   * la gauche du dessin, donc vers l'arrière quand le personnage regarde à droite).
   * buste : décalage vertical du haut du corps ; levee : pied relevé à l'échelle.
   */
  function angles(laPose, ph, vy) {
    const s = Math.sin(ph);
    switch (laPose) {
      case 'course':
        return { jg: s * 0.38, jd: -s * 0.38, bg: 0.12 - s * 0.32, bd: -0.12 + s * 0.32, buste: -Math.abs(s) * 1.6, corps: -Math.abs(s) * 1.6, levG: 0, levD: 0 };
      case 'saut':
        return vy < 0
          ? { jg: -0.55, jd: 0.25, bg: 2.6, bd: -2.6, buste: 0, corps: 0, levG: 0, levD: 0 }
          : { jg: 0.18, jd: -0.18, bg: 1.3, bd: -1.3, buste: 0, corps: 0, levG: 0, levD: 0 };
      case 'echelle':
        // Un bras tendu vers le barreau du haut, l'autre à hauteur d'épaule, en alternance.
        return { jg: 0, jd: 0, bg: 2.4 + 0.6 * s, bd: -2.4 + 0.6 * s, buste: 0, corps: 0, levG: Math.max(0, s) * 4, levD: Math.max(0, -s) * 4 };
      default:
        return { jg: 0, jd: 0, bg: 0.12 + Math.sin(ph) * 0.04, bd: -0.12 - Math.sin(ph) * 0.04, buste: Math.sin(ph) * 0.7, corps: 0, levG: 0, levD: 0 };
    }
  }

  function rect(ctx, x, y, w, h, r, couleur) {
    ctx.fillStyle = couleur;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }
  function rond(ctx, x, y, r, couleur) {
    ctx.fillStyle = couleur;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function trait(ctx, couleur, largeur, points) {
    ctx.strokeStyle = couleur;
    ctx.lineWidth = largeur;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.stroke();
  }

  /** Une jambe, pivot à la hanche : jambe couleur de peau, chaussure noire. */
  function jambe(ctx, p, x, angle, levee) {
    ctx.save();
    ctx.translate(x, 77 - levee);
    ctx.rotate(angle);
    rect(ctx, -3.5, -1, 7, 22 - levee * 0.5, 3, p.peau);
    rect(ctx, -4.5, 18 - levee * 0.5, 9, 5, 2, '#1a1a1a');
    ctx.restore();
  }

  /** Un bras, pivot à l'épaule. Lina a un bras mécanique, Hélène une canne connectée. */
  function bras(ctx, p, x, angle, droit) {
    ctx.save();
    ctx.translate(x, 53);
    ctx.rotate(angle);
    if (droit && p.id === 'lina') {
      rect(ctx, -3.5, -1, 7, 18, 3, '#333333');
      ctx.strokeStyle = p.acc; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.roundRect(-3.5, -1, 7, 18, 3); ctx.stroke();
      trait(ctx, p.acc, 0.9, [-2, 6, 2, 6]);
      trait(ctx, p.acc, 0.9, [-2, 10, 2, 10]);
      rond(ctx, 0, 15, 2.6, p.acc);
    } else {
      rect(ctx, -2.5, -1, 5, 17, 2.5, p.peau);
    }
    if (droit && p.id === 'helene') {
      // La canne pend toujours droit, quel que soit l'angle du bras.
      ctx.translate(0, 15);
      ctx.rotate(-angle);
      trait(ctx, p.acc, 3, [0, 0, 2, 26]);
      rond(ctx, 2, 28, 3, p.acc);
    }
    ctx.restore();
  }

  function torse(ctx, p) {
    ctx.globalAlpha = 0.9;
    rect(ctx, 21, 49, 20, 28, 4, p.acc);
    ctx.globalAlpha = 1;
    if (p.id === 'marc') { // veste à circuits
      trait(ctx, '#7ee0d8', 0.9, [24, 57, 38, 57]);
      trait(ctx, '#7ee0d8', 0.9, [24, 61, 34, 61]);
      trait(ctx, '#7ee0d8', 0.9, [24, 65, 38, 65]);
    } else if (p.id === 'helene') { // broches de données
      ctx.globalAlpha = 0.8; rond(ctx, 24, 58, 2.5, '#7ee0d8');
      ctx.globalAlpha = 0.6; rond(ctx, 24, 65, 2.5, '#7ee0d8');
      ctx.globalAlpha = 1;
    } else if (p.id === 'karim') { // tablette
      rect(ctx, 24, 56, 14, 17, 2, '#111111');
      ctx.strokeStyle = p.acc; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.roundRect(24, 56, 14, 17, 2); ctx.stroke();
      trait(ctx, '#7ee0d8', 0.8, [26, 61, 36, 61]);
      trait(ctx, '#7ee0d8', 0.8, [26, 64, 36, 64]);
      trait(ctx, '#7ee0d8', 0.8, [26, 67, 32, 67]);
    }
  }

  function tete(ctx, p) {
    rect(ctx, 28, 41, 6, 10, 2, p.peau); // cou
    // Cheveux : dôme derrière la tête ; Amara y ajoute une tresse.
    ctx.fillStyle = p.cheveux;
    ctx.beginPath();
    ctx.moveTo(15, 24); ctx.quadraticCurveTo(15, 8, 31, 8); ctx.quadraticCurveTo(47, 8, 47, 24);
    ctx.fill();
    ctx.fillStyle = p.peau;
    ctx.beginPath();
    ctx.ellipse(31, 27, 15.5, 16, 0, 0, Math.PI * 2);
    ctx.fill();

    if (p.id === 'karim') { // yeux augmentés
      for (const x of [25, 37]) { rond(ctx, x, 27, 3, '#ffffff'); rond(ctx, x, 27, 2, p.acc); rond(ctx, x + 0.5, 27.3, 1, '#0D1617'); }
      ctx.strokeStyle = p.acc; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(20, 24); ctx.quadraticCurveTo(25, 22, 30, 24); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(32, 24); ctx.quadraticCurveTo(37, 22, 42, 24); ctx.stroke();
    } else {
      for (const x of [25, 37]) { rond(ctx, x, 27, 2.5, '#ffffff'); rond(ctx, x + 0.8, 27.5, 1.2, '#111111'); }
    }
    const claire = p.peau === '#F5D5B0';
    ctx.fillStyle = claire ? '#d4a076' : '#8B4513';
    ctx.beginPath(); ctx.ellipse(31, 33, 1.5, 1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = claire ? '#c4905a' : '#7a3a10'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(27, 37); ctx.quadraticCurveTo(31, 40, 35, 37); ctx.stroke();

    switch (p.id) {
      case 'amara': // lunettes HUD, tresse
        ctx.globalAlpha = 0.9;
        rect(ctx, 19, 24, 10, 6, 2, p.acc); rect(ctx, 33, 24, 10, 6, 2, p.acc);
        ctx.globalAlpha = 1;
        trait(ctx, p.acc, 1.5, [13, 27, 19, 27]); trait(ctx, p.acc, 1.5, [43, 27, 50, 27]);
        ctx.strokeStyle = p.cheveux; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(35, 38); ctx.quadraticCurveTo(39, 46, 37, 56); ctx.stroke();
        rond(ctx, 37, 58, 3, p.acc);
        break;
      case 'marc': // implant temporal
        trait(ctx, p.acc, 1.5, [43, 22, 49, 22]);
        ctx.globalAlpha = 0.85; rond(ctx, 49, 22, 5, p.acc); ctx.globalAlpha = 1;
        rond(ctx, 49, 22, 2, '#0D1617');
        break;
      case 'lina': // badge holographique
        ctx.globalAlpha = 0.65; rond(ctx, 44, 20, 6, p.acc); ctx.globalAlpha = 1;
        ctx.fillStyle = '#0D1617'; ctx.font = '6px monospace'; ctx.fillText('1:1', 41, 24);
        break;
      case 'james': // casque audio rétro
        ctx.strokeStyle = '#222222'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(16, 20); ctx.quadraticCurveTo(16, 8, 31, 8); ctx.quadraticCurveTo(47, 8, 47, 20); ctx.stroke();
        rect(ctx, 12, 18, 8, 10, 3, p.acc); rect(ctx, 43, 18, 8, 10, 3, p.acc);
        break;
      case 'helene': // monture fine
        ctx.globalAlpha = 0.6; trait(ctx, 'silver', 1.5, [22, 22, 40, 22]); ctx.globalAlpha = 1;
        break;
      default:
        break;
    }
  }

  /**
   * Dessine un personnage debout dans une boîte (pieds au bas de la boîte,
   * figure centrée, hauteur de la boîte = hauteur de la figure).
   * options : { pose, phase, vy, face } ; face = 1 regarde à droite, -1 à gauche.
   */
  function dessiner(ctx, p, boite, options) {
    const a = angles(options.pose, options.phase, options.vy || 0);
    const k = boite.h / 92;
    ctx.save();
    ctx.translate(boite.x + boite.w / 2, boite.y + boite.h);
    ctx.scale((options.face || 1) * k, k);
    ctx.translate(-31, -100 + a.corps);
    jambe(ctx, p, 26.5, a.jg, a.levG);
    jambe(ctx, p, 35.5, a.jd, a.levD);
    ctx.translate(0, a.buste);
    torse(ctx, p);
    bras(ctx, p, 19.5, a.bg, false);
    bras(ctx, p, 42.5, a.bd, true);
    tete(ctx, p);
    ctx.restore();
  }

  /**
   * Le dessin dépasse la boîte de collision du moteur (30 × 42 px) d'un quart
   * vers le haut, pieds au même endroit : plus lisible, sans rien changer à la
   * physique ni aux niveaux. La tête peut mordre un plafond bas, et un ennemi qui
   * frôle les cheveux ne tue pas : l'écart joue en faveur du joueur.
   */
  const TAILLE_DESSIN = 1.25;

  /** Dessine le joueur du jeu, pose et cycle tirés de son état. */
  function dessinerJoueur(ctx, p, j, secondes) {
    const laPose = pose(j);
    const h = j.h * TAILLE_DESSIN;
    dessiner(ctx, p, { x: j.x, y: j.y + j.h - h, w: j.w, h }, { pose: laPose, phase: phase(j, laPose, secondes), vy: j.vy, face: j.face });
  }

  racine.LabyPersonnages = {
    PERSONNAGES, POSES, CLE_STOCKAGE, TAILLE_DESSIN, parId, pose, phase, lireChoix, sauverChoix, dessiner, dessinerJoueur,
  };
})(globalThis);
