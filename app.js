const $=id=>document.getElementById(id), canvas=$('image'), ctx=canvas.getContext('2d'), overlay=$('overlay'), ov=overlay.getContext('2d');
let pixels,w=1030,h=700,mode=null,start=null,roi=null,cx=515,cy=350,low=0,high=100,currentHigh=100,worker=null,ds=[],spots=[],badMask=null,badMaskWidth=0,badMaskHeight=0,mask=null;
// Hold at most one outstanding frame read, replacing queued requests with the latest selection.
let frameSequence=0, frameWanted=null, frameInFlight=null, framePending=null;
function resetFrameRequests(){frameWanted=null;frameInFlight=null;framePending=null;}
// Disable analysis while there is no verified current frame; frame-navigation controls stay active.
function setAnalysisReady(ready){for(const element of document.querySelectorAll('.viewer > *'))if(element.id!=='frame-processing')element.inert=!ready;for(const selector of ['.analysisbtns','.beam-box','.aperture-box','.outlier-box']){for(const element of document.querySelectorAll(selector))element.inert=!ready}for(const id of ['peaks','rings']){const el=$(id);if(el)el.disabled=!ready}overlay.style.pointerEvents=ready?'':'none';}
function blankFrame(label){const hadPixels=!!pixels;pixels=null;mask=null;roi=null;spots=[];ctx.clearRect(0,0,canvas.width,canvas.height);ov.clearRect(0,0,overlay.width,overlay.height);resetStats();$('pixel').textContent='No current frame displayed';$('frameDisplayStatus').textContent=label;setAnalysisReady(false);if(hadPixels&&window.viewerUpdated)window.viewerUpdated();const details=$('frameDetails');if(details)details.replaceChildren();}
window.frameReady=function(label){setAnalysisReady(true);$('frameDisplayStatus').textContent=label||'Showing processed frame.'};
function pumpFrameRequest(){if(!worker||frameInFlight!==null||!framePending)return;const req=framePending;framePending=null;frameInFlight=req.requestId;worker.postMessage(req);}
const fmt=x=>Number.isFinite(x)?Number(x).toLocaleString(undefined,{maximumFractionDigits:2}):'—';
function status(t){$('status').textContent=t}
function auto(){if(!pixels)return;let sample=[];let step=Math.max(1,Math.floor(pixels.length/50000));for(let i=0;i<pixels.length;i+=step)if(!mask?.[i]&&Number.isFinite(pixels[i]))sample.push(pixels[i]);sample.sort((a,b)=>a-b);if(!sample.length){status('No unmasked finite pixels for contrast. Adjust the masks.');render();return}low=sample[Math.floor(sample.length*.01)]||0;high=sample[Math.floor(sample.length*.998)]||1;if(high<=low)high=low+1;currentHigh=high;$('contrast').value=1000;render()}
function color(t){t=Math.max(0,Math.min(1,t));let stops=$('color').value==='gray'?[[0,0,0],[255,255,255]]:$('color').value==='viridis'?[[68,1,84],[59,82,139],[33,145,140],[94,201,98],[253,231,37]]:[[0,0,4],[63,15,105],[140,41,129],[221,73,104],[254,159,109],[252,253,191]];let p=t*(stops.length-1),i=Math.min(stops.length-2,Math.floor(p)),q=p-i;return stops[i].map((x,j)=>Math.round(x*(1-q)+stops[i+1][j]*q));}
function render(){if(!pixels)return;canvas.width=overlay.width=w;canvas.height=overlay.height=h;let img=ctx.createImageData(w,h);const range=Math.max(.0000001,currentHigh-low);for(let i=0;i<pixels.length;i++){let c=(mask?.[i]||!Number.isFinite(pixels[i]))?[61,79,86]:color((pixels[i]-low)/range);img.data[i*4]=c[0];img.data[i*4+1]=c[1];img.data[i*4+2]=c[2];img.data[i*4+3]=255}ctx.putImageData(img,0,0);$('lower').textContent=fmt(low);$('upper').textContent=fmt(currentHigh);$('dim').textContent=`${w} × ${h} PX`;drawOverlay()}
function drawOverlay(){ov.clearRect(0,0,w,h);ov.strokeStyle='#c8f477';ov.lineWidth=2;ov.setLineDash([7,5]);if(roi){let x=Math.min(roi.x0,roi.x1),y=Math.min(roi.y0,roi.y1),a=Math.abs(roi.x1-roi.x0),b=Math.abs(roi.y1-roi.y0);if(roi.type==='circle'){ov.beginPath();ov.ellipse(x+a/2,y+b/2,a/2,b/2,0,0,Math.PI*2);ov.stroke()}else ov.strokeRect(x,y,a,b)}ov.setLineDash([]);if(spots.length){ov.strokeStyle='#a4ec82';for(let p of spots){ov.beginPath();ov.arc(p[0],p[1],7,0,Math.PI*2);ov.stroke()}}}
function demo(){window.activeMetadata=null;badMask=null;badMaskWidth=badMaskHeight=0;$('maskBad').checked=false;w=1030;h=700;pixels=new Float64Array(w*h);cx=515;cy=350;let rings=[125,210,298,385,465];for(let y=0;y<h;y++)for(let x=0;x<w;x++){let r=Math.hypot(x-cx,y-cy), v=2+Math.random()*2+120*Math.exp(-r*r/130);for(let R of rings)v+=22*Math.exp(-(((r-R)/2.8)**2))*(0.35+0.65*Math.sin(Math.atan2(y-cy,x-cx)*4)**2);v+=Math.random()<.0002?40:0;if((x>510&&x<519)||(y>345&&y<353))v=0;pixels[y*w+x]=v}roi=null;spots=[];$('filename').textContent='Example diffraction pattern';$('filemeta').textContent='Simulated image · 1 frame';$('viewname').textContent='SIMULATED EXAMPLE';$('datasets').innerHTML='<option>Example image</option>';$('frame').max=0;$('frame').value=0;$('frameIndex').max=0;$('frameIndex').value=0;$('frameCount').textContent='1 / 1';window.frameReady('Showing the simulated example.');resetStats();status('Showing a simulated example. Open a data file to explore your measurement.');applyMasks()}
function resetStats(){for(let id of ['count','sum','mean','max'])$(id).textContent='—'}
function setFrameCount(){let d=ds[$('datasets').selectedIndex];if(!d)return;let n=d.shape.length===3?d.shape[0]:1;$('frame').max=n-1;$('frame').value=0;$('frameIndex').max=n-1;$('frameIndex').value=0;$('frameCount').textContent=`1 / ${n}`;loadFrame()}
function loadFrame(){if(!worker||!ds.length)return;let d=ds[$('datasets').selectedIndex];if(!d)return;let index=+$('frame').value;$('frameIndex').value=index;$('frameCount').textContent=`${index+1} / ${+$('frame').max+1}`;const requestId=++frameSequence;frameWanted=requestId;framePending={type:'frame',path:d.path,index,requestId};blankFrame(`Requested frame index ${index}; no frame displayed while loading.`);status(`Reading frame index ${index} locally…`);pumpFrameRequest()}
function applyFrameIndex(){const text=$('frameIndex').value.trim(),index=Number(text),max=Number($('frame').max);if(!text||!Number.isSafeInteger(index)||index<0||index>max){$('frameIndex').value=$('frame').value;status(`Enter a whole frame index from 0 to ${max}.`);return}if(!worker||!ds.length){$('frameIndex').value=$('frame').value;status('Open an HDF5 dataset first.');return}$('frame').value=index;loadFrame()}
$('frameIndex').addEventListener('change',applyFrameIndex);$('frameIndex').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();applyFrameIndex()}});
$('masterButton').onclick=()=>$('masterFile').click();
$('dataButton').onclick=()=>$('dataFile').click();
$('masterFile').onchange=()=>{$('masterName').textContent=$('masterFile').files[0]?.name || 'No master selected (optional)'};
$('dataFile').onchange=()=>{$('dataName').textContent=$('dataFile').files[0]?.name || 'No data file selected'};
$('loadFiles').onclick=()=>{
 const masterFile=$('masterFile').files[0],dataFile=$('dataFile').files[0];
 if(!dataFile){status('Choose a data file first. A matching master file is optional.');return}
 const masterPrefix=masterFile?.name.match(/^(.*)_master\.h(?:5|df5)$/i)?.[1];
 const dataPrefix=dataFile.name.match(/^(.*)_data_\d+\.h(?:5|df5)$/i)?.[1];
 const mismatch=masterPrefix && dataPrefix && masterPrefix!==dataPrefix;
 if(mismatch){status('The selected master and data filenames do not match. Please select files from the same measurement.');return}
 if(typeof window.resetPolygonMasksForSource==='function')window.resetPolygonMasksForSource();
 if(worker)worker.terminate();worker=null;resetFrameRequests();ds=[];badMask=null;badMaskWidth=badMaskHeight=0;blankFrame('Opening the selected file; no frame displayed.');
 try{
  worker=new Worker('worker.js',{type:'module'});const activeWorker=worker;
  worker.onerror=(e)=>{if(worker!==activeWorker)return;status('The HDF5 reader could not start. Check internet access to the decoder libraries and try again. '+(e.message||''));$('frameDisplayStatus').textContent='Frame load failed; no frame displayed.';};
  worker.onmessage=e=>{if(worker!==activeWorker)return;let m=e.data;
   if(m.type==='error'){if(m.requestId!=null){if(m.requestId===frameInFlight)frameInFlight=null;if(m.requestId===frameWanted){status(m.message);$('frameDisplayStatus').textContent=`Frame index ${$('frame').value} failed to load; no frame displayed.`}pumpFrameRequest();}else {status(m.message);$('frameDisplayStatus').textContent='File could not be opened; no frame displayed.';}return}
   if(m.type==='opened'){
    ds=m.datasets;$('datasets').innerHTML='';ds.forEach(d=>{let o=document.createElement('option');o.textContent=`${d.path} [${d.shape.join(' × ')}]`;$('datasets').append(o)});
    $('filename').textContent=m.filename;$('filemeta').textContent='Local HDF5 · experimental reader';$('viewname').textContent='LOCAL HDF5';
    let meta=m.metadata;window.activeMetadata=meta;badMask=meta.badMask||null;badMaskWidth=meta.maskWidth||0;badMaskHeight=meta.maskHeight||0;$('maskBad').checked=false;if(Number.isFinite(meta.saturationValue)&&!$('saturationThreshold').value)$('saturationThreshold').value=meta.saturationValue;
    if(!meta.supplied)$('masterMeta').textContent='No master file selected. Mask and corrections not applied.';
    else if(meta.error)$('masterMeta').textContent='Master file could not be read: '+meta.error+'. Image may still open. Mask and corrections not applied.';
    else {let info='Master opened. ';if(meta.beamX!==null&&meta.beamY!==null)info+=`Stored beam centre: (${fmt(meta.beamX)}, ${fmt(meta.beamY)}) px. `;info+=meta.badMask?'A detector mask is available; enable it below to apply. ':meta.maskFound?'Detector mask could not be read. ':'No supported detector mask found. ';info+='No corrections applied.';if(!(masterPrefix&&dataPrefix))info+=' File pairing is not verified.';$('masterMeta').textContent=info}
    setFrameCount();
   }
   if(m.type==='frame'){if(m.requestId===frameInFlight)frameInFlight=null;if(m.requestId===frameWanted){w=m.width;h=m.height;pixels=m.data;window.activeFrameIntegerMaximum={data:pixels,value:m.integerMaximum??null};cx=w/2;cy=h/2;roi=null;spots=[];resetStats();window.frameReady(`Showing frame index ${m.index}.`);status(`Frame index ${m.index} loaded. Stored values shown; no detector corrections applied.`);applyMasks()}pumpFrameRequest()}
  };
  status('Starting HDF5 reader and loading compression support…');worker.postMessage({type:'open',dataFile,masterFile});
 }catch(e){status('Could not start reader: '+e.message)}
};

function applyMasks(){
 if(!pixels)return;
 const hot=$('hotThreshold').value.trim(), sat=$('saturationThreshold').value.trim();
 const hotOn=$('maskHot').checked&&hot!==''&&Number.isFinite(Number(hot));
 const satOn=$('maskSaturated').checked&&sat!==''&&Number.isFinite(Number(sat));
 const lower=$('rangeLower').value.trim(), upper=$('rangeUpper').value.trim();
 const rangeValid=lower!==''&&upper!==''&&Number.isFinite(Number(lower))&&Number.isFinite(Number(upper))&&Number(lower)<=Number(upper);
 const rangeOn=$('maskRange').checked&&rangeValid;
 const badAvailable=!!badMask&&badMaskWidth===w&&badMaskHeight===h&&badMask.length===pixels.length;
 const badOn=$('maskBad').checked&&badAvailable, negOn=$('maskNegative').checked;
 const rawX=$('protectX').value.trim(),rawY=$('protectY').value.trim(),rawR=$('protectRadius').value.trim();
 const bx=Number(rawX),by=Number(rawY),br=Number(rawR);
 const protectValid=rawX!==''&&rawY!==''&&rawR!==''&&Number.isFinite(bx)&&Number.isFinite(by)&&Number.isFinite(br)&&br>=0&&bx>=0&&bx<w&&by>=0&&by<h;
 const protectOn=$('protectBeam').checked&&protectValid;
 window.beamExemptionMask=protectOn?new Uint8Array(pixels.length):null;
 mask=new Uint8Array(pixels.length);let n=0,exempt=0;
 for(let i=0;i<pixels.length;i++){
  const v=pixels[i],x=i%w,y=Math.floor(i/w),inside=protectOn&&(x-bx)*(x-bx)+(y-by)*(y-by)<=br*br;
  if(inside)window.beamExemptionMask[i]=1;
  const byIntensity=(negOn&&v<0)||(hotOn&&v>=Number(hot))||(rangeOn&&v>=Number(lower)&&v<=Number(upper));
  const mustMask=!Number.isFinite(v)||(satOn&&v>=Number(sat))||(badOn&&badMask[i]!==0);
  if(mustMask||(!inside&&byIntensity)){mask[i]=1;n++} else if(inside&&byIntensity)exempt++;
 }
 let notes=[];if($('maskHot').checked&&!hotOn)notes.push('Set a numeric hot threshold.');if($('maskSaturated').checked&&!satOn)notes.push('Set a numeric saturation threshold.');if($('maskRange').checked&&!rangeValid)notes.push('Enter both range limits; the lower limit must not exceed the upper limit.');if(!badAvailable)notes.push('No matching detector mask available.');if($('protectBeam').checked&&!protectValid)notes.push('Enter a centre inside the image and a non-negative radius to protect the beam.');if(protectOn)notes.push(`${exempt.toLocaleString()} pixels restored inside the beam region from intensity masks; saturation and detector masks remain active.`);
 $('maskInfo').textContent=`${n.toLocaleString()} / ${pixels.length.toLocaleString()} pixels masked (including non-finite). `+notes.join(' ');
 spots=[];if(roi)measureROI();$('profile').hidden=true;auto();if(window.viewerUpdated)window.viewerUpdated();
}
for(const id of ['maskNegative','maskHot','maskSaturated','maskBad','maskRange','hotThreshold','saturationThreshold','rangeLower','rangeUpper','protectBeam','protectX','protectY','protectRadius'])$(id).addEventListener('change',()=>applyMasks());
$('protectUseFit').onclick=()=>{const fitted=window.beamFitResult;if(!fitted){status('Fit a beam first, or enter the centre manually.');return} $('protectX').value=fitted.x.toFixed(2);$('protectY').value=fitted.y.toFixed(2);if($('protectBeam').checked){applyMasks();status('Protected centre updated. Fit cleared because mask settings changed; fit again.')}else status('Fitted centre copied. Enter a radius and enable beam protection.');};
$('datasets').onchange=setFrameCount;$('frame').oninput=loadFrame;$('previous').onclick=()=>{if(+$('frame').value>0){$('frame').value-- ;loadFrame()}};$('next').onclick=()=>{if(+$('frame').value<+$('frame').max){$('frame').value++;loadFrame()}};$('auto').onclick=auto;$('contrast').oninput=()=>{currentHigh=low+(high-low)*(+$('contrast').value/1000);render()};$('color').onchange=render;$('demo').onclick=()=>{if(worker)worker.terminate();worker=null;resetFrameRequests();ds=[];demo()};
for(let el of document.querySelectorAll('[data-mode]'))el.onclick=()=>{mode=el.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===el));status(mode==='beam'?'Click the estimated beam centre on the image.':'Drag on the image to draw a '+mode+'.')};
function pos(e){let r=overlay.getBoundingClientRect();return {x:Math.min(w-1,Math.max(0,(e.clientX-r.left)*w/r.width)),y:Math.min(h-1,Math.max(0,(e.clientY-r.top)*h/r.height))}}
overlay.onpointerdown=e=>{let p=pos(e);if(mode==='beam'){cx=p.x;cy=p.y;status(`Centre set to x=${fmt(cx)}, y=${fmt(cy)} pixels.`);return}if(mode!=='circle'&&mode!=='rectangle')return;start=p;overlay.setPointerCapture(e.pointerId)};
overlay.onpointermove=e=>{let p=pos(e), ix=Math.floor(p.x),iy=Math.floor(p.y);$('pixel').textContent=`x ${ix}  ·  y ${iy}  ·  value ${fmt(pixels[iy*w+ix])}${mask?.[iy*w+ix]?'  ·  MASKED':''}`;if(start){if(mode==='circle'){const r=Math.min(Math.abs(p.x-start.x),Math.abs(p.y-start.y));p.x=start.x+Math.sign(p.x-start.x)*r;p.y=start.y+Math.sign(p.y-start.y)*r}roi={x0:start.x,y0:start.y,x1:p.x,y1:p.y,type:mode};drawOverlay()}};
overlay.onpointerup=e=>{if(!start)return;start=null;measureROI()};
function measureROI(){if(!roi)return;let x0=Math.max(0,Math.floor(Math.min(roi.x0,roi.x1))),x1=Math.min(w-1,Math.ceil(Math.max(roi.x0,roi.x1))),y0=Math.max(0,Math.floor(Math.min(roi.y0,roi.y1))),y1=Math.min(h-1,Math.ceil(Math.max(roi.y0,roi.y1))), rx=(roi.x1-roi.x0)/2, ry=(roi.y1-roi.y0)/2, xc=(roi.x1+roi.x0)/2,yc=(roi.y1+roi.y0)/2,n=0,sum=0,max=-Infinity;for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){if(roi.type==='circle'&&(!rx||!ry||((x-xc)/rx)**2+((y-yc)/ry)**2>1))continue;let v=pixels[y*w+x];if(!mask?.[y*w+x]&&Number.isFinite(v)){n++;sum+=v;max=Math.max(max,v)}}$('count').textContent=fmt(n);$('sum').textContent=fmt(sum);$('mean').textContent=n?fmt(sum/n):'—';$('max').textContent=n?fmt(max):'—';$('roihelp').textContent='Values are in stored units. Active masked pixels are excluded; no background subtraction.'};
$('peaks').onclick=()=>{let entered=prompt('Minimum pixel intensity for candidate spots:',String(currentHigh));if(entered===null)return;let threshold=Number(entered);if(!Number.isFinite(threshold))return;spots=[];for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){let v=pixels[y*w+x];if(!mask?.[y*w+x]&&v>threshold&&[y*w+x-1,y*w+x+1,(y-1)*w+x,(y+1)*w+x].every(i=>mask?.[i]||!Number.isFinite(pixels[i])||v>pixels[i]))spots.push([x,y,v])}spots.sort((a,b)=>b[2]-a[2]);spots=spots.slice(0,200);drawOverlay();status(`${spots.length} local maxima marked. They are candidates, not confirmed Bragg peaks.`)};
$('rings').onclick=()=>{let max=Math.ceil(Math.hypot(Math.max(cx,w-cx),Math.max(cy,h-cy))),s=new Float64Array(max+1),n=new Uint32Array(max+1);for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=pixels[y*w+x];if(mask?.[y*w+x]||!Number.isFinite(v))continue;let r=Math.floor(Math.hypot(x-cx,y-cy));s[r]+=v;n[r]++}let p=$('plot'),c=p.getContext('2d'),mx=0;c.clearRect(0,0,p.width,p.height);for(let i=0;i<s.length;i++)if(n[i])mx=Math.max(mx,s[i]/n[i]);c.strokeStyle='#a9dc7a';c.lineWidth=2;c.beginPath();for(let i=0;i<s.length;i++){let x=30+i*(p.width-50)/max,y=p.height-24-(n[i]?s[i]/n[i]:0)*(p.height-45)/(mx||1);i?c.lineTo(x,y):c.moveTo(x,y)}c.stroke();c.fillStyle='#a0b0b8';c.font='13px Arial';c.fillText('0',25,p.height-7);c.fillText(max+' px',p.width-60,p.height-7);$('profile').hidden=false;status(`Radial profile uses centre (${fmt(cx)}, ${fmt(cy)}).`)};$('closeProfile').onclick=()=>$('profile').hidden=true;$('download').onclick=()=>{let a=document.createElement('a');a.download='jungfrau-display.png';a.href=canvas.toDataURL();a.click()};demo();
