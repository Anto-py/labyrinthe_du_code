/* ==========================================================
   generation.js : génération des niveaux du Labyrinthe du code.

   Script classique, chargé par index.html après moteur.js, dont il
   lit les constantes (tuiles, niveau d'apparition des Hallucinations).
   Il expose LabyGeneration : générateur à graine, génération d'un
   niveau, niveau dessiné à la main et niveau d'essai. Testé par
   interface/src/tests/moteur.test.ts, avec le moteur et le solveur.
   ========================================================== */
(function (global) {
  'use strict';

  const M = global.LabyMoteur;
  if (!M) throw new Error('generation.js demande moteur.js, chargé avant lui');
  const { TILE, SOLIDE, VIDE, ECHELLE, TROU, LEURRE, NIVEAU_HALLUCINATION, VITESSE, estSolide } = M;

  // Vitesse des ennemis (J7) : elle croît avec le niveau, plafonnée à une part
  // de la course du joueur, atteinte vers le niveau 10 ; au-delà, la difficulté
  // vient de la taille du niveau et de la Fenêtre de contexte, pas d'un ennemi
  // plus rapide que soi.
  const vitesseBug = (n) => Math.min(95 + 12 * n, 0.8 * VITESSE);
  const vitesseVirus = (n) => Math.min(60 + 9 * n, 0.6 * VITESSE);

  /** Générateur pseudo-aléatoire à graine (mulberry32) : même graine, même niveau. */
  function hasardGraine(graine) {
    let a = graine >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ========== Génération du niveau ==========
     Grille de tuiles : SOLIDE (roche), VIDE (air), ECHELLE, TROU (mortel).
     Le niveau empile des étages de 4 ou 5 tuiles d'air, chacun découpé en
     secteurs. Deux secteurs voisins sont séparés par un mur, un hall ouvert
     ou un tunnel (plafond abaissé à 3 tuiles d'air) ; deux étages sont
     reliés par des échelles. Les passages forment un graphe sans pont
     (2-arête-connexe) : couper n'importe lequel laisse un autre chemin.
     Des fosses mortelles creusent le sol ; au-delà de 2 tuiles, une
     plateforme les surplombe. La porte est toujours dans le secteur le plus
     à droite. `hasard` remplace Math.random pour rejouer un niveau. */

  const AIR_TUNNEL = 3;          // tuiles d'air sous un plafond de tunnel
  const HAUTEUR_PLATEFORME = 2;  // plateforme à 2 tuiles du sol (le saut monte de 2,6)
  const COURSE_MAX = 8;          // tuiles de sol qu'on peut parcourir sans rien sauter

  /** Ponts d'un graphe non orienté : indices des arêtes dont la coupure le déconnecte. */
  function ponts(nbNoeuds, aretes) {
    const voisins = Array.from({ length: nbNoeuds }, () => []);
    aretes.forEach((a, i) => { voisins[a.a].push([a.b, i]); voisins[a.b].push([a.a, i]); });
    const ordre = Array(nbNoeuds).fill(-1), bas = Array(nbNoeuds).fill(0);
    const resultat = [];
    let t = 0;
    const visiter = (u, areteParent) => {
      ordre[u] = bas[u] = t++;
      for (const [v, i] of voisins[u]) {
        if (i === areteParent) continue;
        if (ordre[v] === -1) {
          visiter(v, i);
          bas[u] = Math.min(bas[u], bas[v]);
          if (bas[v] > ordre[u]) resultat.push(i);
        } else bas[u] = Math.min(bas[u], ordre[v]);
      }
    };
    for (let u = 0; u < nbNoeuds; u++) if (ordre[u] === -1) visiter(u, -1);
    return resultat;
  }

  function genererNiveau(n, hasard = Math.random) {
    const alea = (min, max) => min + Math.floor(hasard() * (max - min + 1));
    const tirage = (liste) => liste[Math.floor(hasard() * liste.length)];
    const melanger = (t) => {
      for (let i = t.length - 1; i > 0; i--) { const k = Math.floor(hasard() * (i + 1)); [t[i], t[k]] = [t[k], t[i]]; }
      return t;
    };

    const nbEtages = Math.min(3 + Math.floor((n - 1) / 2), 6);
    const cols = Math.min(44 + (n - 1) * 6, 100);

    // Étages : `haut` = première rangée d'air, `sol` = rangée de la dalle porteuse.
    const etages = [];
    let rang = 1;
    for (let e = 0; e < nbEtages; e++) {
      const air = alea(4, 5);
      etages.push({ haut: rang, sol: rang + air });
      rang += air + 1;
    }
    const rows = rang;
    const grille = Array.from({ length: rows }, () => Array(cols).fill(SOLIDE));

    // Secteurs : tronçons de 7 à 13 colonnes, séparés par une colonne de mur.
    const secteurs = [];
    for (let e = 0; e < nbEtages; e++) {
      let x = 1;
      while (x <= cols - 2) {
        let l = alea(7, 13);
        if (cols - 2 - (x + l - 1) < 8) l = cols - 1 - x; // pas de reliquat trop étroit
        secteurs.push({ id: secteurs.length, e, x0: x, x1: x + l - 1 });
        x += l + 1;
      }
    }
    for (const s of secteurs) {
      const et = etages[s.e];
      for (let r = et.haut; r < et.sol; r++) for (let c = s.x0; c <= s.x1; c++) grille[r][c] = VIDE;
    }

    // Passages possibles : un mur à ouvrir entre voisins d'étage, une échelle
    // entre deux secteurs superposés sur au moins 4 colonnes.
    const candidats = [];
    for (let i = 1; i < secteurs.length; i++) {
      const a = secteurs[i - 1], b = secteurs[i];
      if (a.e === b.e) candidats.push({ a: a.id, b: b.id, type: 'mur', c: a.x1 + 1, e: a.e });
    }
    for (const a of secteurs) for (const b of secteurs) {
      if (b.e !== a.e + 1) continue;
      const lo = Math.max(a.x0, b.x0) + 1, hi = Math.min(a.x1, b.x1) - 1;
      if (hi - lo >= 1) candidats.push({ a: a.id, b: b.id, type: 'echelle', lo, hi, e: a.e });
    }

    // Un passage se « réalise » dans la grille : mur ouvert (hall ou tunnel),
    // ou échelle posée sur une colonne libre. Une échelle peut échouer
    // (aucune colonne libre) : le graphe se juge sur les passages réalisés.
    const plafondBas = new Set(); // `${étage},${colonne}`
    const echelles = [];          // { c, e } : de l'étage e à l'étage e + 1
    const libre = (e, c, ecartMin) => c > 3 && c < cols - 4 && !plafondBas.has(`${e},${c}`) &&
      !echelles.some((l) => Math.abs(l.c - c) < ecartMin && Math.abs(l.e - e) <= 1);
    const realiser = (k, tunnelPermis) => {
      const et = etages[k.e];
      if (k.type === 'mur') {
        for (let r = et.haut; r < et.sol; r++) grille[r][k.c] = VIDE;
        if (tunnelPermis && hasard() < 0.45) {
          const c0 = Math.max(1, k.c - alea(2, 4)), c1 = Math.min(cols - 2, k.c + alea(2, 4));
          for (let c = c0; c <= c1; c++) {
            for (let r = et.haut; r < et.sol - AIR_TUNNEL; r++) grille[r][c] = SOLIDE;
            plafondBas.add(`${k.e},${c}`);
          }
        }
        return true;
      }
      for (const ecartMin of [3, 2]) {
        const options = [];
        for (let c = k.lo; c <= k.hi; c++) if (libre(k.e, c, ecartMin) && libre(k.e + 1, c, ecartMin)) options.push(c);
        if (options.length === 0) continue;
        const c = tirage(options);
        // De la dalle de l'étage du haut au sol du bas : le sommet affleure le sol du haut.
        for (let r = et.sol; r < etages[k.e + 1].sol; r++) grille[r][c] = ECHELLE;
        echelles.push({ c, e: k.e });
        return true;
      }
      return false;
    };

    // Défaut du graphe : zones isolées en trop (de loin le plus grave : relier
    // deux zones crée d'abord un passage obligé), puis passages obligés (ponts).
    const defauts = (aretes) => {
      const p = secteurs.map((s) => s.id);
      const rac = (u) => (p[u] === u ? u : (p[u] = rac(p[u])));
      let zones = secteurs.length;
      for (const a of aretes) { const ra = rac(a.a), rb = rac(a.b); if (ra !== rb) { p[ra] = rb; zones--; } }
      return 1000 * (zones - 1) + ponts(secteurs.length, aretes).length;
    };

    // Passages prévus : on retient, dans un ordre tiré au hasard, chaque
    // passage qui réduit les défauts, puis quelques autres pour varier.
    // Murs d'abord (les tunnels disent où les échelles ne vont pas),
    // échelles ensuite, puis réparation si une échelle a été abandonnée.
    const reste = melanger(candidats.slice());
    const prevus = [];
    for (let i = reste.length - 1; i >= 0; i--) {
      if (defauts([...prevus, reste[i]]) < defauts(prevus)) prevus.push(reste.splice(i, 1)[0]);
    }
    for (let i = reste.length - 1; i >= 0; i--) if (hasard() < 0.15) prevus.push(reste.splice(i, 1)[0]);
    const realises = [];
    for (const k of prevus) if (k.type === 'mur' && realiser(k, true)) realises.push(k);
    for (const k of prevus) if (k.type === 'echelle' && realiser(k, true)) realises.push(k);
    for (let i = 0; i < reste.length && defauts(realises) > 0; i++) {
      const k = reste[i];
      if (defauts([...realises, k]) < defauts(realises) && realiser(k, false)) realises.push(k);
    }

    // Départ dans un secteur de gauche, porte dans un secteur de droite, à un autre étage.
    const sDepart = tirage(secteurs.filter((s) => s.x0 === 1));
    const aDroite = secteurs.filter((s) => s.x1 === cols - 2);
    const sPorte = tirage(aDroite.filter((s) => s.e !== sDepart.e).length ? aDroite.filter((s) => s.e !== sDepart.e) : aDroite);
    const spawn = { c: 2, r: etages[sDepart.e].sol - 1 };
    const sortie = { c: cols - 3, r: etages[sPorte.e].sol - 1 };

    // Une colonne est « prise » si une échelle y passe à ±2 tuiles, ou si c'est un tunnel.
    const prise = (e, c) => plafondBas.has(`${e},${c}`) ||
      echelles.some((l) => Math.abs(l.c - c) <= 2 && (l.e === e || l.e + 1 === e));
    const presDe = (e, c, cible, sCible, d) => sCible.e === e && Math.abs(c - cible.c) < d;

    // Fosses mortelles dans le sol ; au-delà de 2 tuiles, une plateforme au-dessus.
    const plateformes = []; // { e, c0, c1, libre }
    const fosses = [];      // { r, c0, l } : les étroites (sans plateforme), candidates au faux sol
    for (const s of secteurs) {
      if (hasard() > 0.35 + 0.05 * n) continue;
      const et = etages[s.e];
      const l = alea(1, n >= 3 ? 4 : 3);
      const c0 = alea(s.x0 + 2, s.x1 - 1 - l);
      if (c0 < s.x0 + 2) continue;
      let ok = true;
      for (let c = c0 - 1; c <= c0 + l; c++) {
        if (prise(s.e, c) || presDe(s.e, c, spawn, sDepart, 6) || presDe(s.e, c, sortie, sPorte, 4)) ok = false;
      }
      if (!ok) continue;
      for (let c = c0; c < c0 + l; c++) grille[et.sol][c] = TROU;
      if (l >= 3) {
        for (let c = c0; c < c0 + l; c++) grille[et.sol - HAUTEUR_PLATEFORME][c] = SOLIDE;
        plateformes.push({ e: s.e, c0, c1: c0 + l - 1, libre: false });
      } else fosses.push({ e: s.e, r: et.sol, c0, l });
    }
    // Plateformes libres, qui portent une disquette.
    for (const s of secteurs) {
      if (hasard() > 0.3) continue;
      const et = etages[s.e];
      const l = alea(2, 4);
      const c0 = alea(s.x0 + 1, s.x1 - l);
      let ok = c0 >= s.x0 + 1;
      for (let c = c0 - 1; ok && c <= c0 + l; c++) {
        if (prise(s.e, c) || grille[et.sol][c] === TROU || grille[et.sol - HAUTEUR_PLATEFORME][c] === SOLIDE ||
            presDe(s.e, c, spawn, sDepart, 3) || presDe(s.e, c, sortie, sPorte, 3)) ok = false;
      }
      if (!ok) continue;
      for (let c = c0; c < c0 + l; c++) grille[et.sol - HAUTEUR_PLATEFORME][c] = SOLIDE;
      plateformes.push({ e: s.e, c0, c1: c0 + l - 1, libre: true });
    }

    // Aucun couloir dégagé (décision d'Antonin, 2026-12-04) : les murs ouverts
    // entre secteurs forment de longs halls où l'on file d'une traite. Toute
    // course de plus de COURSE_MAX tuiles au sol d'un étage est coupée par une
    // borne (1 tuile de haut) ou un muret (2 tuiles), qu'on saute. Jamais sur
    // une échelle ni au bord d'une fosse, jamais à côté du départ ou de la porte ;
    // dans un tunnel (3 tuiles d'air), seulement une borne : le saut la franchit,
    // tête au plafond. Le solveur vérifie ensuite que le niveau se termine.
    const courseLibre = (e, c) => {
      const sol = etages[e].sol, pied = grille[sol][c], corps = grille[sol - 1][c];
      return (pied === SOLIDE || pied === ECHELLE) && (corps === VIDE || corps === ECHELLE);
    };
    const bornePossible = (e, c) => {
      const sol = etages[e].sol;
      if (presDe(e, c, spawn, sDepart, 3) || presDe(e, c, sortie, sPorte, 3)) return false;
      // Entrée de tunnel : le saut a une hauteur fixe ; qui saute juste devant
      // l'entrée a la tête au-dessus du plafond et s'y cogne de côté. Dans le
      // tunnel, au moins une colonne de tunnel de chaque côté ; dehors, aucune
      // entrée à moins de 2 colonnes.
      const tunnel = (k) => plafondBas.has(`${e},${k}`);
      if (tunnel(c) ? !tunnel(c - 1) || !tunnel(c + 1) : [-2, -1, 1, 2].some((dc) => tunnel(c + dc))) return false;
      if (grille[sol][c] !== SOLIDE || grille[sol][c - 1] === TROU || grille[sol][c + 1] === TROU) return false;
      for (let r = sol - AIR_TUNNEL; r < sol; r++) if (grille[r][c] !== VIDE) return false; // ni échelle, ni plateforme, ni mur
      return true;
    };
    for (let e = 0; e < nbEtages; e++) {
      const abandonnees = new Set(); // débuts de course où rien n'est posable
      for (let garde = 0; garde < cols; garde++) {
        // Première course trop longue de l'étage, de gauche à droite.
        let debut = -1, trop = null;
        for (let c = 1; c <= cols - 1 && !trop; c++) {
          if (c < cols - 1 && courseLibre(e, c)) { if (debut < 0) debut = c; continue; }
          if (debut >= 0 && c - debut > COURSE_MAX && !abandonnees.has(debut)) trop = [debut, c - 1];
          debut = -1;
        }
        if (!trop) break;
        // L'obstacle se pose au plus loin dans la fenêtre permise, pour espacer les sauts.
        const [d0, d1] = trop;
        let place = -1;
        for (let c = Math.min(d0 + COURSE_MAX, d1 - 1); c >= d0 + 2 && place < 0; c--) if (bornePossible(e, c)) place = c;
        for (let c = d0 + COURSE_MAX + 1; c <= d1 - 2 && place < 0; c++) if (bornePossible(e, c)) place = c;
        if (place < 0) { abandonnees.add(d0); continue; } // tunnel, échelles : la course reste, le test le dira
        const sol = etages[e].sol;
        grille[sol - 1][place] = SOLIDE;
        if (!plafondBas.has(`${e},${place}`) && hasard() < 0.35) grille[sol - 2][place] = SOLIDE; // muret de 2 tuiles
      }
    }

    // Cases de sol : air posé sur de la roche (sol d'étage, de tunnel ou de plateforme).
    const estSol = (c, r) => grille[r]?.[c] === VIDE && grille[r + 1]?.[c] === SOLIDE;
    const sols = [];
    for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) if (estSol(c, r)) sols.push({ c, r });
    const loinDe = (s, cible, d) => Math.abs(s.c - cible.c) + Math.abs(s.r - cible.r) >= d;
    const presEchelle = (s, d) => echelles.some((l) => Math.abs(l.c - s.c) <= d &&
      s.r >= etages[l.e].haut && s.r < etages[l.e + 1].sol);
    const pris = new Set([`${spawn.c},${spawn.r}`, `${sortie.c},${sortie.r}`]);
    const libreSol = (s) => !pris.has(`${s.c},${s.r}`) && loinDe(s, sortie, 3);

    // Sauvegardes : d'abord une par plateforme, puis au hasard.
    const butins = [];
    const poserButin = (s) => { butins.push({ x: (s.c + 0.5) * TILE, y: (s.r + 0.55) * TILE, pris: false }); pris.add(`${s.c},${s.r}`); };
    for (const p of melanger(plateformes.slice())) {
      const r = etages[p.e].sol - HAUTEUR_PLATEFORME - 1;
      const s = { c: alea(p.c0, p.c1), r };
      if (estSol(s.c, s.r) && libreSol(s) && loinDe(s, spawn, 4)) poserButin(s);
    }
    const nbSauvegardes = 4 + Math.min(n, 5);
    for (let i = 0; i < nbSauvegardes * 12 && butins.length < nbSauvegardes; i++) {
      const s = tirage(sols);
      if (libreSol(s) && loinDe(s, spawn, 4)) poserButin(s);
    }

    // Ennemis : loin du départ ; Pop-up et Bug jamais au pied ni au sommet d'une échelle.
    // Chaque type parcourt toutes les cases de sol, dans un ordre tiré au hasard :
    // s'il en existe une qui convient, il est posé (les trois types à chaque niveau).
    const segment = (s) => {
      let g = s.c, d = s.c;
      while (estSol(g - 1, s.r)) g--;
      while (estSol(d + 1, s.r)) d++;
      return [g, d];
    };
    const ennemis = [];
    const combien = (type) => ennemis.filter((e) => e.type === type).length;
    const nbBugs = Math.min(2 + n, 8);
    for (const s of melanger(sols.slice())) {
      if (combien('bug') >= nbBugs) break;
      const [g, d] = segment(s);
      if (d - g < 3 || !libreSol(s) || !loinDe(s, spawn, 8) || presEchelle(s, 2)) continue;
      const mini = Math.max(g, s.c - 3), maxi = Math.min(d, s.c + 3);
      ennemis.push({ type: 'bug', x: (s.c + 0.5) * TILE, y: (s.r + 1) * TILE, dir: 1, minC: (mini + 0.5) * TILE, maxC: (maxi + 0.5) * TILE, v: vitesseBug(n) });
      pris.add(`${s.c},${s.r}`);
    }
    const nbVirus = Math.min(1 + Math.floor(n / 2), 4);
    for (const s of melanger(sols.slice())) {
      if (combien('virus') >= nbVirus) break;
      if (!libreSol(s) || !loinDe(s, spawn, 9)) continue;
      ennemis.push({ type: 'virus', x: (s.c + 0.5) * TILE, y: (s.r + 1) * TILE, dir: 1, v: vitesseVirus(n) });
      pris.add(`${s.c},${s.r}`);
    }
    const nbPopup = Math.min(1 + Math.floor(n / 2), 5);
    for (const s of melanger(sols.slice())) {
      if (combien('pop') >= nbPopup) break;
      if (!libreSol(s) || !loinDe(s, spawn, 8) || presEchelle(s, 3)) continue;
      ennemis.push({ type: 'pop', x: (s.c + 0.5) * TILE, y: (s.r + 1) * TILE, v: 0, recharge: 1 + hasard() * 1.5, telegraphe: 0 });
      pris.add(`${s.c},${s.r}`);
    }

    // Hallucinations (niveau 3 et au-delà) : posées en dernier, sur un décor
    // déjà peuplé. Trois formes : un pan de sol ordinaire (il s'effondre en
    // fosse de 1 ou 2 tuiles, qu'on franchit d'un saut), un sol qui recouvre
    // une fosse étroite déjà creusée (même effet), une plateforme libre qui
    // porte souvent sa disquette, en appât (elle s'effondre en vide, on tombe
    // de 2 tuiles). Jamais une plateforme au-dessus d'une fosse large : elle
    // serait le seul passage. Jamais sous un ennemi ni sur sa ronde. Le
    // solveur juge le niveau leurres effondrés (sansLeurres) : aucun n'est
    // nécessaire pour finir.
    const leurres = [];
    if (n >= NIVEAU_HALLUCINATION) {
      // Le Virus flotte : il n'a pas besoin de sol. Bug (sa ronde) et Pop-up, si.
      const porteEnnemi = (r, c0, c1) => ennemis.some((en) => {
        if (en.type === 'virus' || Math.round(en.y / TILE) !== r) return false;
        const g = en.type === 'bug' ? en.minC : en.x, d = en.type === 'bug' ? en.maxC : en.x;
        return d > c0 * TILE - TILE && g < (c1 + 1) * TILE + TILE;
      });
      const fauxSols = [];
      // Au plus un faux sol par secteur : toutes ses positions, dans un ordre tiré au hasard.
      // Jamais dans un tunnel ni contre une échelle (une colonne de marge, pas deux : les
      // échelles sont serrées, la marge de `prise` ne laisserait presque aucune place).
      const contreEchelle = (e, c) => plafondBas.has(`${e},${c}`) ||
        echelles.some((l) => Math.abs(l.c - c) <= 1 && (l.e === e || l.e + 1 === e));
      for (const s of secteurs) {
        const r = etages[s.e].sol, l = alea(1, 2);
        const positions = [];
        for (let c0 = s.x0 + 1; c0 <= s.x1 - l; c0++) positions.push(c0);
        for (const c0 of melanger(positions)) {
          let ok = !porteEnnemi(r, c0, c0 + l - 1);
          for (let c = c0 - 1; ok && c <= c0 + l; c++) {
            if (grille[r][c] !== SOLIDE || grille[r - 1][c] !== VIDE || contreEchelle(s.e, c) ||
                presDe(s.e, c, spawn, sDepart, 6) || presDe(s.e, c, sortie, sPorte, 4)) ok = false;
          }
          if (ok) { fauxSols.push({ r, c0, c1: c0 + l - 1, devient: TROU }); break; }
        }
      }
      const candidats = [
        ...fauxSols,
        // Recouvrir une fosse ne doit pas rouvrir un couloir dégagé (on traverse un leurre en courant).
        ...fosses.filter((f) => {
          let g = f.c0, d = f.c0 + f.l - 1;
          while (courseLibre(f.e, g - 1)) g--;
          while (courseLibre(f.e, d + 1)) d++;
          return d - g + 1 <= COURSE_MAX;
        }).map((f) => ({ r: f.r, c0: f.c0, c1: f.c0 + f.l - 1, devient: TROU })),
        ...plateformes.filter((p) => p.libre).map((p) => ({ r: etages[p.e].sol - HAUTEUR_PLATEFORME, c0: p.c0, c1: p.c1, devient: VIDE })),
      ].filter((k) => !porteEnnemi(k.r, k.c0, k.c1));
      for (const k of melanger(candidats).slice(0, Math.min(n - 1, 6))) {
        const cases = [];
        for (let c = k.c0; c <= k.c1; c++) { grille[k.r][c] = LEURRE; cases.push({ c, r: k.r }); }
        leurres.push({ cases, devient: k.devient, minuteur: -1, tombe: false });
      }
    }

    return { cols, rows, grille, spawn, sortie, butins, ennemis, leurres };
  }

  /**
   * Niveau dessiné à la main, une chaîne par rangée :
   * # roche, . air, H échelle, ^ trou, S départ, P porte PUBLIER,
   * ~ leurre qui s'effondre en trou, L leurre qui s'effondre en vide
   * (des caractères identiques qui se suivent sur une rangée forment un seul leurre).
   * Sert aux tests et au niveau d'essai (index.html?essai).
   */
  function niveauDepuisTexte(lignes) {
    // B, V, U : un Bug, un Virus, un Pop-up (pop-Up : P est déjà la porte), debout sur la case du dessous.
    const codes = { '#': SOLIDE, '.': VIDE, 'H': ECHELLE, '^': TROU, 'S': VIDE, 'P': VIDE, '~': LEURRE, 'L': LEURRE, 'B': VIDE, 'V': VIDE, 'U': VIDE };
    let spawn = null, sortie = null;
    const leurres = [];
    const places = [];
    const grille = lignes.map((ligne, r) => [...ligne].map((car, c) => {
      if (!(car in codes)) throw new Error(`caractère inconnu « ${car} » rangée ${r}`);
      if (car === 'S') spawn = { c, r };
      if (car === 'P') sortie = { c, r };
      if (car === 'B' || car === 'V' || car === 'U') places.push({ car, c, r });
      if (car === '~' || car === 'L') {
        if (ligne[c - 1] !== car) leurres.push({ cases: [], devient: car === '~' ? TROU : VIDE, minuteur: -1, tombe: false });
        leurres[leurres.length - 1].cases.push({ c, r });
      }
      return codes[car];
    }));
    if (!spawn || !sortie) throw new Error('il faut un S (départ) et un P (porte)');
    // Réglages du niveau 1 de genererNiveau ; le Bug patrouille 3 colonnes de chaque côté
    // au plus, tant qu'il a de l'air devant lui et de la roche sous ses pattes.
    const marchable = (c, r) => c >= 0 && c < grille[r].length && !estSolide(grille[r][c]) && grille[r + 1][c] === SOLIDE;
    const ennemis = places.map(({ car, c, r }) => {
      const x = (c + 0.5) * TILE, y = (r + 1) * TILE;
      if (car === 'V') return { type: 'virus', x, y, dir: 1, v: 69 };
      if (car === 'U') return { type: 'pop', x, y, v: 0, recharge: 1.5, telegraphe: 0 };
      let g = c, d = c;
      while (g > c - 3 && marchable(g - 1, r)) g--;
      while (d < c + 3 && marchable(d + 1, r)) d++;
      return { type: 'bug', x, y, dir: 1, minC: (g + 0.5) * TILE, maxC: (d + 0.5) * TILE, v: 107 };
    });
    return { cols: grille[0].length, rows: grille.length, grille, spawn, sortie, butins: [], ennemis, leurres };
  }

  /**
   * Niveau d'essai (index.html?essai), sur lequel se vérifient les critères
   * de J1 : un trou de 2 tuiles, une marche de 2 tuiles, une échelle dont le
   * sommet affleure le sol du haut, un tunnel de 3 tuiles d'air. Les trois
   * ennemis y sont, pour les voir en pleine lumière : un Bug entre le trou et
   * la marche, un autre après l'échelle, un Pop-up à l'écart à gauche en haut,
   * un Virus devant la porte.
   */
  const NIVEAU_ESSAI = Object.freeze([
    '########################################',
    '#..........................######......#',
    '#......................................#',
    '#......................................#',
    '#...........U..................V.....P.#',
    '######################H#################',
    '#.....................H................#',
    '#.....................H................#',
    '#.............####....H................#',
    '#.S........B..####....H.......B........#',
    '#######^^###############################',
    '########################################',
  ]);

  /**
   * Plus longue course du niveau : suite de colonnes d'une même rangée où
   * l'on court sans rien sauter (pied sur roche, échelle ou leurre, corps
   * dans l'air ou une échelle). Un leurre compte comme du sol : on le
   * traverse en courant avant qu'il ne tombe.
   */
  function plusLongueCourse(niv) {
    let max = 0;
    for (let r = 0; r < niv.rows - 1; r++) {
      let n = 0;
      for (let c = 0; c < niv.cols; c++) {
        const pied = niv.grille[r + 1][c], corps = niv.grille[r][c];
        const libre = (pied === SOLIDE || pied === ECHELLE || pied === LEURRE) && (corps === VIDE || corps === ECHELLE);
        n = libre ? n + 1 : 0;
        if (n > max) max = n;
      }
    }
    return max;
  }

  global.LabyGeneration = Object.freeze({ NIVEAU_ESSAI, COURSE_MAX, plusLongueCourse, hasardGraine, genererNiveau, niveauDepuisTexte });
})(globalThis);
