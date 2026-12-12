"""End-to-end browser check with synthetic inputs and a simulated vision provider."""
import argparse
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
from threading import Thread
from unittest.mock import patch

from PIL import Image, ImageChops, ImageDraw
from playwright.sync_api import sync_playwright

import server


def make_media(folder):
    for name, grey, dividers in [
        ('rooms', 0, [300]), ('grey', 150, [300]), ('faint', 175, [300]),
        ('corridor', 0, [270, 318]), ('empty', 255, []),
    ]:
        plan = Image.new('RGB', (600, 400), 'white')
        ink = ImageDraw.Draw(plan)
        ink.rectangle((30, 30, 570, 370), outline=(grey,) * 3, width=6)
        for x in dividers:
            ink.line((x, 33, x, 165), fill=(grey,) * 3, width=6)
            ink.line((x, 187, x, 370), fill=(grey,) * 3, width=6)
        plan.save(folder / (name + '.png'))
    reference = Image.new('RGB', (320, 200), '#e2b078')
    paint = ImageDraw.Draw(reference)
    paint.rectangle((20, 80, 80, 180), fill='#569078')
    paint.rectangle((130, 100, 280, 150), fill='#835242')
    reference.save(folder / 'style.png')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-loop', '1', '-i', str(folder / 'style.png'),
                    '-t', '1', '-r', '12', '-c:v', 'libvpx', str(folder / 'style.webm')], check=True)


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
        assert all(i['type'] == 'input_image' and i['image_url'].startswith('data:image/jpeg;base64,')
                   for i in images)
        self.calls.append((mode, len(images)))
        if mode == 'plan':
            output = {'walls': [dict(x1=.1, y1=.1, x2=.9, y2=.1, kind='wall')],
                      'rooms': [dict(name='客厅', x=.1, y=.1, w=.8, h=.7)], 'summary': '已识别客厅'}
        else:
            assert 'source' not in task['scene']['geometry']
            assert 'name' not in task['scene']['geometry']
            assert task['scene']['referenceStrength'] == 75
            if mode == 'review':
                assert 'layoutIssues' in task['scene']
            output = {'style': {'accent': '#6d7760' if mode == 'design' else '#768066'},
                      'rooms': [], 'summary': '已调整软装配色'}
            if mode == 'review' and self.invalid:
                output['style']['surface'] = 'unsupported'
        result = {'status': 'completed', 'output': [{'content': [
            {'type': 'output_text', 'text': json.dumps(output)}]}]}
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
        canvas.click(position={'x': (width - dw)/2 + dw*x, 'y': (height - dh)/2 + dh*y})

    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_function('document.querySelector("#space").width < 390')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    with page.expect_download() as phone:
        page.click('#shot')
    with Image.open(phone.value.path()) as im:
        image = im.convert('RGB')
        edges = ImageChops.difference(image, Image.new('RGB', image.size, image.getpixel((0, 0)))).getbbox()
        assert edges and edges[0] > 0 and edges[2] < image.width, edges
    page.set_viewport_size({'width': 1410, 'height': 900})
    page.click('#mapTab')
    page.select_option('#tool', 'door')
    click_map(.3, .06, 1.45)
    click_map(.42, .06, 1.45)
    cut = save()
    assert [w['kind'] for w in cut['walls'][:3]] == ['wall', 'door', 'wall']
    assert cut['walls'][0]['x2'] == cut['walls'][1]['x1']
    page.click('#undo')
    assert len(save()['walls']) == 9
    page.click('#redo')
    assert save() == cut
    page.click('#calibrate')
    page.fill('#scaleLength', '4')
    click_map(.25, .25, 1.45)
    click_map(.75, .25, 1.45)
    assert abs(save()['width'] - 8) < .05

    for name, nw, nr in [('grey', 6, 2), ('faint', 6, 2), ('corridor', 8, 3),
                         ('empty', 0, 0), ('rooms', 6, 2)]:
        page.set_input_files('#plan', folder / (name + '.png'))
        page.wait_for_function('name => document.querySelector("#title").textContent === name', arg=name)
        actual = save()
        assert (len(actual['walls']), len(actual['rooms'])) == (nw, nr), name
    page.select_option('#scope', '0')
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
    with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, OPENAI_API_KEY='test-only'), \
            patch.object(server.request, 'urlopen', fixture):
        folder = Path(tmp)
        make_media(folder)
        with server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler) as httpd:
            Thread(target=httpd.serve_forever, daemon=True).start()
            try:
                with sync_playwright() as pw:
                    browser = pw.chromium.launch(executable_path=args.chromium, args=[
                        '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
                    page = browser.new_page(viewport={'width': 1410, 'height': 900}, accept_downloads=True)
                    verify(page, f'http://127.0.0.1:{httpd.server_port}', folder, fixture)
                    browser.close()
            finally:
                httpd.shutdown()
    print('PASS: framing, calibration, openings, five plans, collisions, scoped edits, still/video, PNG, save/open, vision design/review, rollback and undo')


if __name__ == '__main__':
    main()
