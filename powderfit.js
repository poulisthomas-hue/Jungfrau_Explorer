/* Preliminary local 1D Gaussian powder-peak fits. Inputs are 2theta degrees and
   mean-per-valid-pixel intensities. Results are not integrated photon counts. */
(function(root){
'use strict';
function solve(a,b){const n=b.length,m=a.map((row,i)=>row.slice().concat([b[i]]));for(let i=0;i<n;i++){let p=i;for(let j=i+1;j<n;j++)if(Math.abs(m[j][i])>Math.abs(m[p][i]))p=j;if(Math.abs(m[p][i])<1e-18)return null;[m[p],m[i]]=[m[i],m[p]];const v=m[i][i];for(let k=i;k<=n;k++)m[i][k]/=v;for(let j=0;j<n;j++){if(j===i)continue;const q=m[j][i];for(let k=i;k<=n;k++)m[j][k]-=q*m[i][k];}}return m.map(r=>r[n]);}
function median(a){a.sort((x,y)=>x-y);let n=a.length;return n%2?a[n>>1]:(a[n/2-1]+a[n/2])/2;}
function fitBins(bins,centerAngle,halfWidth){
 if(!Array.isArray(bins)||!Number.isFinite(centerAngle)||!Number.isFinite(halfWidth)||halfWidth<=0)throw Error('Enter a peak position and a positive fit half-width in degrees 2θ.');
 let arr=bins.filter(b=>b&&b.count>0&&Number.isFinite(b.angle)&&Number.isFinite(b.mean)&&Math.abs(b.angle-centerAngle)<=halfWidth).map(b=>({x:b.angle,y:b.mean})).sort((a,b)=>a.x-b.x);
 if(arr.length<7)throw Error('Not enough populated bins in fit window (at least 7 needed). Increase the half-width or use a finer integration bin.');
 // Fit dimensionless intensities to make the optimizer independent of the
 // units and scale used to store detector values. Preserve the original offset
 // and scale so the returned intensity and background retain stored units.
 const yOffset=median(arr.map(p=>p.y));
 const yScale=arr.reduce((m,p)=>Math.max(m,Math.abs(p.y-yOffset)),0);
 if(!Number.isFinite(yScale)||yScale<=0)throw Error('No positive peak above the local background found in this window.');
 arr=arr.map(p=>({x:p.x,y:(p.y-yOffset)/yScale}));
 let steps=[];for(let i=1;i<arr.length;i++)if(arr[i].x>arr[i-1].x)steps.push(arr[i].x-arr[i-1].x);if(steps.length<6)throw Error('Peak bins must have distinct angular positions.');
 let step=median(steps),xmin=arr[0].x,xmax=arr.at(-1).x,edgeN=Math.max(1,Math.floor(arr.length/5));
 let left=median(arr.slice(0,edgeN).map(p=>p.y)),right=median(arr.slice(-edgeN).map(p=>p.y)),slope=(right-left)/(xmax-xmin),background=(left+right)/2,ref=(xmin+xmax)/2;
 let best=arr.reduce((a,b)=>b.y-(background+slope*(b.x-ref))>a.y-(background+slope*(a.x-ref))?b:a,arr[0]);
 let amp=best.y-(background+slope*(best.x-ref));if(!(amp>0))throw Error('No positive peak above the local background found in this window.');
 // p = amplitude, constant background at ref, slope, center, log sigma
 let p=[amp,background,slope,best.x,Math.log(Math.max(step,(xmax-xmin)/6))];const lo=[0,-Infinity,-Infinity,xmin,Math.log(step/3)],hi=[Infinity,Infinity,Infinity,xmax,Math.log(Math.max(step,(xmax-xmin)))];
 function evalFit(v,system){const [a,b,m,c,ls]=v,s=Math.exp(ls),s2=s*s;let loss=0,jtj=Array.from({length:5},()=>new Array(5).fill(0)),jtr=new Array(5).fill(0);for(const z of arr){const dx=z.x-c,e=Math.exp(-.5*dx*dx/s2),pred=b+m*(z.x-ref)+a*e,r=z.y-pred;loss+=r*r;if(system){const j=[e,1,z.x-ref,a*e*dx/s2,a*e*dx*dx/s2];for(let k=0;k<5;k++){jtr[k]+=j[k]*r;for(let l=0;l<=k;l++)jtj[k][l]+=j[k]*j[l];}}}if(system)for(let k=0;k<5;k++)for(let l=0;l<k;l++)jtj[l][k]=jtj[k][l];return {loss,jtj,jtr};}
 let lambda=.001,loss=evalFit(p,false).loss,accepted=0,converged=loss<1e-22;
 for(let it=0;it<100&&!converged;it++){const sys=evalFit(p,true),mat=sys.jtj.map((row,i)=>row.map((v,j)=>v+(i===j?lambda*(Math.abs(row[i])+1e-12):0))),delta=solve(mat,sys.jtr);if(!delta)break;const np=p.map((v,i)=>Math.min(hi[i],Math.max(lo[i],v+delta[i]))),nl=evalFit(np,false).loss;if(Number.isFinite(nl)&&nl<loss){const change=(loss-nl)/Math.max(loss,1e-300);p=np;loss=nl;lambda=Math.max(1e-9,lambda/3);accepted++;if(change<1e-10||loss<1e-22)converged=true;}else lambda=Math.min(1e12,lambda*10);}
 const [amplitude,b,slopeFit,twoTheta,logSigma]=p,sigma=Math.exp(logSigma),fwhm=2*Math.sqrt(2*Math.log(2))*sigma,area=amplitude*sigma*Math.sqrt(2*Math.PI);
 if((!accepted&&!converged)||!Number.isFinite(fwhm)||!Number.isFinite(amplitude)||amplitude<=0)throw Error('Peak fit did not converge to a positive Gaussian. Try another window.');
 const warnings=[];if(!converged)warnings.push('Fit did not converge fully; inspect the peak.');if(twoTheta-xmin<2*sigma||xmax-twoTheta<2*sigma)warnings.push('The fit window clips the peak; width and integrated intensity may be unreliable.');if(sigma<=step*.6)warnings.push('Peak width is close to bin resolution; use smaller angular bins.');
 let gap=false;for(let i=1;i<arr.length;i++)if(arr[i].x-arr[i-1].x>step*1.5)gap=true;if(gap)warnings.push('The fit window contains missing bins.');
 // A single Gaussian will absorb overlapping neighbours. Notify if the residuals
 // or shoulders show substantial structure; this is a diagnostic, not a test.
 let rmse=Math.sqrt(loss/arr.length);if(rmse>amplitude*.1)warnings.push('Large structured residuals or overlapping peaks may make a single Gaussian inadequate.');
 return {twoTheta,theta:twoTheta/2,fwhm,amplitude:amplitude*yScale,background:yOffset+(b+slopeFit*(twoTheta-ref))*yScale,slope:slopeFit*yScale,area:area*yScale,sigma,rmse:rmse*yScale,warnings,converged,n:arr.length,window:[xmin,xmax],step,model:'Gaussian + linear background',units:'2θ degrees; area = mean stored intensity × degrees'};
}
root.PowderPeakFit={fitBins};if(typeof module!=='undefined'&&module.exports)module.exports=root.PowderPeakFit;
})(typeof globalThis!=='undefined'?globalThis:this);
