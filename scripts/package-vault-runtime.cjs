const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(process.argv[2]||'');
const target=path.resolve(__dirname,'../server-plugin/vendor/knowledge-vault');
if(!process.argv[2]||!fs.existsSync(path.join(root,'vault/analysis-runtime.js')))throw Error('Pass Knowledge-isolation source directory');
const inputs={},copied=new Set();
function copy(relative) {
    if(copied.has(relative))return;
    copied.add(relative);
    let source=fs.readFileSync(path.join(root,relative),'utf8');
    inputs[relative]=crypto.createHash('sha256').update(source).digest('hex');
    if(relative==='index.js') {
        source=source.replace("import { event_types, setExtensionPrompt } from '../../../../script.js';",
            "import {getNativeEnvironment} from '../../runtime/native/environment.js';\nconst environment=getNativeEnvironment();\nconst {document,SillyTavern}=environment;\nconst event_types=environment.context.eventTypes;\nconst setExtensionPrompt=(...args)=>environment.context.setExtensionPrompt(...args);");
        source=source.replace(/^import .* from '\.\/vault\/(?:popup|launcher|ui)\.js';\r?\n/gm,'');
        const uiStart=source.indexOf('jQuery(() => {');
        const resume=source.indexOf('  const loadAndReconcile =',uiStart);
        if(uiStart<0||resume<0)throw Error('Upstream Vault initialization changed');
        source=source.slice(0,uiStart)+'export async function initializeNativeVault() {\n  const current=context();\n'+source.slice(resume);
        source=source.replace('  void loadAndReconcile();\n});','  await loadAndReconcile();\n}');
        source=source.replace('  void loadAndReconcile();\r\n});','  await loadAndReconcile();\r\n}');
    }
    for(const match of source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
        if(relative==='index.js'&&match[1].includes('runtime/native'))continue;
        const dependency=path.normalize(path.join(path.dirname(relative),match[1])).replaceAll(path.sep,'/');
        if(dependency.startsWith('../'))throw Error('Unexpected external Vault dependency');
        copy(dependency);
    }
    const output=path.join(target,relative);
    fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,source);
}
copy('index.js');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json')));
fs.writeFileSync(path.join(target,'package.json'),'{"type":"module"}\n');
fs.writeFileSync(path.join(target,'source.json'),JSON.stringify({repository:'https://github.com/bongbong11/Knowledge-isolation',version:manifest.version,
    adaptation:'UI setup replaced by explicit native initialization; analysis, storage, selection and injection rules retained.',inputs},null,2)+'\n');
console.log('Packaged native Vault integration:',copied.size,'modules');
