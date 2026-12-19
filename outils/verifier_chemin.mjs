// Vérifie LabySolveur.cheminParcours hors navigateur : pour chaque graine,
// le chemin rejoué depuis le départ touche la porte à sa dernière image, jamais avant, sans mourir.
// Usage : node outils/verifier_chemin.mjs [niveau] [nombre de graines]
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const racine = new URL('../jeu/', import.meta.url);
const ctx = vm.createContext({});
for (const f of ['moteur.js', 'generation.js', 'solveur.js']) vm.runInContext(readFileSync(new URL(f, racine), 'utf8'), ctx, { filename: f });
const { LabyMoteur: M, LabyGeneration: G, LabySolveur: S } = ctx;

const niveau = Number(process.argv[2] || 1), graines = Number(process.argv[3] || 20);
let echecs = 0;
for (let graine = 1; graine <= graines; graine++) {
  const niv = S.genererNiveauSoluble(niveau, G.hasardGraine(graine));
  const t0 = performance.now();
  const chemin = S.cheminParcours(niv);
  const ms = performance.now() - t0;
  if (!chemin) { console.log(`graine ${graine} : aucun chemin`); echecs++; continue; }
  const plat = M.sansLeurres(niv), j = M.nouveauJoueur();
  M.placerAuDepart(j, plat);
  let issue = 'rien';
  for (let i = 0; i < chemin.images.length; i++) {
    const e = chemin.images[i];
    if (e.saut) j.tamponSaut = M.TAMPON_SAUT;
    if (M.avancerJoueur(j, e, 1 / 60, plat)) { issue = `mort à l'image ${i}`; break; }
    if (M.touchePorte(j, plat)) { issue = i === chemin.images.length - 1 ? 'porte' : `porte trop tôt (${i})`; break; }
  }
  const ok = issue === 'porte';
  if (!ok) echecs++;
  console.log(`graine ${graine} : ${chemin.secondes.toFixed(2)} s (solveur ${niv.secondesParcours.toFixed(2)} s), ${ms.toFixed(0)} ms de calcul, ${issue}`);
}
console.log(echecs ? `${echecs} échec(s)` : 'tous les chemins mènent à la porte');
process.exit(echecs ? 1 : 0);
