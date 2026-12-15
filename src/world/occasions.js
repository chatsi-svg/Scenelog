import {validSceneDate} from './scene-date.js';

const DAY=86400000;
const stamp=(year,month,day)=>{const d=new Date(0);d.setUTCFullYear(year,month-1,day);return d.getTime();};
const cleanText=(value,max)=>String(value||'').replace(/[\r\n\t\[\]]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);

export function normalizeOccasions(value) {
    if(!Array.isArray(value))return [];
    const seen=new Set();
    return value.slice(0,100).flatMap(item=>{
        const id=String(item?.id||'').slice(0,60),worldId=String(item?.worldId||'').slice(0,100);
        const year=Number(item?.year),month=Number(item?.month),day=Number(item?.day);
        const name=cleanText(item?.name,60),note=cleanText(item?.note,160),repeat=item?.repeat==='once'?'once':'yearly';
        if(!id||seen.has(id)||!worldId||!name||!validSceneDate(year,month,day))return [];
        seen.add(id);return [{id,worldId,year,month,day,name,note,repeat}];
    });
}

function timing(item,date) {
    if(!date||!validSceneDate(date.year,date.month,date.day)||date.year===null)return null;
    const now=stamp(date.year,date.month,date.day);
    const years=item.repeat==='yearly'?[date.year,date.year+1]:[item.year];
    const future=years.filter(year=>year>=item.year&&validSceneDate(year,item.month,item.day))
        .map(year=>Math.round((stamp(year,item.month,item.day)-now)/DAY));
    if(!future.length)return null;
    const days=future.find(value=>value>=0)??future[0];
    if(item.repeat==='once'&&days< -7)return {phase:'expired',days};
    if(days< -7||days>31)return null;
    if(days<0)return item.repeat==='once'?{phase:'passed',days}:null;
    if(days===0)return {phase:'today',days};
    return {phase:days<=7?'soon':'upcoming',days};
}
export const occasionPhase=(item,date)=>timing(item,date)?.phase||null;

export function occasionLines(preferences,date) {
    const worldId=String(preferences?.selectedWorldId||'current');
    const matches=normalizeOccasions(preferences?.worldOccasions)
        .filter(item=>item.worldId===worldId)
        .map(item=>({item,...timing(item,date)}))
        .filter(({phase})=>phase&&phase!=='expired');
    const rank={today:0,soon:1,passed:2,upcoming:3};
    matches.sort((a,b)=>rank[a.phase]-rank[b.phase]||Math.abs(a.days)-Math.abs(b.days));
    return matches.slice(0,2).map(({item,phase})=>{
        const dateText=String(item.month).padStart(2,'0')+'-'+String(item.day).padStart(2,'0');
        const time=phase==='today'?'today':phase==='passed'?'just passed':phase==='soon'?'soon':'within a month';
        return `${item.name} (${dateText}, ${time}${item.repeat==='once'?', one-time':''})${item.note?': '+item.note:''}.`;
    });
}
