"""Hero background strips (index.html .hero-maps): small copies of the og/ images, one map per edition.
  thumbs/hero-<id>.avif + .webp (fallback)  the middle 400x315 of og/<id>.jpg: all a slanted strip shows

Run it after changing which maps the hero shows:

    python3 scripts/hero.py            (needs Pillow 11.3+ for AVIF)
"""
from PIL import Image

MAPS = [21, 124, 167, 234, 357, 428, 503]  # KR1 to KR7

for i in MAPS:
    img = Image.open(f'og/{i}.jpg').convert('RGB')
    left = (img.width - 400) // 2
    img = img.crop((left, 0, left + 400, img.height))
    img.save(f'thumbs/hero-{i}.avif', 'AVIF', quality=42, speed=2)
    img.save(f'thumbs/hero-{i}.webp', 'WEBP', quality=50, method=6)
