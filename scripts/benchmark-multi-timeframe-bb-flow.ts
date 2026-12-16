import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { calculateLatestFlowEmaSignals, type FlowSignalCandle } from "../lib/multi-timeframe-bb-flow";

const count=4820, bars=420;
const histories=Array.from({length:count},(_,symbol)=>Array.from({length:bars},(_,index)=>{
 const close=45+symbol/1500+index*.025+Math.sin((index+symbol%41)/8)*3;
 const low=close-.8-(index%5)*.07,high=close+.9+(symbol%7)*.05;
 return {close,low,high,volume:500+(index*31+symbol*17)%12000};
}));
function legacy(rows:FlowSignalCandle[]){
 let obv=0;const obvRows=rows.map((row,index)=>{if(index)obv+=row.close>rows[index-1].close?row.volume:row.close<rows[index-1].close?-row.volume:0;return obv;});
 let adl=0;const adlRows=rows.map(row=>{const range=row.high-row.low;adl+=range>0?(((row.close-row.low)-(row.high-row.close))/range)*row.volume:0;return adl;});
 const ema=(values:number[])=>{const alpha=2/10;return values.reduce<number[]>((result,value,index)=>{result.push(index?value*alpha+result[index-1]*(1-alpha):value);return result;},[]);};
 const os=ema(obvRows),as=ema(adlRows);return {obvSignal:os.at(-1),previousObvSignal:os.at(-2),adlSignal:as.at(-1),previousAdlSignal:as.at(-2)};
}
const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const evaluate=(candidate:boolean)=>histories.map(rows=>candidate?calculateLatestFlowEmaSignals(rows):legacy(rows));
const expected=digest(evaluate(false));if(digest(evaluate(true))!==expected)throw new Error("SIGNAL_PARITY");
const samples:{legacy:number[];candidate:number[]}={legacy:[],candidate:[]};
for(let round=0;round<9;round++)for(const [name,useCandidate] of (round%2?[["candidate",true],["legacy",false]]:[["legacy",false],["candidate",true]]) as ["legacy"|"candidate",boolean][]){const start=performance.now();const result=evaluate(useCandidate);samples[name].push(performance.now()-start);if(digest(result)!==expected)throw new Error("CHECKSUM_MISMATCH");}
const median=(values:number[])=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];const before=median(samples.legacy),after=median(samples.candidate);
console.log(JSON.stringify({symbols:count,dailyBars:bars,rounds:9,legacyMedianMs:+before.toFixed(2),candidateMedianMs:+after.toFixed(2),improvementPercent:+((1-after/before)*100).toFixed(2),sha256:expected,samples}));
