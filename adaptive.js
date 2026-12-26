// Each part estimates P(pass | reached from zero). Multiply conditional rates.
function adaptiveChance(parts,totals,keys,options={}){
  const {decay=.7,prior=8,method='base'}=options;
  const bins=parts.map(()=>[0,0,0,0,0,0]);
  const observed=parts.map(()=>({entries:0,passes:0,zero:0,zeroPassed:0,through:0}));
  const valid=n=>Number.isSafeInteger(n)&&n>=0;
  let finalEntries=0,attempts=0;
  const dates=keys.length?keys:[null];
  for(const [age,date] of dates.entries()){
    const split=date===null?totals.approach?.all:totals.approach?.days?.[date];
    const counts=date===null?parts.flatMap(p=>[p.entered,p.passed]):totals.partDays?.[date];
    const moments=totals.approach?.context?.[date]?.moments;
    if(method==='distance'&&(!Array.isArray(moments)||moments.length!==2*parts.length))return null;
    if(!Array.isArray(split)||split.length!==3*parts.length||!Array.isArray(counts)||counts.length!==2*parts.length)return null;
    const weight=Math.pow(decay,age);
    for(let i=0;i<parts.length;i++){
      const entries=counts[2*i],passes=counts[2*i+1];
      const zero=i?split[3*i-3]:entries,success=split[3*i];
      const direct=split[3*i+1],won=split[3*i+2];
      if(![entries,passes,zero,success,direct,won].every(valid))return null;
      const long=entries-zero-direct,through=passes-success-won;
      if(success>zero||won>direct||through<0||through>long)return null;
      // Reaching this boundary from an earlier part is exactly a pass of
      // the previous part. Subtract direct starts to count actual pairs.
      if(i&&entries-direct!==counts[2*i-1])return null;
      if(!i&&(direct||success!==passes))return null;
      const sample=observed[i];
      sample.entries+=entries;sample.passes+=passes;
      sample.zero+=zero;sample.zeroPassed+=success;sample.through+=passes-won;
      if(i===0)attempts+=zero;
      if(i===parts.length-1)finalEntries+=zero;
      const values=[direct,won,long,through,zero,success];
      if(method==='distance'&&long){
        // A start 3/4 of the way to the part contributes 1 - .75*.75.
        const start=Math.round(parts[i].start*1e6),a=moments[2*i],b=moments[2*i+1];
        if(!start||!valid(a)||!valid(b)||b>through*start||a<b||a-b>(long-through)*start)return null;
        values[2]-=.75*a/start;
        values[3]-=.75*b/start;
      }else if(method==='pairs'){
        values[2]+=zero;values[3]+=success;values[4]=values[5]=0;
      }
      for(let j=0;j<6;j++)bins[i][j]+=weight*values[j];
    }
  }
  if(options.countsOnly)return {attempts,observed};
  // Borrow at most `prior` weighted entries from the shorter runs. No entry
  // contributes to two groups on the same part. Weak samples carry less weight.
  function estimate(strength){
    let probability=1;
    const rates=[];
    for(const [i,row] of bins.entries()){
      let n=0,p=0;
      for(let k=0;k<6;k+=2){
        if(!row[k])continue;
        // Retain full smoothing for rare arrivals. Taper the practice
        // contribution from 8 to 4 between 10 and 30 weighted zero starts.
        const scale=k===4?1-Math.max(0,Math.min(20,row[k]-10))/40:1;
        const borrowed=Math.min(strength*scale,n);
        n=borrowed+row[k];
        p=(p*borrowed+row[k+1])/n;
      }
      if(!n)return null;
      if(options.adjust)p=options.adjust(p,i);
      rates.push(p);
      probability*=p;
    }
    return {probability,rates};
  }
  const model=estimate(prior);
  if(!model)return null;
  const variants=[model.probability,estimate(prior/2).probability,estimate(prior*2).probability];
  return {...model,observed,attempts,finalEntries,low:Math.min(...variants),high:Math.max(...variants)};
}
// Compare predictions for the following gaming day using only older data.
// The selected period supplies the actual rates. Earlier days can select a
// method or calibrate it, but are never added to the displayed attempt counts.
function personalForecast(parts,totals,keys,history){
  const base=adaptiveChance(parts,totals,keys);
  if(!base)return null;
  const context=totals.approach.context||{};
  const selected=new Set(keys.length?keys:Object.keys(context));
  const stages=[0,1,2].map(()=>({attempts:0,arrivals:0}));
  for(const date of selected)stages.forEach((s,i)=>{
    const h=context[date]?.phase?.[i];
    if(!Array.isArray(h)||h.length!==parts.length+1||!h.every((n,j)=>Number.isSafeInteger(n)&&n>=0&&(!j||n<=h[j-1])))return;
    s.attempts+=h[0];s.arrivals+=h[parts.length-1];
  });
  const output={...base,method:'base',stages,testDays:0,recordSamples:0};
  if(!keys.length||!history?.length)return output;
  const oldest=keys.at(-1),past=history.filter(k=>k<oldest).sort().slice(-60);
  if(past.length<4)return output;
  // A single level-wide bias didn't generalize to later days. Keep personal
  // learning local to each part and evaluate only specific contexts.
  const methods=['distance','pairs','record','early','late'];
  const stats=Object.fromEntries(methods.map(k=>[k,{error:0,total:0,scores:[],support:parts.map(()=>0)}]));
  const allDates=Object.keys(context).sort();
  let best=0,cursor=0;
  function recordBefore(date){
    while(cursor<allDates.length&&allDates[cursor]<date){
      const value=context[allDates[cursor++]]?.best;
      if(Number.isSafeInteger(value)&&value>=0&&value<=1e8)best=Math.max(best,value);
    }
    return best?parts.findIndex(p=>Math.round(p.end*1e6)>best):-1;
  }
  function adjustment(s,target){
    const delta=Math.max(-.08,Math.min(.08,s.error/(s.total+100)));
    return (p,i)=>{
      if(target!=null&&i!==target)return p;
      const support=target==null?s.support[i]:s.total;
      return Math.max(p*.75,Math.min(p+(1-p)*.25,p+delta*support/(support+20)));
    };
  }
  for(let day=3;day<past.length;day++){
    const date=past[day],train=past.slice(day-3,day).reverse(),target=recordBefore(date);
    const prediction=adaptiveChance(parts,totals,train),test=adaptiveChance(parts,totals,[date],{countsOnly:true});
    if(!prediction||!test?.attempts||prediction.rates.some(p=>!p))continue;
    output.testDays++;
    for(const method of methods){
      const s=stats[method],fixed=method==='pairs'||method==='distance';
      const candidate=fixed?adaptiveChance(parts,totals,train,{method}):null;
      if(fixed&&!candidate)continue;
      const phase=method==='early'?0:method==='late'?2:null;
      const h=phase===null?null:context[date]?.phase?.[phase];
      if(phase!==null&&(!Array.isArray(h)||h.length!==parts.length+1||!h.every((v,i)=>Number.isSafeInteger(v)&&v>=0&&(!i||v<=h[i-1]))))continue;
      const adjust=adjustment(s,method==='record'?target:null);
      let n=0,error=0,original=0,alternative=0,prefix=1,modified=1,reachLoss=0;
      for(const [i,p] of prediction.rates.entries()){
        if(method==='record'&&i!==target)continue;
        const attempts=h?h[i]:test.observed[i].zero,wins=h?h[i+1]:test.observed[i].zeroPassed;
        const q=fixed?candidate.rates[i]:adjust(p,i);
        prefix*=p;modified*=q;
        const starts=h?h[0]:test.attempts;
        reachLoss+=(modified-prefix)*(starts*(modified+prefix)-2*wins);
        const loss=x=>wins*(1-x)**2+(attempts-wins)*x*x;
        original+=loss(p);alternative+=loss(q);
        n+=attempts;error+=wins-p*attempts;
        s.support[i]+=attempts;
      }
      if(n&&(fixed||s.total>=20))s.scores.push({n,original,alternative,reachLoss});
      s.total+=n;s.error+=error;
    }
  }
  output.recordSamples=stats.record.total;
  const record=recordBefore(keys[0]+'\u0000');
  // Avoid stacking correlated corrections. Require improvements both over
  // the full evaluation and over its more recent half.
  function gain(rows){
    if(!rows.length)return 0;
    const sum=k=>rows.reduce((n,r)=>n+r[k],0);
    return sum('original')?1-sum('alternative')/sum('original'):0;
  }
  let bestGain=.005;
  for(const method of methods){
    const s=stats[method],rows=s.scores;
    if(rows.length<8||rows.reduce((n,r)=>n+r.n,0)<80||gain(rows.slice(Math.floor(rows.length/2)))<=0)continue;
    if(method!=='record'&&rows.reduce((n,r)=>n+r.reachLoss,0)>=0)continue;
    const improvement=gain(rows);
    if(improvement<=.005)continue;
    if(method==='record'&&(record<0||!context[keys[0]]))continue;
    const adjust=['distance','pairs'].includes(method)?null:adjustment(s,method==='record'?record:null);
    const result=adaptiveChance(parts,totals,keys,{method,adjust});
    if(!result)continue;
    if(method==='early'||method==='late'){
      const stage=stages[method==='early'?0:2];
      if(stage.attempts)stage.probability=result.probability;
    }else if(improvement>bestGain){
      bestGain=improvement;
      Object.assign(output,result,{method,gain:improvement,tests:rows.length});
    }
  }
  return output;
}
if(typeof module!=='undefined')module.exports=adaptiveChance;
if(typeof module!=='undefined')module.exports.personalForecast=personalForecast;
