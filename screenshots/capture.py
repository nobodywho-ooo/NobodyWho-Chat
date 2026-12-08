#!/usr/bin/env python3
"""Take the raw store screenshots in every device × language × scene.

For each device in config.json: boots the simulator / emulator, optionally
installs the app, cleans up the status bar, then for each language and scene
runs .maestro/screenshot-scene.yaml (which relaunches the app in demo mode on
that conversation and waits for it) and grabs the screen.

    python3 screenshots/capture.py                         # everything
    python3 screenshots/capture.py --devices iphone-air --locales en fr
    python3 screenshots/capture.py --ios-app path/to/reffen.app --android-apk path/to/app.apk

Output: screenshots/raw/<device>/<locale>/<scene>.png
Needs: Xcode command line tools, Android SDK (for "pixel"), and ideally
maestro on PATH (without it: plain simctl / adb launch and a fixed --wait).
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FLOW = ROOT / '.maestro' / 'screenshot-scene.yaml'
CONFIG = json.loads((HERE / 'config.json').read_text())
ANDROID_SDK = Path(
    os.environ.get('ANDROID_HOME')
    or os.environ.get('ANDROID_SDK_ROOT')
    or Path.home() / 'Library/Android/sdk'
)


def run(cmd, **kwargs):
    print('  $', ' '.join(str(part) for part in cmd), flush=True)
    return subprocess.run(cmd, check=True, **kwargs)


def output(cmd):
    return subprocess.run(cmd, check=True, capture_output=True, text=True).stdout


# --- iOS -------------------------------------------------------------------


def ios_udid(name):
    devices = json.loads(output(['xcrun', 'simctl', 'list', 'devices', 'available', '-j']))
    matches = [
        device
        for runtime in devices['devices'].values()
        for device in runtime
        if device['name'] == name
    ]
    if not matches:
        sys.exit(f'No available simulator named "{name}" (see: xcrun simctl list devices)')
    booted = [device for device in matches if device['state'] == 'Booted']
    return (booted or matches)[0]['udid']


def ios_prepare(device, app_path):
    udid = ios_udid(device['simulator'])
    subprocess.run(['xcrun', 'simctl', 'boot', udid], capture_output=True)
    run(['xcrun', 'simctl', 'bootstatus', udid, '-b'], stdout=subprocess.DEVNULL)
    # Only to watch the run: screenshots come from simctl, with or without a window.
    subprocess.run(['open', '-b', 'com.apple.iphonesimulator'], capture_output=True)
    if app_path:
        run(['xcrun', 'simctl', 'install', udid, app_path])
    hour, minute = CONFIG['statusBarTime'].split(':')
    run([
        'xcrun', 'simctl', 'status_bar', udid, 'override',
        '--time', f'{hour}:{minute}',
        '--dataNetwork', 'wifi', '--wifiMode', 'active', '--wifiBars', '3',
        '--cellularMode', 'active', '--cellularBars', '4', '--operatorName', '',
        '--batteryState', 'discharging', '--batteryLevel', '100',
    ])
    return udid


READY_TIMEOUT_S = 90
SETTLE_S = 3


def ios_ready_file(udid):
    """The marker demo mode writes in the app's Documents once the scene is
    on screen (app/services/demo)."""
    container = output(['xcrun', 'simctl', 'get_app_container', udid,
                        CONFIG['appId'], 'data']).strip()
    return Path(container) / 'Documents' / 'demo-ready'


def ios_clear_ready(udid):
    ready = ios_ready_file(udid)
    if ready.exists():
        ready.unlink()


def ios_wait_ready(udid):
    ready = ios_ready_file(udid)
    deadline = time.time() + READY_TIMEOUT_S
    while not ready.exists():
        if time.time() > deadline:
            print(f'   warning: no ready signal after {READY_TIMEOUT_S}s, capturing anyway')
            return
        time.sleep(0.5)
    # Images, favicons and the catalogue finish loading.
    time.sleep(SETTLE_S)


def ios_launch(udid, scene, locale):
    """Without Maestro: relaunch with the same arguments the flow passes."""
    app_id = CONFIG['appId']
    subprocess.run(['xcrun', 'simctl', 'terminate', udid, app_id], capture_output=True)
    run(['xcrun', 'simctl', 'launch', udid, app_id,
         '-demoScene', scene, '-demoLocale', locale,
         '-AppleLanguages', f'({locale})', '-AppleLocale', locale],
        stdout=subprocess.DEVNULL)


def ios_display(udid, which):
    """Pick a display on a multi-screen simulator (iPhone Duo): 'inner' is the
    largest, 'cover' the smallest. simctl lists them when asked to choose."""
    probe = subprocess.run(['xcrun', 'simctl', 'io', udid, 'screenshot', '/dev/null'],
                           capture_output=True, text=True)
    displays = [
        (int(width) * int(height), display_id)
        for display_id, width, height in re.findall(
            r'--display=(\d+)\s.*?(\d+)x(\d+)', probe.stderr + probe.stdout)
    ]
    if not displays:
        return None
    return (max(displays) if which == 'inner' else min(displays))[1]


def ios_screenshot(udid, path, display=None):
    command = ['xcrun', 'simctl', 'io', udid, 'screenshot', '--type=png']
    if display:
        command.append(f'--display={display}')
    run([*command, str(path)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


# --- Android ---------------------------------------------------------------


def adb(serial, *args, **kwargs):
    return run([str(ANDROID_SDK / 'platform-tools/adb'), '-s', serial, *args], **kwargs)


def android_running_serials():
    adb_bin = str(ANDROID_SDK / 'platform-tools/adb')
    lines = output([adb_bin, 'devices']).splitlines()[1:]
    return [line.split()[0] for line in lines if line.strip().endswith('device')]


def android_avd_of(serial):
    adb_bin = str(ANDROID_SDK / 'platform-tools/adb')
    result = subprocess.run([adb_bin, '-s', serial, 'emu', 'avd', 'name'],
                            capture_output=True, text=True)
    return result.stdout.splitlines()[0].strip() if result.stdout else ''


def android_prepare(device, apk_path):
    avd = device['avd']
    serial = next((s for s in android_running_serials()
                   if s.startswith('emulator-') and android_avd_of(s) == avd), None)
    if serial is None:
        before = set(android_running_serials())
        subprocess.Popen(
            [str(ANDROID_SDK / 'emulator/emulator'), '-avd', avd, '-no-snapshot-save'],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        for _ in range(180):
            time.sleep(2)
            fresh = set(android_running_serials()) - before
            if fresh:
                serial = fresh.pop()
                break
        else:
            sys.exit(f'Emulator {avd} did not start')
    while output([str(ANDROID_SDK / 'platform-tools/adb'), '-s', serial, 'shell',
                  'getprop', 'sys.boot_completed']).strip() != '1':
        time.sleep(2)
    if apk_path:
        adb(serial, 'install', '-r', apk_path)
    hhmm = CONFIG['statusBarTime'].replace(':', '').zfill(4)
    demo = ['shell', 'am', 'broadcast', '-a', 'com.android.systemui.demo', '-e', 'command']
    adb(serial, 'shell', 'settings', 'put', 'global', 'sysui_demo_allowed', '1')
    adb(serial, *demo, 'enter')
    adb(serial, *demo, 'clock', '-e', 'hhmm', hhmm)
    adb(serial, *demo, 'battery', '-e', 'level', '100', '-e', 'plugged', 'false')
    adb(serial, *demo, 'network', '-e', 'wifi', 'show', '-e', 'level', '4')
    adb(serial, *demo, 'network', '-e', 'mobile', 'show', '-e', 'level', '4', '-e', 'datatype', 'none')
    adb(serial, *demo, 'notifications', '-e', 'visible', 'false')
    return serial


def android_launch(serial, scene, locale):
    """Without Maestro: relaunch with the same extras the flow passes."""
    app_id = CONFIG['appId']
    adb(serial, 'shell', 'am', 'force-stop', app_id)
    adb(serial, 'shell', 'am', 'start', '-n', f'{app_id}/.MainActivity',
        '--es', 'demoScene', scene, '--es', 'demoLocale', locale,
        stdout=subprocess.DEVNULL)


def android_screenshot(serial, path):
    with open(path, 'wb') as handle:
        subprocess.run([str(ANDROID_SDK / 'platform-tools/adb'), '-s', serial,
                        'exec-out', 'screencap', '-p'], check=True, stdout=handle)


# --- Main ------------------------------------------------------------------


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--devices', nargs='+', default=list(CONFIG['devices']))
    parser.add_argument('--platform', choices=['ios', 'android'],
                        help='only the devices of this platform')
    parser.add_argument('--locales', nargs='+', default=CONFIG['locales'])
    parser.add_argument('--scenes', nargs='+', default=CONFIG['scenes'])
    parser.add_argument('--ios-app', help='.app built for the simulator, installed first')
    parser.add_argument('--android-apk', help='.apk installed on the emulator first')
    parser.add_argument('--no-maestro', action='store_true',
                        help='launch with simctl / adb instead of Maestro (also the default '
                             'when maestro is not installed)')
    parser.add_argument('--wait', type=float, default=12,
                        help='Android without Maestro: seconds to wait after a launch (default 12)')
    args = parser.parse_args()
    if args.platform:
        args.devices = [name for name in args.devices
                        if CONFIG['devices'][name]['platform'] == args.platform]

    for flag in ('ios_app', 'android_apk'):
        path = getattr(args, flag)
        if path and not Path(path).exists():
            print(f'warning: {path} not found, using the app already installed')
            setattr(args, flag, None)

    use_maestro = shutil.which('maestro') is not None and not args.no_maestro
    if not use_maestro:
        print('Not using Maestro: launching directly with simctl / adb.')

    for name in args.devices:
        device = CONFIG['devices'][name]
        print(f'\n== {name}', flush=True)
        if device['platform'] == 'ios':
            target = ios_prepare(device, args.ios_app)
            display = ios_display(target, device['display']) if 'display' in device else None
            ios = True

            def screenshot(udid, path, display=display):
                ios_screenshot(udid, path, display)
        else:
            target = android_prepare(device, args.android_apk)
            screenshot = android_screenshot
            ios = False

        first_shot = True
        for locale in args.locales:
            for scene in args.scenes:
                out = HERE / 'raw' / name / locale / f'{scene}.png'
                out.parent.mkdir(parents=True, exist_ok=True)
                print(f'-- {name} / {locale} / {scene}', flush=True)
                if ios:
                    ios_clear_ready(target)
                if use_maestro:
                    run(['maestro', '--udid', target, 'test', str(FLOW),
                         '-e', f'SCENE={scene}', '-e', f'LOCALE={locale}'])
                else:
                    (ios_launch if ios else android_launch)(target, scene, locale)
                if ios:
                    ios_wait_ready(target)
                elif not use_maestro:
                    # No ready signal on Android (a release app's files are
                    # out of reach): a fixed wait, longer after an install.
                    time.sleep(args.wait * (2.5 if first_shot else 1))
                first_shot = False
                screenshot(target, out)
                print(f'   -> {out.relative_to(ROOT)}', flush=True)


if __name__ == '__main__':
    main()
