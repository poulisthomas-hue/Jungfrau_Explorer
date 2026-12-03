/* Local projection of a fitted detector-plane Gaussian to angular coordinates.
   Geometry assumes the same flat-panel model as DiffractionIntegration.
   The 2θ FWHM is a first-order *marginal* angular width, not an intrinsic
   sample width or an instrumental-resolution correction. */
(function(root){'use strict';
const rad=Math.PI/180, K=2*Math.sqrt(2*Math.log(2));
function convert(fit,g){
 if(!fit||!Number.isFinite(fit.x)||!Number.isFinite(fit.y))throw Error('A finite fitted spot centre is required.');
 const s=fit.covariance||{}, xx=s.xx,xy=s.xy,yy=s.yy;
 if(![xx,xy,yy].every(Number.isFinite)||xx<=0||yy<=0||xx*yy-xy*xy<=0)throw Error('The fitted spot covariance is invalid.');
 if(!g||!['arm','beam'].includes(g.mode)||!['cx','cy','px','py','distance','tilt'].every(k=>Number.isFinite(g[k]))||g.px<=0||g.py<=0||g.distance<=0||Math.abs(g.tilt)>=90)throw Error('Enter a valid detector geometry, distance, pixel sizes and tilt.');
 if(g.mode==='arm'&&(!Number.isFinite(g.arm)||Math.abs(g.arm)>=90||Math.abs(g.tilt-g.arm)>1e-7))throw Error('The crystal conversion assumes the detector face follows the arm. Enable “Detector faces sample: yaw follows arm” and check arm angle.');
 const u=(fit.x-g.cx)*g.px, v=(fit.y-g.cy)*g.py, t=g.tilt*rad;
 let X,Z;if(g.mode==='arm'){const a=g.arm*rad;X=g.distance*Math.sin(a)+u*Math.cos(t);Z=g.distance*Math.cos(a)-u*Math.sin(t);}else{X=u*Math.cos(t);Z=g.distance-u*Math.sin(t);}
 const r=Math.hypot(X,v), norm2=r*r+Z*Z;
 if(!(norm2>0))throw Error('The fitted position has undefined scattering angle.');
 const twoTheta=Math.atan2(r,Z)/rad;
 const trace=xx+yy,delta=Math.hypot(xx-yy,2*xy),lambdaMajor=(trace+delta)/2,lambdaMinor=(trace-delta)/2;
 const angleDeg=0.5*Math.atan2(2*xy,xx-yy)/rad;
 const result={twoTheta,radialFwhmDeg:null,radialSigmaDeg:null,fwhmMajorPx:K*Math.sqrt(lambdaMajor),fwhmMinorPx:K*Math.sqrt(lambdaMinor),angleDeg,gradX:null,gradY:null,warnings:[]};
 // At 2θ=0, radial direction is not uniquely defined and the one-dimensional
 // linearized marginal Gaussian in 2θ is not valid.
 if(r<=1e-12*Math.sqrt(norm2)){result.warnings.push('The spot is at the direct-beam direction; radial 2θ width is undefined there.');return result;}
 const dx=g.px*Math.cos(t), dz=-g.px*Math.sin(t);
 const gx=(Z*X*dx/r-r*dz)/norm2/rad;
 const gy=(Z*v*g.py/r)/norm2/rad;
 let variance=gx*gx*xx+2*gx*gy*xy+gy*gy*yy;
 if(!Number.isFinite(variance)||variance<0)throw Error('Unable to project the fitted covariance into 2θ.');
 const sigma=Math.sqrt(variance);result.gradX=gx;result.gradY=gy;result.radialSigmaDeg=sigma;
 if(twoTheta<=3*sigma){result.warnings.push('The spot is too close to 2θ = 0 relative to its width for a reliable local radial Gaussian width.');}
 else result.radialFwhmDeg=K*sigma;
 result.warnings.push('Angular width is a local linearized 2θ marginal; detector/instrumental broadening, spot partiality and full 3D reciprocal-space width are not removed.');
 return result;
}
root.SpotAngularGeometry={convert};if(typeof module!=='undefined'&&module.exports)module.exports=root.SpotAngularGeometry;
})(typeof globalThis!=='undefined'?globalThis:this);
