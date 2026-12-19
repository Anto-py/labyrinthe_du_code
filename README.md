# Le labyrinthe du code

Une partie dans le noir, puis la bande-annonce de la formation « Vibe coder avec l'IA » (M7, Parcours Référent IA, IFPC, Tournai, mai 2027).

**Jouer** : https://anto-py.github.io/labyrinthe_du_code/

Vous entrez dans le labyrinthe sans aucun pouvoir, avec une seule tuile de lumière autour de vous. Quand la partie s'arrête, une bande-annonce montre ce que chaque notion de la formation change au jeu : voir, viser, réparer, planifier, publier.

## Comment c'est fait

- Une page statique en HTML, CSS et JavaScript, sans dépendance ni étape de construction.
- Le jeu a été fabriqué en dialoguant avec une IA, sans compétences en code.
- Les séquences de jeu de la bande-annonce ne sont pas filmées à la main : un pilote automatique joue chaque scène, image par image, et `ffmpeg` assemble les vidéos (`outils/`).
- Le montage suit la musique : chaque coupe tombe sur un premier temps de mesure (`musique/temps.json`).

## Lancer en local

```
python3 -m http.server 8766
```

puis http://127.0.0.1:8766/. Safari ne lit pas les vidéos servies ainsi (ce serveur ne gère pas la lecture par morceaux) : utilisez Chrome ou Firefox en local.

## Crédits

Musique générée avec Suno (offre payante). Jeu, bande-annonce et textes : Antonin Bareau.
