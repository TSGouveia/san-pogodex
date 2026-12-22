"""Small WebP copies of PokeAPI's official artwork for the cards (thumb() in app.js).

    git clone --depth 1 --filter=blob:none --sparse https://github.com/PokeAPI/sprites.git DIR
    git -C DIR sparse-checkout set --no-cone "/sprites/pokemon/other/official-artwork/*"
    python scripts/make_artwork_thumbs.py DIR

Only missing copies are made, so it can be run again when new Pokemon come out. The site falls back to the
original for anything without a copy.
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image

SIZE = 192
QUALITY = 75
OUT = Path(__file__).resolve().parent.parent / "public" / "official-artwork"


def convert(job):
    src, dst = job
    with Image.open(src) as im:
        im = im.convert("RGBA")
        im.thumbnail((SIZE, SIZE), Image.LANCZOS)
        im.save(dst, "WEBP", quality=QUALITY, method=6)


def main():
    root = Path(sys.argv[1]) / "sprites" / "pokemon" / "other" / "official-artwork"
    jobs = []
    for sub in ("", "shiny"):
        (OUT / sub).mkdir(parents=True, exist_ok=True)
        for src in sorted((root / sub).glob("*.png")):
            dst = OUT / sub / f"{src.stem}.webp"
            if src.stem.isdigit() and not dst.exists():
                jobs.append((src, dst))
    with ProcessPoolExecutor(max_workers=6) as pool:
        list(pool.map(convert, jobs, chunksize=20))
    files = list(OUT.rglob("*.webp"))
    print(f"{len(jobs)} made, {len(files)} in total, {sum(f.stat().st_size for f in files) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
