# ZIP 원본 에셋을 웹용으로 정리합니다 (원본 디자인 유지, 용량만 줄임)
#  - 불투명 배경/지도: WebP(고화질)로 변환
#  - 투명 PNG: 256색 팔레트 PNG(알파 유지)로 양자화
#  - references/, sheets/, asset_preview.png 는 화면에 쓰지 않으므로 복사하지 않음
import sys, os
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
skip = ('references', 'sheets', 'docs')
total_in = total_out = 0
for root, _, files in os.walk(src):
    rel = os.path.relpath(root, src)
    if rel.split(os.sep)[0] in skip: continue
    for f in files:
        if not f.endswith('.png') or f == 'asset_preview.png': continue
        p = os.path.join(root, f); im = Image.open(p)
        os.makedirs(os.path.join(dst, rel), exist_ok=True)
        total_in += os.path.getsize(p)
        if im.mode == 'RGB':
            out = os.path.join(dst, rel, f[:-4] + '.webp')
            im.save(out, 'WEBP', quality=90, method=6)
        else:
            out = os.path.join(dst, rel, f)
            q = im.convert('RGBA').quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
            q.save(out, optimize=True)
        total_out += os.path.getsize(out)
print(f'{total_in/1e6:.1f}MB -> {total_out/1e6:.1f}MB')
