/* Exploratory powder-ring and crystal-spot candidates, using current detector geometry. */
(function(root){'use strict';
function median(a){if(!a.length)return NaN;a.sort((x,y)=>x-y);const n=a.length;return n%2?a[n>>1]:(a[(n>>1)-1]+a[n>>1])/2;}
function robustNoise(data,mask){const a=[];const stride=Math.max(1,Math.floor(data.length/40000));for(let i=0;i<data.length;i+=stride)if(!mask?.[i]&&Number.isFinite(data[i]))a.push(data[i]);if(a.length<10)throw Error('Not enough valid pixels to estimate noise.');const center=median(a.slice()),mad=median(a.map(v=>Math.abs(v-center)));return {center,sigma:1.4826*mad};}
function detectCrystal(data,w,h,mask,g,options={}){
 if(!data||data.length!==w*h||mask&&mask.length!==data.length)throw Error('Image and mask dimensions do not match.');
 const noise=robustNoise(data,mask),factor=options.factor??6,minimum=options.minimum??0,limit=options.limit??100;
 if(!(factor>0)||!(minimum>=0)||!Number.isFinite(factor)||!Number.isFinite(minimum))throw Error('Use a positive noise multiplier and non-negative minimum excess.');
 const threshold=Math.max(noise.sigma*factor,minimum),points=[];
 for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
  const i=y*w+x,v=data[i];if(mask?.[i]||!Number.isFinite(v)||v<=noise.center+threshold)continue;
  let max=true;for(let dy=-1;dy<=1&&max;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;let j=i+dy*w+dx;if(!mask?.[j]&&Number.isFinite(data[j])&&data[j]>=v){max=false;break;}}if(!max)continue;
  const neighbours=[];for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){if(!dx&&!dy)continue;let j=i+dy*w+dx;if(!mask?.[j]&&Number.isFinite(data[j]))neighbours.push(data[j]);}if(neighbours.length<12)continue;
  const base=median(neighbours),excess=v-base;if(excess<=threshold)continue;
  points.push({x,y,value:v,excess,twoTheta:root.DiffractionIntegration.angleForPixel(x,y,g)});
 }
 points.sort((a,b)=>b.excess-a.excess);return {points:points.slice(0,limit),total:points.length,noise,threshold};
}
function detectPowder(bins,options={}){
 const limit=options.limit??100, raw=bins.map(b=>b.count>0&&Number.isFinite(b.mean)?b.mean:NaN),smooth=raw.map((v,i)=>{const a=raw.slice(Math.max(0,i-1),Math.min(raw.length,i+2)).filter(Number.isFinite);return a.length===3?a.reduce((x,y)=>x+y,0)/a.length:NaN;});
 const differences=[];for(let i=1;i<smooth.length;i++)if(Number.isFinite(smooth[i])&&Number.isFinite(smooth[i-1]))differences.push(Math.abs(smooth[i]-smooth[i-1]));
 const residuals=[];for(let i=0;i<raw.length;i++)if(Number.isFinite(raw[i])){const neighbours=raw.slice(Math.max(0,i-10),Math.min(raw.length,i+11)).filter(Number.isFinite);if(neighbours.length)residuals.push(raw[i]-median(neighbours));}
 const residualCenter=median(residuals.slice()),sigma=1.4826*median(residuals.map(v=>Math.abs(v-residualCenter))),oldAuto=median(differences)*3;
 const auto=Math.max(1e-12,Number.isFinite(sigma)?8*sigma:0,Number.isFinite(oldAuto)?oldAuto:0);
 const supplied=options.prominence,automatic=!Number.isFinite(supplied);let threshold=automatic?auto:supplied;if(threshold<0)throw Error('Prominence must be non-negative.');
 let peaks=[];for(let i=2;i<smooth.length-2;i++){const v=smooth[i];if(!Number.isFinite(v)||!Number.isFinite(smooth[i-1])||!Number.isFinite(smooth[i+1])||v<=smooth[i-1]||v<=smooth[i+1])continue;
  let left=[],right=[];for(let j=Math.max(0,i-8);j<i;j++)if(Number.isFinite(smooth[j]))left.push(smooth[j]);for(let j=i+1;j<=Math.min(smooth.length-1,i+8);j++)if(Number.isFinite(smooth[j]))right.push(smooth[j]);if(!left.length||!right.length)continue;const prominence=v-Math.max(Math.min(...left),Math.min(...right));if(prominence>=threshold)peaks.push({twoTheta:bins[i].angle,value:raw[i],prominence,index:i});}
 peaks.sort((a,b)=>b.prominence-a.prominence);return {peaks:peaks.slice(0,limit).sort((a,b)=>a.twoTheta-b.twoTheta),total:peaks.length,threshold,sigma,automatic};
}
root.DiffractionDetection={detectCrystal,detectPowder};if(typeof module!=='undefined'&&module.exports)module.exports=root.DiffractionDetection;if(typeof document==='undefined')return;
const box=document.createElement('section');box.className='results';box.innerHTML=`<div class="resulthead"><div><div class="eyebrow">EXPLORATORY DETECTION</div><h3>Find rings or crystal spots</h3></div></div><p class="helper">Uses the geometry and active masks from 1D integration. Results are candidates; verify geometry, signal and background. The direct beam or detector artefacts can also be detected.</p><div class="integration-grid"><label>Powder minimum prominence (stored units; blank = automatic)<input id="detectProm" type="number" min="0" step="any" placeholder="Automatic"></label><label>Crystal noise multiplier<input id="detectFactor" type="number" min="0.1" step="any" value="6"></label><label>Crystal minimum local excess (stored units)<input id="detectMin" type="number" min="0" step="any" value="0"></label><label>Powder fit half-window (° 2θ)<input id="powderFitWindow" type="number" min="0.001" step="any" value="0.5"></label><label>Spot fit half-window (pixels)<input id="spotFitWindow" type="number" min="4" max="40" step="1" value="8"></label></div><div class="integration-actions"><button id="detectPowder" class="outline">Powder · find rings</button><button id="detectCrystal" class="outline">Crystal · find spots</button><button id="fitPowder" class="outline">Fit detected rings</button><button id="fitCrystal" class="outline">Fit detected spots</button><button id="detectClear" class="outline">Clear candidates</button></div><p id="detectStatus" class="helper">Set the integration geometry first.</p><div style="max-height:300px;overflow:auto"><table id="detectTable" style="width:100%;text-align:left;font-size:14px"></table></div>`;
document.querySelector('.viewer').appendChild(box);const el=id=>document.getElementById(id),get=id=>{let x=el(id).value.trim();return x===''?NaN:Number(x)};let markers=[], ringContours=[], powderCandidates=[], powderBins=null, crystalCandidates=[];
function clearPowderWidths(){root.PowderWidthRecords=(root.PowderWidthRecords||[]).filter(record=>record.source!=='auto');root.CagliotiUI?.refresh();}
const prevDraw=drawOverlay;drawOverlay=function(){prevDraw();if(!markers.length&&!ringContours.length)return;ov.save();ov.strokeStyle='#ff8fe3';ov.lineWidth=2;ov.setLineDash([]);for(const p of markers){ov.beginPath();ov.arc(p.x,p.y,6,0,2*Math.PI);ov.stroke()}if(ringContours.length){ov.setLineDash([6,4]);ov.beginPath();for(const e of ringContours){ov.moveTo(e[0],e[1]);ov.lineTo(e[2],e[3])}ov.stroke()}ov.restore()};
function geometry(){if(typeof root.getIntegrationGeometry==='function')return root.getIntegrationGeometry();const source=el('intSource').value;let cx=get('intCx'),cy=get('intCy');if(source==='master'){cx=root.activeMetadata?.beamX;cy=root.activeMetadata?.beamY;}else if(source==='fitted'){cx=root.beamFitResult?.x;cy=root.beamFitResult?.y;}else if(source==='aperture'){cx=root.apertureResult?.x;cy=root.apertureResult?.y;}
 const g={mode:el('intMode').value,cx,cy,px:get('intPx')/1000,py:get('intPy')/1000,distance:get('intDistance'),tilt:get('intTilt'),arm:get('intArm'),wavelength:get('intWave')};for(const k of ['cx','cy','px','py','distance','tilt'])if(!Number.isFinite(g[k]))throw Error('Complete the 1D integration geometry and reference centre first.');if(!(g.px>0&&g.py>0&&g.distance>0)||Math.abs(g.tilt)>=90||(g.mode==='arm'&&(!Number.isFinite(g.arm)||Math.abs(g.arm)>=90)))throw Error('Geometry sizes, distance or angles are invalid.');return g;}
// Geometry-aware isocontours in detector coordinates, sampled on a coarse grid.
function makeRingContours(peaks,g){
 const step=6,xs=[],ys=[];for(let x=0;x<w-1;x+=step)xs.push(x);xs.push(w-1);for(let y=0;y<h-1;y+=step)ys.push(y);ys.push(h-1);
 const values=ys.map(y=>xs.map(x=>root.DiffractionIntegration.angleForPixel(x,y,g))),segments=[];
 for(const peak of peaks){let target=peak.twoTheta;
  for(let j=0;j<ys.length-1;j++)for(let i=0;i<xs.length-1;i++){
   const points=[[xs[i],ys[j],values[j][i]],[xs[i+1],ys[j],values[j][i+1]],[xs[i+1],ys[j+1],values[j+1][i+1]],[xs[i],ys[j+1],values[j+1][i]]],cross=[];
   for(let k=0;k<4;k++){const a=points[k],b=points[(k+1)%4],aa=a[2]-target,bb=b[2]-target;if((aa<0&&bb>=0)||(bb<0&&aa>=0)){const t=(target-a[2])/(b[2]-a[2]);cross.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}}
   for(let k=0;k+1<cross.length;k+=2)segments.push([cross[k][0],cross[k][1],cross[k+1][0],cross[k+1][1]]);
  }
 }return segments;
}
function table(headers,rows){const t=el('detectTable');t.replaceChildren();let tr=document.createElement('tr');for(const h of headers){let th=document.createElement('th');th.textContent=h;tr.appendChild(th)}t.appendChild(tr);for(const row of rows){tr=document.createElement('tr');for(const v of row){let td=document.createElement('td');td.textContent=v;tr.appendChild(td)}t.appendChild(tr)}}
const fmt=v=>Number.isFinite(v)?Number(v.toPrecision(6)).toString():'—';
el('detectPowder').onclick=()=>{powderCandidates=[];powderBins=null;crystalCandidates=[];clearPowderWidths();try{markers=[];ringContours=[];drawOverlay();const g=geometry(),step=get('intStep'),result=root.DiffractionIntegration.integrate1d(pixels,w,h,mask,g,step);const prompt=el('detectProm').value.trim(),res=detectPowder(result.bins,{prominence:prompt===''?undefined:Number(prompt)});table(['2θ (°)','θ (°)','Mean intensity','Local prominence'],res.peaks.map(p=>[fmt(p.twoTheta),fmt(p.twoTheta/2),fmt(p.value),fmt(p.prominence)]));powderCandidates=res.peaks;powderBins=result.bins;crystalCandidates=[];clearPowderWidths();const displayed=res.peaks.slice().sort((a,b)=>b.prominence-a.prominence).slice(0,20);ringContours=makeRingContours(displayed,g);drawOverlay();el('detectStatus').textContent=`${res.peaks.length} ring candidates shown (${res.total} found; local prominence threshold ${fmt(res.threshold)}${res.automatic?`, automatic: max of 8 × robust noise σ ${fmt(res.sigma)} and the existing minimum`:', user-specified'}). Dashed magenta lines show up to 20 strongest bin-centre contours, approximated on a 6-pixel grid. Verify peaks and calibration; near 0° can be direct beam.`}catch(e){el('detectStatus').textContent='Cannot find rings: '+e.message;table([],[])}};
el('detectCrystal').onclick=()=>{powderCandidates=[];powderBins=null;crystalCandidates=[];clearPowderWidths();try{ringContours=[];const g=geometry(),res=detectCrystal(pixels,w,h,mask,g,{factor:get('detectFactor'),minimum:get('detectMin')});markers=res.points;crystalCandidates=res.points;powderCandidates=[];powderBins=null;clearPowderWidths();drawOverlay();table(['x (px)','y (px)','2θ (°)','θ (°)','Pixel value'],markers.map(p=>[p.x,p.y,fmt(p.twoTheta),fmt(p.twoTheta/2),fmt(p.value)]));el('detectStatus').textContent=`${markers.length} spot candidates marked (${res.total} found; local excess threshold ${fmt(res.threshold)}). Bright pixels can be beam, defects, or real Bragg peaks; results are not indexed.`}catch(e){el('detectStatus').textContent='Cannot find spots: '+e.message;table([],[])}};
el('fitPowder').onclick=()=>{try{
 if(!powderBins||!powderCandidates.length)throw Error('First find powder ring candidates.');
 if(!root.PowderPeakFit?.fitBins)throw Error('Powder fitting module is not available.');
 const radius=get('powderFitWindow');if(!Number.isFinite(radius)||radius<=0)throw Error('Enter a positive powder fit half-window in degrees 2θ.');
 const fits=[],rows=[];for(const peak of powderCandidates){try{
  const f=root.PowderPeakFit.fitBins(powderBins,peak.twoTheta,radius);
  const neighbours=powderCandidates.filter(p=>p!==peak&&Math.abs(p.twoTheta-peak.twoTheta)<2*radius).length;
  const warning=[...(f.warnings||[]),...(neighbours?['overlapping peak window; inspect']:[])].join('; ')||'—';
  rows.push([fmt(f.twoTheta),fmt(f.theta),fmt(f.fwhm),fmt(f.amplitude),fmt(f.background),fmt(f.area),warning]);
  // Keep only converged, isolated fits for the width model; inspect other fits manually.
  if(f.converged&&!neighbours&&!(f.warnings||[]).length&&Number.isFinite(f.twoTheta)&&Number.isFinite(f.fwhm)&&f.fwhm>0)fits.push({twoTheta:f.twoTheta,fwhm:f.fwhm,source:'auto'});
 }catch(e){rows.push([fmt(peak.twoTheta),fmt(peak.twoTheta/2),'—','—','—','—',e.message]);}}
 root.PowderWidthRecords=[...(root.PowderWidthRecords||[]).filter(record=>record.source!=='auto'),...fits];root.CagliotiUI?.refresh();
 table(['2θ (°)','θ (°)','FWHM 2θ (°)','Amplitude','Background','Gaussian area','Notes'],rows);
 el('detectStatus').textContent=`Fitted ${rows.length} candidates; ${fits.length} converged, isolated widths without warnings available for Caglioti. Area is a Gaussian integral of mean intensity × degrees, not total photons. Inspect overlaps and residuals.`;
 }catch(e){el('detectStatus').textContent='Cannot fit rings: '+e.message;}};
el('fitCrystal').onclick=()=>{try{
 if(!crystalCandidates.length)throw Error('First find crystal spot candidates.');
 if(typeof root.CrystalSpotFit?.fit!=='function')throw Error('Elliptical spot fitting module is not available.');
 if(typeof root.SpotAngularGeometry?.convert!=='function')throw Error('Spot angular geometry module is not available.');
 const radius=get('spotFitWindow');if(!Number.isInteger(radius)||radius<4||radius>40)throw Error('Spot fit half-window must be an integer from 4 to 40 pixels.');
 const g=geometry(),rows=[];for(const peak of crystalCandidates){try{
  const f=root.CrystalSpotFit.fit(pixels,w,h,mask,{x0:peak.x-radius,x1:peak.x+radius,y0:peak.y-radius,y1:peak.y+radius});
  const overlap=crystalCandidates.some(p=>p!==peak&&Math.abs(p.x-peak.x)<=2*radius&&Math.abs(p.y-peak.y)<=2*radius);
  let angle=null, radial=null, notes=[...(f.warnings||[]),...(overlap?['nearby candidate in fit window; inspect']:[])];
  try {let ag=root.SpotAngularGeometry.convert(f,g);angle=ag.twoTheta;radial=ag.radialFwhmDeg;notes.push(...(ag.warnings||[]));}
  catch(e){notes.push('Angular width unavailable: '+e.message);}
  rows.push([fmt(f.x),fmt(f.y),fmt(angle),fmt(angle===null?null:angle/2),fmt(f.fwhmMajor),fmt(f.fwhmMinor),fmt(f.angleDeg),fmt(radial),fmt(f.amplitude),fmt(f.background),fmt(f.integral),notes.join('; ')||'Inspect residuals']);
 }catch(e){rows.push([fmt(peak.x),fmt(peak.y),fmt(peak.twoTheta),fmt(peak.twoTheta/2),'—','—','—','—','—','—','—',e.message]);}}
 table(['x (px)','y (px)','2θ (°)','θ (°)','Major FWHM (px)','Minor FWHM (px)','Ellipse angle (°)','Radial FWHM 2θ (°)','Amplitude','Background / px','Gaussian intensity','Notes'],rows);
 el('detectStatus').textContent=`Fitted ${rows.length} spot candidates with elliptical 2D Gaussians. Radial 2θ width is a local geometry projection, assuming the radial arm model; it is not an instrument-broadening correction or 3D width. Check masks, saturation and overlap. Uncertainties are not estimated.`;
 }catch(e){el('detectStatus').textContent='Cannot fit spots: '+e.message;}};
el('detectClear').onclick=()=>{markers=[];ringContours=[];powderCandidates=[];powderBins=null;crystalCandidates=[];clearPowderWidths();table([],[]);el('detectStatus').textContent='Candidates cleared.';drawOverlay()};for(const id of ['intMode','intSource','intCx','intCy','intPx','intPy','intDistance','intTilt','intArm','intFollow','intStep']){el(id)?.addEventListener('change',()=>{markers=[];ringContours=[];powderCandidates=[];powderBins=null;crystalCandidates=[];clearPowderWidths();table([],[]);el('detectStatus').textContent='Geometry changed; find candidates again.';drawOverlay()})}const oldUpdate=root.viewerUpdated;root.viewerUpdated=function(){if(oldUpdate)oldUpdate();markers=[];ringContours=[];powderCandidates=[];powderBins=null;crystalCandidates=[];clearPowderWidths();table([],[]);el('detectStatus').textContent='Frame or mask changed; find candidates again.';drawOverlay()};
})(typeof globalThis!=='undefined'?globalThis:this);
