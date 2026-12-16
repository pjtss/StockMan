import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { calculateMultiTimeframeBbWindow } from "../lib/multi-timeframe-bb-window";

type Row={close:number};
const count=4820;
const rows=Array.from({length:count},(_,symbol)=>({
 daily:Array.from({length:21},(_,i)=>({close:50+symbol/1000+i*0.14+Math.sin((i+symbol%19)/4)})),
 weekly:Array.from({length:20},(_,i)=>({close:40+symbol/900+i*0.22+Math.cos((i+symbol%13)/5)})),
 monthly:Array.from({length:20},(_,i)=>({close:30+symbol/800+i*0.3+Math.sin((i+symbol%11)/6)})),
}));
function legacy(values:Row[]){if(values.length<20)return null;const window=values.slice(-20).map(row=>row.close);const middle=window.reduce((sum,value)=>sum+value,0)/20;const sd=Math.sqrt(window.reduce((sum,value)=>sum+(value-middle)**2,0)/20);return {middle,lower:middle-2*sd,upper:middle+2*sd};}
function evaluate(useCandidate:boolean,mode:"pullback"|"all-middle-above"){
 return rows.map(({daily,weekly,monthly})=>{
  const compute=(data:Row[],end=data.length)=>useCandidate?calculateMultiTimeframeBbWindow(data,end):legacy(data.slice(0,end));
  const d=compute(daily),w=compute(weekly),m=compute(monthly);
  const previous=mode==="pullback"?compute(daily,daily.length-1):null;
  return {d,w,m,previous};
 });
}
const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const median=(samples:number[])=>[...samples].sort((a,b)=>a-b)[Math.floor(samples.length/2)];
for(const mode of ["pullback","all-middle-above"] as const){
 const expected=digest(evaluate(false,mode));if(digest(evaluate(true,mode))!==expected)throw new Error("REPORT_PARITY");
 const samples:{legacy:number[];candidate:number[]}={legacy:[],candidate:[]};
 for(let round=0;round<11;round++)for(const [name,useCandidate] of (round%2?[["candidate",true],["legacy",false]]:[["legacy",false],["candidate",true]]) as ["legacy"|"candidate",boolean][]){const start=performance.now();const report=evaluate(useCandidate,mode);samples[name].push(performance.now()-start);if(digest(report)!==expected)throw new Error("CHECKSUM_MISMATCH");}
 const before=median(samples.legacy),after=median(samples.candidate);console.log(JSON.stringify({mode,symbols:count,rounds:11,legacyMedianMs:+before.toFixed(2),candidateMedianMs:+after.toFixed(2),improvementPercent:+((1-after/before)*100).toFixed(2),sha256:expected,samples}));
}
