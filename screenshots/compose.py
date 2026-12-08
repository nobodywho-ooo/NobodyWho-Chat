#!/usr/bin/env python3
"""Turn raw screenshots into store images: title, gradient, device frame.

    python3 screenshots/compose.py                      # everything in raw/
    python3 screenshots/compose.py --devices pixel --locales fr

Reads   screenshots/raw/<device>/<locale>/<scene>.png   (capture.py)
        screenshots/captions/<locale>.json              (title per scene)
        screenshots/config.json                         (canvas sizes, frames, style)
Writes  screenshots/output/<device>/<locale>/<n>_<scene>.png

Titles: one line per "\\n"; wrap words in <b>…</b> for bold (it may span lines).
Backgrounds alternate through style.backgrounds, one per scene in order.

The frame is drawn (rounded bezel + camera cutout), so every device works
without assets. To use a real bezel instead (e.g. Apple's product bezels),
set "frame": {"image": "frames/iphone-air.png", "screen": [x, y, w, h]} on the
device: the screenshot is scaled into that rectangle, under the PNG.
Needs Pillow: python3 -m pip install Pillow
"""
import argparse
import json
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
CONFIG = json.loads((HERE / 'config.json').read_text())
STYLE = CONFIG['style']
SUPERSAMPLE = 4


def hex_rgba(value):
    value = value.lstrip('#')
    if len(value) == 6:
        value += 'ff'
    return tuple(int(value[i:i + 2], 16) for i in range(0, 8, 2))


def rounded_mask(size, radius):
    """Anti-aliased rounded-rectangle mask (drawn large, then downsampled)."""
    width, height = size
    big = Image.new('L', (width * SUPERSAMPLE, height * SUPERSAMPLE), 0)
    ImageDraw.Draw(big).rounded_rectangle(
        (0, 0, big.width - 1, big.height - 1), radius * SUPERSAMPLE, fill=255
    )
    return big.resize(size, Image.LANCZOS)


def font(size, weight):
    try:
        loaded = ImageFont.truetype(STYLE['font'], size)
    except OSError:
        return ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', size)
    try:
        # SF Pro: set the weight and use the display optical size.
        axes = loaded.get_variation_axes()
        values = []
        for axis in axes:
            name = axis['name'].decode() if isinstance(axis['name'], bytes) else axis['name']
            if name == 'Weight':
                values.append(weight)
            elif name == 'Optical Size':
                values.append(axis['maximum'])
            else:
                values.append(axis['default'])
        loaded.set_variation_by_axes(values)
    except OSError:
        pass  # not a variable font
    return loaded


# --- Background --------------------------------------------------------------


def vertical_gradient(size, top, bottom):
    width, height = size
    top, bottom = hex_rgba(top), hex_rgba(bottom)
    column = Image.new('RGBA', (1, height))
    for y in range(height):
        t = y / max(height - 1, 1)
        column.putpixel((0, y), tuple(round(top[i] + (bottom[i] - top[i]) * t) for i in range(4)))
    return column.resize((width, height))


# --- Device frame ------------------------------------------------------------


def drawn_frame(shot, frame):
    width, height = shot.size
    bezel = round(frame['bezel'] * width)
    screen_radius = round(frame['screenRadius'] * width)
    outer = (width + 2 * bezel, height + 2 * bezel)
    outer_radius = screen_radius + bezel

    device = Image.new('RGBA', outer, (0, 0, 0, 0))
    outer_mask = rounded_mask(outer, outer_radius)
    device.paste(hex_rgba(frame.get('rim', frame['color'])), (0, 0), outer_mask)

    # Bezel inside the metal rim.
    rim_width = max(2, round(width * 0.006))
    inner_size = (outer[0] - 2 * rim_width, outer[1] - 2 * rim_width)
    device.paste(hex_rgba(frame['color']), (rim_width, rim_width),
                 rounded_mask(inner_size, outer_radius - rim_width))

    device.paste(shot, (bezel, bezel), rounded_mask(shot.size, screen_radius))

    cutout = frame.get('cutout')
    if cutout:
        draw = ImageDraw.Draw(device)
        cut_width = cutout['width'] * width
        top = bezel + cutout['top'] * width
        center = outer[0] / 2
        if cutout['shape'] == 'circle':
            draw.ellipse((center - cut_width / 2, top, center + cut_width / 2, top + cut_width),
                         fill=(0, 0, 0, 255))
        else:
            cut_height = cutout['height'] * width
            size = (round(cut_width), round(cut_height))
            device.paste((0, 0, 0, 255), (round(center - cut_width / 2), round(top)),
                         rounded_mask(size, size[1] // 2))
    return device


def image_frame(shot, frame):
    overlay = Image.open(HERE / frame['image']).convert('RGBA')
    x, y, width, height = frame['screen']
    device = Image.new('RGBA', overlay.size, (0, 0, 0, 0))
    device.paste(shot.resize((width, height), Image.LANCZOS), (x, y))
    return Image.alpha_composite(device, overlay)


# --- Title -------------------------------------------------------------------


def parse_title(title):
    """Lines of (text, bold) runs, from "Run <b>AI</b>\\nlocally & offline"."""
    lines, bold = [], False
    for raw_line in title.split('\n'):
        runs = []
        for part in re.split(r'(</?b(?:old)?>)', raw_line):
            if re.fullmatch(r'<b(?:old)?>', part):
                bold = True
            elif re.fullmatch(r'</b(?:old)?>', part):
                bold = False
            elif part:
                runs.append((part, bold))
        lines.append(runs)
    return lines


def draw_title(canvas, top, title, size, color):
    regular = font(size, STYLE['regularWeight'])
    bold = font(size, STYLE['boldWeight'])
    draw = ImageDraw.Draw(canvas)
    line_height = size * STYLE['lineHeight']
    lines = parse_title(title)

    for runs in lines:
        widths = [draw.textlength(text, font=bold if is_bold else regular)
                  for text, is_bold in runs]
        x = (canvas.width - sum(widths)) / 2
        for (text, is_bold), width in zip(runs, widths):
            draw.text((x, top), text, font=bold if is_bold else regular,
                      fill=hex_rgba(color), anchor='la')
            x += width
        top += line_height

    # Bottom of the last line's glyphs rather than its line box.
    return top - line_height + size * 1.05


# --- Layout ------------------------------------------------------------------


def compose(shot_path, title, background, device_config):
    width, height = device_config['canvas']
    canvas = vertical_gradient((width, height), *background['gradient'])

    title_size = round(width * device_config['titleSize'])
    text_bottom = draw_title(canvas, height * STYLE['marginTop'], title,
                             title_size, background['text'])

    shot = Image.open(shot_path).convert('RGBA')
    frame = device_config['frame']
    device = image_frame(shot, frame) if 'image' in frame else drawn_frame(shot, frame)

    top = text_bottom + height * STYLE['deviceGap']
    available = height * (1 - STYLE['marginBottom']) - top
    scale = min(width * device_config['deviceWidth'] / device.width,
                available / device.height)
    device = device.resize((round(device.width * scale), round(device.height * scale)),
                           Image.LANCZOS)
    left = (width - device.width) // 2
    # Sit on the bottom margin when the width, not the height, limits the size.
    top = round(height * (1 - STYLE['marginBottom']) - device.height)

    shadow_strength = STYLE.get('shadow', 0)
    if shadow_strength:
        shadow = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
        alpha = device.getchannel('A').point(lambda v: v * shadow_strength)
        shadow.paste((0, 0, 0, 255), (left, top + round(width * 0.015)), alpha)
        canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(width * 0.02)))

    canvas.alpha_composite(device, (left, top))
    return canvas.convert('RGB')


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--devices', nargs='+', default=list(CONFIG['devices']))
    parser.add_argument('--platform', choices=['ios', 'android'],
                        help='only the devices of this platform')
    parser.add_argument('--locales', nargs='+', default=CONFIG['locales'])
    parser.add_argument('--scenes', nargs='+', default=CONFIG['scenes'])
    args = parser.parse_args()
    if args.platform:
        args.devices = [name for name in args.devices
                        if CONFIG['devices'][name]['platform'] == args.platform]

    backgrounds = STYLE['backgrounds']
    made = 0
    for device_name in args.devices:
        device_config = CONFIG['devices'][device_name]
        for locale in args.locales:
            captions_path = HERE / 'captions' / f'{locale}.json'
            captions = json.loads(captions_path.read_text()) if captions_path.exists() else {}
            # Drop images left by an older scene order (e.g. 2_web.png).
            out_dir = HERE / 'output' / device_name / locale
            expected = {f'{i + 1}_{scene}.png' for i, scene in enumerate(CONFIG['scenes'])}
            for stale in out_dir.glob('*.png') if out_dir.exists() else []:
                if stale.name not in expected:
                    stale.unlink()
            for index, scene in enumerate(CONFIG['scenes']):
                shot_path = HERE / 'raw' / device_name / locale / f'{scene}.png'
                if scene not in args.scenes or not shot_path.exists():
                    continue
                title = captions.get(scene, {}).get('title', '')
                background = backgrounds[index % len(backgrounds)]
                out = HERE / 'output' / device_name / locale / f'{index + 1}_{scene}.png'
                out.parent.mkdir(parents=True, exist_ok=True)
                compose(shot_path, title, background, device_config).save(out, optimize=True)
                print(out.relative_to(HERE))
                made += 1
    if made == 0:
        print('Nothing to compose: run capture.py first (screenshots/raw/ is empty).')


if __name__ == '__main__':
    main()
