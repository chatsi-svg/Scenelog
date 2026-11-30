const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');
const pluginVersion=require('./package.json').version;

function serverDirectory() {
    for(const directory of [process.cwd(),path.resolve(__dirname,'../..')]) {
        if(fs.existsSync(path.join(directory,'src/endpoints/chats.js'))&&fs.existsSync(path.join(directory,'package.json')))return directory;
    }
    throw Object.assign(new Error('SillyTavern server directory is unavailable'),{code:'TURN_SERVER_ROOT_UNAVAILABLE'});
}
function capabilities() {
    try {
        if(Number(process.versions.node.split('.')[0])<22)return {available:false,protocol:1,engine:'node',pluginVersion,reason:'TURN_NODE_22_REQUIRED'};
        const root=serverDirectory(),requireST=createRequire(path.join(root,'package.json'));
        for(const dependency of ['moment','seedrandom','droll','handlebars','lodash','image-size','write-file-atomic'])requireST.resolve(dependency);
        return {available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion};
    }catch{return {available:false,protocol:1,engine:'node',pluginVersion,reason:'TURN_SERVER_DEPENDENCIES_UNAVAILABLE'};}
}
module.exports={serverDirectory,capabilities};
