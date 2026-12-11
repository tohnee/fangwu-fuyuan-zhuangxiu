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

from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

import server


def make_media(folder):
    plan = Image.new('RGB', (600, 400), 'white')
    ink = ImageDraw.Draw(plan)
    ink.rectangle((30, 30, 570, 370), outline='black', width=6)
    ink.line((300, 33, 300, 165), fill='black', width=6)
    ink.line((300, 187, 300, 370), fill='black', width=6)
    plan.save(folder / 'rooms.png')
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

    page.set_input_files('#plan', folder / 'rooms.png')
    page.wait_for_selector('#map:visible')
    assert page.locator('#scope option').count() == 3
    local = save()
    assert len(local['walls']) == 6  # The gap splits the centre wall, even though rooms are enclosed.
    page.select_option('#scope', '0')
    page.locator('summary').click()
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
    page.check('#review')
    page.click('#apply')
    page.wait_for_function("document.querySelector('#status').textContent.includes('效果校正：')")
    reviewed = save()
    assert reviewed['rooms'][0]['style']['accent'] == '#768066'
    assert provider.calls == [('plan', 1), ('design', 4), ('review', 5)]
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
    print('PASS: plan, scoped edits, still/video, PNG, save/open, vision design/review, rollback and undo')


if __name__ == '__main__':
    main()
