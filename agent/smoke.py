"""End-to-end browser check with synthetic inputs and a simulated vision provider."""

import argparse
import io
import json
import os
import struct
import subprocess
import tempfile
from pathlib import Path
from threading import Thread
from unittest.mock import patch

import server
from PIL import Image, ImageChops, ImageDraw
from playwright.sync_api import sync_playwright


def make_media(folder):
    for name, grey, dividers in [
        ('rooms', 0, [300]),
        ('grey', 150, [300]),
        ('faint', 175, [300]),
        ('corridor', 0, [270, 318]),
        ('empty', 255, []),
    ]:
        plan = Image.new('RGB', (600, 400), 'white')
        ink = ImageDraw.Draw(plan)
        ink.rectangle((30, 30, 570, 370), outline=(grey,) * 3, width=6)
        for x in dividers:
            ink.line((x, 33, x, 165), fill=(grey,) * 3, width=6)
            ink.line((x, 187, x, 370), fill=(grey,) * 3, width=6)
        plan.save(folder / (name + '.png'))
    for name in ('blueprint', 'l-shape', 'openings', 'labeled', 'pale'):
        plan = Image.new('RGB', (800, 600), '#253957' if name == 'blueprint' else 'white')
        ink = ImageDraw.Draw(plan)
        colour = {'pale': '#c4c4c4', 'blueprint': '#eee'}.get(name, '#222')

        def line(*points, ink=ink, colour=colour):
            ink.line(list(points), fill=colour, width=9, joint='curve')

        if name == 'l-shape':
            line((45, 40), (425, 40), (425, 340), (752, 340), (752, 558), (45, 558), (45, 39))
        else:
            if name == 'openings':
                line((565, 40), (752, 40), (752, 558), (45, 558), (45, 40), (410, 40))
                line((45, 280), (170, 280))
                line((240, 280), (752, 280))
            else:
                line((45, 40), (752, 40), (752, 558), (45, 558), (45, 39))
            line((375, 40), (375, 185))
            line((375, 249), (375, 558))
            if name == 'labeled':
                ink.line([(28, 15), (785, 15)], width=2, fill='black')
                ink.rectangle([105, 290, 276, 440], outline=colour, width=2)
                ink.text((80, 165), 'Living Room 15 m2', fill=colour)
        plan.save(folder / (name + '.png'))
    reference = Image.new('RGB', (320, 200), '#e2b078')
    paint = ImageDraw.Draw(reference)
    paint.rectangle((20, 80, 80, 180), fill='#569078')
    paint.rectangle((130, 100, 280, 150), fill='#835242')
    reference.save(folder / 'style.png')
    subprocess.run(
        [
            'ffmpeg',
            '-y',
            '-v',
            'error',
            '-loop',
            '1',
            '-i',
            str(folder / 'style.png'),
            '-t',
            '1',
            '-r',
            '12',
            '-c:v',
            'libvpx',
            str(folder / 'style.webm'),
        ],
        check=True,
    )


class VisionFixture:
    """Intercept only the Python provider request. Browser still uses the real local HTTP API."""

    def __init__(self):
        self.calls = []
        self.invalid = False

    def __call__(self, req, timeout):
        body = json.loads(req.data)
        content = body['input'][0]['content']
        task = json.loads(content[0]['text'])
        mode = next(k for k, prompt in server.MODES.items() if prompt == body['instructions'])
        images = content[1:]
        assert body['store'] is False
        assert all(
            i['type'] == 'input_image' and i['image_url'].startswith('data:image/jpeg;base64,')
            for i in images
        )
        self.calls.append((mode, len(images)))
        if mode == 'plan':
            output = {
                'walls': [{'x1': 0.1, 'y1': 0.1, 'x2': 0.9, 'y2': 0.1, 'kind': 'wall'}],
                'rooms': [{'name': '客厅', 'x': 0.1, 'y': 0.1, 'w': 0.8, 'h': 0.7}],
                'summary': '已识别客厅',
            }
        else:
            assert 'source' not in task['scene']['geometry']
            assert 'name' not in task['scene']['geometry']
            assert task['scene']['referenceStrength'] == 75
            if mode == 'review':
                assert 'layoutIssues' in task['scene']
            output = {
                'style': {'accent': '#6d7760' if mode == 'design' else '#768066'},
                'rooms': [],
                'summary': '已调整软装配色',
            }
            if mode == 'review' and self.invalid:
                output['style']['surface'] = 'unsupported'
        result = {
            'status': 'completed',
            'output': [{'content': [{'type': 'output_text', 'text': json.dumps(output)}]}],
        }
        return io.BytesIO(json.dumps(result).encode())


def verify(page, url, folder, provider):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(url)
    page.wait_for_selector('#space:visible')

    def save():
        with page.expect_download() as file:
            page.click('#save')
        return json.loads(file.value.path().read_text())

    def click_map(x, y, aspect):
        canvas = page.locator('#map')
        width, height = canvas.evaluate('el => [el.clientWidth, el.clientHeight]')
        dw = min(width - 20, (height - 20) * aspect)
        dh = dw / aspect
        canvas.click(position={'x': (width - dw) / 2 + dw * x, 'y': (height - dh) / 2 + dh * y})

    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_function('document.querySelector("#space").width < 390')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert page.is_visible('#planMobile')
    with page.expect_file_chooser() as file:
        page.click('#planMobile')
    assert file.value.element.get_attribute('id') == 'plan'
    with page.expect_download() as phone:
        page.click('#shot')
    with Image.open(phone.value.path()) as im:
        image = im.convert('RGB')
        edges = ImageChops.difference(
            image, Image.new('RGB', image.size, image.getpixel((0, 0)))
        ).getbbox()
        assert edges and edges[0] > 0 and edges[2] < image.width, edges
    page.set_viewport_size({'width': 1410, 'height': 900})
    page.click('#moreStyles')
    assert page.locator('#styles button[data-preset]:visible').count() == 11
    page.click('#moreStyles')
    # Clicking in the left part of the living room selects it in 3D.
    page.click('#top')
    surface = page.locator('#space')
    w, h = surface.evaluate('el=>[el.clientWidth,el.clientHeight]')
    surface.click(position={'x': w * 0.39, 'y': h * 0.48})
    assert page.input_value('#scope') == '0'
    page.click('#focus')
    page.click('#resetScope')
    initial = save()
    page.click('#mapTab')
    page.select_option('#tool', 'door')
    click_map(0.3, 0.06, 1.45)
    click_map(0.42, 0.06, 1.45)
    cut = save()
    assert [w['kind'] for w in cut['walls'][:3]] == ['wall', 'door', 'wall']
    assert cut['walls'][0]['x2'] == cut['walls'][1]['x1']
    page.click('#undo')
    assert save() == initial
    page.click('#redo')
    assert save() == cut
    page.click('#calibrate')
    page.fill('#scaleLength', '4')
    click_map(0.25, 0.25, 1.45)
    click_map(0.75, 0.25, 1.45)
    assert abs(save()['width'] - 8) < 0.05

    page.click('button[data-preset="托斯卡纳"]')
    for name, nw, nr in [
        ('grey', 7, 2),
        ('faint', 7, 2),
        ('corridor', 10, 3),
        ('blueprint', 7, 2),
        ('l-shape', 6, 1),
        ('labeled', 7, 2),
        ('pale', 7, 2),
        ('openings', 12, 4),
        ('empty', 0, 0),
        ('rooms', 7, 2),
    ]:
        page.set_input_files('#plan', folder / (name + '.png'))
        page.wait_for_function('name => document.querySelector("#title").textContent === name', arg=name)
        actual = save()
        assert (len(actual['walls']), len(actual['rooms'])) == (nw, nr), (
            name,
            len(actual['walls']),
            len(actual['rooms']),
        )
        assert page.is_visible('#space') == bool(nr), name
        assert actual['style']['preset'] == '托斯卡纳'
        if nr:
            assert all(r.get('inferred') and r['items'] for r in actual['rooms']), name
            assert actual['estimatedScale'] and not page.is_visible('#repair'), name
        if name == 'l-shape':
            assert len(actual['rooms'][0]['parts']) == 2
            page.click('#mapTab')
            click_map(0.8, 0.24, 4 / 3)
            assert page.input_value('#scope') == 'all'
            click_map(0.25, 0.24, 4 / 3)
            assert page.input_value('#scope') == '0'
        if name == 'openings':
            assert {r['name'] for r in actual['rooms']} == {'客厅', '卧室', '厨房', '卫生间'}
            assert sorted(w['kind'] for w in actual['walls'] if w.get('inferred')) == [
                'door',
                'door',
                'window',
            ]
            page.click('#mapTab')
            page.select_option('#tool', 'opening')
            click_map(0.6, 0.067, 4 / 3)
            assert sum(w['kind'] == 'door' for w in save()['walls']) == 3
            page.click('#undo')
            assert save() == actual
    # Styles are selectable without any provider and should not edit the layout.
    views = []
    for preset, floor in [
        ('托斯卡纳', 'terracotta'),
        ('美式', 'walnut'),
        ('法国庄园', 'parquet'),
        ('徽派', 'slate'),
        ('中国风', 'walnut'),
    ]:
        page.click(f'button[data-preset="{preset}"]')
        styled = save()
        assert styled['style']['preset'] == preset and styled['style']['surface'] == floor
        assert styled['walls'] == actual['walls'] and styled['rooms'] == actual['rooms']
        with page.expect_download() as file:
            page.click('#shot')
        with Image.open(file.value.path()) as frame:
            views.append(frame.convert('RGB').resize((100, 75)))
    for index, image in enumerate(views):
        for other in views[:index]:
            diff = ImageChops.difference(image, other)
            channels = diff.split()
            bright = ImageChops.lighter(channels[0], ImageChops.lighter(*channels[1:]))
            assert sum(bright.histogram()[16:]) > 250
    for shell in (True, False):
        page.locator('#shell').set_checked(shell)
        with page.expect_download() as glb:
            page.click('#glb')
        data = glb.value.path().read_bytes()
        assert struct.unpack_from('<4sII', data) == (b'glTF', 2, len(data))
        length, kind = struct.unpack_from('<I4s', data, 12)
        assert kind == b'JSON'
        doc = json.loads(data[20 : 20 + length])
        assert doc['meshes'] and doc['images'] and all('uri' not in i for i in doc['images'])
        assert any('_sofa_' in n.get('name', '') for n in doc['nodes']) != shell
        assert any('max' in a and a['type'] == 'VEC3' and a['max'][1] >= 1.34 for a in doc['accessors'])
        assert actual['source'].encode() not in data
        assert save() == styled and page.is_checked('#cut')
    page.uncheck('#cut')
    page.check('#cut')
    page.check('#ceiling')
    page.select_option('#scope', '0')
    page.click('button[data-preset="法国庄园"]')
    scoped = save()
    assert scoped['rooms'][0]['style']['preset'] == '法国庄园'
    assert scoped['rooms'][1] == actual['rooms'][1] and scoped['style'] == styled['style']
    page.click('#undo')
    assert save() == styled
    # Explicitly empty the first room before testing a deliberate two-bed collision.
    page.select_option('#usage', '其他')
    page.click('#furnish')
    assert not save()['rooms'][0]['items']
    page.locator('#manual summary').click()
    page.select_option('#kind', 'bed')
    page.click('#add')
    page.click('#add')
    page.wait_for_selector('#layoutItems button')
    conflict = save()
    page.click('#repair')
    fixed = save()
    assert not page.locator('#repair').is_visible()
    assert fixed['rooms'][1] == conflict['rooms'][1]
    assert fixed['rooms'][0]['items'] != conflict['rooms'][0]['items']
    page.click('#undo')
    assert save() == conflict
    page.click('#redo')
    assert save() == fixed
    page.select_option('#usage', '卧室')
    page.click('#furnish')
    page.fill('#prompt', '中古风，添加落地灯')
    page.click('#apply')
    page.set_input_files('#reference', folder / 'style.png')
    page.wait_for_selector('#refs img')
    page.fill('#prompt', '')
    page.click('#apply')
    page.set_input_files('#reference', folder / 'style.webm')
    page.wait_for_function("document.querySelectorAll('#refs img').length === 4")
    page.click('#apply')
    edited = save()
    assert edited['rooms'][0]['style']['surface'] == 'walnut'
    assert edited['rooms'][0]['style']['wall'] != '#ebd9bb'
    assert edited['rooms'][1]['style'] == {}
    assert {i['kind'] for i in edited['rooms'][0]['items']} == {'bed', 'wardrobe', 'lamp'}
    with page.expect_download() as file:
        page.click('#shot')
    with Image.open(file.value.path()) as im:
        assert im.format == 'PNG' and len(im.convert('RGB').getcolors(im.width * im.height)) > 100
    (folder / 'project.json').write_text(json.dumps(edited))
    page.set_input_files('#open', folder / 'project.json')
    page.wait_for_function("document.querySelector('#status').textContent.includes('打开保存')")
    reopened = save()
    assert all(v == reopened[k] for k, v in edited.items() if k != 'history')
    page.select_option('#engine', 'vision')
    page.click('#visionPlan')
    page.wait_for_function("document.querySelector('#status').textContent.includes('重新识别房间')")
    page.select_option('#scope', '0')
    page.set_input_files('#reference', folder / 'style.webm')
    page.wait_for_function("document.querySelectorAll('#refs img').length === 4")
    page.locator('#refs input').nth(1).uncheck()
    page.select_option('#referenceStrength', '75')
    page.check('#review')
    page.click('#apply')
    page.wait_for_function("document.querySelector('#status').textContent.includes('效果校正：')")
    reviewed = save()
    assert reviewed['rooms'][0]['style']['accent'] == '#768066'
    assert provider.calls == [('plan', 1), ('design', 3), ('review', 4)]
    provider.invalid = True
    page.click('#apply')
    page.wait_for_selector('#status[data-error=true]')
    assert save() == reviewed
    page.click('#undo')
    assert save()['rooms'][0]['style'] == {}
    assert not errors, errors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--chromium', help='使用指定 Chromium 可执行文件')
    args = parser.parse_args()
    fixture = VisionFixture()
    with (
        tempfile.TemporaryDirectory() as tmp,
        patch.dict(os.environ, OPENAI_API_KEY='test-only'),
        patch.object(server.request, 'urlopen', fixture),
    ):
        folder = Path(tmp)
        make_media(folder)
        with server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler) as httpd:
            Thread(target=httpd.serve_forever, daemon=True).start()
            try:
                with sync_playwright() as pw:
                    browser = pw.chromium.launch(
                        executable_path=args.chromium,
                        args=[
                            '--use-gl=angle',
                            '--use-angle=swiftshader',
                            '--enable-unsafe-swiftshader',
                        ],
                    )
                    page = browser.new_page(
                        viewport={'width': 1410, 'height': 900}, accept_downloads=True
                    )
                    verify(page, f'http://127.0.0.1:{httpd.server_port}', folder, fixture)
                    browser.close()
            finally:
                httpd.shutdown()
    print(
        'PASS: mobile, room picking, calibration, openings, 10 plans, automatic furnishing, five styles, shell/furnished GLB, collisions, scoped edits, still/video, PNG, save/open, mocked vision design/review, rollback and undo'
    )


if __name__ == '__main__':
    main()
