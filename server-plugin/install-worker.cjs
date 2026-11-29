const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
function install(root) {
    if (!fs.existsSync(path.join(root,'server.js')) || JSON.parse(fs.readFileSync(path.join(root,'package.json'))).name!=='sillytavern')
        throw Error('Run the installer from your SillyTavern directory.');
    const runtime=path.join(root,'.scenelog-runtime');
    fs.mkdirSync(runtime,{recursive:true});
    const env={...process.env,PLAYWRIGHT_BROWSERS_PATH:path.join(runtime,'browsers')};
    const run=(command,args,options={})=>{
        const result=spawnSync(command,args,{cwd:runtime,env,stdio:'inherit',windowsHide:true,...options});
        if(result.error || result.status!==0)throw Error('SceneLog runtime setup failed.');
    };
    if(!fs.existsSync(path.join(runtime,'package.json')))fs.writeFileSync(path.join(runtime,'package.json'),JSON.stringify({name:'scenelog-runtime',private:true}));
    run('npm',['install','--ignore-scripts','--no-audit','--no-fund','--save-exact','playwright@1.62.1'],{shell:process.platform==='win32'});
    const cli=path.join(runtime,'node_modules','playwright','cli.js');
    if(!process.env.SCENELOG_CHROMIUM)run(process.execPath,[cli,'install','chromium']);
    run(process.execPath,['-e',"const fs=require('node:fs'); const p=process.env.SCENELOG_CHROMIUM||require('playwright').chromium.executablePath(); if(!fs.existsSync(p))process.exit(1); fs.writeFileSync('chromium.json',JSON.stringify({executable:p}));"]);
}
if(require.main===module){try{install(process.cwd());}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={install};
