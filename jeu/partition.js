/* ==========================================================
   Le labyrinthe du code — partition de la musique (J6).

   Celle de docs/maquette_musique.html, validée par Antonin le 2026-12-03 :
   pastiche de style NES « sous acide », mélodie originale, trois parties de
   64 pas (A « salle des machines », C « bus de données », B « dérive ») au
   tempo de monster_tamer, 280 pas par minute. Données et fonctions pures ;
   son.js, chargé juste après, les joue. son.test.ts vérifie qu'elle reste
   identique à la maquette.

   Script classique (pas de module ES), pour rester ouvrable en file://.
   ========================================================== */
(function (racine) {
  'use strict';
  /* ---------- Notes ---------- */
  function freq(nom) {
    if (nom === 'R') return 0;
    const m = /^([A-G])(#?)(\d)$/.exec(nom);
    if (!m) throw new Error(`note inconnue : ${nom}`);
    const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0);
    const midi = (Number(m[3]) + 1) * 12 + base;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  /* ---------- Partition (originale, celle de la maquette) ---------- */
  // Partie A : motif en question-réponse, facile à fredonner, touches lydiennes (fa dièse).
  const A_MEL = [
    'C5','R','D5','R','E5','G5','R','A5',
    'G5','R','E5','R','F#5','R','R','R',
    'C5','R','D5','R','E5','G5','R','A5',
    'C6','R','A5','R','G5','R','R','R',
    'A5','R','G5','R','E5','R','D5','E5',
    'F#5','R','D5','R','A4','R','R','R',
    'C5','R','D5','R','E5','G5','R','A5',
    'G5','R','E5','D5','C5','R','R','R',
  ];
  // Accords de A : basse [fondamentale, octave, quinte], arpège d'arrière-plan.
  const A_ACCORDS = [
    ['C3','C4','G3',['C4','E4','G4','B4']],
    ['D3','D4','A3',['D4','F#4','A4','C5']],
    ['C3','C4','G3',['C4','E4','G4','B4']],
    ['A2','A3','E3',['A3','C4','E4','G4']],
    ['F2','F3','C3',['F4','A4','C5','E5']],
    ['D3','D4','A3',['D4','F#4','A4','C5']],
    ['C3','C4','G3',['C4','E4','G4','B4']],
    ['C3','C4','G3',['C4','E4','G4','B4']],
  ];
  const BOUM_TCHAK = [0, -1, 1, 0, -1, 2, 1, -1]; // indices dans [racine, octave, quinte], -1 = silence
  // Partie C : « bus de données », mineur, pressante, notes qui bégaient.
  const C_MEL = [
    'A4','A4','R','C5','R','E5','R','A5',
    'G5','R','F5','R','E5','R','C5','R',
    'E5','E5','R','G5','R','C6','R','G5',
    'B5','R','A5','R','G5','R','D5','R',
    'A4','R','C5','E5','A5','R','E5','R',
    'F5','R','A5','R','C6','R','A5','F5',
    'D5','R','F5','R','A#5','R','A5','R',
    'G#5','R','B5','R','E6','R','R','R',
  ];
  const C_ACCORDS = [ // racine, octave, quinte, arpège d'arrière-plan
    ['A2','A3','E3',['A4','C5','E5','A5']], ['F2','F3','C3',['F4','A4','C5','F5']],
    ['C3','C4','G3',['C5','E5','G5','C6']], ['G2','G3','D3',['G4','B4','D5','G5']],
    ['A2','A3','E3',['A4','C5','E5','A5']], ['F2','F3','C3',['F4','A4','C5','F5']],
    ['A#2','A#3','F3',['A#4','D5','F5','A#5']], ['E2','E3','B2',['E4','G#4','B4','E5']],
  ];
  // Partie B : flottante, notes tenues, arpèges en écho ; la dernière mesure
  // rejoue la première de A à l'envers, enveloppes inversées.
  const B_MEL = [
    'E5','R','R','F#5','R','R','A5','R',
    'B5','R','R','R','A5','R','F#5','R',
    'G5','R','R','E5','R','R','D5','R',
    'E5','R','R','R','R','R','R','R',
    'C5','R','D5','R','E5','R','F#5','G5',
    'A5','R','G5','R','F#5','R','E5','R',
    'D5','F#5','A5','C6','B5','R','A5','R',
    'A5','R','G5','E5','R','D5','R','C5',
  ];
  const B_ACCORDS = [
    ['C3','G3',['C5','E5','G5','B5']],
    ['D3','A3',['D5','F#5','A5','C6']],
    ['E3','B3',['E5','G5','B5','D6']],
    ['C3','G3',['C5','E5','G5','B5']],
    ['A2','E3',['A4','C5','E5','G5']],
    ['D3','A3',['D5','F#5','A5','C6']],
    ['D3','F#3',['D5','F#5','A5','C6']],
    ['G2','D3',['G4','B4','D5','F#5']],
  ];
  const ARP = [0, 1, 2, 3, 2, 1, 0, 1];

  // Un seul tempo pour tout le morceau ; seul A garde un léger balancement.
  const SECTIONS = [
    { type: 'A', nom: 'A · salle des machines', facteur: 0.6, swing: 0.08, mel: A_MEL, accords: A_ACCORDS },
    { type: 'C', nom: 'C · bus de données', facteur: 0.75, swing: 0, mel: C_MEL, accords: C_ACCORDS },
    { type: 'B', nom: 'B · dérive', facteur: 1.0, swing: 0, mel: B_MEL, accords: B_ACCORDS },
  ];
  const PAS_SECTION = 64;
  const TOTAL = PAS_SECTION * SECTIONS.length;
  const PAS_BASE = 60 / 280; // tempo de monster_tamer

  /** Durée du pas p (s) : un seul tempo, balancement léger dans la partie A. */
  function dureePas(p) {
    const s = SECTIONS[Math.floor(p / PAS_SECTION) % SECTIONS.length];
    const local = p % PAS_SECTION;
    const balance = s.swing ? (local % 2 === 0 ? 1 + s.swing : 1 - s.swing) : 1;
    return PAS_BASE * balance;
  }

  // Durée jusqu'à la prochaine note de la ligne, en pas (tenue des notes).
  function tenue(ligne, i, max) {
    let n = 1;
    while (n < max && i + n < ligne.length && ligne[i + n] === 'R') n++;
    return n;
  }

  racine.LabyPartition = Object.freeze({
    SECTIONS, ARP, BOUM_TCHAK, PAS_SECTION, TOTAL, PAS_BASE, freq, dureePas, tenue,
  });
})(globalThis);
