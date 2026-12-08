#!/usr/bin/env python3
"""Stage the store texts and the framed screenshots for fastlane.

    python3 screenshots/prepare_upload.py [--platform ios|android]

Copies, without touching the sources:
  fastlane/metadata/<locale>/*.txt           → screenshots/upload/ios/metadata/<locale>/
  screenshots/output/<ios device>/<lang>/    → screenshots/upload/ios/screenshots/<locale>/
  fastlane/metadata/android/<locale>/        → screenshots/upload/android/<locale>/ (texts)
  screenshots/output/<android device>/<lang>/→ screenshots/upload/android/<locale>/images/phoneScreenshots/

Why a copy: deliver would read fastlane/metadata/android as a language folder,
and the screenshots in fastlane/metadata/android are F-Droid's.
Store locales per app language: "storeLocales" in config.json.
"""
import argparse
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CONFIG = json.loads((HERE / 'config.json').read_text())
METADATA = ROOT / 'fastlane' / 'metadata'
OUTPUT = HERE / 'output'
UPLOAD = HERE / 'upload'

IOS_TEXTS = ['name.txt', 'subtitle.txt', 'promotional_text.txt', 'description.txt', 'keywords.txt', 'release_notes.txt']
ANDROID_TEXTS = ['title.txt', 'short_description.txt', 'full_description.txt']


def devices(platform):
    return [name for name, device in CONFIG['devices'].items()
            if device['platform'] == platform]


def fresh_dir(path):
    """Recreate one of this script's own staging folders."""
    if path.exists():
        assert UPLOAD in path.parents, path  # never anything outside upload/
        shutil.rmtree(path)
    path.mkdir(parents=True)


def copy_screenshots(device_names, language, target, problems):
    """problems is None when the screenshots aren't being uploaded: copy what
    there is, without requiring all of them."""
    count = 0
    for device in device_names:
        source = OUTPUT / device / language
        shots = sorted(source.glob('*.png')) if source.exists() else []
        if problems is not None and len(shots) != len(CONFIG['scenes']):
            problems.append(f'{device}/{language}: {len(shots)} of '
                            f'{len(CONFIG["scenes"])} screenshots in {source.relative_to(ROOT)}')
        for shot in shots:
            # deliver orders each device's screenshots by file name.
            shutil.copy2(shot, target / f'{device}_{shot.name}')
            count += 1
    return count


def stage_ios(problems, screenshot_problems):
    metadata_root = UPLOAD / 'ios' / 'metadata'
    screenshots_root = UPLOAD / 'ios' / 'screenshots'
    fresh_dir(metadata_root)
    fresh_dir(screenshots_root)

    for language, locales in CONFIG['storeLocales'].items():
        locale = locales['ios']
        source = METADATA / locale
        if not source.exists():
            problems.append(f'App Store texts missing: {source.relative_to(ROOT)}')
            continue
        (metadata_root / locale).mkdir()
        for name in IOS_TEXTS:
            if (source / name).exists():
                shutil.copy2(source / name, metadata_root / locale / name)
        (screenshots_root / locale).mkdir()
        count = copy_screenshots(devices('ios'), language, screenshots_root / locale,
                                 screenshot_problems)
        print(f'ios      {locale:<6} texts + {count} screenshots')


def stage_android(problems, screenshot_problems):
    root = UPLOAD / 'android'
    fresh_dir(root)
    english_title = METADATA / 'android' / 'en-US' / 'title.txt'

    for language, locales in CONFIG['storeLocales'].items():
        locale = locales['android']
        source = METADATA / 'android' / locale
        if not source.exists():
            problems.append(f'Play texts missing: {source.relative_to(ROOT)}')
            continue
        target = root / locale
        (target / 'images' / 'phoneScreenshots').mkdir(parents=True)
        for name in ANDROID_TEXTS:
            if (source / name).exists():
                shutil.copy2(source / name, target / name)
        if not (target / 'title.txt').exists() and english_title.exists():
            # A new Play listing language needs a title: the app name.
            shutil.copy2(english_title, target / 'title.txt')
        if (source / 'changelogs').exists():
            shutil.copytree(source / 'changelogs', target / 'changelogs')
        count = copy_screenshots(devices('android'), language,
                                 target / 'images' / 'phoneScreenshots', screenshot_problems)
        print(f'android  {locale:<6} texts + {count} screenshots')


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--platform', choices=['ios', 'android'])
    parser.add_argument('--only', choices=['texts', 'screenshots'],
                        help='what is about to be uploaded: only that is required')
    args = parser.parse_args()

    problems = []
    text_problems = problems if args.only != 'screenshots' else []
    screenshot_problems = problems if args.only != 'texts' else None
    if args.platform in (None, 'ios'):
        stage_ios(text_problems, screenshot_problems)
    if args.platform in (None, 'android'):
        stage_android(text_problems, screenshot_problems)

    if problems:
        print('\nNot ready to upload:')
        for problem in problems:
            print(f'  - {problem}')
        sys.exit(1)
    print(f'\nStaged in {UPLOAD.relative_to(ROOT)}/')


if __name__ == '__main__':
    main()
