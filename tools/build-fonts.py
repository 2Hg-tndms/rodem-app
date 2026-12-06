"""
RODEM 한글 글꼴 만들기 — 자주 쓰는 한글 2,350자(KS X 1001) + 영문·숫자·기호
편집 탭에서 메뉴 이름을 새로 넣어도 글꼴이 깨지지 않게 넉넉히 넣습니다.
  pip install fonttools brotli
  python tools/build-fonts.py
"""
import os, urllib.request
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", ".font-cache")
OUT = os.path.join(ROOT, "shared", "fonts")
GH = "https://raw.githubusercontent.com/google/fonts/main/ofl/"
SRC = {"GowunDodum": GH + "gowundodum/GowunDodum-Regular.ttf", "Jua": GH + "jua/Jua-Regular.ttf"}

def chars():
    cs = set(range(0x20, 0x7F)) | {0xA0}
    cs |= {ord(c) for c in "·×▶▼▲◀~₩…—–‘’“”•✓✕←→↑↓○●□■"}
    for hi in range(0xB0, 0xC9):              # KS X 1001 한글 2,350자
        for lo in range(0xA1, 0xFF):
            try: cs.add(ord(bytes([hi, lo]).decode("euc-kr")))
            except UnicodeDecodeError: pass
    cs |= set(range(0x3131, 0x3164))          # 한글 자모 ㄱㄴㄷ…
    return cs

os.makedirs(CACHE, exist_ok=True)
cs = chars()
for name, url in SRC.items():
    src = os.path.join(CACHE, name + ".ttf")
    if not os.path.exists(src): urllib.request.urlretrieve(url, src)
    f = TTFont(src)
    keep = [c for c in cs if c in f.getBestCmap()]
    o = subset.Options(); o.flavor = "woff2"; o.layout_features = ["*"]; o.hinting = False
    s = subset.Subsetter(o); s.populate(unicodes=keep); s.subset(f)
    f.flavor = "woff2"; p = os.path.join(OUT, name + ".woff2"); f.save(p)
    print(name, len(keep), "chars", round(os.path.getsize(p) / 1024), "KB")
