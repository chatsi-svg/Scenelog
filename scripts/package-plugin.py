"""Build the plugin ZIP and verified one-command updater manifest."""
from pathlib import Path
import hashlib
import json
import zipfile
import sys

verify_runtime = "--check-runtime" in sys.argv

root = Path(__file__).resolve().parents[1]
plugin = root / 'server-plugin'
package = json.loads((plugin / 'package.json').read_text(encoding='utf-8'))
# Browser releases retain the existing storage/connection plugin unchanged.
provenance = json.loads((root / 'scripts/provenance.json').read_text(encoding='utf-8'))
if provenance.get('extensionExecution') == 'browser':
    files = sorted(p for p in plugin.rglob('*') if p.is_file())
    if '--connections-only' in sys.argv or '--diagnostics-only' in sys.argv or '--room-cleanup-only' in sys.argv or '--plugin-update-only' in sys.argv:
        allowed={'server-plugin/nanogpt-jev.cjs','server-plugin/package.json','server-plugin/index.cjs'}
        if '--room-cleanup-only' in sys.argv:
            allowed={'server-plugin/package.json','server-plugin/diagnostic-build.json','server-plugin/100log-store.cjs','server-plugin/backlog-room-cleanup.cjs','server-plugin/storage/room-cleanup.cjs','server-plugin/storage/room-erasure.cjs','server-plugin/storage/routes.cjs'}
            critical=['index.cjs','package.json','100log-store.cjs','100log-connections.cjs','turn-routes.cjs','native-config.cjs','route-diagnostics.cjs']
            build={'version':package['version'],'files':{name:hashlib.sha256((plugin/name).read_bytes().replace(b'\r\n',b'\n')).hexdigest() for name in critical}}
            (plugin/'diagnostic-build.json').write_text(json.dumps(build,indent=2)+'\n')
            files=sorted(p for p in plugin.rglob('*') if p.is_file())
        if '--diagnostics-only' in sys.argv:
            allowed={'server-plugin/package.json','server-plugin/index.cjs','server-plugin/route-diagnostics.cjs','server-plugin/diagnostic-build.json'}
            critical=['index.cjs','package.json','100log-store.cjs','100log-connections.cjs','turn-routes.cjs','native-config.cjs','route-diagnostics.cjs']
            build={'version':package['version'],'files':{name:hashlib.sha256((plugin/name).read_bytes().replace(b'\r\n',b'\n')).hexdigest() for name in critical}}
            (plugin/'diagnostic-build.json').write_text(json.dumps(build,indent=2)+'\n')
            files=sorted(p for p in plugin.rglob('*') if p.is_file())
        if '--plugin-update-only' in sys.argv:
            allowed={'server-plugin/package.json','server-plugin/index.cjs','server-plugin/route-diagnostics.cjs','server-plugin/diagnostic-build.json','server-plugin/plugin-update.cjs','server-plugin/update-installer.cjs'}
            critical=['index.cjs','package.json','100log-store.cjs','100log-connections.cjs','turn-routes.cjs','native-config.cjs','route-diagnostics.cjs']
            build={'version':package['version'],'files':{name:hashlib.sha256((plugin/name).read_bytes().replace(b'\r\n',b'\n')).hexdigest() for name in critical}}
            (plugin/'diagnostic-build.json').write_text(json.dumps(build,indent=2)+'\n')
            files=sorted(p for p in plugin.rglob('*') if p.is_file())
        assert {p.relative_to(root).as_posix() for p in files}-allowed == set(provenance['sharedPluginFiles'])-allowed
        for relative, expected in provenance['sharedPluginFiles'].items():
            if relative not in allowed:
                assert hashlib.sha256((root / relative).read_bytes().replace(b'\r\n', b'\n')).hexdigest() == expected, relative
        contents={p:p.read_bytes().replace(b'\r\n',b'\n') for p in files}
        provenance['sharedPluginVersion']=package['version']
        provenance['sharedPluginFiles']={p.relative_to(root).as_posix():hashlib.sha256(contents[p]).hexdigest() for p in files}
        (root/'scripts/provenance.json').write_text(json.dumps(provenance,indent=2)+'\n',encoding='utf-8')
        manifest={'name':package['name'],'version':package['version'],'files':[{'path':p.relative_to(plugin).as_posix(),'bytes':len(contents[p]),'sha256':hashlib.sha256(contents[p]).hexdigest()} for p in files]}
        (root/'downloads/plugin-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
        with zipfile.ZipFile(root/f"downloads/scenelog-server-plugin-v{package['version']}.zip",'w',zipfile.ZIP_DEFLATED) as archive:
            for p in files:
                info=zipfile.ZipInfo('scene-reader-jev/'+p.relative_to(plugin).as_posix(),(2026,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED
                archive.writestr(info,contents[p])
    for relative, expected in provenance['sharedPluginFiles'].items():
        assert hashlib.sha256((root / relative).read_bytes().replace(b'\r\n', b'\n')).hexdigest() == expected, relative
    with zipfile.ZipFile(root / f"downloads/scenelog-server-plugin-v{package['version']}.zip") as archive:
        assert archive.testzip() is None
        for relative in provenance['sharedPluginFiles']:
            file=root/relative
            assert archive.read('scene-reader-jev/'+file.relative_to(plugin).as_posix())==file.read_bytes().replace(b'\r\n',b'\n'),relative
    print(f"Verified shared storage/connection plugin {package['version']}")
    sys.exit(0)

# Package the same pure decision and memory rules used by the extension and headless runner.
import re
runtime = plugin / 'runtime'
runtime.mkdir(exist_ok=True)
if not verify_runtime: (runtime / 'package.json').write_text('{"type":"module"}\n', encoding='utf-8')
src = root / 'src'
pending = [src / 'app/bootstrap.js', src / 'native/environment.js', src / 'vendor/100log/index.js', src / 'decision/classify.js', src / 'injection/paused.js', src / 'vendor/100log/memory-engine.js',
           src / 'vendor/100log/review-prompt.js']
def target_for(source):
    return runtime / (source.relative_to(src) if source.is_relative_to(src) else source.relative_to(root))

copied = set()
while pending:
    source = pending.pop().resolve()
    if source in copied:
        continue
    copied.add(source)
    target = target_for(source)
    target.parent.mkdir(parents=True, exist_ok=True)
    text_source = src / 'native/st-adapter.js' if source == root / 'st-adapter.js' else source
    code = text_source.read_text(encoding='utf-8')
    if source == src / 'app/bootstrap.js':
        code = "import {environment} from '../../st-adapter.js';\nconst {window,document,SillyTavern,fetch,localStorage,jQuery}=environment;\n" + code
    def rewrite_import(match):
        spec = match.group(2)
        path, separator, query = spec.partition('?')
        dependency = (text_source.parent / path).resolve()
        if not dependency.is_relative_to(root):
            raise ValueError(f'Native dependency is outside the repository: {dependency}')
        pending.append(dependency)
        import os
        relative = os.path.relpath(target_for(dependency), target.parent).replace('\\','/')
        if not relative.startswith('.'):
            relative = './' + relative
        return match.group(1) + relative + (separator + query if separator else '') + match.group(3)
    code = re.sub(r"((?:from\s+|import\s*)['\"])(\.[^'\"]+)(['\"])", rewrite_import, code)
    if verify_runtime:
        assert target.read_text(encoding='utf-8') == code, target
        continue
    target.write_text(code, newline='\n', encoding='utf-8')
if verify_runtime:
    assert set(runtime.rglob('*.js')) == {target_for(source) for source in copied}
    sys.exit(0)

provenance_path = root / 'scripts/provenance.json'
provenance = json.loads(provenance_path.read_text(encoding='utf-8'))
# Retire only files recorded as generated in the previous plugin manifest.
expected = {target_for(module) for module in copied}
for old in runtime.rglob('*.js'):
    if old in expected:
        continue
    previous_hash = provenance['sharedPluginFiles'].get(old.relative_to(root).as_posix())
    if previous_hash != hashlib.sha256(old.read_bytes().replace(b'\r\n', b'\n')).hexdigest():
        raise ValueError(f'Unexpected file in generated plugin runtime: {old}')
    old.unlink()
files = sorted(p for p in plugin.rglob('*') if p.is_file())
contents = {p: p.read_bytes().replace(b'\r\n', b'\n') for p in files}
provenance['sharedPluginVersion'] = package['version']
provenance['sharedPluginFiles'] = {
    p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes().replace(b'\r\n', b'\n')).hexdigest()
    for p in files
}
provenance_path.write_text(json.dumps(provenance, indent=2) + '\n', encoding='utf-8')
manifest = {'name': package['name'], 'version': package['version'], 'files': [
    {'path': p.relative_to(plugin).as_posix(), 'bytes': len(contents[p]),
     'sha256': hashlib.sha256(contents[p]).hexdigest()} for p in files
]}
(root / 'downloads/plugin-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
with zipfile.ZipFile(root / f"downloads/scenelog-server-plugin-v{package['version']}.zip", 'w', zipfile.ZIP_DEFLATED) as archive:
    for file in files:
        info = zipfile.ZipInfo('scene-reader-jev/' + file.relative_to(plugin).as_posix(), (2026, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(info, contents[file])
print(f"Packaged plugin {package['version']}: {len(files)} files")
