/* ==========================================================
   Le labyrinthe du code — habillage des trois ennemis (J4 bis).

   Trois silhouettes qu'on distingue à la forme seule (critère de J3) :
   le Bug rampe (bas, large, six pattes), le Virus flotte (boule à piquants
   qui tourne et ondule), le Pop-up se tient droit (écran rectangulaire).
   Ici, seule leur matière change, accordée à la salle des machines :
   - Bug : scarabée à carapace de cuivre rivetée, pattes de fil de laiton,
     œil ambré. Clin d'œil à la phalène trouvée en 1947 dans un relais du
     Harvard Mark II, « first actual case of bug being found ».
   - Virus : capside de verre violet à facettes, protéines en piquants,
     cœur qui pulse.
   - Pop-up : mini-écran cathodique rose qui affiche une pub clignotante ;
     avant de tirer, l'écran gresille.

   Chaque dessin tient dans la boîte que trace Vision (boite) ; les
   collisions restent celles du moteur (LabyMoteur.toucheEnnemi).
   Script classique (pas de module ES), pour rester ouvrable en file://.
   ========================================================== */
(function (racine) {
  'use strict';

  // Teintes accordées à LabyDecor.PALETTE (decor.js), plus celles propres aux ennemis.
  const C = Object.freeze({
    laiton: '#c9a24a', laitonClair: '#f0d385', laitonSombre: '#6e5118', ambre: '#ffb000',
    cuivreSombre: '#5a3216', cuivre: '#a35f2a', cuivreVif: '#e39a58', tete: '#2b1d12',
    capside: '#5b2f91', capsideClaire: '#8d5bd1', capsideSombre: '#3a1a63', arete: '#d9b8ff',
    proteine: '#e9d4ff', coeur: '#ff8cf0',
    boitier: '#2c1422', ecran: '#ff5fa2', ecranClair: '#ffc2dc', barre: '#4a0d22', pub: '#fff3a8',
  });

  /* ========== Partie pure ========== */

  /** Le Virus flotte : son centre ondule au-dessus du sol (5 px, période d'environ 2 s). */
  function hauteurVirus(e, secondes) {
    return e.y - 24 + Math.sin(secondes * 1000 / 320 + e.x) * 5;
  }

  /** Boîte englobante dessinée d'un ennemi (rendu et inspecteur de Vision). */
  function boite(e, secondes) {
    if (e.type === 'bug') return { x: e.x - 22, y: e.y - 24, w: 44, h: 24 };
    if (e.type === 'virus') return { x: e.x - 19, y: hauteurVirus(e, secondes) - 19, w: 38, h: 38 };
    return { x: e.x - 18, y: e.y - 32, w: 36, h: 30 };
  }

  /* ========== Dessin ========== */

  function rond(ctx, x, y, r, couleur) {
    ctx.fillStyle = couleur;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Une patte en deux segments (hanche, genou, pied), qui pédale avec la phase. */
  function patte(ctx, hx, phase) {
    const pas = Math.sin(phase) * 4;
    const leve = Math.max(0, Math.cos(phase)) * 2.5;
    ctx.beginPath();
    ctx.moveTo(hx, -8);
    ctx.lineTo(hx * 1.25 + pas * 0.6, -5 - leve);
    ctx.lineTo(hx * 1.45 + pas, -0.5 - leve * 0.4);
    ctx.stroke();
  }

  /** Bug : origine aux pieds, tourné vers e.dir (tête en +x). */
  function bug(ctx, e, secondes) {
    const t = secondes * 18;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.scale(e.dir || 1, 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Pattes du côté caché, plus sombres, en opposition de phase.
    ctx.strokeStyle = C.laitonSombre; ctx.lineWidth = 1.6;
    for (let i = -1; i <= 1; i++) patte(ctx, i * 8, t + i * 2 + Math.PI);

    // Carapace : ellipse de cuivre, reflet sur le dessus, sillon des élytres, rivets.
    const bosse = Math.abs(Math.sin(t / 2)) * 0.6;
    ctx.translate(0, -bosse);
    ctx.fillStyle = C.cuivreSombre;
    ctx.beginPath(); ctx.ellipse(-3, -11, 16, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.cuivre;
    ctx.beginPath(); ctx.ellipse(-3, -12, 15, 7.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.cuivreVif;
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.ellipse(-5, -16, 9, 2.6, -0.08, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = C.cuivreSombre; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-17, -12); ctx.quadraticCurveTo(-3, -9, 11, -12); ctx.stroke();
    for (const x of [-13, -7, -1, 5]) rond(ctx, x, -14.5, 0.9, C.laitonClair);

    // Tête de métal sombre, œil ambré qui luit, mandibules.
    rond(ctx, 14, -11, 6, C.tete);
    ctx.globalAlpha = 0.35; rond(ctx, 16.5, -12.5, 4, C.ambre); ctx.globalAlpha = 1;
    rond(ctx, 16.5, -12.5, 2.1, C.ambre);
    ctx.strokeStyle = C.laiton; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(19, -8); ctx.lineTo(21.5, -6.5); ctx.stroke();

    // Antennes de fil de laiton, qui frémissent, terminées par une perle.
    // Pointes tenues sous le haut de la boîte de Vision (24 px), frémissement compris.
    const fremit = Math.sin(secondes * 9) * 0.8;
    ctx.strokeStyle = C.laiton; ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(16, -16); ctx.quadraticCurveTo(18, -21, 20.5, -19.5 + fremit);
    ctx.moveTo(14, -16.5); ctx.quadraticCurveTo(14.5, -21.5, 17.5, -21 - fremit);
    ctx.stroke();
    rond(ctx, 20.5, -19.5 + fremit, 1.1, C.laitonClair);
    rond(ctx, 17.5, -21 - fremit, 1.1, C.laitonClair);
    ctx.translate(0, bosse);

    // Pattes du côté visible, devant la carapace.
    ctx.strokeStyle = C.laiton; ctx.lineWidth = 1.8;
    for (let i = -1; i <= 1; i++) patte(ctx, i * 8, t + i * 2);
    ctx.restore();
  }

  /** Virus : capside hexagonale à facettes, dix protéines qui tournent, cœur qui pulse. */
  function virus(ctx, e, secondes) {
    const cy = hauteurVirus(e, secondes);
    const rot = secondes * 1000 / 700;
    const pouls = (Math.sin(secondes * 5) + 1) / 2;
    ctx.save();
    ctx.translate(e.x, cy);

    // Halo violet, discret.
    ctx.globalAlpha = 0.18 + pouls * 0.1;
    rond(ctx, 0, 0, 18, C.capsideClaire);
    ctx.globalAlpha = 1;

    // Protéines : tige fine, tête en massue.
    ctx.strokeStyle = C.arete; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + rot;
      const cos = Math.cos(a), sin = Math.sin(a);
      ctx.beginPath(); ctx.moveTo(cos * 9, sin * 9); ctx.lineTo(cos * 14, sin * 14); ctx.stroke();
      rond(ctx, cos * 15.5, sin * 15.5, 2.6, C.proteine);
      rond(ctx, cos * 15.5, sin * 15.5, 1.1, C.capside);
    }

    // Capside : six facettes triangulaires, alternance claire et sombre (effet cristal).
    const facettes = [C.capsideClaire, C.capside, C.capsideSombre, C.capside, C.capsideClaire, C.capsideSombre];
    const sommet = (k) => {
      const a = (k / 6) * Math.PI * 2 - rot * 0.4;
      return [Math.cos(a) * 11.5, Math.sin(a) * 11.5];
    };
    for (let k = 0; k < 6; k++) {
      const [x1, y1] = sommet(k), [x2, y2] = sommet(k + 1);
      ctx.fillStyle = facettes[k];
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = C.arete; ctx.lineWidth = 1; ctx.globalAlpha = 0.8;
    ctx.beginPath();
    for (let k = 0; k <= 6; k++) { const [x, y] = sommet(k); if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Cœur lumineux.
    ctx.globalAlpha = 0.45; rond(ctx, 0, 0, 5 + pouls * 1.5, C.coeur); ctx.globalAlpha = 1;
    rond(ctx, 0, 0, 2.6, '#ffe6fb');
    ctx.restore();
  }

  /** Pop-up : mini-écran cathodique posé au sol (origine aux pieds). */
  function popup(ctx, e, secondes) {
    const gresille = e.telegraphe > 0;
    ctx.save();
    ctx.translate(e.x, e.y);

    // Lueur rose autour de l'écran.
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = C.ecran;
    ctx.fillRect(-20, -34, 40, 32);
    ctx.globalAlpha = 1;

    // Boîtier, pied, boutons de laiton.
    ctx.fillStyle = C.laitonSombre;
    ctx.fillRect(-7, -4, 14, 2);
    ctx.fillStyle = C.boitier;
    ctx.beginPath(); ctx.roundRect(-18, -32, 36, 29, 4); ctx.fill();
    ctx.strokeStyle = C.laitonSombre; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(-17.5, -31.5, 35, 28, 4); ctx.stroke();
    rond(ctx, 11, -6.5, 1.3, C.laiton);
    rond(ctx, 14.5, -6.5, 1.3, C.laiton);

    // Écran.
    ctx.fillStyle = gresille ? C.ecranClair : C.ecran;
    ctx.beginPath(); ctx.roundRect(-15, -29, 30, 20, 2); ctx.fill();
    if (gresille) {
      // Neige : avant le tir, l'écran perd son image.
      for (let i = 0; i < 40; i++) {
        const g = Math.floor(Math.random() * 200 + 40);
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(-15 + Math.random() * 29, -29 + Math.random() * 19, 2, 1);
      }
    } else {
      // Barre de titre et fausse croix de fermeture.
      ctx.fillStyle = C.barre;
      ctx.fillRect(-15, -29, 30, 5);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(10.5, -28); ctx.lineTo(13, -25.5);
      ctx.moveTo(13, -28); ctx.lineTo(10.5, -25.5);
      ctx.stroke();
      // Pub qui alterne deux slogans.
      const slogan = Math.floor(secondes * 2) % 2 === 0 ? 'GAGNÉ' : '-90 %';
      ctx.fillStyle = C.pub;
      ctx.font = 'bold 7px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(slogan, 0, -15.5, 27);
      // Faux bouton « OK ».
      ctx.fillStyle = C.barre;
      ctx.fillRect(-5, -13, 10, 3);
    }
    // Lignes de balayage.
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = -28; y < -9; y += 2) ctx.fillRect(-15, y, 30, 1);
    ctx.restore();
  }

  /** Dessine un ennemi selon son type. */
  function dessiner(ctx, e, secondes) {
    if (e.type === 'bug') bug(ctx, e, secondes);
    else if (e.type === 'virus') virus(ctx, e, secondes);
    else popup(ctx, e, secondes);
  }

  racine.LabyEnnemis = Object.freeze({ COULEURS: C, hauteurVirus, boite, dessiner });
})(globalThis);
