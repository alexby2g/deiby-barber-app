"""Generate Android launcher resources from the original Deiby logo."""
from pathlib import Path
from PIL import Image, ImageOps
import re

ROOT = Path(__file__).resolve().parents[2]
ANDROID = ROOT / "mobile" / "android" / "app"
RES = ANDROID / "src" / "main" / "res"
SOURCE = ROOT / "assets" / "logo.jpg"

def generate():
    if not RES.is_dir():
        raise SystemExit("Generate Android first: npx cap add android")
    original = ImageOps.exif_transpose(Image.open(SOURCE)).convert("L")
    ink = ImageOps.invert(original)
    bbox = ink.point(lambda x: 255 if x > 100 else 0).getbbox()
    if not bbox:
        raise ValueError("Original logo has no visible artwork")
    logo = ink.crop(bbox)
    # Preserve the original black and white brand; remove only white background
    # from the adaptive foreground, not the lettering or the barber motifs.
    def mark(size, fraction):
        width = round(size * fraction)
        height = round(width * logo.height / logo.width)
        mask = logo.resize((width, height), Image.Resampling.LANCZOS)
        layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        layer.putalpha(mask)
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        canvas.alpha_composite(layer, ((size-width)//2, (size-height)//2))
        return canvas
    for density, size in {"mdpi":48,"hdpi":72,"xhdpi":96,"xxhdpi":144,"xxxhdpi":192}.items():
        out = RES / ("mipmap-" + density)
        out.mkdir(parents=True, exist_ok=True)
        legacy = Image.new("RGBA", (size, size), "white")
        legacy.alpha_composite(mark(size, .82))
        for name in ("ic_launcher", "ic_launcher_round"):
            legacy.convert("RGB").save(out / (name+".png"))
        # Android adaptive icon uses a 108dp canvas and a central safe zone.
        mark(round(size*108/48), .51).save(out / "ic_launcher_foreground.png")
    adaptive = RES / "mipmap-anydpi-v26"
    adaptive.mkdir(parents=True, exist_ok=True)
    xml = '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@android:color/white"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n'
    for name in ("ic_launcher", "ic_launcher_round"):
        (adaptive / (name+".xml")).write_text(xml, encoding="utf-8")
    # Set Android version metadata for this alpha build, keeping application ID.
    gradle = ANDROID / "build.gradle"
    content = gradle.read_text(encoding="utf-8")
    content, n1 = re.subn(r'(?m)^(\s*versionCode\s+)\d+', r'\g<1>26', content)
    content, n2 = re.subn(r'(?m)^(\s*versionName\s+)"[^"]+"', r'\g<1>"2.6.0-alpha.1"', content)
    if (n1,n2) != (1,1):
        raise ValueError("Unexpected Android version metadata")
    gradle.write_text(content, encoding="utf-8")
    # Request notification permission at runtime; exact alarms remain optional.
    manifest = ANDROID / "src" / "main" / "AndroidManifest.xml"
    xml_text = manifest.read_text(encoding="utf-8")
    for permission in ("android.permission.POST_NOTIFICATIONS", "android.permission.SCHEDULE_EXACT_ALARM"):
        if permission not in xml_text:
            xml_text = xml_text.replace("</manifest>", '    <uses-permission android:name="' + permission + '"/>\n</manifest>')
    manifest.write_text(xml_text, encoding="utf-8")
    print("Original DB launcher icon generated for five densities and adaptive launchers.")

if __name__ == "__main__":
    generate()
