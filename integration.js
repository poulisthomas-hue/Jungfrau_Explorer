/* Planar detector azimuthal integration. Geometry is explicit; units are mm and degrees. */
(function(root){
 'use strict';
 const rad=Math.PI/180;
 function angleForPixel(x,y,g){
  const u=(x-g.cx)*g.px, v=(y-g.cy)*g.py, tilt=g.tilt*rad;
  let X,Z;
  if(g.mode==='arm'){
   const arm=g.arm*rad;X=g.distance*Math.sin(arm)+u*Math.cos(tilt);Z=g.distance*Math.cos(arm)-u*Math.sin(tilt);
  } else {X=u*Math.cos(tilt);Z=g.distance-u*Math.sin(tilt)}
  return Math.atan2(Math.hypot(X,v),Z)/rad;
 }
 function integrate1d(image,width,height,mask,g,step){
  if(!image||image.length!==width*height||mask&&mask.length!==image.length)throw Error('Image and mask dimensions do not match.');
  for(const key of ['cx','cy','px','py','distance','tilt'])if(!Number.isFinite(g[key]))throw Error('Complete the geometry fields with numbers.');
  if(g.px<=0||g.py<=0||g.distance<=0)throw Error('Pixel sizes and distance must be positive.');
  if(g.mode==='arm'&&!Number.isFinite(g.arm))throw Error('Enter the detector arm angle.');
  if(Math.abs(g.tilt)>=90||g.mode==='arm'&&Math.abs(g.arm)>=90)throw Error('Use angles between -90° and 90°.');
  if(!Number.isFinite(step)||step<=0||step>180)throw Error('Bin width must be between 0 and 180 degrees.');
  const nBins=Math.ceil(180/step);if(nBins>100000)throw Error('Bin width is too small; use at least 0.0018°.');
  const sums=new Float64Array(nBins),counts=new Uint32Array(nBins);let considered=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const i=y*width+x,val=image[i];if(mask?.[i]||!Number.isFinite(val))continue;
   const t=angleForPixel(x,y,g);let b=Math.floor(t/step);if(b<0||b>=nBins)continue;sums[b]+=val;counts[b]++;considered++;
  }
  if(!considered)throw Error('No unmasked finite pixels available.');
  let max=nBins-1;while(max>0&&!counts[max])max--;
  const bins=[];for(let i=0;i<=max;i++) {const t=(i+.5)*step;bins.push({angle:t,q:g.wavelength>0?4*Math.PI*Math.sin(t*rad/2)/g.wavelength:null,sum:sums[i],count:counts[i],mean:counts[i]?sums[i]/counts[i]:null})}
  return {bins,considered};
 }
 root.DiffractionIntegration={angleForPixel,integrate1d};
 if(typeof module!=='undefined'&&module.exports)module.exports=root.DiffractionIntegration;
 if(typeof document==='undefined')return;
 const panel=document.createElement('section');panel.className='results integration-panel';
 panel.innerHTML=`<div class="resulthead"><div><div class="eyebrow">DIFFRACTION</div><h3>1D azimuthal integration</h3></div></div>
 <p class="helper">Average or sum unmasked detector pixels into 2θ bins. The model is a flat detector; no solid-angle, polarisation, background or other correction is applied.</p>
 <p class="helper">Editable starting values: 75 µm JUNGFRAU pixels, 1.54210687 Å from an X-ray tube example (not a universal PXS wavelength), and assumed zero-arm reference (492.17, 970.06). Verify these for every setup; enter the sample–detector distance and angles.</p>
 <div class="integration-grid">
 <label>Geometry model<select id="intMode"><option value="beam">Current beam intersection + detector tilt</option><option value="arm" selected>Detector arm + zero-arm reference</option></select></label>
 <label>Reference pixel source<select id="intSource"><option value="manual">Manual coordinates</option><option value="master">Master file beam centre</option><option value="fitted">Gaussian-fitted centre</option><option value="aperture">Aperture-measured centroid</option></select></label>
 <label>Reference X (column, pixels)<input id="intCx" type="number" step="any" value="492.17" placeholder="x"></label><label>Reference Y (row, pixels)<input id="intCy" type="number" step="any" value="970.06" placeholder="y"></label>
 <label>Pixel size X (µm)<input id="intPx" type="number" min="0" step="any" value="75" placeholder="75"></label><label>Pixel size Y (µm)<input id="intPy" type="number" min="0" step="any" value="75" placeholder="75"></label>
 <label id="intDistanceLabel">Beam-intersection distance (mm)<input id="intDistance" type="number" min="0" step="any" placeholder="Enter distance"></label>
 <label>Detector surface yaw (degrees)<input id="intTilt" type="number" step="any" value="0"></label><label id="intFollowLabel"><span><input id="intFollow" type="checkbox" checked> Detector faces sample: yaw follows arm</span></label>
 <label id="intArmLabel" hidden>Arm angle 2θ (degrees)<input id="intArm" type="number" step="any" value="0"></label>
 <label>Bin width 2θ (degrees)<input id="intStep" type="number" min="0.0018" step="any" value="0.05"></label>
 <label>Wavelength (Å; editable, tube example)<input id="intWave" type="number" min="0" step="any" value="1.54210687" placeholder="Å"></label>
 <label>Plot quantity<select id="intMetric"><option value="mean">Mean intensity / pixel</option><option value="sum">Sum intensity</option></select></label><label>Horizontal axis<select id="intAxis"><option value="angle">2θ (degrees)</option><option value="q">q (Å⁻¹)</option></select></label>
 </div><div class="integration-actions"><button class="outline" id="intUseMeta">Use available pixel size / wavelength from master</button><button class="outline" id="intRefresh">Read selected reference</button><button class="primary" id="intRun">Integrate current frame</button><button class="outline" id="intCsv" disabled>Download CSV</button></div>
 <p class="helper" id="intGeometry"></p><p id="intMessage" class="helper">Select a geometry and enter its calibration before integrating.</p><canvas id="intPlot" width="960" height="300" style="display:none;width:100%;background:#101a20"></canvas><p class="helper">Bins contain only available, unmasked pixels, including partial rings and detector gaps. Mean and sum describe different quantities.</p>`;
 document.querySelector('.viewer').appendChild(panel);
 const el=id=>document.getElementById(id), get=id=>{const v=el(id).value.trim();return v===''?NaN:Number(v)};
 const status=t=>{el('intMessage').textContent=t};let result=null;
 function describe(){const arm=el('intMode').value==='arm';el('intArmLabel').hidden=!arm;el('intFollowLabel').hidden=!arm;el('intTilt').disabled=arm&&el('intFollow').checked;el('intDistanceLabel').firstChild.textContent=arm?'Distance to arm-reference pixel (mm)':'Beam-intersection distance (mm)';el('intGeometry').textContent=arm?'ARM MODEL: the reference pixel is where the beam hit at zero arm angle, and remains fixed on the detector. Distance is from sample to this pixel; arm angle is its signed horizontal 2θ from the incident beam. If detector faces sample is checked, surface yaw follows the arm angle; otherwise enter its independent absolute yaw. Verify this assumption for the PXS setup. A fit at nonzero arm angle is not a zero-arm reference.':'BEAM-INTERSECTION MODEL: the reference is where the direct beam crosses the current detector plane (possibly outside the sensor). Distance is sample to that intersection along the incident beam. Surface yaw rotates the plane around vertical through the intersection. Arm position is not an additional 2θ offset.';}
 function useSource(){
  const src=el('intSource').value;let x,y,description;
  if(src==='master'){x=window.activeMetadata?.beamX;y=window.activeMetadata?.beamY;description='Loaded stored master centre. Verify it is calibrated.';}
  else if(src==='fitted'){x=window.beamFitResult?.x;y=window.beamFitResult?.y;description='Loaded Gaussian-fitted centre. Verify this is truly the direct beam.';}
  else if(src==='aperture'){x=window.apertureResult?.x;y=window.apertureResult?.y;description='Loaded aperture-measured centroid. Confirm the beam is not clipped, masked, or saturated.';}
  else {status('Enter the reference pixel coordinates manually.');return true;}
  if(!Number.isFinite(x)||!Number.isFinite(y)){
   el('intCx').value='';el('intCy').value='';
   status(src==='master'?'Master beam centre is unavailable.':src==='fitted'?'Fit the beam first; no fitted centre is available.':'Measure the beam aperture first; no centroid is available.');
   return false;
  }
  el('intCx').value=x;el('intCy').value=y;
  status(description+(el('intMode').value==='arm'?' In arm mode it must represent the zero-arm reference pixel.':''));return true;
 }
 function unitConvert(q,kind){if(!q||!Number.isFinite(q.value)||!q.unit)return null;let u=q.unit.toLowerCase().trim().replaceAll('μ','µ');let factor;if(kind==='px'){factor=({m:1e6,mm:1e3,um:1,'µm':1,'micrometer':1,'micrometre':1})[u]}else {factor=({'å':1,'angstrom':1,'angstroms':1,'a':1,'nm':10,'m':1e10})[u]}return factor==null?null:q.value*factor}
 el('intUseMeta').onclick=()=>{const q=window.activeMetadata?.quantities||{};const x=unitConvert(q.pixelX,'px'),y=unitConvert(q.pixelY,'px'),wave=unitConvert(q.wavelength,'wave');if(x>0)el('intPx').value=x;if(y>0)el('intPy').value=y;if(wave>0)el('intWave').value=wave;status(x>0||y>0||wave>0?'Available values with recognised units loaded. Verify before use; distance remains manual.':'No values with recognised units found. Enter pixel sizes and wavelength manually.')};
 el('intMode').onchange=describe;el('intFollow').onchange=describe;el('intSource').onchange=useSource;el('intRefresh').onclick=useSource;
 function redraw(){if(!result)return;const canvas=el('intPlot'),ctx=canvas.getContext('2d'),axis=el('intAxis').value,metric=el('intMetric').value;if(axis==='q'&&!result.wavelength){status('Enter a positive wavelength and integrate again to plot q.');return}
  let points=result.bins.filter(b=>b.count>0&&Number.isFinite(b[metric])&&Number.isFinite(b[axis]));if(!points.length){status('No populated bins to plot.');return}const W=canvas.width,H=canvas.height,left=80,right=18,top=20,bottom=48,xMin=points[0][axis],xMax=points.at(-1)[axis];let min=Infinity,max=-Infinity;for(const p of points){min=Math.min(min,p[metric]);max=Math.max(max,p[metric])}const span=max-min||1;ctx.clearRect(0,0,W,H);ctx.strokeStyle='#a3e58c';ctx.lineWidth=2;ctx.beginPath();let drawing=false;for(const b of result.bins){if(!b.count||!Number.isFinite(b[metric])||!Number.isFinite(b[axis])){drawing=false;continue}const x=left+(b[axis]-xMin)/(xMax-xMin||1)*(W-left-right),y=H-bottom-(b[metric]-min)/span*(H-top-bottom);if(drawing)ctx.lineTo(x,y);else{ctx.moveTo(x,y);drawing=true}}ctx.stroke();ctx.font='14px sans-serif';ctx.fillStyle='#c5d0d2';ctx.fillText(`${xMin.toFixed(3)} — ${xMax.toFixed(3)} ${axis==='q'?'Å⁻¹':'degrees 2θ'}`,left,H-14);ctx.fillText(`${metric} ${Number(min.toPrecision(4))} to ${Number(max.toPrecision(4))}`,left,16);canvas.style.display='block';}
 root.getIntegrationGeometry=function(){if(el('intSource').value!=='manual'&&!useSource())throw Error('Selected reference is unavailable. Measure or select a valid reference first.');const g={mode:el('intMode').value,cx:get('intCx'),cy:get('intCy'),px:get('intPx')/1000,py:get('intPy')/1000,distance:get('intDistance'),tilt:(el('intMode').value==='arm'&&el('intFollow').checked)?get('intArm'):get('intTilt'),arm:get('intArm'),wavelength:get('intWave')};for(const key of ['cx','cy','px','py','distance','tilt'])if(!Number.isFinite(g[key]))throw Error('Complete the geometry fields with numbers.');if(g.px<=0||g.py<=0||g.distance<=0)throw Error('Pixel sizes and distance must be positive.');if(g.mode==='arm'&&!Number.isFinite(g.arm))throw Error('Enter the detector arm angle.');if(Math.abs(g.tilt)>=90||(g.mode==='arm'&&Math.abs(g.arm)>=90))throw Error('Use angles between -90° and 90°.');return g;};
 el('intRun').onclick=()=>{try{const g=root.getIntegrationGeometry();const step=get('intStep');result=integrate1d(pixels,w,h,mask,g,step);result.wavelength=Number.isFinite(g.wavelength)&&g.wavelength>0?g.wavelength:null;el('intCsv').disabled=false;status(`Integrated ${result.considered.toLocaleString()} unmasked pixels. Check geometry and corrections before interpreting results.`);redraw()}catch(e){result=null;el('intCsv').disabled=true;el('intPlot').style.display='none';status(e.message)}};
 el('intAxis').onchange=redraw;el('intMetric').onchange=redraw;
 el('intCsv').onclick=()=>{if(!result)return;const lines=['two_theta_degrees,q_inverse_angstrom,mean_intensity,sum_intensity,valid_pixels',...result.bins.map(b=>[b.angle,b.q??'',b.mean??'',b.sum,b.count].join(','))];const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/csv'}));link.download='azimuthal_integration.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)};
 const oldUpdate=window.viewerUpdated;window.viewerUpdated=function(){if(oldUpdate)oldUpdate();if(['fitted','aperture'].includes(el('intSource').value)){el('intCx').value='';el('intCy').value='';}if(result){result=null;el('intCsv').disabled=true;el('intPlot').style.display='none';status('Frame or mask changed. Integrate again.')}};
 describe();
})(typeof globalThis!=='undefined'?globalThis:this);
