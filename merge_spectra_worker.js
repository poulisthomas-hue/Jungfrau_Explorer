/* Browser-local HDF5 worker: inspect two detector files and integrate frames.
   Source files are mounted with WORKERFS; only one requested frame is read
   from each dataset. No file data is sent to a server. */
'use strict';
let h5,mod,mounts=[];
async function initialize(){
 if(mod)return;
 try{
  const [library,plugins]=await Promise.all([
   import('https://cdn.jsdelivr.net/npm/h5wasm@0.10.3/dist/esm/hdf5_hl.js'),
   import('https://cdn.jsdelivr.net/npm/h5wasm-plugins@0.3.0/index.mjs')
  ]);
  h5=library.default;const loaded=await h5.ready;
  await plugins.install_plugins(loaded,['bshuf']);
  const paths=loaded.get_plugin_search_paths(),path=paths[0]+'/libH5Zbshuf.so',bytes=loaded.FS.readFile(path);
  if(bytes.length<4||bytes[0]!==0||bytes[1]!==97||bytes[2]!==115||bytes[3]!==109)throw Error('Bitshuffle decoder is unavailable or invalid.');
  mod=loaded;
 }catch(error){mod=null;throw Error('Could not initialize HDF5 decoder or Bitshuffle plugin. Check internet access: '+(error.message||String(error)));}
}
function closeAll(){if(!mod){mounts=[];return;}for(const m of mounts){try{m.file.close()}catch(_){}try{mod.FS.unmount(m.dir)}catch(_){}}mounts=[];}
function openFile(file,slot){
 if(!file?.name)throw Error('Choose a data file for image '+slot.toUpperCase()+'.');
 const dir='/merge_input_'+slot;try{mod.FS.mkdir(dir)}catch(_){}
 mod.FS.mount(mod.FS.filesystems.WORKERFS,{files:[file]},dir);
 try{const h=new h5.File(dir+'/'+file.name,'r');mounts.push({dir,file:h});return h;}
 catch(error){try{mod.FS.unmount(dir)}catch(_){}throw Error('Could not open '+file.name+': '+(error.message||String(error)));}
}
function listDatasets(f){
 let group;try{group=f.get('/entry/data')}catch(_){}
 if(!group||typeof group.keys!=='function')throw Error('No /entry/data group found. Select the detector data file, not just its master.');
 const found=[];for(const key of group.keys())try{
  const d=group.get(key),shape=d?.shape;
  if(shape&&(shape.length===2||shape.length===3)&&shape.every(n=>Number.isSafeInteger(n)&&n>0))found.push({path:'/entry/data/'+key,shape:Array.from(shape),dtype:String(d.dtype||'unknown')});
 }catch(_){}
 if(!found.length)throw Error('No supported 2D image or 3D frame dataset found under /entry/data.');return found;
}
function getFrame(f,path,index,label){
 if(typeof path!=='string'||!path.startsWith('/entry/data/'))throw Error('Select an image dataset for '+label+'.');
 const d=f.get(path),shape=d?.shape;
 if(!shape||!(shape.length===2||shape.length===3)||!shape.every(n=>Number.isSafeInteger(n)&&n>0))throw Error('Unsupported dataset shape for '+label+'.');
 const frames=shape.length===3?shape[0]:1,width=shape.at(-1),height=shape.at(-2),n=width*height;
 if(!Number.isSafeInteger(n)||n>100000000)throw Error('Image '+label+' is too large to process safely in this browser.');
 if(!Number.isSafeInteger(index)||index<0||index>=frames)throw Error('The frame index for '+label+' must be from 0 to '+(frames-1)+'.');
 let result;try{result=shape.length===2?d.value:d.slice([[index,index+1],[],[]]);}catch(error){throw Error('Could not decode image '+label+' frame '+index+': '+(error.message||String(error)));}
 if(!result||!ArrayBuffer.isView(result)||result.length!==n||result instanceof BigInt64Array||result instanceof BigUint64Array)throw Error('Unsupported numeric frame type or shape in image '+label+'.');
 // Copy because some decoders can return views into mutable Wasm memory.
 return {data:Float64Array.from(result),width,height,shape:Array.from(shape)};
}
function invalidPolicy(data,policy){
 policy=policy||{};
 const extra=policy.invalidValue==null?null:Number(policy.invalidValue),sat=policy.saturationThreshold==null?null:Number(policy.saturationThreshold);
 if(extra!==null&&!Number.isFinite(extra)||sat!==null&&!Number.isFinite(sat))throw Error('Enter finite custom marker and saturation threshold values.');
 const mask=new Uint8Array(data.length);let excluded=0,unexcludedMarkers=0;
 for(let i=0;i<data.length;i++){
  const v=data[i],example=v===-2147483648||v===2147483646||v===2147483647;
  const bad=!Number.isFinite(v)||(!!policy.excludeMarkers&&example)||(!!policy.excludeNegative&&v<0)||(extra!==null&&v===extra)||(sat!==null&&v>=sat);
  if(bad){mask[i]=1;excluded++;}else if(example)unexcludedMarkers++;
 }
 return {mask,excluded,unexcludedMarkers};
}
async function inspect(m){
 await initialize();closeAll();
 const a=openFile(m.fileA,'a'),b=openFile(m.fileB,'b');
 const datasetsA=listDatasets(a),datasetsB=listDatasets(b);
 postMessage({type:'inspected',datasetsA,datasetsB});
 closeAll();
}
async function run(m){
 await initialize();closeAll();postMessage({type:'progress',message:'Opening files and reading image A…'});
 const aFile=openFile(m.fileA,'a'),bFile=openFile(m.fileB,'b');
 const a=getFrame(aFile,m.pathA,Number(m.indexA),'A');
 postMessage({type:'progress',message:'Reading image B…'});
 const b=getFrame(bFile,m.pathB,Number(m.indexB),'B');
 const pa=invalidPolicy(a.data,m.maskPolicy),pb=invalidPolicy(b.data,m.maskPolicy);
 const optsA=m.optionsA||{},optsB=m.optionsB||{};
 const inputA={data:a.data,width:a.width,height:a.height,mask:pa.mask,...optsA};
 const inputB={data:b.data,width:b.width,height:b.height,mask:pb.mask,...optsB};
 postMessage({type:'progress',message:'Integrating and combining angular bins…'});
 await import('./merge_spectra_math.js');
 if(!globalThis.MergeSpectraMath?.combine)throw Error('Spectrum integration module could not be loaded.');
 const result=globalThis.MergeSpectraMath.combine({imageA:inputA,imageB:inputB,geometry:m.geometry});
 result.inputInfo={A:{filename:m.fileA.name,path:m.pathA,index:Number(m.indexA),shape:a.shape,excluded:pa.excluded,unexcludedMarkers:pa.unexcludedMarkers},B:{filename:m.fileB.name,path:m.pathB,index:Number(m.indexB),shape:b.shape,excluded:pb.excluded,unexcludedMarkers:pb.unexcludedMarkers}};
 if(pa.unexcludedMarkers||pb.unexcludedMarkers){result.warnings=result.warnings||[];result.warnings.push('Values matching common Jungfrau error/saturation markers were included. Verify your detector metadata and masking policy.');}
 postMessage({type:'complete',result});
 closeAll();
}
if(typeof self!=='undefined')self.onmessage=async e=>{try{const m=e.data||{};if(m.type==='inspect')await inspect(m);else if(m.type==='run')await run(m);else throw Error('Unknown processing request.');}catch(error){try{closeAll()}catch(_){}postMessage({type:'error',message:error.message||String(error)});}};
