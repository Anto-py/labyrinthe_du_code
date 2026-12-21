/* ==========================================================
   tournage.js : le pilote automatique qui tourne les clips (étape B3).

   Chargé par index.html?tournage=<id> seulement, après le script du jeu,
   dont il emploie les fonctions et variables globales (maj, dessiner,
   demarrePartie, touches, joueur, etat…). Options : &graine=<n> impose la
   graine au lieu de la chercher ; &profil=<id> filme cet enseignant (Amara
   par défaut). Le profil ne touche que le dessin : même graine, même trajet.
   La prise s'appelle <profil>_<scène> (ex. karim_vision).

   1. Prise reproductible : temps fixe de 1/60 s, horloge virtuelle à la
      place de performance.now, Math.random remplacé par un générateur à
      graine. Même scène, même graine, mêmes images.
   2. Prise sûre : la scène est simulée sans rendu, graine après graine,
      jusqu'à la première où le pilote obtient l'issue voulue.
   3. Rendu : une image sur deux (30 par seconde) part en PNG vers
      serveur_tournage.py, qui assemble le MP4 et la planche-contact.

   État lisible en console : window.tournage.
   ========================================================== */
(async function () {
  'use strict';

  const DT = 1 / 60, IPS = 30, PAS_PAR_IMAGE = 60 / IPS, ESSAIS_GRAINE = 100;
  const RIEN = { gauche: false, droite: false, monter: false, descendre: false };
  const statut = (window.tournage = { id: modeTournage, etat: 'chargement' });
  const dire = (etape, plus = {}) => { Object.assign(statut, { etat: etape }, plus); console.log('[tournage]', etape, plus); };

  // Horloge virtuelle : les animations du rendu (performance.now) suivent le temps du jeu, pas celui de la machine.
  let horloge = 0;
  Object.defineProperty(performance, 'now', { value: () => horloge, configurable: true });
  // La porte ne lance pas la bande-annonce : le pilote note l'issue et le monde se fige.
  let fin = null;
  terminerPartie = (raison) => { fin = raison; etat = 'fini'; };

  try {
    const [scenes, temps] = await Promise.all(
      ['outils/scenes.json', 'musique/temps.json'].map((u) => fetch(u, { cache: 'no-store' }).then((r) => r.json())),
    );
    const scene = scenes.scenes.find((s) => s.id === modeTournage);
    if (!scene) throw new Error(`scène inconnue : ${modeTournage}`);
    const nomPrise = `${perso.id}_${scene.id}`;
    statut.prise = nomPrise;
    const duree = scene.duree_s ?? dureeMesures(temps, scene.mesures);
    const nImages = Math.round(duree * IPS);

    /** Remet la partie à zéro sous une graine ; renvoie le chemin du pilote, ou null. */
    function remettre(graine) {
      Math.random = LabyGeneration.hasardGraine(graine);
      horloge = 0; fin = null;
      pouvoirsDEssai.clear();
      for (const p of scene.pouvoirs) pouvoirsDEssai.add(p);
      touches.clear();
      flash = 0; alerteMunitions = 0; pauseOrigine = null; joueur.face = 1;
      demarrePartie();
      if (scene.niveau && scene.niveau !== 1) chargerNiveau(scene.niveau);
      munitions = scene.munitions ?? 0;
      joueur.invulnerable = scene.invulnerable_s ?? 0; // pas de clignotement de départ dans un clip
      hudVisible = !!scene.hud;
      if (!scene.banniere) banniere = null;
      if (scene.fenetre === false) fenetre = null;
      return LabySolveur.cheminParcours(tuile);
    }

    // Le pilote observe le jeu : un ennemi abattu, un coup encaissé.
    let tue = null, iCourant = 0;
    const eclatsDOrigine = eclatsEnnemi;
    eclatsEnnemi = (e) => { if (tue === null) tue = { i: iCourant, type: e.type }; eclatsDOrigine(e); };

    /** Une image de jeu à 60 par seconde, l'entrée venant du chemin ; `tirA` : image du tir. */
    function pas(chemin, i, tirA = -1) {
      iCourant = i;
      if (etat === 'jeu') {
        const e = chemin.images[i] || RIEN;
        touches.clear();
        if (e.gauche) touches.add('ArrowLeft');
        if (e.droite) touches.add('ArrowRight');
        if (e.monter) touches.add('ArrowUp');
        if (e.descendre) touches.add('ArrowDown');
        if (e.saut) joueur.tamponSaut = LabyMoteur.TAMPON_SAUT;
        if (i === tirA) tirer();
        const avant = { pares: reparationsNiveau, flash, ennemis: ennemis.slice(), tue };
        maj(DT);
        // Réparation qui pare un ennemi : le jeu ne montre rien, sinon le clignotement.
        // On rejoue l'éclair et la gerbe verte de tuer(), et l'ennemi éclate.
        if (reparationsNiveau > avant.pares && flash <= avant.flash) {
          flash = 0.35;
          const cx = joueur.x + joueur.w / 2, cy = joueur.y + joueur.h / 2;
          for (let k = 0; k < 10; k++) eclats.push({ x: cx, y: cy, vx: (Math.random() - 0.5) * 380, vy: -Math.random() * 320, vie: 0.7, couleur: '#7ee0a3' });
          for (const en of avant.ennemis) if (en.mort && !ennemis.includes(en)) eclatsDOrigine(en);
        }
      } else if (etat === 'mort') majMort(DT);
      horloge += 1000 * DT;
      // Vision qui s'ouvre : le halo passe d'une tuile à six au début du clip.
      if (ouverture) HALO.avec = HALO.sans + (rayonVision - HALO.sans) * lisse((i - ouverture.debut) / ouverture.images);
    }
    // Mini-carte mise en évidence (scene.mini_carte) : elle grandit du coin vers le
    // haut-centre de l'image, cadre lumineux qui pulse. Dessin seul, la partie n'en sait rien.
    let evidence = null;
    const miniCarteDOrigine = dessinerMiniCarte;
    dessinerMiniCarte = () => {
      if (!evidence) return miniCarteDOrigine();
      const larg = 150, haut = tuile.rows * TILE * (larg / (tuile.cols * TILE));
      const bx = LARGEUR - larg - 14 - 4.5, by = 52 - 4.5, bw = larg + 9, bh = haut + 9;
      const u = lisse((iCourant - evidence.debut) / evidence.images)
        * (evidence.retour === null ? 1 : 1 - lisse((iCourant - evidence.retour) / evidence.images));
      const k = 1 + (evidence.echelle - 1) * u;
      const cx0 = bx + bw / 2, cy0 = by + bh / 2;
      const cx = cx0 + (LARGEUR / 2 - cx0) * u, cy = cy0 + (16 + (bh * evidence.echelle) / 2 - cy0) * u;
      ctx.save();
      ctx.translate(cx - k * cx0, cy - k * cy0);
      ctx.scale(k, k);
      const pulse = 0.55 + 0.45 * Math.sin((iCourant - evidence.debut) * DT * Math.PI * 2 / 0.8);
      ctx.shadowColor = P.ambreDoux; ctx.shadowBlur = 18 * u * pulse / k * 2;
      ctx.strokeStyle = `rgba(255,200,110,${0.35 + 0.6 * u * pulse})`; ctx.lineWidth = 2 / k * 1.5;
      ctx.strokeRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.shadowBlur = 0;
      miniCarteDOrigine();
      ctx.restore();
    };

    const rayonVision = HALO.avec;
    const lisse = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
    let ouverture = null;

    /** Joue `total` images ; renvoie ce qui s'y est passé, image par image. */
    function jouer(chemin, total, { tirA = -1, alignes = null } = {}) {
      const vu = { mort: null, porte: null, coup: null };
      for (let i = 0; i < total; i++) {
        pas(chemin, i, tirA);
        if (alignes && etat === 'jeu' && bugAligne()) alignes.push(i);
        if (vu.coup === null && reparationsNiveau > 0) vu.coup = i;
        if (vu.porte === null && fin === 'porte') vu.porte = i;
        if (etat === 'mort') { vu.mort = i; break; }
        if (fin === 'porte' && !alignes) break;
      }
      return vu;
    }

    /** Un Bug dans l'axe du tir, à portée de halo, rien entre les deux. */
    function bugAligne() {
      if (recharge > 0) return false;
      const jx = joueur.x + joueur.w / 2, py = joueur.y + joueur.h / 2 - 3;
      return ennemis.some((e) => !e.mort && e.type === 'bug'
        && Math.sign(e.x - jx) === joueur.face && Math.abs(e.x - jx) < 5 * TILE
        && py > e.y - TILE && py < e.y + 6
        && LabyMoteur.ligneDeVue(tuile, jx, py, e.x, e.y - 12));
    }

    const N = nImages * PAS_PAR_IMAGE;
    const geste = scene.geste || null;

    /** L'issue voulue tient-elle entre 0 et la dernière image filmée ? */
    function issueTenue(vu, a) {
      const finClip = a + N;
      if (vu.mort !== null && vu.mort < finClip) return `mort à ${(vu.mort * DT).toFixed(2)} s`;
      if (vu.coup !== null && vu.coup < finClip && !scene.reparation) return 'coup encaissé';
      if (scene.issue === 'porte' && (vu.porte === null || vu.porte >= finClip)) return 'porte non atteinte';
      if (scene.issue === 'vivant' && vu.porte !== null && vu.porte < finClip) return 'porte atteinte avant la fin';
      return null;
    }

    /** Prépare une graine : chemin, amorce et geste ; renvoie la prise, ou la raison de l'échec. */
    function simuler(graine) {
      const chemin0 = remettre(graine);
      if (!chemin0) return { raison: 'aucun chemin' };
      const longueur = chemin0.images.length + 120;

      if (!geste) {
        const a = scene.amorce === 'porte_a_la_fin'
          ? Math.max(0, chemin0.images.length - N)
          : Math.round((scene.amorce || 0) / DT);
        const raison = issueTenue(jouer(chemin0, a + N), a);
        return raison ? { raison } : { ok: true, amorce: a, tirA: -1 };
      }

      const auGeste = Math.round(geste.a_s / DT); // image du clip où le geste doit tomber
      if (geste.type === 'coup') {
        // Un coup encaissé (Réparation le pare) : l'amorce le place à geste.a_s.
        const vu = jouer(chemin0, longueur);
        if (vu.coup === null) return { raison: 'aucun coup' };
        const a = vu.coup - auGeste;
        if (a < 0) return { raison: 'coup trop tôt' };
        const raison = issueTenue(vu, a);
        return raison ? { raison } : { ok: true, amorce: a, tirA: -1 };
      }

      if (geste.type === 'tir') {
        // Un Bug abattu : on essaie chaque instant où un Bug est dans l'axe,
        // puis l'amorce place l'impact à geste.a_s.
        const alignes = [];
        jouer(chemin0, longueur, { alignes });
        if (!alignes.length) return { raison: 'aucun Bug dans l\'axe' };
        let essais = 0, derniere = '';
        for (let k = 0; k < alignes.length && essais < 40; k++) {
          if (k > 0 && alignes[k] - alignes[k - 1] < 4) continue; // un essai par fenêtre de 4 images
          essais++;
          const tirA = alignes[k];
          remettre(graine); tue = null;
          const vu = jouer(chemin0, longueur, { tirA });
          if (!tue || tue.type !== 'bug') { derniere = 'tir manqué'; continue; }
          const a = tue.i - auGeste;
          if (a < Math.round((geste.amorce_min_s ?? 0) / DT)) { derniere = 'impact trop tôt'; continue; }
          derniere = issueTenue(vu, a);
          if (!derniere) return { ok: true, amorce: a, tirA };
        }
        return { raison: derniere || 'aucun tir' };
      }
      return { raison: `geste inconnu : ${geste.type}` };
    }

    // Prise sûre : première graine qui donne l'issue voulue.
    dire('recherche de graine', { duree, nImages });
    let graine = parametres.has('graine') ? Number(parametres.get('graine')) : scene.graine_depart ?? 1;
    const rejets = [];
    let prise;
    for (let essai = 0; ; essai++, graine++) {
      prise = simuler(graine);
      if (prise.ok) break;
      rejets.push(`${graine} : ${prise.raison}`);
      if (parametres.has('graine') || essai >= ESSAIS_GRAINE) throw new Error(`aucune graine sûre (${rejets.slice(-5).join(' ; ')})`);
    }

    // Rendu : même graine, même film.
    dire('rendu', { graine, rejets });
    await envoyer(`debut?scene=${nomPrise}`);
    const chemin = remettre(graine), a = prise.amorce;
    tue = null;
    if (scene.ouverture_halo_s) ouverture = { debut: a, images: Math.round(scene.ouverture_halo_s / DT) };
    if (scene.mini_carte) {
      const m = scene.mini_carte;
      evidence = { debut: a + Math.round((m.debut_s ?? 0) / DT), images: Math.max(1, Math.round((m.croissance_s ?? 0.5) / DT)), echelle: m.echelle ?? 3,
        retour: m.retour_s == null ? null : a + Math.round(m.retour_s / DT) };
    }
    let i = 0;
    for (; i < a; i++) pas(chemin, i, prise.tirA);
    for (let k = 0; k < nImages; k++) {
      for (let p = 0; p < PAS_PAR_IMAGE; p++, i++) pas(chemin, i, prise.tirA);
      dessiner();
      const png = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
      await envoyer(`image?scene=${nomPrise}&n=${k}`, png);
      if (k % 30 === 0) statut.image = k;
    }
    const geste_s = tue ? +((tue.i - a) * DT).toFixed(3) : undefined;
    const resultat = await (await envoyer(`fin?scene=${nomPrise}&ips=${IPS}`)).json();
    dire('fini', { graine, amorce_s: +(a * DT).toFixed(3), impact_s: geste_s, issue: fin ?? 'vivant', ...resultat });
  } catch (err) {
    dire('erreur', { message: err.message });
  }

  /** Durée des mesures [début, fin] (incluses), du premier temps de l'une au premier temps de la suivante. */
  function dureeMesures(t, [debut, finMesure]) {
    const p = t.premiers_temps;
    const apres = finMesure < p.length ? p[finMesure] : t.duree_s;
    return apres - p[debut - 1];
  }

  async function envoyer(chemin, corps) {
    const r = await fetch(`/tournage/${chemin}`, { method: 'POST', body: corps });
    if (!r.ok) throw new Error(`serveur de tournage : ${r.status} ${await r.text()}`);
    return r;
  }
})();
