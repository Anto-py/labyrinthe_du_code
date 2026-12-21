/* ==========================================================
   Bande-annonce (étape B2) : cartes de texte et clips calés sur la musique.

   Lit sequence.json (plans, textes, appel) et la carte rythmique temps.json.
   Un plan commence au premier temps de sa mesure et dure jusqu'au suivant.
   À chaque image, le temps du morceau (audio.currentTime) dit quel plan
   montrer : jamais de minuterie, qui dériverait. Si le navigateur refuse de
   jouer le morceau, une horloge interne prend le relais, en silence.

   Usage depuis la page :
     const bande = BandeAnnonce.creer({ el, volume, surRejouer, profil });
     bande.precharger()   au choix du profil : déverrouille l'audio (Safari), charge la séquence
                          et les clips du profil ({profil} dans sequence.json, remplacé par profil())
     bande.lancer(raison) à la fin de partie ('mort', 'porte' ou 'plafond')
     bande.arreter()      au moment de rejouer
     bande.majSon()       après un changement de volume ou de muet
     bande.suspendre(b)   page cachée ou revenue
   ========================================================== */
(function (racine) {
  'use strict';

  const DERIVE_MAX = 0.2; // s : écart toléré entre un clip et la musique avant recalage
  const APPEL_SECOURS = { titre: 'M7 vibe coding', promesse: '', coordonnees: '', lien: '' };
  // Typographie française : apostrophe courbe ; espace fine insécable avant ? ! : ; et dans les guillemets,
  // pour qu'aucun signe ne tombe seul en début de ligne.
  const typo = (t) => (t || '')
    .replace(/'/g, '\u2019')
    .replace(/\s*([?!:;»])/g, '\u202f$1')
    .replace(/«\s*/g, '«\u202f');

  function creer({ el, volume, surRejouer, profil }) {
    const boite = el('bande');
    const audio = new Audio();
    audio.preload = 'auto';
    let seq = null;               // sequence.json, enrichi des débuts de plan (s)
    let chargement = null;        // promesse du chargement
    let actif = false;
    let raison = 'mort';
    let courant = -1;             // plan affiché
    let audioOk = false;          // le morceau joue : son temps fait foi
    const horloge = { base: 0, origine: 0, marche: false };
    const videos = new Map();     // fichier → <video>

    /* ---------- Temps ---------- */
    function temps() {
      if (audioOk) return audio.currentTime;
      return horloge.base + (horloge.marche ? (performance.now() - horloge.origine) / 1000 : 0);
    }
    function allerA(t) {
      horloge.base = t; horloge.origine = performance.now();
      if (audioOk || audio.readyState > 0) audio.currentTime = t;
      courant = -1; // le plan sera réévalué, clip recalé compris
    }
    function jouer() {
      horloge.base = temps(); horloge.origine = performance.now(); horloge.marche = true;
      if (audio.ended) audio.currentTime = horloge.base;
      audio.play().then(() => {
        const t = temps();
        audioOk = true;
        if (Math.abs(audio.currentTime - t) > 0.1) audio.currentTime = t;
      }).catch(() => { audioOk = false; }); // morceau refusé ou absent : l'horloge continue
    }
    function figer() {
      horloge.base = temps(); horloge.marche = false;
      audio.pause();
      for (const v of videos.values()) v.pause();
    }

    /* ---------- Chargement ---------- */
    async function charger() {
      const seqBrute = await (await fetch('sequence.json')).json();
      const carte = await (await fetch(seqBrute.temps)).json();
      const pt = carte.premiers_temps;
      seqBrute.plans.forEach((p, i) => { p.debut = i === 0 ? 0 : pt[p.mesure - 1]; });
      seqBrute.debutAppel = (seqBrute.plans.find((p) => p.type === 'appel') || { debut: carte.duree_s }).debut;
      seqBrute.duree = carte.duree_s;
      const musique = new URL(seqBrute.musique, location.href).href;
      if (audio.src !== musique) audio.src = musique; // même fichier : ne pas interrompre le déverrouillage
      // Une vidéo par clip, préchargée et empilée : aucun délai de chargement à la coupe.
      const conteneur = el('bande-clips');
      const id = (profil && profil()) || 'amara';
      for (const p of seqBrute.plans) {
        if (p.type === 'clip') p.fichier = p.fichier.replace('{profil}', id);
        if (p.type !== 'clip' || videos.has(p.fichier)) continue;
        const v = document.createElement('video');
        v.src = p.fichier;
        v.poster = p.fichier.replace(/\.mp4$/, '.jpg');
        v.muted = true; v.playsInline = true; v.preload = 'auto';
        v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
        v.hidden = true;
        v.addEventListener('error', () => { v.dataset.panne = '1'; });
        conteneur.appendChild(v);
        videos.set(p.fichier, v);
      }
      remplirAppel(seqBrute.appel || APPEL_SECOURS);
      seq = seqBrute;
    }

    function remplirAppel(a) {
      el('appel-titre').textContent = a.titre || APPEL_SECOURS.titre;
      el('appel-promesse').textContent = typo(a.promesse);
      el('appel-coordonnees').textContent = typo(a.coordonnees);
      const lien = el('appel-lien');
      lien.hidden = !a.lien;
      if (a.lien) lien.href = a.lien;
    }

    /* ---------- Plans ---------- */
    function indexPlan(t) {
      let i = 0;
      while (i + 1 < seq.plans.length && seq.plans[i + 1].debut <= t) i += 1;
      return i;
    }

    function texteCarte(i) {
      const p = seq.plans[i];
      const variante = i === 0 && seq.variantes_premiere_carte && seq.variantes_premiere_carte[raison];
      return typo(variante || p.texte);
    }

    function entrerPlan(i, t) {
      const p = seq.plans[i];
      courant = i;
      for (const v of videos.values()) { if (v.src && !v.hidden) { v.pause(); v.hidden = true; } }
      const carte = el('bande-carte');
      carte.classList.remove('frappe', 'panne', 'lignes');
      el('appel').hidden = p.type !== 'appel';
      el('bouton-passer').hidden = p.type === 'appel';
      carte.hidden = p.type === 'appel';
      if (p.type === 'carte') {
        carte.textContent = texteCarte(i);
        carte.classList.toggle('lignes', carte.textContent.includes('\n'));
      } else if (p.type === 'clip') {
        const v = videos.get(p.fichier);
        if (v && !v.dataset.panne) {
          carte.hidden = true;
          v.hidden = false;
          caler(v, t - p.debut, true);
        } else {
          // Clip manquant : son nom, en retrait, plutôt qu'un écran vide.
          carte.textContent = `[ ${p.fichier} ]`;
          carte.classList.add('panne');
        }
      } else if (p.type === 'appel') {
        el('bouton-rejouer').focus({ preventScroll: true });
      }
      if (!carte.hidden) { void carte.offsetWidth; carte.classList.add('frappe'); } // relance l'animation d'entrée
    }

    /** Recale la vidéo sur le temps du plan ; au-delà de sa fin, elle reste sur sa dernière image. */
    function caler(v, tPlan, force) {
      const fin = Number.isFinite(v.duration) ? v.duration - 0.04 : Infinity;
      const cible = Math.min(Math.max(0, tPlan), fin);
      if (force || Math.abs(v.currentTime - cible) > DERIVE_MAX) {
        try { v.currentTime = cible; } catch { /* métadonnées pas encore lues */ }
      }
      if (horloge.marche && tPlan < fin) { if (v.paused) v.play().catch(() => {}); }
      else if (!v.paused) v.pause();
    }

    function image() {
      if (!actif) return;
      requestAnimationFrame(image);
      if (!seq) return;
      const t = temps();
      const i = indexPlan(t);
      if (i !== courant) entrerPlan(i, t);
      const p = seq.plans[i];
      if (p.type === 'clip') {
        const v = videos.get(p.fichier);
        if (v && !v.dataset.panne) caler(v, t - p.debut, false);
      }
      el('bande-barre').style.transform = `scaleX(${Math.min(1, t / seq.debutAppel)})`;
    }

    /* ---------- Commandes ---------- */
    function passer() { if (actif && seq) { allerA(seq.debutAppel); if (!horloge.marche) jouer(); } }
    function revoir() { if (!actif || !seq) return; allerA(0); jouer(); }

    el('bouton-passer').addEventListener('click', passer);
    el('bouton-revoir').addEventListener('click', revoir);
    el('bouton-rejouer').addEventListener('click', () => surRejouer());

    function majSon() {
      audio.volume = volume.niveau();
      audio.muted = volume.muet();
    }

    return {
      precharger() {
        if (chargement) return;
        // Safari n'autorise audio.play() hors geste que pour un élément déjà joué pendant un geste :
        // on le joue muet, une fraction de seconde, dans ce clic.
        audio.muted = true;
        audio.src = 'musique/labyrinthe_du_code.mp3';
        audio.play().then(() => { if (!actif) { audio.pause(); audio.currentTime = 0; } majSon(); }).catch(() => {});
        chargement = charger().catch((e) => { console.warn('[bande] séquence illisible', e); });
      },
      async lancer(r) {
        raison = r || 'mort';
        actif = true; courant = -1; audioOk = false;
        boite.hidden = false;
        void boite.offsetWidth;
        boite.classList.add('visible');
        if (!chargement) this.precharger();
        await chargement;
        if (!actif) return;
        if (!seq) { // séquence illisible : l'appel, directement
          remplirAppel(APPEL_SECOURS);
          el('appel').hidden = false; el('bouton-passer').hidden = true; el('bande-carte').hidden = true;
          return;
        }
        majSon();
        allerA(0);
        jouer();
        requestAnimationFrame(image);
      },
      arreter() {
        actif = false;
        figer();
        horloge.base = 0;
        boite.classList.remove('visible');
        boite.hidden = true;
        el('appel').hidden = true;
      },
      passer,
      majSon,
      suspendre(cache) {
        if (!actif || !seq) return;
        if (cache) figer();
        else if (temps() < seq.duree) jouer();
      },
      estActive: () => actif,
      /** Pour les essais (console, pilote de tournage) : qui donne le temps, où en est-on. */
      diagnostic: () => ({ actif, audioOk, t: temps(), plan: courant, muet: audio.muted, enPause: audio.paused }),
    };
  }

  racine.BandeAnnonce = Object.freeze({ creer });
})(globalThis);
