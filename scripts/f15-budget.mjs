// F-15. USD list-price sensitivity, independent of hosted credentials.
import { pathToFileURL } from 'node:url';

export const sizes = [1000,5000,10000,50000,100000,1000000];
const compute = [15,60,60,110,110,210];
const above = (usage, included) => Math.max(0, usage-included);
export const cardFee = naira => Math.min(2000,naira*0.015+(naira<2500 ? 0 : 100));

export function estimate(n, factor=1) {
  if (!sizes.includes(n) || ![1,2,10].includes(factor)) throw new Error('Unknown F-15 case');
  const activity = n*factor;
  const scale = n>=100000;
  const fixed = 25+compute[sizes.indexOf(n)]-10+5+(scale ? 90 : 20);
  const auth = above(n,100000)*0.00325;
  const mailExtra = Math.ceil(above(activity*1.2,scale ? 100000 : 50000)/1000)*0.90;
  const dbGB = activity*0.00015;
  const backupGB = dbGB*0.25*120;
  const r2GB = activity*0.003+backupGB;
  const r2 = Math.ceil(above(r2GB,10))*0.0185
    + Math.ceil(above(activity*2+120,1e6)/1e6)*4.50
    + Math.ceil(above(activity*20,10e6)/1e6)*0.36;
  const database = above(dbGB,8)*0.125+above(activity*0.003+backupGB,250)*0.09;
  const requests = activity*300;
  const workers = above(requests,10e6)/1e6*0.30+above(requests*3,30e6)/1e6*0.02;
  const variable = Math.round((auth+mailExtra+r2+database+workers)*100+1e-7)/100;
  const total = fixed+variable;
  return { n,factor,fixed,auth,mailExtra,dbGB,backupGB,r2GB,r2,database,workers,variable,total,
    perActive:total/n,perRegistered:total/(2*n) };
}

export function table() {
  return sizes.map(n => {
    const normal = estimate(n);
    return '| '+[n.toLocaleString('en-US'),normal.fixed,normal.variable.toFixed(2),
      ...[1,2,10].map(factor => estimate(n,factor).total.toFixed(2)),
      normal.perRegistered.toFixed(4),normal.perActive.toFixed(4)].join(' | ')+' |';
  }).join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--detail')) console.table(sizes.flatMap(n=>[1,2,10].map(f=>estimate(n,f))));
  else console.log(table());
}
