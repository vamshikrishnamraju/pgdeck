import json
import os
from pathlib import Path
from PIL import Image

FRAME_ROOT = Path("test-results/gif-frames")
OUT_DIR = Path("docs/gifs")
TARGET_SIZE = (960, 570)
COLORS = 128

def encode_reel(reel_dir: Path, out_path: Path):
    meta_file = reel_dir / "durations.json"
    if not meta_file.exists():
        raise FileNotFoundError(f"Missing {meta_file}")
    durations = json.loads(meta_file.read_text())
    pngs = sorted(reel_dir.glob("*.png"))
    if not pngs or len(pngs) != len(durations):
        raise ValueError(f"Frame/duration mismatch in {reel_dir}: {len(pngs)} vs {len(durations)}")

    frames = []
    for p in pngs:
        im = Image.open(p).convert("RGB")
        im = im.resize(TARGET_SIZE, Image.Resampling.LANCZOS)
        # Quantize per frame with adaptive palette for razor-sharp text & UI colors
        q = im.quantize(colors=COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        frames.append(q)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    frames[0].save(
        out_path,
        save_all=True,
        append_images=frames[1:],
        duration=durations,
        loop=0,
        optimize=True,
        disposal=2,
    )
    size_kb = out_path.stat().st_size / 1024
    print(f"Encoded {out_path} ({len(frames)} frames, {size_kb:.1f} KB)")

def main():
    reels = sorted([d for d in FRAME_ROOT.iterdir() if d.is_dir()])
    for reel in reels:
        encode_reel(reel, OUT_DIR / f"{reel.name}.gif")

if __name__ == "__main__":
    main()
