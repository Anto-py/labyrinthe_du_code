"""Serveur de tournage de la bande-annonce M7 (étape B3).

Sert les fichiers du projet, comme http.server, et reçoit les images que
outils/tournage.js envoie, puis assemble le MP4 et la planche-contact.
Les prises vivent hors du vault, dans /private/tmp/bande_annonce_m7_prises/<scène>/ ;
seule la promotion d'une prise validée écrit dans clips/.

  uv run outils/serveur_tournage.py                 serveur sur http://127.0.0.1:8767/
  uv run outils/serveur_tournage.py promouvoir <profil>_<scène> copie la prise dans clips/<profil>/<scène>.mp4 et son affiche .jpg

Puis ouvrir http://127.0.0.1:8767/index.html?tournage=<id> (scènes dans outils/scenes.json).
"""

import hashlib
import json
import re
import shutil
import subprocess
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

PROJET = Path(__file__).resolve().parent.parent
PRISES = Path("/private/tmp/bande_annonce_m7_prises")
PORT = 8767
ID_VALIDE = re.compile(r"^[a-z0-9_]{1,40}$")
VIGNETTES = 12  # planche-contact de 4 × 3


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def assembler(scene: str, ips: int) -> dict:
    dossier = PRISES / scene
    images = sorted((dossier / "images").glob("*.png"))
    if not images:
        raise ValueError("aucune image reçue")
    empreinte = hashlib.sha256()
    for f in images:
        empreinte.update(f.read_bytes())
    mp4 = dossier / f"{scene}.mp4"
    # bitexact et un seul fil : deux prises identiques donnent deux fichiers identiques, octet pour octet.
    ffmpeg(
        "-framerate", str(ips), "-i", str(dossier / "images" / "%04d.png"),
        "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p", "-threads", "1",
        "-movflags", "+faststart", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-map_metadata", "-1",
        str(mp4),
    )
    pas = max(1, len(images) // VIGNETTES)
    planche = dossier / f"{scene}_planche.jpg"
    ffmpeg(
        "-framerate", str(ips), "-i", str(dossier / "images" / "%04d.png"),
        "-vf", f"select='not(mod(n\\,{pas}))',scale=320:-1,tile=4x3:padding=4:color=0x1a1a1a",
        "-frames:v", "1", "-q:v", "3", str(planche),
    )
    return {
        "images": len(images),
        "duree_s": round(len(images) / ips, 3),
        "empreinte_images": empreinte.hexdigest()[:16],
        "empreinte_mp4": hashlib.sha256(mp4.read_bytes()).hexdigest()[:16],
        "mp4": str(mp4),
        "planche": str(planche),
        "octets": mp4.stat().st_size,
    }


class Gestionnaire(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        if not self.path.startswith("/tournage/image"):  # 30 requêtes par seconde de film : on les tait
            super().log_message(fmt, *args)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def repondre(self, code: int, corps: dict):
        donnees = json.dumps(corps, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(donnees)))
        self.end_headers()
        self.wfile.write(donnees)

    def do_POST(self):
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        scene = q.get("scene", "")
        if not ID_VALIDE.match(scene):
            return self.repondre(400, {"erreur": "scène invalide"})
        corps = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        dossier = PRISES / scene
        try:
            if url.path == "/tournage/debut":
                shutil.rmtree(dossier, ignore_errors=True)
                (dossier / "images").mkdir(parents=True)
                return self.repondre(200, {"ok": True})
            if url.path == "/tournage/image":
                n = int(q["n"])
                if not 0 <= n < 10000 or not corps.startswith(b"\x89PNG"):
                    return self.repondre(400, {"erreur": "image invalide"})
                (dossier / "images" / f"{n:04d}.png").write_bytes(corps)
                return self.repondre(200, {"ok": True})
            if url.path == "/tournage/fin":
                resultat = assembler(scene, int(q.get("ips", 30)))
                print(f"[tournage] {scene} : {json.dumps(resultat, ensure_ascii=False)}", flush=True)
                return self.repondre(200, resultat)
        except (ValueError, KeyError, subprocess.CalledProcessError) as err:
            return self.repondre(500, {"erreur": str(err)})
        return self.repondre(404, {"erreur": "inconnu"})


def promouvoir(scene: str):
    if not ID_VALIDE.match(scene):
        sys.exit("scène invalide")
    mp4 = PRISES / scene / f"{scene}.mp4"
    if not mp4.exists():
        sys.exit(f"aucune prise : {mp4}")
    profil, _, nom = scene.partition("_")  # les identifiants de profil n'ont pas de « _ »
    if not nom:
        sys.exit(f"prise sans profil : {scene} (attendu <profil>_<scène>)")
    cible = PROJET / "clips" / profil / f"{nom}.mp4"
    cible.parent.mkdir(exist_ok=True)
    shutil.copyfile(mp4, cible)
    ffmpeg("-i", str(cible), "-frames:v", "1", "-q:v", "4", str(cible.with_suffix(".jpg")))
    print(f"promu : {cible.relative_to(PROJET)} et son affiche .jpg")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "promouvoir":
        promouvoir(sys.argv[2])
    else:
        serveur = ThreadingHTTPServer(("127.0.0.1", PORT), partial(Gestionnaire, directory=str(PROJET)))
        print(f"Tournage : http://127.0.0.1:{PORT}/index.html?tournage=<id> ; prises dans {PRISES}", flush=True)
        serveur.serve_forever()
