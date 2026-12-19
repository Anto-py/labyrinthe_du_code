/* ==========================================================
   Le labyrinthe du code — musique et bruitages (J6).

   Musique : moteur de docs/maquette_musique.html, validé par Antonin le
   2026-12-03, repris tel quel (dose d'effets fixée à 100 %) ; il joue la
   partition de partition.js (LabyPartition), chargé juste avant. Trois
   parties de 13,7 s, fondues sur leur dernière mesure, puis la boucle repart.

   Bruitages : synthétisés à la volée (carré, triangle, bruit), sur un canal
   à part qui échappe au filtre balayé de la musique.

   Silence : le contexte audio est suspendu tant que le son est coupé (M ou
   icône), que le jeu est en pause ou au brouillage, ou que l'onglet est
   caché ; suspendre fige aussi l'horloge, la musique repart où elle était.
   Son coupé au départ dans l'atelier (iframe), actif quand le jeu est ouvert
   seul ; le choix mémorisé dans le navigateur prime ensuite.

   Script classique (pas de module ES), pour rester ouvrable en file://.
   creer(Contexte, ...) reçoit le constructeur d'AudioContext : les tests
   lui passent un faux (interface/src/tests/son.test.ts).
   ========================================================== */
(function (racine) {
  'use strict';

  // Partition et fonctions de durée : partition.js, chargé juste avant.
  const { SECTIONS, ARP, BOUM_TCHAK, PAS_SECTION, TOTAL, PAS_BASE, freq, dureePas, tenue } = racine.LabyPartition;
  const MESURE_FONDU = 7;    // dernière mesure de chaque partie
  const DOSE = 1;            // dose d'acide de la maquette, fixée à 100 % (décision du 2026-12-03)

  // Volumes : musique un peu sous les bruitages, pour qu'un signal d'alerte s'entende.
  const VOL_MAITRE = 0.6, VOL_MUSIQUE = 0.75, VOL_EFFETS = 1;

  // Dérive de bande : désaccord lent, en cents, fonction du temps.
  const bande = (t, a) => 28 * a * Math.sin(2 * Math.PI * 0.21 * t) + 11 * a * Math.sin(2 * Math.PI * 0.57 * t);

  /* ---------- Choix mémorisé et alertes (fonctions pures) ---------- */
  const CLE = 'labyrinthe-son';

  /** Son coupé ? Le choix mémorisé prime ; à défaut, coupé dans l'atelier, actif seul. */
  function lireMuet(stockage, dansAtelier) {
    try {
      const v = stockage ? stockage.getItem(CLE) : null;
      if (v === 'coupe') return true;
      if (v === 'actif') return false;
    } catch { /* stockage refusé : défaut */ }
    return Boolean(dansAtelier);
  }

  function ecrireMuet(stockage, muet) {
    try { if (stockage) stockage.setItem(CLE, muet ? 'coupe' : 'actif'); } catch { /* tant pis */ }
  }

  /* Volumes réglés par le joueur, de 0 à 1 par canal, mémorisés ensemble. */
  const CLE_VOLUMES = 'labyrinthe-volumes';
  const CANAUX = ['musique', 'effets'];
  const borne = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);

  /** Volumes mémorisés ; 1 (plein) pour un canal absent, illisible ou hors bornes ramené de force. */
  function lireVolumes(stockage) {
    let lu = {};
    try { lu = JSON.parse((stockage && stockage.getItem(CLE_VOLUMES)) || '{}') || {}; } catch { /* défaut */ }
    return { musique: borne(Number(lu.musique ?? 1)), effets: borne(Number(lu.effets ?? 1)) };
  }

  function ecrireVolumes(stockage, volumes) {
    try { if (stockage) stockage.setItem(CLE_VOLUMES, JSON.stringify(volumes)); } catch { /* tant pis */ }
  }

  /** Gain d'un curseur : l'oreille entend en logarithme, le carré rend la course du curseur régulière. */
  const gainCurseur = (v) => v * v;

  const interpoler = (d, dLoin, dPres, lent, vif) =>
    lent + (vif - lent) * Math.min(1, Math.max(0, (dLoin - d) / (dLoin - dPres)));

  /** Sonar d'un ennemi caché dans le noir : période entre deux bips (s), null au-delà de 5 tuiles. */
  function periodeBip(distanceTuiles) {
    if (!(distanceTuiles <= 5)) return null;
    return interpoler(distanceTuiles, 5, 1.5, 1.0, 0.25);
  }

  /** Battement du front de la Fenêtre de contexte : période (s), null au-delà de 12 tuiles. */
  function periodeFront(distanceTuiles) {
    if (!(distanceTuiles <= 12)) return null;
    return interpoler(distanceTuiles, 12, 2, 1.2, 0.3);
  }

  /** Panoramique gauche-droite d'une source décalée de dx tuiles (−1 à 1). */
  const panoramique = (dxTuiles) => Math.max(-1, Math.min(1, dxTuiles / 6));

  const BRUITAGES = ['saut', 'disquette', 'tir', 'ennemi', 'reparation', 'mort', 'porte', 'effondrement', 'bip', 'popup', 'tic', 'front'];

  /* ---------- Moteur ---------- */
  /**
   * Crée le son du jeu. Contexte : constructeur d'AudioContext (absent : tout
   * reste muet sans erreur). Rien n'est créé avant demarrer(), à appeler sur
   * un geste du joueur (règle d'autoplay des navigateurs).
   */
  function creer(Contexte, stockage, dansAtelier) {
    let muet = lireMuet(stockage, dansAtelier);
    const volumes = lireVolumes(stockage);
    const gainMusique = () => VOL_MUSIQUE * gainCurseur(volumes.musique);
    const gainEffets = () => VOL_EFFETS * gainCurseur(volumes.effets);
    const silences = new Set();   // 'pause', 'cache'
    let ctx = null;
    let maitre, filtre, bruit, retard, retourEcho, lfoFiltreGain, lfoEchoGain, pulse25, pulse12;
    let busMusique, bus, busEnvoi, busEffets, couches;
    let prochainT = 0, pas = 0, minuterie = null;

    function ondePulse(duty) {
      const n = 40, reel = new Float32Array(n), imag = new Float32Array(n);
      for (let k = 1; k < n; k++) reel[k] = (2 * Math.sin(Math.PI * k * duty)) / (Math.PI * k);
      return ctx.createPeriodicWave(reel, imag);
    }

    function initAudio() {
      ctx = new Contexte();
      pulse25 = ondePulse(0.25);
      pulse12 = ondePulse(0.125);

      maitre = ctx.createGain();
      maitre.gain.value = VOL_MAITRE;
      maitre.connect(ctx.destination);
      busMusique = ctx.createGain();
      busMusique.gain.value = gainMusique();
      busMusique.connect(maitre);
      busEffets = ctx.createGain();
      busEffets.gain.value = gainEffets();
      busEffets.connect(maitre);

      filtre = ctx.createBiquadFilter();
      filtre.type = 'lowpass';
      filtre.frequency.value = 9000;
      filtre.Q.value = 3;
      filtre.connect(busMusique);

      // Balayage lent du filtre (l'effet « respiration » psychédélique).
      const lfoF = ctx.createOscillator(); lfoF.frequency.value = 0.09;
      lfoFiltreGain = ctx.createGain(); lfoFiltreGain.gain.value = 0;
      lfoF.connect(lfoFiltreGain).connect(filtre.frequency); lfoF.start();

      // Écho en spirale : retard modulé, réinjecté à travers un passe-bas.
      retard = ctx.createDelay(1.5); retard.delayTime.value = 0.32;
      const fbFiltre = ctx.createBiquadFilter(); fbFiltre.type = 'lowpass'; fbFiltre.frequency.value = 2600;
      const fb = ctx.createGain(); fb.gain.value = 0.42;
      retard.connect(fbFiltre).connect(fb).connect(retard);
      retourEcho = ctx.createGain(); retourEcho.gain.value = 0.3;
      retard.connect(retourEcho).connect(filtre);
      const lfoE = ctx.createOscillator(); lfoE.frequency.value = 0.4;
      lfoEchoGain = ctx.createGain(); lfoEchoGain.gain.value = 0;
      lfoE.connect(lfoEchoGain).connect(retard.delayTime); lfoE.start();

      // Bruit blanc pour la percussion et les bruitages.
      bruit = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = bruit.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      bus = ctx.createGain(); bus.connect(filtre);
      busEnvoi = ctx.createGain(); busEnvoi.connect(retard);
      couches = {};
      for (const k of ['melodie', 'rythme', 'fond']) { const g = ctx.createGain(); g.gain.value = 1; g.connect(bus); couches[k] = g; }
    }

    /* ----- Musique (maquette) ----- */

    function note(nom, t, dur, vol, onde, o = {}) {
      const f = freq(nom);
      if (!f) return;
      const a = o.a ?? 0;
      const ecarts = o.choeur ? [o.choeur, -o.choeur] : [0];
      for (const ecart of ecarts) {
        const osc = ctx.createOscillator();
        if (typeof onde === 'string') osc.type = onde; else osc.setPeriodicWave(onde);
        if (o.rebond) { osc.frequency.setValueAtTime(f * 0.92, t); osc.frequency.exponentialRampToValueAtTime(f, t + 0.03); }
        else osc.frequency.setValueAtTime(f, t);
        if (o.glisse) osc.frequency.exponentialRampToValueAtTime(f * o.glisse, t + dur);
        osc.detune.setValueAtTime(ecart + bande(t, a), t);
        osc.detune.linearRampToValueAtTime(ecart + bande(t + dur, a), t + dur);
        if (o.vibrato) {
          const lfo = ctx.createOscillator(); lfo.frequency.value = 5.3;
          const g = ctx.createGain(); g.gain.value = f * o.vibrato;
          lfo.connect(g).connect(osc.frequency);
          lfo.start(t); lfo.stop(t + dur + 0.02);
        }
        const env = ctx.createGain();
        const v = vol / ecarts.length;
        if (o.inverse) {
          env.gain.setValueAtTime(0.0001, t);
          env.gain.exponentialRampToValueAtTime(v, t + dur * 0.92);
          env.gain.linearRampToValueAtTime(0, t + dur);
        } else {
          env.gain.setValueAtTime(v, t);
          env.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.9);
        }
        osc.connect(env).connect(o.bus || bus);
        if (o.echo) { const s = ctx.createGain(); s.gain.value = o.echo; env.connect(s).connect(busEnvoi); }
        osc.start(t); osc.stop(t + dur + 0.02);
      }
    }

    function frappe(t, type, vol, sortie) {
      if (type === 'grosse') {
        const osc = ctx.createOscillator(); osc.type = 'sine';
        osc.frequency.setValueAtTime(160, t); osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
        const env = ctx.createGain(); env.gain.setValueAtTime(vol, t); env.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        osc.connect(env).connect(sortie); osc.start(t); osc.stop(t + 0.16);
        return;
      }
      const src = ctx.createBufferSource(); src.buffer = bruit;
      const filt = ctx.createBiquadFilter();
      filt.type = type === 'charley' ? 'highpass' : 'bandpass';
      filt.frequency.value = type === 'charley' ? 7000 : 1800;
      const dur = type === 'charley' ? 0.04 : 0.1;
      const env = ctx.createGain(); env.gain.setValueAtTime(vol, t); env.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filt).connect(env).connect(sortie);
      src.start(t); src.stop(t + dur + 0.01);
    }

    // Réglages d'effets d'une partie, appliqués en glissant (constante de temps en s).
    function glisserEffets(s, t, lenteur) {
      const a = DOSE * s.facteur;
      lfoFiltreGain.gain.setTargetAtTime(3500 * a, t, lenteur);
      lfoEchoGain.gain.setTargetAtTime(0.006 * a, t, lenteur);
      retourEcho.gain.setTargetAtTime(0.18 + 0.3 * a, t, lenteur);
    }

    // Arrière-plan psychédélique d'une partie : arpèges pulse 12,5 % à pleine dose d'effets.
    function jouerFond(s, mesure, temps, t, d, mult) {
      const a = DOSE * s.facteur;
      const arpege = s.type === 'B' ? s.accords[mesure][2] : s.accords[mesure][3];
      const base = s.type === 'B' ? 0.05 : s.type === 'C' ? 0.03 : 0.035;
      note(arpege[ARP[temps]], t, d * 0.6, (base + 0.02 * a) * mult, pulse12,
        { a, choeur: 8 + 22 * a, vibrato: 0.012 * a, echo: 0.5, bus: couches.fond });
    }

    // Souffle filtré qui monte sur la mesure de transition.
    function souffle(t, fin) {
      const src = ctx.createBufferSource(); src.buffer = bruit; src.loop = true;
      const filt = ctx.createBiquadFilter(); filt.type = 'bandpass'; filt.Q.value = 4;
      filt.frequency.setValueAtTime(300, t); filt.frequency.exponentialRampToValueAtTime(5000, fin);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.07, t + (fin - t) * 0.8);
      env.gain.exponentialRampToValueAtTime(0.0001, fin);
      src.connect(filt).connect(env).connect(couches.fond);
      const envoi = ctx.createGain(); envoi.gain.value = 0.4; env.connect(envoi).connect(busEnvoi);
      src.start(t); src.stop(fin + 0.05);
    }

    function jouerPas(p, t) {
      const si = Math.floor(p / PAS_SECTION);
      const s = SECTIONS[si];
      const suivante = SECTIONS[(si + 1) % SECTIONS.length];
      const i = p % PAS_SECTION;
      const a = DOSE * s.facteur;
      const d = dureePas(p);
      const mesure = Math.floor(i / 8), temps = i % 8;
      const enFondu = mesure === MESURE_FONDU;
      const mesureDuree = 8 * PAS_BASE;

      if (i === 0) {
        // Retour en douceur du rythme et de la mélodie après la transition.
        couches.rythme.gain.linearRampToValueAtTime(1, t + mesureDuree);
        couches.melodie.gain.linearRampToValueAtTime(1, t + mesureDuree / 2);
      }
      if (i === MESURE_FONDU * 8) {
        const fin = t + mesureDuree;
        couches.rythme.gain.setValueAtTime(1, t);
        couches.rythme.gain.linearRampToValueAtTime(0.2, fin);
        couches.melodie.gain.setValueAtTime(1, t);
        couches.melodie.gain.linearRampToValueAtTime(0.6, fin);
        glisserEffets(suivante, t, 1.5);
        souffle(t, fin + 2 * PAS_BASE);
      }

      // Mélodie : carré net, presque sans effet ; écho allongé pendant le fondu.
      const m = s.mel[i];
      const echoFondu = enFondu ? 0.6 : 0;
      if (m !== 'R') {
        const sortie = couches.melodie;
        if (s.type === 'A') {
          note(m, t, d * Math.min(tenue(s.mel, i, 2), 2) * 0.6, 0.2, 'square', { a: a * 0.2, choeur: 3, echo: echoFondu || 0.1, rebond: true, bus: sortie });
        } else if (s.type === 'C') {
          const net = { a: a * 0.3, choeur: 3 + 5 * a, echo: echoFondu || 0.2, bus: sortie };
          if (temps === 0 && mesure % 2 === 1) {
            // Bégaiement : trois répétitions rapides, comme un signal parasité.
            for (let k = 0; k < 3; k++) note(m, t + k * (d / 3), (d / 3) * 0.8, 0.18, 'square', net);
          } else {
            note(m, t, d * Math.min(tenue(s.mel, i, 2), 2) * 0.7, 0.18, 'square', net);
          }
        } else {
          const inverse = mesure === 7;
          note(m, t, d * tenue(s.mel, i, 4) * 0.95, 0.17, 'square', {
            a: a * 0.5, choeur: 3 + 8 * a, vibrato: 0.005 * a, echo: echoFondu || 0.35, inverse, glisse: inverse ? 1 - 0.06 * a : 0, bus: sortie,
          });
        }
      }

      // Arrière-plan de la partie, et entrée anticipée de celui de la suivante.
      jouerFond(s, mesure, temps, t, d, 1);
      if (enFondu) jouerFond(suivante, 0, temps, t, d, ((temps + 1) / 8) * 0.8);

      // Rythme : basse et batterie, sur leur propre canal.
      const r = couches.rythme;
      if (s.type === 'A') {
        const [racineA, octave, quinte] = s.accords[mesure];
        const k = BOUM_TCHAK[temps];
        if (k >= 0) note([racineA, octave, quinte][k], t, d * 0.55, 0.26, 'triangle', { bus: r });
        if (temps === 0 || temps === 3) frappe(t, 'grosse', temps === 0 ? 0.5 : 0.35, r);
        if (temps === 4) frappe(t, 'caisse', 0.17, r);
        if (temps % 2 === 1) frappe(t, 'charley', temps === 7 ? 0.09 : 0.05, r);
      } else if (s.type === 'C') {
        const [racineC, octave, quinte] = s.accords[mesure];
        const motif = [racineC, octave, racineC, octave, racineC, octave, quinte, octave];
        note(motif[temps], t, d * 0.6, 0.26, 'triangle', { bus: r });
        if (temps % 2 === 0) frappe(t, 'grosse', 0.42, r);
        if (temps === 4) frappe(t, 'caisse', 0.18, r);
        if (temps % 2 === 1) frappe(t, 'charley', 0.07, r);
      } else {
        const [racineB, quinte] = s.accords[mesure];
        if (temps === 0) note(racineB, t, d * 3.6, 0.26, 'triangle', { bus: r });
        if (temps === 4) note(quinte, t, d * 3.6, 0.2, 'triangle', { bus: r });
        if (temps === 0) frappe(t, 'grosse', 0.3, r);
        if (temps === 4) frappe(t, 'charley', 0.05, r);
      }
    }

    // Planifie 0,25 s d'avance. Si le fil principal a pris du retard (génération
    // d'un grand niveau), les pas déjà passés sont sautés plutôt que joués en
    // rafale, et les canaux reviennent à plein volume.
    function planifier() {
      if (!ctx || ctx.state !== 'running') return;
      let saute = false;
      while (prochainT < ctx.currentTime) {
        prochainT += dureePas(pas);
        pas = (pas + 1) % TOTAL;
        saute = true;
      }
      if (saute) {
        for (const g of Object.values(couches)) { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setValueAtTime(1, ctx.currentTime); }
      }
      while (prochainT < ctx.currentTime + 0.25) {
        jouerPas(pas, prochainT);
        prochainT += dureePas(pas);
        pas = (pas + 1) % TOTAL;
      }
    }

    /* ----- Silence ----- */

    const doitJouer = () => ctx !== null && !muet && silences.size === 0;

    function appliquer() {
      if (!ctx) return;
      if (doitJouer()) {
        if (ctx.state !== 'running') ctx.resume();
      } else if (ctx.state === 'running') {
        ctx.suspend();
      }
    }

    /* ----- Bruitages ----- */

    /** Sortie d'un bruitage, avec panoramique quand la source est située. */
    function sortieEffet(pan) {
      if (pan === undefined || !ctx.createStereoPanner) return busEffets;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(busEffets);
      return p;
    }

    /** Un ton qui glisse de f0 à f1 Hz, enveloppe percussive. */
    function ton(t, f0, f1, dur, vol, onde, sortie) {
      const osc = ctx.createOscillator();
      if (typeof onde === 'string') osc.type = onde; else osc.setPeriodicWave(onde);
      osc.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const env = ctx.createGain();
      env.gain.setValueAtTime(vol, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(env).connect(sortie);
      osc.start(t); osc.stop(t + dur + 0.02);
      return env;
    }

    /** Un souffle de bruit filtré (type de filtre, fréquence, éventuellement glissante). */
    function grain(t, type, f0, f1, dur, vol, sortie, q = 1) {
      const src = ctx.createBufferSource(); src.buffer = bruit; src.loop = true; // départ au hasard dans le tampon
      const filt = ctx.createBiquadFilter(); filt.type = type; filt.Q.value = q;
      filt.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) filt.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const env = ctx.createGain();
      env.gain.setValueAtTime(vol, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filt).connect(env).connect(sortie);
      src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
      return env;
    }

    const SONS = {
      saut(t, s) { ton(t, 290, 680, 0.13, 0.13, pulse25, s); },
      disquette(t, s) {
        ton(t, freq('G5'), freq('G5'), 0.05, 0.12, pulse12, s);
        ton(t + 0.05, freq('D6'), freq('D6'), 0.05, 0.12, pulse12, s);
        ton(t + 0.1, freq('G6'), freq('G6'), 0.16, 0.1, pulse12, s);
      },
      tir(t, s) { ton(t, 1400, 260, 0.12, 0.1, pulse12, s); grain(t, 'highpass', 4000, 4000, 0.05, 0.05, s); },
      ennemi(t, s) { ton(t, 520, 90, 0.22, 0.13, 'square', s); grain(t, 'bandpass', 1400, 400, 0.2, 0.22, s, 2); },
      reparation(t, s) {
        ['C5', 'G5', 'C6', 'E6'].forEach((n, k) => ton(t + k * 0.06, freq(n), freq(n), 0.14, 0.1, 'triangle', s));
        grain(t, 'bandpass', 600, 5000, 0.35, 0.08, s, 3);
      },
      // Calée sur l'animation de mort.js : 0,65 s de court-circuit, puis grillé.
      mort(t, s) {
        // Choc : bourdonnement électrique haché 8 fois par seconde, comme l'éclair.
        // Gain centré sur 0,5 ± 0,5 : de 0 à 1 (un gain négatif inverserait la phase sans couper).
        const hache = ctx.createGain(); hache.gain.value = 0.5;
        const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 8;
        const prof = ctx.createGain(); prof.gain.value = 0.5;
        lfo.connect(prof).connect(hache.gain);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
        env.gain.setValueAtTime(0.22, t + 0.6);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
        hache.connect(env).connect(s);
        for (const f of [70, 141, 213]) {
          const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
          o.connect(hache); o.start(t); o.stop(t + 0.7);
        }
        lfo.start(t); lfo.stop(t + 0.7);
        // Crépitement : grains d'aigu au hasard.
        for (let k = 0; k < 9; k++) grain(t + Math.random() * 0.6, 'highpass', 3000, 3000, 0.03, 0.18, s);
        // Grillé : un « pof » sourd, puis le grésillement qui s'éteint avec la fumée.
        ton(t + 0.65, 130, 38, 0.32, 0.3, 'sine', s);
        grain(t + 0.65, 'bandpass', 900, 300, 0.65, 0.12, s, 2);
        // La musique s'efface sous la mort et revient avec l'écran de fin.
        busMusique.gain.cancelScheduledValues(t);
        busMusique.gain.setTargetAtTime(gainMusique() * 0.25, t, 0.05);
        busMusique.gain.setTargetAtTime(gainMusique(), t + 1.3, 0.6);
      },
      porte(t, s) {
        ['C5', 'E5', 'G5', 'C6'].forEach((n, k) => ton(t + k * 0.07, freq(n), freq(n), 0.1, 0.12, pulse25, s));
        ton(t + 0.28, freq('E6'), freq('E6'), 0.35, 0.11, pulse25, s);
      },
      effondrement(t, s) { grain(t, 'lowpass', 700, 120, 0.5, 0.3, s); ton(t, 95, 40, 0.35, 0.2, 'sine', s); },
      // Sonar : ennemi caché dans le noir, à quelques tuiles.
      bip(t, s) { ton(t, 1180, 1180, 0.12, 0.05, 'sine', s); },
      // Pop-up qui va tirer : grésillement d'un demi-seconde, le temps de son préavis.
      popup(t, s) {
        for (let k = 0; k < 5; k++) grain(t + k * 0.1, 'bandpass', 3200, 3200, 0.06, 0.1, s, 6);
      },
      // Fenêtre de contexte : tic de chaque dernière seconde, puis battement du front.
      tic(t, s) { grain(t, 'bandpass', 2600, 2600, 0.035, 0.18, s, 8); },
      front(t, s) { ton(t, 62, 44, 0.28, 0.3, 'sine', s); grain(t, 'lowpass', 400, 150, 0.22, 0.12, s); },
    };

    return {
      /** À appeler sur un geste du joueur : crée le contexte et lance la musique (une fois). */
      demarrer() {
        if (!Contexte) return;
        if (!ctx) {
          initAudio();
          glisserEffets(SECTIONS[0], ctx.currentTime, 0.2);
          pas = 0; prochainT = ctx.currentTime + 0.06;
          minuterie = setInterval(planifier, 25);
        }
        appliquer();
        planifier();
      },
      estMuet: () => muet,
      /** Volumes du joueur, de 0 à 1 : { musique, effets }. */
      volumes: () => ({ ...volumes }),
      /** Règle un canal ('musique' ou 'effets'), l'applique en douceur et le mémorise. */
      regler(canal, valeur) {
        if (!CANAUX.includes(canal)) return;
        volumes[canal] = borne(valeur);
        ecrireVolumes(stockage, volumes);
        if (!ctx) return;
        const sortie = canal === 'musique' ? busMusique : busEffets;
        sortie.gain.cancelScheduledValues(ctx.currentTime);
        sortie.gain.setTargetAtTime(canal === 'musique' ? gainMusique() : gainEffets(), ctx.currentTime, 0.03);
      },
      /** Bascule le son et mémorise le choix ; rend le nouvel état. */
      basculer() {
        muet = !muet;
        ecrireMuet(stockage, muet);
        appliquer();
        return muet;
      },
      /** Silence pour une raison ('pause', 'cache') ; le son revient quand plus rien ne l'impose. */
      silence(raison, actif) {
        if (actif) silences.add(raison); else silences.delete(raison);
        appliquer();
      },
      /** Joue un bruitage ; pan entre −1 (gauche) et 1 (droite). Sans effet tant que le son ne joue pas. */
      jouer(nom, pan) {
        if (!doitJouer() || !SONS[nom]) return;
        SONS[nom](ctx.currentTime + 0.01, sortieEffet(pan));
      },
      /** Pour les tests : arrête la minuterie. */
      arreter() { clearInterval(minuterie); minuterie = null; },
    };
  }

  racine.LabySon = Object.freeze({
    BRUITAGES, lireMuet, lireVolumes, periodeBip, periodeFront, panoramique, creer,
  });
})(globalThis);
