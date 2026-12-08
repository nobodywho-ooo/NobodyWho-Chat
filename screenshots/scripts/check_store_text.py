#!/usr/bin/env python3
"""Check the store texts in fastlane/metadata against the stores' limits.

    python3 screenshots/scripts/check_store_text.py

English (en-US) is the source: edit it, then have every other locale
translated to match (same files, same structure).
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / 'fastlane' / 'metadata'
LIMITS = {
    # App Store Connect
    'name.txt': 30,
    'subtitle.txt': 30,
    'promotional_text.txt': 170,
    'description.txt': 4000,
    'release_notes.txt': 4000,
    'keywords.txt': 100,
    # Google Play
    'title.txt': 30,
    'short_description.txt': 80,
    'full_description.txt': 4000,
}
CHANGELOG_LIMIT = 500

problems = 0
for path in sorted(ROOT.rglob('*.txt')):
    limit = CHANGELOG_LIMIT if path.parent.name == 'changelogs' else LIMITS.get(path.name)
    if limit is None:
        continue
    length = len(path.read_text().rstrip('\n'))
    status = 'OK ' if length <= limit else 'TOO LONG'
    if length > limit:
        problems += 1
    print(f'{status} {length:>5}/{limit:<5} {path.relative_to(ROOT)}')

sys.exit(1 if problems else 0)
