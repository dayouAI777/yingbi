# -*- coding: utf-8 -*-
"""版本升级工具：一条命令完成版本号提升、清单同步、打 Git 标签。
用法：
  python tools/bump_version.py 1.1.0 "新增硬币样式；优化动画"
  python tools/bump_version.py 1.1.0          # 更新说明留空，稍后手改 version.json
  python tools/bump_version.py 1.1.0 --no-tag # 只改版本号，不打标签
"""
import json, os, re, sys, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION_JSON = os.path.join(ROOT, 'version.json')
WWW_VERSION = os.path.join(ROOT, 'www', 'version.json')
UPDATER_JS = os.path.join(ROOT, 'www', 'updater.js')
SW_JS = os.path.join(ROOT, 'www', 'sw.js')

def parse_ver(s):
    parts = s.split('.')
    if len(parts) != 3 or not all(p.isdigit() for p in parts):
        raise ValueError('版本号格式须为 x.y.z，例如 1.1.0')
    return parts

def version_code(parts):
    a, b, c = map(int, parts)
    return a * 10000 + b * 100 + c

def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    ver = sys.argv[1]
    parts = parse_ver(ver)
    code = version_code(parts)
    note = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith('--') else ''
    no_tag = '--no-tag' in sys.argv

    # 1) 更新 version.json（根目录 + www）
    with open(VERSION_JSON, 'r', encoding='utf-8') as f:
        data = json.load(f)
    data['versionCode'] = code
    data['versionName'] = ver
    if note:
        data['changelog'] = [x.strip() for x in re.split(r'[;；]', note) if x.strip()]
    pretty = json.dumps(data, ensure_ascii=False, indent=2) + '\n'
    for p in (VERSION_JSON, WWW_VERSION):
        with open(p, 'w', encoding='utf-8') as f:
            f.write(pretty)

    # 2) 同步 updater.js 里的 LOCAL_VERSION
    with open(UPDATER_JS, 'r', encoding='utf-8') as f:
        js = f.read()
    js2 = re.sub(r"const LOCAL_VERSION = \{ code: \d+, name: '[^']+' \}.",
                 "const LOCAL_VERSION = { code: %d, name: '%s' }." % (code, ver), js, count=1)
    if js2 == js:
        print('警告：未能更新 updater.js 中的 LOCAL_VERSION，请手动检查。')
    else:
        with open(UPDATER_JS, 'w', encoding='utf-8') as f:
            f.write(js2)

    # 3) 刷新 Service Worker 缓存版本（强制旧用户拉新资源）
    with open(SW_JS, 'r', encoding='utf-8') as f:
        sw = f.read()
    sw2 = re.sub(r"const CACHE = 'coinflip-v\d+';", "const CACHE = 'coinflip-v%d';" % code, sw, count=1)
    with open(SW_JS, 'w', encoding='utf-8') as f:
        f.write(sw2)

    print('版本已升级到 v%s (code %d)' % (ver, code))
    print('已更新：version.json / www/version.json / www/updater.js / www/sw.js')

    if not no_tag:
        try:
            subprocess.check_call(['git', 'add', '-A'], cwd=ROOT)
            subprocess.check_call(['git', 'commit', '-m', 'chore: release v%s' % ver], cwd=ROOT)
            subprocess.check_call(['git', 'tag', '-a', 'v%s' % ver, '-m', 'Release v%s' % ver], cwd=ROOT)
            print('已创建提交与标签 v%s。推送：git push && git push origin v%s' % (ver, ver))
        except subprocess.CalledProcessError as e:
            print('Git 操作未完成（可手动执行）：', e)

if __name__ == '__main__':
    main()
