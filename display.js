/* Display controls: false colour, inversion and masked-pixel visibility. */
(function () {
  const select = document.getElementById('color');
  const maps = {
    magma: [[0,0,4],[63,15,105],[140,41,129],[221,73,104],[254,159,109],[252,253,191]],
    gray: [[0,0,0],[255,255,255]],
    viridis: [[68,1,84],[59,82,139],[33,145,140],[94,201,98],[253,231,37]],
    inferno: [[0,0,4],[87,15,109],[187,55,84],[249,142,9],[252,255,164]],
    plasma: [[13,8,135],[126,3,168],[204,71,120],[248,149,64],[240,249,33]],
    cividis: [[0,32,76],[39,77,108],[125,124,120],[188,175,111],[254,232,56]],
    hot: [[0,0,0],[180,0,0],[255,90,0],[255,255,0],[255,255,255]],
    cool: [[0,255,255],[128,128,255],[255,0,255]],
    blue: [[0,0,0],[0,40,110],[0,130,220],[170,235,255],[255,255,255]]
  };
  for (const [value, label] of [['inferno','Inferno'],['plasma','Plasma'],['cividis','Cividis'],['hot','Hot'],['cool','Cool'],['blue','Blue']]) {
    const option = document.createElement('option'); option.value=value; option.textContent=label; select.appendChild(option);
  }
  const controls=document.createElement('div'); controls.className='display-extra';
  controls.innerHTML='<label class="display-check"><input id="invertColor" type="checkbox"> Invert colour map</label><label class="display-check"><input id="highlightMask" type="checkbox" checked> Highlight masked pixels</label><label class="display-swatch">Mask colour <input id="maskColor" type="color" value="#ff3030" aria-label="Masked pixel colour"></label>';
  select.insertAdjacentElement('afterend',controls);
  const invert=document.getElementById('invertColor'), highlight=document.getElementById('highlightMask'), maskColor=document.getElementById('maskColor');
  let lut=new Uint8Array(256*3);
  function updateLut(){
    const stops=maps[select.value]||maps.magma;
    for(let x=0;x<256;x++){
      const t=(invert.checked?255-x:x)/255, p=t*(stops.length-1), i=Math.min(stops.length-2,Math.floor(p)), f=p-i;
      for(let j=0;j<3;j++)lut[x*3+j]=Math.round(stops[i][j]*(1-f)+stops[i+1][j]*f);
    }
  }
  function maskRGB(){const s=maskColor.value;return [parseInt(s.slice(1,3),16),parseInt(s.slice(3,5),16),parseInt(s.slice(5,7),16)];}
  color=function(t){const i=Math.round(Math.max(0,Math.min(1,t))*255)*3;return [lut[i],lut[i+1],lut[i+2]];};
  render=function(){
    if(!pixels)return;
    canvas.width=overlay.width=w; canvas.height=overlay.height=h;
    const image=ctx.createImageData(w,h), output=image.data, range=Math.max(0.0000001,currentHigh-low), red=maskRGB();
    for(let i=0;i<pixels.length;i++){
      const k=i*4;
      if(mask?.[i]||!Number.isFinite(pixels[i])){
        const c=highlight.checked?red:[61,79,86];output[k]=c[0];output[k+1]=c[1];output[k+2]=c[2];
      } else if(window.abnormalMask?.[i]) {
        output[k]=0;output[k+1]=255;output[k+2]=255;
      } else {
        const ix=Math.round(Math.max(0,Math.min(1,(pixels[i]-low)/range))*255)*3;
        output[k]=lut[ix];output[k+1]=lut[ix+1];output[k+2]=lut[ix+2];
      }
      output[k+3]=255;
    }
    ctx.putImageData(image,0,0);$('lower').textContent=fmt(low);$('upper').textContent=fmt(currentHigh);$('dim').textContent=`${w} × ${h} PX`;drawOverlay();
  };
  select.addEventListener('change',()=>{updateLut();render();});
  invert.addEventListener('change',()=>{updateLut();render();});
  highlight.addEventListener('change',render);maskColor.addEventListener('input',render);
  updateLut();render();
})();
