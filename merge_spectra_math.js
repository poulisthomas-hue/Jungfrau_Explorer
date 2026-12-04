/* Angular integration and combination for two frames on an ideal radial arm.
 * L is the sample-to-detector reference-point distance, in mm. At zero arm
 * angle that detector reference pixel lies on the incident beam. At nonzero
 * angle the plane/beam intersection is L/cos(alpha) from the sample.
 * Measured intensities remain in stored units (or user-defined scaled units).
 */
(function(root){'use strict';
const RAD=Math.PI/180;
function inferAngle(zeroX,currentX,pixelXUm,distanceMM){
 if(![zeroX,currentX,pixelXUm,distanceMM].every(Number.isFinite)||pixelXUm<=0||distanceMM<=0)throw Error('To estimate an arm angle, enter finite zero-arm and current beam X, positive pixel size and positive detector distance.');
 const dx=(currentX-zeroX)*pixelXUm/1000;return Math.atan2(-dx,distanceMM)/RAD;
}
function validateImage(image,label,g){
 if(!image||!Number.isSafeInteger(image.width)||!Number.isSafeInteger(image.height)||image.width<=0||image.height<=0||!image.data||image.data.length!==image.width*image.height)throw Error(label+': image dimensions do not match the data.');
 if(image.mask&&image.mask.length!==image.data.length)throw Error(label+': mask dimensions do not match the image.');
 if(![image.centerX,image.centerY,image.armDeg,image.scale].every(Number.isFinite)||image.scale<=0||Math.abs(image.armDeg)>=89.9)throw Error(label+': enter a finite beam centre, a positive intensity multiplier and a signed arm angle between −89.9° and 89.9°.');
}
function angleForPixel(x,y,image,g){
 const a=image.armDeg*RAD, u=(x-image.centerX)*g.pixelXUm/1000, v=(y-image.centerY)*g.pixelYUm/1000;
 const X=u*Math.cos(a),Z=g.distanceMM/Math.cos(a)-u*Math.sin(a);
 return Math.atan2(Math.hypot(X,v),Z)/RAD;
}
function integrate(image,g,step,nBins){
 const sums=new Float64Array(nBins),counts=new Uint32Array(nBins);let valid=0,invalid=0;
 const a=image.armDeg*RAD,cos=Math.cos(a),sin=Math.sin(a),distance=g.distanceMM/cos,px=g.pixelXUm/1000,py=g.pixelYUm/1000;
 for(let y=0;y<image.height;y++){
  const v=(y-image.centerY)*py;
  for(let x=0;x<image.width;x++){
   const idx=y*image.width+x,value=Number(image.data[idx]);
   if((image.mask&&image.mask[idx])||!Number.isFinite(value)){invalid++;continue;}
   const u=(x-image.centerX)*px,X=u*cos,Z=distance-u*sin;
   const theta=Math.atan2(Math.hypot(X,v),Z)/RAD,bin=Math.floor(theta/step);
   if(bin<0||bin>=nBins)continue;
   const scaled=value*image.scale;if(!Number.isFinite(scaled)||!Number.isFinite(sums[bin]+scaled))throw Error('Intensity or bin sum overflowed. Check values and multipliers.');sums[bin]+=scaled;counts[bin]++;valid++;
  }
 }
 if(!valid)throw Error('No unmasked finite pixels remain in one image.');
 return {sums,counts,valid,invalid};
}
function combine(o){
 if(!o||!o.geometry)throw Error('Enter detector geometry and both images.');const g=o.geometry;
 if(![g.distanceMM,g.pixelXUm,g.pixelYUm,g.binWidthDeg].every(Number.isFinite)||g.distanceMM<=0||g.pixelXUm<=0||g.pixelYUm<=0||g.binWidthDeg<0.0018||g.binWidthDeg>180)throw Error('Enter positive detector distance, pixel sizes and a bin width of at least 0.0018° and at most 180°.');
 validateImage(o.imageA,'Image A',g);validateImage(o.imageB,'Image B',g);
 const count=Math.ceil(180/g.binWidthDeg);if(count>100000)throw Error('Angular bin width is too small.');
 const A=integrate(o.imageA,g,g.binWidthDeg,count),B=integrate(o.imageB,g,g.binWidthDeg,count);
 const bins=[];let overlap=0;for(let i=0;i<count;i++){
  const a=A.counts[i],b=B.counts[i];if(!a&&!b)continue;if(a&&b)overlap++;
  bins.push({twoTheta:(i+.5)*g.binWidthDeg,meanA:a?A.sums[i]/a:null,meanB:b?B.sums[i]/b:null,combined:(A.sums[i]+B.sums[i])/(a+b),countA:a,countB:b,sumA:a?A.sums[i]:null,sumB:b?B.sums[i]:null});
 }
 const warnings=['Combined intensity is the valid-pixel-weighted mean after the chosen per-image multipliers. It is not a sum of exposures or a full-ring intensity.','Detector plane, arm axis and reference geometry are idealised. Validate centre, angle and geometry against a standard.','No solid-angle, polarisation, absorption, background or pixel-splitting correction is applied. Bright grains and non-uniform azimuthal coverage can affect overlapping profiles.'];
 if(!overlap)warnings.push('The two images have no populated bins in common; relative intensity agreement cannot be checked.');
 for(const [label,im] of [['A',o.imageA],['B',o.imageB]]){
  if(im.centerX<0||im.centerX>=im.width||im.centerY<0||im.centerY>=im.height)warnings.push(`Image ${label}: direct-beam position lies outside the recorded panel; confirm that this is a valid beam-intersection estimate.`);
  if(Number.isFinite(g.zeroX)){
   let expected=g.zeroX-g.distanceMM*Math.tan(im.armDeg*RAD)/(g.pixelXUm/1000);
   if(Math.abs(expected-im.centerX)>2)warnings.push(`Image ${label}: beam X and arm angle differ by ${(im.centerX-expected).toFixed(2)} pixels from the ideal zero-arm reference. Check sign, pixel orientation and calibration.`);
  }
  if(Number.isFinite(g.zeroY)&&Math.abs(g.zeroY-im.centerY)>2)warnings.push(`Image ${label}: beam Y differs from zero-arm reference by ${(im.centerY-g.zeroY).toFixed(2)} pixels; vertical movement or alignment may matter.`);
 }
 if(o.imageA.scale===1&&o.imageB.scale===1)warnings.push('Both intensity multipliers are 1: equal exposure, incident flux and detector response are assumed, not verified.');
 return {bins,warnings,overlapBins:overlap,validA:A.valid,validB:B.valid,invalidA:A.invalid,invalidB:B.invalid};
}
root.MergeSpectraMath={inferAngle,angleForPixel,combine};if(typeof module!=='undefined'&&module.exports)module.exports=root.MergeSpectraMath;
})(typeof globalThis!=='undefined'?globalThis:this);
