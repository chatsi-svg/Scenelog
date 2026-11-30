import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

export function decodeDataURL(value) {
    const match=/^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(value);
    if(!match)throw new Error('Invalid attachment data URL');
    return {type:match[1]||'application/octet-stream',data:match[2]?Buffer.from(match[3],'base64'):Buffer.from(decodeURIComponent(match[3]))};
}
export function createMediaServices({snapshot,serverRoot,calculateThumbnailSize}) {
    const require=createRequire(path.join(serverRoot,'package.json'));
    const duration=data=>{
        const key=createHash('sha256').update(data).digest('hex');
        const value=snapshot.mediaMetadata?.[key]?.duration;
        if(typeof value!=='number'||!Number.isFinite(value))throw new Error('Attachment duration was not included in the accepted input');
        return value;
    };
    return {
        async getBase64Async(blob){return `data:${blob.type||'application/octet-stream'};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`;},
        async getImageSizeFromDataURL(data){const size=require('image-size').imageSize(decodeDataURL(data).data);return {width:size.width,height:size.height};},
        getVideoDurationFromDataURL:async data=>duration(data),getAudioDurationFromDataURL:async data=>duration(data),
        async createThumbnail(value,maxWidth=null,maxHeight=null,type='image/jpeg') {
            const data=decodeDataURL(value.startsWith('data:')?value:'data:image/jpeg;base64,'+value).data;
            const {Jimp}=await import(pathToFileURL(path.join(serverRoot,'src/jimp.js')).href);
            const image=await Jimp.read(data);
            const dimensions=calculateThumbnailSize(image.width,image.height,maxWidth,maxHeight);
            const thumbnailWidth=Math.max(1,Math.floor(dimensions.thumbnailWidth)),thumbnailHeight=Math.max(1,Math.floor(dimensions.thumbnailHeight));
            image.resize({w:thumbnailWidth,h:thumbnailHeight});
            const background=new Jimp({width:thumbnailWidth,height:thumbnailHeight,color:0xffffffff});
            background.blit({src:image,x:0,y:0});
            const buffer=await background.getBuffer(type,{quality:92});
            return 'data:'+type+';base64,'+Buffer.from(buffer).toString('base64');
        },
    };
}
