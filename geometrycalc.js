/* Ideal detector-arm geometry; lengths in mm and angles in degrees. */
(function(root){
'use strict';
const rad=Math.PI/180;
function angleFromDisplacement(x0,x1,pixelUm,L){
 if(![x0,x1,pixelUm,L].every(Number.isFinite)||pixelUm<=0||L<=0)throw Error('Enter a finite reference x, current beam x, positive pixel size and positive distance.');
 const dx=(x1-x0)*pixelUm/1000;
 return Math.atan2(-dx,L)/rad;
}
function distanceFromDisplacement(x0,x1,pixelUm,arm){
 if(![x0,x1,pixelUm,arm].every(Number.isFinite)||pixelUm<=0||Math.abs(arm)>=90)throw Error('Enter finite positions, positive pixel size and an arm angle between −90° and 90°.');
 if(Math.abs(arm)<0.0001)throw Error('Distance is not determined at zero arm angle. Use a nonzero, well-measured angle.');
 const distance=-(x1-x0)*pixelUm/1000/Math.tan(arm*rad);
 if(!Number.isFinite(distance)||distance<=0)throw Error('No positive distance: check the arm-angle sign, the beam displacement and the reference.');
 return distance;
}
root.ArmGeometryEstimate={angleFromDisplacement,distanceFromDisplacement};
if(typeof module!=='undefined'&&module.exports)module.exports=root.ArmGeometryEstimate;
if(typeof document==='undefined')return;
const p=document.createElement('section');p.className='results';
p.innerHTML=`<div class="resulthead"><div><div class="eyebrow">DETECTOR GEOMETRY</div><h3>Estimate arm angle or distance</h3></div></div>
<p class="helper">For an ideal horizontal arm rotating about the sample with the detector remaining perpendicular to the sample-to-panel ray. Compare an actually observed direct-beam position with the zero-arm reference position. This is a preliminary geometry model; verify the arm direction and calibration with a standard. The reference belongs to the detector, not an arbitrary Bragg peak.</p>
<div class="integration-grid">
<label>Zero-arm beam X (pixels)<input type="number" step="any" id="geomX0" value="492.17"></label>
<label>Zero-arm beam Y (pixels)<input type="number" step="any" id="geomY0" value="970.06"></label>
<label>Current direct-beam X (pixels)<input type="number" step="any" id="geomX1" placeholder="Measured x"></label>
<label>Current direct-beam Y (pixels; diagnostic)<input type="number" step="any" id="geomY1" placeholder="Measured y"></label>
<label>Pixel size X (µm)<input type="number" step="any" min="0" id="geomPx" value="75"></label>
<label>Arm radius / zero-arm distance (mm)<input type="number" step="any" min="0" id="geomDist" placeholder="Known distance"></label>
<label>Signed arm 2θ (degrees)<input type="number" step="any" id="geomArm" placeholder="Known angle"></label>
</div>
<div class="integration-actions"><button class="outline" id="geomUseAperture">Use current aperture centroid</button><button class="outline" id="geomUseFit">Use current Gaussian centre</button><button class="outline" id="geomFindAngle">Estimate angle from distance</button><button class="outline" id="geomFindDist">Estimate distance from angle</button><button class="primary" id="geomApply" disabled>Use these values for integration</button></div>
<p class="helper">Sign convention: positive 2θ moves the detector reference point towards laboratory +x. If detector x increases in that direction, the direct-beam coordinate moves toward lower x as the arm rotates positive. Reverse the signed angle if your detector's x direction is opposite. The current y is a diagnostic: in this ideal horizontal-arm model y should remain near the reference y. A blocked, clipped, saturated or wrongly identified beam cannot reliably determine geometry.</p><p id="geomResult" role="status" class="helper">Enter the measured direct-beam centre and either the known distance or the known signed arm angle.</p>`;
document.querySelector('.integration-panel').insertAdjacentElement('afterend',p);
const $=id=>document.getElementById(id), num=id=>$(id).value.trim()===''?NaN:Number($(id).value), show=t=>{$('geomResult').textContent=t};let candidate=null, fromCurrentFrame=false;
function invalidate(){candidate=null;$('geomApply').disabled=true;}
for(const id of ['geomX0','geomY0','geomX1','geomY1','geomPx','geomDist','geomArm'])$(id).addEventListener('input',()=>{invalidate();if(id==='geomX1'||id==='geomY1')fromCurrentFrame=false;});
function positions(){const x0=num('geomX0'),y0=num('geomY0'),x1=num('geomX1'),y1=num('geomY1'),px=num('geomPx');if(!Number.isFinite(y0))throw Error('Enter the zero-arm reference Y coordinate.');if(!Number.isFinite(y1))throw Error('Enter the measured current direct-beam Y coordinate.');return {x0,y0,x1,y1,px};}
function finish(c,kind){candidate=c;$('geomApply').disabled=false;const dy=c.y1-c.y0,shift=c.x1-c.x0;let warning='';if(Math.abs(shift)<1||Math.abs(c.arm)<0.5)warning+=' The displacement or angle is small, so the estimate is very sensitive to centre error.';if(Math.abs(dy)>2)warning+=` Y changed by ${dy.toFixed(2)} pixels; vertical motion or misalignment may violate the model.`;show(`${kind}: signed arm 2θ = ${c.arm.toFixed(4)}°, θ = ${(c.arm/2).toFixed(4)}°, arm radius = ${c.dist.toFixed(4)} mm, horizontal displacement = ${shift.toFixed(3)} px. ${warning} Check that the selected feature is the direct beam and validate the geometry.`);}
$('geomUseAperture').onclick=()=>{invalidate();let q=root.apertureResult;if(!q){show('First measure the direct beam using the aperture method.');return}$('geomX1').value=q.x;$('geomY1').value=q.y;fromCurrentFrame=true;show('Current aperture centroid copied. Confirm the beam is visible, unmasked and not saturated.');};
$('geomUseFit').onclick=()=>{invalidate();let q=root.beamFitResult;if(!q){show('First fit the direct beam with the Gaussian tool.');return}$('geomX1').value=q.x;$('geomY1').value=q.y;fromCurrentFrame=true;show('Current Gaussian centre copied. Confirm it is the direct beam.');};
$('geomFindAngle').onclick=()=>{try{invalidate();let q=positions(),dist=num('geomDist'),arm=angleFromDisplacement(q.x0,q.x1,q.px,dist);$('geomArm').value=arm;finish({...q,dist,arm},'Estimated from position and distance');}catch(e){show(e.message)}};
$('geomFindDist').onclick=()=>{try{invalidate();let q=positions(),arm=num('geomArm'),dist=distanceFromDisplacement(q.x0,q.x1,q.px,arm);$('geomDist').value=dist;finish({...q,dist,arm},'Estimated from position and angle');}catch(e){show(e.message)}};
$('geomApply').onclick=()=>{if(!candidate)return;const c=candidate;const set=(id,value)=>{$(id).value=value};set('intMode','arm');if($('intFollow'))$('intFollow').checked=true;$('intMode').dispatchEvent(new Event('change'));set('intSource','manual');set('intCx',c.x0);set('intCy',c.y0);set('intPx',c.px);set('intDistance',c.dist);set('intArm',c.arm);set('intTilt',c.arm);show('Applied the ideal arm model, reference, horizontal pitch, angle, distance and matching yaw to the integration panel. Confirm vertical pixel size and wavelength, then integrate.');};
const previousUpdate=root.viewerUpdated;root.viewerUpdated=function(){if(previousUpdate)previousUpdate();invalidate();if(fromCurrentFrame){$('geomX1').value='';$('geomY1').value='';fromCurrentFrame=false;show('Frame or mask changed. Measure and select the current beam position again.');}};
})(typeof globalThis!=='undefined'?globalThis:this);
