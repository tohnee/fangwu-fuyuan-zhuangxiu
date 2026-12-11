# -*- coding: utf-8 -*-
"""
把本地仓库上传到 GitHub（走 REST API，git 通道不可用时使用）

用法：
  GITHUB_TOKEN=ghp_xxx python3 upload_github.py --repo 房屋复原装修 --public
  GITHUB_TOKEN=ghp_xxx python3 upload_github.py --repo 房屋复原装修 --public --dry-run

流程：建仓 -> 逐文件建 blob -> 建 tree -> 建 commit -> 建/更新 main 分支
"""
import argparse, base64, json, os, subprocess, sys, urllib.request, urllib.error, urllib.parse

API = 'https://api.github.com'
ROOT = os.path.dirname(os.path.abspath(__file__))


def req(method, path, token, data=None):
    url = API + path
    body = json.dumps(data).encode() if data is not None else None
    r = urllib.request.Request(url, data=body, method=method)
    r.add_header('Authorization', 'Bearer ' + token)
    r.add_header('Accept', 'application/vnd.github+json')
    r.add_header('X-GitHub-Api-Version', '2022-11-28')
    r.add_header('User-Agent', 'dieshu-upload')
    if body:
        r.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            txt = resp.read().decode()
            return resp.status, (json.loads(txt) if txt.strip() else {})
    except urllib.error.HTTPError as e:
        txt = e.read().decode()
        try:
            return e.code, json.loads(txt)
        except Exception:
            return e.code, {'message': txt[:400]}


def git_files():
    """git ls-files 默认会把非 ASCII 路径转义成八进制，用 -z 取原始路径"""
    out = subprocess.run(['git', 'ls-files', '-z'], cwd=ROOT, capture_output=True).stdout
    return [p.decode('utf-8') for p in out.split(b'\x00') if p]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--repo', required=True)
    ap.add_argument('--public', action='store_true')
    ap.add_argument('--desc', default='叠墅 4 层立体复原：平面图自动提取流水线 + Three.js 白模查看器')
    ap.add_argument('--branch', default='main')
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args()

    token = os.environ.get('GITHUB_TOKEN', '').strip()
    if not token and not a.dry_run:
        print('缺少 GITHUB_TOKEN 环境变量'); sys.exit(1)

    files = git_files()
    print('待上传 %d 个文件' % len(files))
    if a.dry_run:
        for f in files:
            print('  ', f)
        return

    # 1) 当前用户
    st, me = req('GET', '/user', token)
    if st != 200:
        print('令牌无效或无权限：', me.get('message')); sys.exit(1)
    owner = me['login']
    print('账号：%s' % owner)

    # 2) 建仓（已存在则跳过）
    st, repo = req('POST', '/user/repos', token, {
        'name': a.repo, 'description': a.desc, 'private': not a.public,
        'auto_init': False, 'has_issues': True, 'has_wiki': False})
    if st in (201, 200):
        print('已创建仓库：%s' % repo['html_url'])
    elif st == 422 and 'already exists' in json.dumps(repo):
        print('仓库已存在，直接上传内容')
    else:
        print('建仓失败 %s：%s' % (st, repo.get('message')))
        if st == 422:
            print('提示：GitHub 仓库名可能不接受该字符集，可改用英文名重试')
        sys.exit(1)
    full = '%s/%s' % (owner, urllib.parse.quote(a.repo))   # 仓库名含非 ASCII 时需百分号编码

    # 2b) 空仓库无法直接用 Git Data API，先建一个初始提交作为父提交
    parent = None
    base_tree = None
    st, ref = req('GET', '/repos/%s/git/ref/heads/%s' % (full, a.branch), token)
    if st == 200:
        parent = ref['object']['sha']
        st2, c = req('GET', '/repos/%s/git/commits/%s' % (full, parent), token)
        if st2 == 200:
            base_tree = c['tree']['sha']
    else:
        st, _ = req('PUT', '/repos/%s/contents/.init' % full, token, {
            'message': 'init', 'content': base64.b64encode(b'init\n').decode(),
            'branch': a.branch})
        if st not in (200, 201):
            print('初始化提交失败 %s：%s' % (st, _.get('message'))); sys.exit(1)
        st, ref = req('GET', '/repos/%s/git/ref/heads/%s' % (full, a.branch), token)
        parent = ref['object']['sha']
        st2, c = req('GET', '/repos/%s/git/commits/%s' % (full, parent), token)
        base_tree = c['tree']['sha'] if st2 == 200 else None
        print('已建初始提交 %s' % parent[:8])

    # 3) 逐文件建 blob
    entries = []
    if parent and base_tree:
        entries.append({'path': '.init', 'mode': '100644', 'type': 'blob', 'sha': None})
    for i, f in enumerate(files, 1):
        p = os.path.join(ROOT, f)
        with open(p, 'rb') as fh:
            b64 = base64.b64encode(fh.read()).decode()
        st, blob = req('POST', '/repos/%s/git/blobs' % full, token,
                       {'content': b64, 'encoding': 'base64'})
        if st != 201:
            print('blob 失败 %s %s：%s' % (f, st, blob.get('message'))); sys.exit(1)
        entries.append({'path': f, 'mode': '100644', 'type': 'blob', 'sha': blob['sha']})
        print('  [%2d/%d] %s' % (i, len(files), f))

    # 4) 建 tree
    payload = {'tree': entries}
    if base_tree:
        payload['base_tree'] = base_tree
    st, tree = req('POST', '/repos/%s/git/trees' % full, token, payload)
    if st != 201:
        print('tree 失败 %s：%s' % (st, tree.get('message'))); sys.exit(1)

    # 5) 建 commit（无父提交 = 初始提交）
    st, commit = req('POST', '/repos/%s/git/commits' % full, token, {
        'message': '叠墅 4 层立体复原：平面图自动提取流水线 + Three.js 白模查看器',
        'tree': tree['sha'], 'parents': [parent] if parent else []})
    if st != 201:
        print('commit 失败 %s：%s' % (st, commit.get('message'))); sys.exit(1)

    # 6) 建/更新分支
    st, ref = req('POST', '/repos/%s/git/refs' % full, token,
                  {'ref': 'refs/heads/' + a.branch, 'sha': commit['sha']})
    if st not in (201, 200):
        st, ref = req('PATCH', '/repos/%s/git/refs/heads/%s' % (full, a.branch), token,
                      {'sha': commit['sha'], 'force': True})
        if st not in (200, 201):
            print('分支失败 %s：%s' % (st, ref.get('message'))); sys.exit(1)
    print('完成：https://github.com/%s/%s' % (owner, a.repo))


if __name__ == '__main__':
    main()
