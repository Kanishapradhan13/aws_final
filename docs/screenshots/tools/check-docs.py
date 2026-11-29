"""Check that links, anchors, file paths and images in the documents are good, and
that no identifier is in the new files. Reads only.

    python3 docs/screenshots/tools/check-docs.py
"""
import glob
import pathlib
import re
import struct
import sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
DOCS = ['README.md', *sorted(str(p.relative_to(ROOT)) for p in (ROOT / 'docs').glob('*.md')),
        'docs/evidence/EVIDENCE.md', 'docs/screenshots/INDEX.md']
problems = []
counts = {'links': 0, 'paths': 0, 'images': 0}


def anchors(path):
    """GitHub style anchors of a markdown file's headings."""
    found = set()
    for line in path.read_text().splitlines():
        m = re.match(r'^#{1,6}\s+(.*)', line)
        if m:
            slug = re.sub(r'[^\w\- ]', '', m.group(1).strip().lower()).replace(' ', '-')
            found.add(slug)
    return found


for doc in DOCS:
    path = ROOT / doc
    text = path.read_text()
    for target in re.findall(r'\]\(([^)\s]+)\)', text):
        if re.match(r'https?://|mailto:', target):
            continue
        counts['links'] += 1
        name, _, anchor = target.partition('#')
        dest = (path.parent / name).resolve() if name else path
        if not dest.exists():
            problems.append(f'{doc}: broken link {target}')
        elif anchor and dest.suffix == '.md' and anchor not in anchors(dest):
            problems.append(f'{doc}: no heading for {target}')
    # Paths written as code, such as `scripts/deploy.sh`.
    for code in re.findall(r'`((?:scripts|infra|docs|services|lambdas|frontend)/[\w./-]*)`', text):
        counts['paths'] += 1
        if not (ROOT / code).exists() and not glob.glob(str(ROOT / code)):
            problems.append(f'{doc}: no such path {code}')
    for script in re.findall(r'(?:^|[\s`])((?:scripts|docs/screenshots/tools)/[\w./-]+\.(?:sh|js|py))', text):
        # Inside the menu container the seed script is at scripts/.
        if not (ROOT / script).exists() and not (ROOT / 'services/menu' / script).exists():
            problems.append(f'{doc}: no such script {script}')

for image in sorted((ROOT / 'docs/screenshots').glob('*.png')):
    counts['images'] += 1
    head = image.read_bytes()[:24]
    if head[:8] != b'\x89PNG\r\n\x1a\n':
        problems.append(f'{image.name}: not a PNG')
        continue
    width, height = struct.unpack('>II', head[16:24])
    if width < 700 or height < 240 or image.stat().st_size < 5000:
        problems.append(f'{image.name}: suspiciously small ({width}x{height}, {image.stat().st_size} bytes)')

evidence = (ROOT / 'docs/evidence/EVIDENCE.md').read_text()
for f in sorted((ROOT / 'docs/evidence').glob('phase*/*')):
    if str(f.relative_to(ROOT / 'docs/evidence')) not in evidence:
        problems.append(f'not in the evidence index: {f.relative_to(ROOT)}')

SECRET = re.compile(r'(?<![\d.])\d{12}(?![\d.])|us-east-1_[A-Za-z0-9]{9}|\b(AKIA|ASIA)[A-Z0-9]{16}\b|eyJ[\w-]{30,}'
                    r'|[\w.+-]+@(?:rub\.edu\.bt|gmail\.com)')
ALLOWED = {'nobody@rub.edu.bt', 'student@rub.edu.bt', 'smoke@rub.edu.bt', 'test@gmail.com'}
new = [ROOT / 'README.md', *(ROOT / 'docs').glob('*.md'), *(ROOT / 'docs/screenshots').rglob('*'),
       *(ROOT / 'docs/evidence/phase-d2b').glob('*'), *(ROOT / 'docs/evidence/phase-d3').glob('*')]
for f in new:
    if f.is_file() and f.suffix in {'.md', '.txt', '.svg', '.js', '.py'} and f.name != 'PLAN.md':
        for m in SECRET.finditer(f.read_text()):
            if m.group(0) not in ALLOWED:
                problems.append(f'{f.relative_to(ROOT)}: identifier {m.group(0)[:6]}...')

print(f"checked {len(DOCS)} documents, {counts['links']} links, {counts['paths']} paths, {counts['images']} images")
print('\n'.join(problems) if problems else 'no problems')
sys.exit(1 if problems else 0)
