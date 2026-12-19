/* ==========================================================
   solveur.js : le niveau se termine-t-il ?

   Script classique, chargé par index.html après moteur.js et
   generation.js, dont il lit les objets LabyMoteur et LabyGeneration. Il expose LabySolveur. Le test
   vitest (interface/src/tests/moteur.test.ts) le charge hors
   navigateur, avec le moteur.

   Parcours sur la vraie physique. Un état = une position stable du
   joueur (au sol, ou figé sur une échelle). Depuis chaque état, on
   rejoue un répertoire de gestes image par image avec avancerJoueur,
   à 60 images par seconde ; chaque position stable atteinte sans
   mourir devient un nouvel état. Soluble si un geste touche la porte.
   Le Pop-up, immobile, compte comme un obstacle mortel ; les ennemis
   mobiles sont ignorés (on peut les éviter ou les tuer). Les états
   les plus proches de la porte sont explorés d'abord. Le répertoire
   n'exploite ni le temps de coyote ni le bord extrême des plateformes :
   le solveur est plus prudent qu'un joueur habile, jamais plus permissif.
   ========================================================== */
(function (global) {
  'use strict';

  const M = global.LabyMoteur, G = global.LabyGeneration;
  if (!M || !G) throw new Error('solveur.js demande moteur.js et generation.js, chargés avant lui');
  const { TILE } = M;

  const DT_SOLVEUR = 1 / 60;
  const ATTENTE_MAX = 180;
  const RIEN = { gauche: false, droite: false, monter: false, descendre: false };

  const GESTES = (() => {
    const g = [];
    const cotes = [{ gauche: true }, { droite: true }];
    for (const d of cotes) {
      g.push({ saut: false, phases: [[11, d]] }); // un pas, environ une tuile
      g.push({ saut: false, phases: [[40, d]] }); // une course, qui peut quitter un bord
    }
    for (const d of [{}, ...cotes]) {
      for (const k of [6, 14, 24, 60]) g.push({ saut: true, phases: [[k, d]] }); // saut orienté, plus ou moins long
      g.push({ saut: true, phases: [[10, {}], [50, d]] }); // saut droit, puis orienté
    }
    // ↑ grimpe à une échelle (et saute s'il n'y en a pas) ; ↓ descend, y compris depuis le sommet.
    for (const k of [20, 45, 100]) {
      g.push({ saut: false, phases: [[k, { monter: true }]] });
      g.push({ saut: false, phases: [[k, { descendre: true }]] });
    }
    // Monter jusqu'en haut puis partir de côté, ou quitter l'échelle en route.
    for (const d of cotes) {
      g.push({ saut: false, phases: [[100, { monter: true }], [30, d]] });
      g.push({ saut: false, phases: [[100, { descendre: true }], [30, d]] });
    }
    return g;
  })();

  const estStable = (j) => j.auSol || (j.surEchelle && j.vy === 0);

  function cleEtat(j) {
    const c = Math.floor((j.x + j.w / 2) / TILE);
    const r = Math.floor((j.y + j.h - 1) / TILE);
    return `${c},${r},${j.surEchelle ? 'e' : 's'}`;
  }

  /**
   * Rejoue un geste. Renvoie { porte: true, images }, { j, images } (joueur
   * stabilisé), ou null (mort, ou jamais stable) ; `images` = durée du geste.
   */
  function rejouer(niv, depart, geste) {
    const j = { ...depart };
    if (geste.saut) j.tamponSaut = M.TAMPON_SAUT;
    const fixes = niv.ennemis.filter((e) => e.type === 'pop');
    let images = 0;
    const pas = (e) => {
      images++;
      if (M.avancerJoueur(j, e, DT_SOLVEUR, niv)) return 'mort';
      if (fixes.some((f) => M.toucheEnnemi(j, f))) return 'mort';
      return M.touchePorte(j, niv) ? 'porte' : null;
    };
    for (const [n, e] of geste.phases) {
      for (let i = 0; i < n; i++) {
        const issue = pas({ ...RIEN, ...e });
        if (issue === 'mort') return null;
        if (issue === 'porte') return { porte: true, images };
      }
    }
    for (let i = 0; i < ATTENTE_MAX; i++) {
      if (estStable(j)) return { j, images };
      const issue = pas(RIEN);
      if (issue === 'mort') return null;
      if (issue === 'porte') return { porte: true, images };
    }
    return null;
  }

  /** Points de départ d'un état : sa position d'arrivée, puis calée à gauche ou à droite de sa colonne. */
  function variantes(j) {
    const c = Math.floor((j.x + j.w / 2) / TILE);
    const base = { ...j, vx: 0, vy: 0, tamponSaut: 0, monterAvant: false };
    const xs = j.surEchelle ? [] : [c * TILE + 0.02, (c + 1) * TILE - j.w - 0.02];
    return [base, ...xs.map((x) => ({ ...base, x }))];
  }

  /**
   * Cherche un parcours jusqu'à la porte ; renvoie sa durée en secondes, ou
   * null si le niveau ne se termine pas. Le niveau est jugé leurres effondrés
   * (une Hallucination n'est jamais nécessaire). La durée est celle du
   * parcours trouvé, pas forcément le plus court : la recherche vise la porte
   * au plus près, elle ne minimise pas le temps.
   */
  function dureeParcours(nivAvecLeurres) {
    const niv = M.sansLeurres(nivAvecLeurres);
    const j = M.nouveauJoueur();
    M.placerAuDepart(j, niv);
    const pose = rejouer(niv, j, { saut: false, phases: [] });
    if (!pose) return null;
    if (pose.porte) return pose.images * DT_SOLVEUR;
    // Chaque état garde le nombre d'images écoulées depuis le départ (t).
    const premier = { ...pose.j, t: pose.images };
    const vus = new Set([cleEtat(premier)]);
    const file = [premier];
    const ecart = (e) => Math.abs(e.x / TILE - niv.sortie.c) + 2 * Math.abs(e.y / TILE - niv.sortie.r);
    while (file.length > 0) {
      let meilleur = 0;
      for (let i = 1; i < file.length; i++) if (ecart(file[i]) < ecart(file[meilleur])) meilleur = i;
      const etat = file[meilleur];
      file[meilleur] = file[file.length - 1];
      file.pop();
      for (const depart of variantes(etat)) {
        for (const geste of GESTES) {
          const issue = rejouer(niv, depart, geste);
          if (!issue) continue;
          if (issue.porte) return (etat.t + issue.images) * DT_SOLVEUR;
          const suivant = { ...issue.j, t: etat.t + issue.images };
          const k = cleEtat(suivant);
          if (!vus.has(k)) { vus.add(k); file.push(suivant); }
        }
      }
    }
    return null;
  }

  const estSoluble = (niv) => dureeParcours(niv) !== null;

  /**
   * Filet : tire des niveaux jusqu'à en trouver un soluble et sans couloir dégagé (le générateur en
   * rend plus de 90 % du premier coup, le filet ne coûte presque rien).
   * Au-delà de `essaisMax`, retombe sur un niveau plus petit (n - 1), puis
   * n - 2… Si même le niveau 1 échoue, lève une erreur plutôt que de geler
   * le jeu : c'est que le générateur est cassé, et le test doit le dire.
   * Le niveau rendu porte `secondesParcours`, qui règle la Fenêtre de contexte.
   */
  function genererNiveauSoluble(n, hasard = Math.random, essaisMax = 200) {
    for (let taille = n; taille >= 1; taille--) {
      for (let essai = 1; essai <= essaisMax; essai++) {
        const niv = G.genererNiveau(taille, hasard);
        if (G.plusLongueCourse(niv) > G.COURSE_MAX) continue; // couloir dégagé : rare, rejeté avant le solveur
        const secondes = dureeParcours(niv);
        if (secondes !== null) return { ...niv, secondesParcours: secondes };
      }
    }
    throw new Error(`aucun niveau soluble en ${essaisMax} essais par taille, du niveau ${n} au niveau 1`);
  }

  global.LabySolveur = Object.freeze({ estSoluble, dureeParcours, genererNiveauSoluble });
})(globalThis);
