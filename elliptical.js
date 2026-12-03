/* Rotated elliptical Gaussian crystal spot fit. Widths in detector pixels.
 * One isolated peak, constant background, unweighted least squares.
 * This fit describes detector-plane shape: detector geometry is a separate step. */
(function(root){'use strict';
const F=2*Math.sqrt(2*Math.log(2));
function median(a){a.sort((x,y)=>x-y);let n=a.length;return n%2?a[n>>1]:(a[(n>>1)-1]+a[n>>1])/2}
function solve(a,b){const n=b.length,m=a.map((v,i)=>[...v,b[i]]);for(let i=0;i<n;i++){let k=i;for(let j=i+1;j<n;j++)if(Math.abs(m[j][i])>Math.abs(m[k][i]))k=j;if(Math.abs(m[k][i])<1e-18)return null;[m[k],m[i]]=[m[i],m[k]];const z=m[i][i];for(let j=i;j<=n;j++)m[i][j]/=z;for(let t=0;t<n;t++){if(t===i)continue;const q=m[t][i];for(let j=i;j<=n;j++)m[t][j]-=q*m[i][j]}}return m.map(row=>row[n])}
function fit(data,w,h,mask,bounds){
 if(!data||data.length!==w*h||mask&&mask.length!==data.length)throw Error('Frame and mask dimensions do not match.');
 if(!bounds||!['x0','x1','y0','y1'].every(k=>Number.isFinite(bounds[k])))throw Error('Invalid fit window.');
 const x0=Math.max(0,Math.ceil(bounds.x0)),x1=Math.min(w-1,Math.floor(bounds.x1)),y0=Math.max(0,Math.ceil(bounds.y0)),y1=Math.min(h-1,Math.floor(bounds.y1));
 if(x1-x0<6||y1-y0<6)throw Error('Choose a fit window at least 7 × 7 pixels.');
 const possible=(x1-x0+1)*(y1-y0+1);if(possible>300000)throw Error('Fit window is too large (maximum 300,000 pixels).');
 const rows=[],edges=[];let rawSum=0, max=-Infinity;
 for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const i=y*w+x,v=data[i];if(mask?.[i]||!Number.isFinite(v))continue;rows.push([x,y,v]);rawSum+=v;max=Math.max(max,v);if(x<=x0+1||x>=x1-1||y<=y0+1||y>=y1-1)edges.push(v)}
 if(rows.length<40||edges.length<8)throw Error('Too few unmasked pixels in the fit window or its background border.');
 const offset=median(edges),scale=max-offset;if(!Number.isFinite(scale)||scale<=0)throw Error('No positive peak above the estimated background.');
 let ws=0,mx=0,my=0;for(const r of rows){const z=Math.max(0,(r[2]-offset)/scale);ws+=z;mx+=z*r[0];my+=z*r[1]}if(!(ws>0))throw Error('No positive signal in the fit window.');mx/=ws;my/=ws;
 let xx=0,xy=0,yy=0;for(const r of rows){const z=Math.max(0,(r[2]-offset)/scale),dx=r[0]-mx,dy=r[1]-my;xx+=z*dx*dx;xy+=z*dx*dy;yy+=z*dy*dy;}xx/=ws;xy/=ws;yy/=ws;
 const angle=.5*Math.atan2(2*xy,xx-yy),spread=Math.hypot(xx-yy,2*xy),sa=Math.sqrt(Math.max(.5,(xx+yy+spread)/2)),sb=Math.sqrt(Math.max(.5,(xx+yy-spread)/2));
 let p=[1,0,mx,my,Math.log(sa),Math.log(sb),angle];const minSigma=.35,maxSigma=Math.max(2,x1-x0,y1-y0);
 const lo=[0,-Infinity,x0,y0,Math.log(minSigma),Math.log(minSigma),-Infinity],hi=[Infinity,Infinity,x1,y1,Math.log(maxSigma),Math.log(maxSigma),Infinity];
 function evaluate(q,system){const [A,B,cx,cy,la,lb,t]=q,cos=Math.cos(t),sin=Math.sin(t),ia=Math.exp(-2*la),ib=Math.exp(-2*lb),n=q.length;let loss=0;const jtj=Array.from({length:n},()=>new Array(n).fill(0)),jtr=new Array(n).fill(0);
  for(const [x,y,original] of rows){const dx=x-cx,dy=y-cy,u=cos*dx+sin*dy,v=-sin*dx+cos*dy,e=Math.exp(-.5*(u*u*ia+v*v*ib)),z=(original-offset)/scale,r=z-B-A*e;loss+=r*r;if(system){const k=A*e,j=[e,1,k*(u*cos*ia-v*sin*ib),k*(u*sin*ia+v*cos*ib),k*u*u*ia,k*v*v*ib,k*u*v*(ib-ia)];for(let i=0;i<n;i++){jtr[i]+=j[i]*r;for(let jx=0;jx<=i;jx++)jtj[i][jx]+=j[i]*j[jx]}}}
  if(system)for(let i=0;i<n;i++)for(let j=0;j<i;j++)jtj[j][i]=jtj[i][j];return {loss,jtj,jtr};}
 let lambda=.001,loss=evaluate(p,false).loss,accepted=0,converged=loss<1e-22;
 for(let i=0;i<100&&!converged;i++){const s=evaluate(p,true),matrix=s.jtj.map((row,j)=>row.map((v,k)=>v+(j===k?lambda*(Math.abs(row[j])+1e-10):0))),delta=solve(matrix,s.jtr);if(!delta)break;const candidate=p.map((v,j)=>Math.max(lo[j],Math.min(hi[j],v+delta[j]))),newLoss=evaluate(candidate,false).loss;if(Number.isFinite(newLoss)&&newLoss<loss){const relative=(loss-newLoss)/Math.max(loss,1e-300);p=candidate;loss=newLoss;lambda=Math.max(1e-9,lambda/3);accepted++;if(relative<1e-10||loss<1e-22)converged=true;}else lambda=Math.min(1e12,lambda*10)}
 let [A,B,x,y,la,lb,t]=p;let a=Math.exp(la),b=Math.exp(lb);if((!accepted&&!converged)||!Number.isFinite(A)||A<=0)throw Error('Elliptical Gaussian fit did not converge to a positive peak.');
 if(b>a){[a,b]=[b,a];t+=Math.PI/2}t=((t+Math.PI/2)%Math.PI+Math.PI)%Math.PI-Math.PI/2;
 const c=Math.cos(t),s=Math.sin(t),a2=a*a,b2=b*b,covariance={xx:c*c*a2+s*s*b2,xy:c*s*(a2-b2),yy:s*s*a2+c*c*b2};
 const amplitude=A*scale,background=offset+B*scale,rmse=Math.sqrt(loss/rows.length)*scale,warnings=[];
 if(!converged)warnings.push('Fit reached its iteration limit; inspect the result.');
 if(background<0)warnings.push('Fitted background is negative; this may reflect prior subtraction or model mismatch.');
 if(x-x0<2*Math.sqrt(covariance.xx)||x1-x<2*Math.sqrt(covariance.xx)||y-y0<2*Math.sqrt(covariance.yy)||y1-y<2*Math.sqrt(covariance.yy))warnings.push('Peak may be clipped by the fit window or detector edge; widths and intensity may be unreliable.');
 if(rows.length<possible*.8)warnings.push('More than 20% of the fit window is masked; inspect the fit.');
 if(rmse>Math.abs(amplitude)*.1)warnings.push('Large residuals may indicate a non-Gaussian spot or overlap.');
 if(Math.abs(a-b)/a<.03)warnings.push('Spot is nearly circular; ellipse orientation is poorly determined.');
 return {x,y,amplitude,background,sigmaMajor:a,sigmaMinor:b,fwhmMajor:F*a,fwhmMinor:F*b,angleDeg:t*180/Math.PI,covariance,integral:amplitude*2*Math.PI*a*b,rawSum,roiBackgroundSubtracted:rawSum-background*rows.length,valid:rows.length,rmse,converged,warnings,bounds:{x0,x1,y0,y1}};
}
root.CrystalSpotFit={fit};if(typeof module!=='undefined'&&module.exports)module.exports=root.CrystalSpotFit;
})(typeof globalThis!=='undefined'?globalThis:this);
