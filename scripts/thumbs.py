"""Map images: the originals are 1024x1024 JPEGs (~100-300 KB). From each one this makes
  thumbs/<id>.webp  640x180 WebP (~10-20 KB), the card background (cropped like `background-size: cover`)
  og/<id>.jpg       600x315 JPEG (~25 KB), the link-preview image of the m/<id>.html share page.
                    1.91:1 so Twitter/X, Discord and WhatsApp show it whole instead of cropping a square.
Only maps missing one of the two are downloaded, so this does real work once per map.

    python3 scripts/thumbs.py            (needs Pillow: pip install pillow)
"""
import io, json, os, sys, time, urllib.request
from PIL import Image

SIZES = {'thumbs': ((640, 180), 'webp'), 'og': ((600, 315), 'jpg')}


def cover(img, w, h):
    scale = max(w / img.width, h / img.height)
    img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    left, top = (img.width - w) // 2, (img.height - h) // 2
    return img.crop((left, top, left + w, top + h))


def path(folder, m):
    return f"{folder}/{m['id']}.{SIZES[folder][1]}"


def main():
    maps = json.load(open('data/maps.json'))
    for d in SIZES:
        os.makedirs(d, exist_ok=True)
    todo = [m for m in maps if m.get('thumb') and any(not os.path.exists(path(d, m)) for d in SIZES)]
    made = failed = 0
    for m in todo:
        try:
            req = urllib.request.Request(m['thumb'], headers={'User-Agent': 'KackyReloadedProject/1.0'})
            img = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=20).read())).convert('RGB')
            for d, ((w, h), ext) in SIZES.items():
                if os.path.exists(path(d, m)):
                    continue
                out = cover(img, w, h)
                if ext == 'webp':
                    out.save(path(d, m), 'WEBP', quality=72, method=6)
                else:
                    out.save(path(d, m), 'JPEG', quality=78, optimize=True, progressive=True)
            made += 1
        except Exception as e:  # keep going; the site and share pages fall back to the original image
            failed += 1
            print(f"thumb {m['id']}: {e}", file=sys.stderr)
        time.sleep(0.05)
    print(f'map images: made {made}, failed {failed}, already had {len(maps) - len(todo)}')


if __name__ == '__main__':
    main()
