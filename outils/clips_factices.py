"""Clips factices de la bande-annonce (étape B2), en attendant le tournage (B4).

Pour chaque plan « clip » de sequence.json : un MP4 H.264 muet, 960 x 540,
30 images/s, de la durée exacte de ses mesures (temps.json), avec le nom du
clip et une barre qui se remplit pour juger la synchronisation à l'œil.
ffmpeg est compilé ici sans drawtext : le texte vient d'une image Pillow.

Lancer depuis la racine du projet :
    uv run --with pillow python outils/clips_factices.py
"""

import json
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

RACINE = Path(__file__).resolve().parent.parent
L, H, IPS = 960, 540, 30
FOND, AMBRE, LAITON = (6, 13, 10), (255, 176, 0), (201, 162, 74)
POLICE = "/System/Library/Fonts/Menlo.ttc"


def duree_plan(plans, i, premiers_temps, fin_morceau):
    """Du premier temps de la mesure du plan à celui du plan suivant."""
    debut = premiers_temps[plans[i]["mesure"] - 1]
    if i + 1 < len(plans):
        return premiers_temps[plans[i + 1]["mesure"] - 1] - debut
    return fin_morceau - debut


def image_titre(nom, mesures, duree, chemin):
    img = Image.new("RGB", (L, H), FOND)
    d = ImageDraw.Draw(img)
    grand = ImageFont.truetype(POLICE, 64)
    petit = ImageFont.truetype(POLICE, 24)
    d.rectangle([8, 8, L - 9, H - 9], outline=LAITON, width=2)
    d.text((L / 2, H / 2 - 30), f"clip {nom}", font=grand, fill=AMBRE, anchor="mm")
    d.text((L / 2, H / 2 + 40), f"factice · {mesures} · {duree:.2f} s", font=petit, fill=LAITON, anchor="mm")
    img.save(chemin)


def main():
    seq = json.loads((RACINE / "sequence.json").read_text(encoding="utf-8"))
    temps = json.loads((RACINE / seq["temps"]).read_text(encoding="utf-8"))
    pt, plans = temps["premiers_temps"], seq["plans"]
    (RACINE / "clips").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for i, plan in enumerate(plans):
            if plan["type"] != "clip":
                continue
            plan["fichier"] = plan["fichier"].replace("{profil}", "amara")  # écrase les vrais clips d'Amara, comme avant
            duree = duree_plan(plans, i, pt, temps["duree_s"])
            nom = Path(plan["fichier"]).stem
            m0 = plan["mesure"]
            m1 = plans[i + 1]["mesure"] - 1 if i + 1 < len(plans) else len(pt)
            mesures = f"mesure {m0}" if m0 == m1 else f"mesures {m0}-{m1}"
            png = Path(tmp) / f"{nom}.png"
            image_titre(nom, mesures, duree, png)
            sortie = RACINE / plan["fichier"]
            # La barre (pleine largeur) glisse de la gauche : x = -L au début, 0 à la fin.
            subprocess.run([
                "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                "-loop", "1", "-framerate", str(IPS), "-i", str(png),
                "-f", "lavfi", "-i", f"color=c=0xffb000:s={L}x14:r={IPS}",
                "-filter_complex", f"[0][1]overlay=x='-{L}+{L}*t/{duree:.4f}':y={H - 30}:shortest=1",
                "-t", f"{duree:.4f}", "-r", str(IPS),
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an",
                str(sortie),
            ], check=True)
            # Image d'attente : la première image du clip.
            subprocess.run([
                "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(sortie),
                "-frames:v", "1", "-q:v", "4", str(sortie.with_suffix(".jpg")),
            ], check=True)
            print(f"{plan['fichier']} : {duree:.3f} s")


if __name__ == "__main__":
    main()
