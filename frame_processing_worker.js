/* Local, frame-at-a-time Jungfrau HDF5 arithmetic. Source bytes stay on device.
 * Input and output numerical values are not pedestal/gain corrected here. */
'use strict';
let h5, mod, mounts=[];
async function initialize(){
 if(mod)return;
 try{
  const [library,plugins]=await Promise.all([import('https://cdn.jsdelivr.net/npm/h5wasm@0.10.3/dist/esm/hdf5_hl.js'),import('https://cdn.jsdelivr.net/npm/h5wasm-plugins@0.3.0/index.mjs')]);
  h5=library.default;mod=await h5.ready;await plugins.install_plugins(mod,['bshuf']);
  const path=mod.get_plugin_search_paths()[0]+'/libH5Zbshuf.so';const b=mod.FS.readFile(path);if(b.length<4||b[0]!==0||b[1]!==97||b[2]!==115||b[3]!==109)throw Error('The Bitshuffle plugin did not load correctly.');
 }catch(e){mod=null;throw Error('Unable to initialize the HDF5 reader or compression plugin: '+(e.message||String(e)));}
}
function closeMounts(){for(const m of mounts){try{m.file.close()}catch(_){}try{mod.FS.unmount(m.dir)}catch(_){}}mounts=[];}
function openSlot(file,slot,companions){
 if(!file||!file.name)throw Error('Choose an HDF5 file for '+slot+'.');
 const dir='/input_'+slot;try{mod.FS.mkdir(dir)}catch(_){}
 const files=[file,...(companions||[])];
 if(new Set(files.map(f=>f.name)).size!==files.length)throw Error('Files selected for the same input have duplicate names.');
 mod.FS.mount(mod.FS.filesystems.WORKERFS,{files},dir);
 try{const f=new h5.File(dir+'/'+file.name,'r');mounts.push({dir,file:f});return f}catch(e){try{mod.FS.unmount(dir)}catch(_){}throw Error('Cannot open '+file.name+': '+(e.message||String(e)))}
}
function listImages(f){
 const result=[];let group;try{group=f.get('/entry/data')}catch(_){}
 if(!group||typeof group.keys!=='function')throw Error('No /entry/data group found. Choose the detector data file. For a linked master, the required source data files must also be supplied.');
 for(const key of group.keys()){try{const d=group.get(key),shape=d?.shape;if(shape&&(shape.length===2||shape.length===3)&&shape.every(n=>Number.isSafeInteger(n)&&n>0)){const dtype=typeof d.dtype==='string'?d.dtype:String(d.dtype||'unknown');result.push({path:'/entry/data/'+key,shape:Array.from(shape),dtype});}}catch(_) {}}
 if(!result.length)throw Error('No readable 2D image or 3D frame dataset was found under /entry/data.');return result;
}
function selected(f,path){
 if(typeof path!=='string'||!path.startsWith('/entry/data/'))throw Error('Choose an image dataset from /entry/data.');
 const d=f.get(path),s=d?.shape;if(!s||!(s.length===2||s.length===3)||!s.every(n=>Number.isSafeInteger(n)&&n>0))throw Error('Selected dataset is not a supported 2D image or 3D frame stack.');
 const height=s.at(-2),width=s.at(-1),frames=s.length===2?1:s[0];if(!Number.isSafeInteger(width*height)||width*height>100000000)throw Error('Image dimensions are too large to process safely in this browser.');return {d,shape:Array.from(s),height,width,frames};
}
function frameAt(d,index,n){
 if(!Number.isSafeInteger(index)||index<0||index>=d.frames)throw Error('Frame index '+index+' is outside the dataset.');
 let a;try{a=d.shape.length===2?d.d.value:d.d.slice([[index,index+1],[],[]]);}catch(e){throw Error('Could not decode frame '+index+': '+(e.message||String(e)))}
 if(!a||a.length!==n||!ArrayBuffer.isView(a)||a instanceof BigInt64Array||a instanceof BigUint64Array)throw Error('Unsupported frame data type or shape. The input must contain a numeric 2D frame.');return a;
}
function exampleMarker(v){return v===-2147483648||v===2147483646||v===2147483647;}
function valid(v,exclude,invalidValue,saturationThreshold){return Number.isFinite(v)&&(!exclude||(v!==-2147483648&&v!==2147483646&&v!==2147483647))&&(invalidValue==null||v!==invalidValue)&&(saturationThreshold==null||v<saturationThreshold);}
function pairNames(fallback,operation){const base=(fallback||'detector').replace(/\.h(?:df)?5$/i,'').replace(/(?:_data_\d+|_master)$/i,'').replace(/[^a-zA-Z0-9_.-]+/g,'_').slice(0,100) || 'detector';const stem=base+'_'+operation;return {data:stem+'_data_000001.h5',master:stem+'_master.h5'};}

// h5wasm exposes dataset creation but not H5Ocopy. Copy representable datasets,
// groups and attributes recursively; reject unsupported types rather than silently
// producing a master with missing or invalid metadata.
function metadataDtype(item,path){
 const t=item.metadata?.type, types=mod.H5T_class_t;
 if(!types||![types.H5T_INTEGER.value,types.H5T_FLOAT.value,types.H5T_STRING.value].includes(t))throw Error('Unsupported HDF5 metadata type at '+path+'. Cannot make a complete copy of this master.');
 const dtype=item.dtype;
 if(typeof dtype!=='string'||dtype.startsWith('>'))throw Error('Unsupported HDF5 metadata data type at '+path+'. Cannot make a complete copy of this master.');
 if(item.shape==null)throw Error('Unsupported null HDF5 dataspace at '+path+'. Cannot make a complete copy of this master.');
 return dtype;
}
function copyAttrs(source,dest,path){
 for(const name of Object.keys(source.attrs)){
  const attr=source.attrs[name], dtype=metadataDtype(attr,path+'@'+name), value=attr.value;
  if(value==null)throw Error('Cannot read attribute '+path+'@'+name+'.');
  try{dest.create_attribute(name,value,attr.shape,dtype)}catch(e){throw Error('Could not copy attribute '+path+'@'+name+': '+(e.message||String(e)));}
 }
}
function copyGroup(source,dest,path,depth){
 if(depth>100)throw Error('Master metadata group nesting is too deep or contains cyclic links at '+path+'.');
 copyAttrs(source,dest,path);
 for(const name of source.keys()){
  const childPath=path+'/'+name;
  // Valid soft/external links can otherwise be followed silently by get().
  const soft=typeof source.get_link==='function'?source.get_link(childPath):null, external=typeof source.get_external_link==='function'?source.get_external_link(childPath):null;
  if(soft!=null||external?.filename)throw Error('Unsupported soft or external link at '+childPath+'. Cannot make a complete copy of this master.');
  const child=source.get(name);
  if(!child)throw Error('Cannot read master metadata '+childPath+'.');
  try{
   if(child.type==='Group'){const g=dest.create_group(name);copyGroup(child,g,childPath,depth+1);}
   else if(child.type==='Dataset'){
    const dtype=metadataDtype(child,childPath), value=child.value;
    if(value==null)throw Error('Cannot read its data.');
    const out=dest.create_dataset({name,data:value,shape:child.shape,dtype});copyAttrs(child,out,childPath);
   }else throw Error('Unsupported link or HDF5 object type '+child.type+'.');
  }catch(e){throw Error('Could not copy '+childPath+': '+(e.message||String(e)));}
 }
}
function readQuantity(f,paths){
 if(!f)return null;
 for(const path of paths)try{const d=f.get(path),v=d?.value,raw=typeof v==='number'?v:v?.[0];if(raw==null||!Number.isFinite(Number(raw)))continue;let unit=d.attrs?.units?.value??d.attrs?.unit?.value??null;if(Array.isArray(unit))unit=unit[0]??null;return {value:Number(raw),unit:typeof unit==='string'?unit:null};}catch(_){}
 return null;
}
function normalized(q,kind){
 if(!q||!q.unit)return null;
 const u=q.unit.trim().toLowerCase().replace(/μ/g,'µ').replace(/å/g,'angstrom');
 const factors=kind==='wavelength'?{m:1,metre:1,meter:1,nm:1e-9,angstrom:1e-10,'a':1e-10,pm:1e-12}:{m:1,metre:1,meter:1,mm:1e-3,cm:1e-2,µm:1e-6,um:1e-6,nm:1e-9};
 return Object.hasOwn(factors,u)?q.value*factors[u]:null;
}
function compareMasters(a,b){
 if(!a||!b)return [];
 const specs=[['pixel size X',['/entry/instrument/detector/x_pixel_size'],'length'],['pixel size Y',['/entry/instrument/detector/y_pixel_size'],'length'],['wavelength',['/entry/instrument/beam/incident_wavelength','/entry/sample/beam/incident_wavelength'],'wavelength'],['detector distance',['/entry/instrument/detector/detector_distance'],'length']], notes=[];
 for(const [label,paths,kind] of specs){
  const x=readQuantity(a,paths),y=readQuantity(b,paths);if(!x||!y){notes.push(label+' unavailable in one or both masters');continue;}
  const p=normalized(x,kind),q=normalized(y,kind);
  if(p!==null&&q!==null){if(Math.abs(p-q)>Math.max(Math.abs(p),Math.abs(q),1e-30)*1e-6)notes.push(label+' differs (A: '+x.value+' '+x.unit+'; B: '+y.value+' '+y.unit+')');}
  else if(x.unit===y.unit&&x.unit!==null){if(Math.abs(x.value-y.value)>Math.max(Math.abs(x.value),Math.abs(y.value),1e-30)*1e-6)notes.push(label+' differs (A: '+x.value+' '+x.unit+'; B: '+y.value+' '+y.unit+')');}
  else notes.push(label+' could not be compared because units are missing or unrecognised');
 }
 return notes;
}
async function inspect(m){
 await initialize();closeMounts();const A=openSlot(m.fileA,'a',m.extraA),B=m.fileB?openSlot(m.fileB,'b',m.extraB):null;
 const datasetsA=listImages(A),datasetsB=B?listImages(B):[];postMessage({type:'inspected',datasetsA,datasetsB});
}
async function run(m){
 await initialize();closeMounts();const op=m.op;if(!['average','sum','subtract'].includes(op))throw Error('Choose sum, average or subtraction.');
 const fa=openSlot(m.fileA,'a',m.extraA),fb=op==='subtract'?openSlot(m.fileB,'b',m.extraB):null;
 const a=selected(fa,m.pathA),b=fb?selected(fb,m.pathB):null;
 const ma=m.masterA?openSlot(m.masterA,'master_a'):null,mb=op==='subtract'&&m.masterB?openSlot(m.masterB,'master_b'):null;
 const n=a.width*a.height,exclude=!!m.excludeSentinels;const invalidValue=m.extraInvalidValue==null?null:Number(m.extraInvalidValue), saturationThreshold=m.saturationThreshold==null?null:Number(m.saturationThreshold);if((invalidValue!==null&&!Number.isFinite(invalidValue))||(saturationThreshold!==null&&!Number.isFinite(saturationThreshold)))throw Error('Invalid extra error value or saturation threshold.');let result,counts;
 const inputA={file:m.fileA.name,dataset:m.pathA,shape:a.shape,dtype:String(a.d.dtype||'unknown')};let metadata={schema:'jungfrau-explorer-derived-frame-v1',operation:op,created_utc:new Date().toISOString(),inputs:[inputA],invalid_policy:{non_finite:'exclude',example_detector_markers_excluded:exclude,example_marker_values:exclude?[-2147483648,2147483646,2147483647]:[],extra_invalid_value:invalidValue,saturation_threshold_at_or_above:saturationThreshold,masked_pixels:'not applied'},precision:'float64',convention:'zero-based inclusive frame indices',units:'same stored units as source; no detector corrections applied',note:ma?'Instrument and sample metadata are copied from A’s master where supported. Original acquisition metadata may not describe the processed frame; drawn masks are not applied.':'Derived standalone image; detector master-file geometry, calibrations and acquisition metadata are not copied.'};
 const masterComparison=compareMasters(ma,mb);if(mb&&!ma)masterComparison.push('A master not supplied; pixel size, wavelength and distance cannot be compared');if(ma)metadata.source_master_a=m.masterA.name;if(mb)metadata.source_master_b=m.masterB.name;if(masterComparison.length)metadata.master_comparison_notes=masterComparison;
 let markersEncountered=0,unexcludedMarkers=0;
 if(op==='subtract'){
  if(b.width!==a.width||b.height!==a.height)throw Error('The selected frames have different image dimensions; subtraction requires identical shapes.');
  const ia=Number(m.indexA),ib=Number(m.indexB);const aa=Float64Array.from(frameAt(a,ia,n)),bb=frameAt(b,ib,n);result=new Float64Array(n);counts=new Uint32Array(n);
  for(let i=0;i<n;i++){let x=Number(aa[i]),y=Number(bb[i]);if(exampleMarker(x)){markersEncountered++;if(valid(x,exclude,invalidValue,saturationThreshold))unexcludedMarkers++;}if(exampleMarker(y)){markersEncountered++;if(valid(y,exclude,invalidValue,saturationThreshold))unexcludedMarkers++;}if(valid(x,exclude,invalidValue,saturationThreshold)&&valid(y,exclude,invalidValue,saturationThreshold)){result[i]=x-y;counts[i]=2;}else result[i]=NaN;}
  metadata.inputs[0].frame=ia;metadata.inputs.push({file:m.fileB.name,dataset:m.pathB,shape:b.shape,dtype:String(b.d.dtype||'unknown'),frame:ib});metadata.expression='A - B';metadata.valid_count_definition='2 if both input values are valid, otherwise 0';postMessage({type:'progress',done:2,total:2});
 }else{
  const start=Number(m.start),end=Number(m.end);if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>=a.frames)throw Error('Enter an inclusive start/end range within the selected dataset.');
  const total=end-start+1;if(total>4294967295)throw Error('This range exceeds the supported per-pixel count limit.');result=new Float64Array(n);counts=new Uint32Array(n);let last=0;
  for(let k=start;k<=end;k++){
   const aFrame=frameAt(a,k,n);for(let i=0;i<n;i++){const value=Number(aFrame[i]);if(exampleMarker(value)){markersEncountered++;if(valid(value,exclude,invalidValue,saturationThreshold))unexcludedMarkers++;}if(valid(value,exclude,invalidValue,saturationThreshold)){result[i]+=value;counts[i]++;}}
   const done=k-start+1, now=Date.now();if(done===1||done===total||now-last>=200){postMessage({type:'progress',done,total});last=now;}
  }
  for(let i=0;i<n;i++){if(!counts[i])result[i]=NaN;else if(op==='average')result[i]/=counts[i];}
  metadata.inputs[0].start=start;metadata.inputs[0].end=end;metadata.frames_requested=total;metadata.valid_count_definition='number of contributing finite, non-excluded input values per pixel';
 }
 metadata.example_markers_observed=markersEncountered;metadata.example_markers_included=unexcludedMarkers;
 postMessage({type:'progress',done:op==='subtract'?2:(m.end-m.start+1),total:op==='subtract'?2:(m.end-m.start+1),stage:'Saving HDF5'});
 const names=pairNames(m.fileA.name,op);metadata.output_data_file=names.data;metadata.output_master_file=names.master;metadata.output_frame_shape=[1,a.height,a.width];const path='/derived_result.h5',masterPath='/derived_master.h5';let out, master;
 try{
  try{mod.FS.unlink(path)}catch(_){}
  out=new h5.File(path,'w');out.create_group('entry');const entry=out.get('/entry');entry.create_group('data');entry.create_group('processing');const dg=out.get('/entry/data'),proc=out.get('/entry/processing');
  dg.create_dataset({name:'data',data:result,shape:[1,a.height,a.width]});
  proc.create_dataset({name:'valid_count',data:counts,shape:[a.height,a.width]});
  proc.create_attribute('description_json',JSON.stringify(metadata));out.close();out=null;
  const bytes=mod.FS.readFile(path);if(bytes.length<8||bytes[0]!==137||bytes[1]!==72||bytes[2]!==68||bytes[3]!==70)throw Error('Output data did not have the expected HDF5 signature.');
  // Add source instrument/sample groups while retaining the new data link and provenance.
  try{mod.FS.unlink(masterPath)}catch(_){}
  master=new h5.File(masterPath,'w');master.create_group('entry');const me=master.get('/entry');me.create_group('data');me.create_group('processing');
  const md=master.get('/entry/data'),mp=master.get('/entry/processing');
  if(ma)for(const name of ['instrument','sample']){const sourcePath='/entry/'+name,soft=ma.get_link(sourcePath),external=ma.get_external_link(sourcePath);if(soft!=null||external?.filename)throw Error('Unsupported soft or external link at '+sourcePath+'. Cannot make a complete copy of this master.');const source=ma.get(sourcePath);if(source){if(source.type!=='Group')throw Error('Source /entry/'+name+' is not a group.');copyGroup(source,me.create_group(name),'/entry/'+name,0);}}
  const linkStatus=md.create_external_link(names.data,'/entry/data/data','data_000001');
  if(typeof linkStatus==='number' && linkStatus<0)throw Error('Could not create the external link in the derived master file.');
  mp.create_attribute('description_json',JSON.stringify(metadata));
  master.close();master=null;
  const masterBytes=mod.FS.readFile(masterPath);if(masterBytes.length<8||masterBytes[0]!==137||masterBytes[1]!==72||masterBytes[2]!==68||masterBytes[3]!==70)throw Error('Output master did not have the expected HDF5 signature.');
  try{mod.FS.unlink(path)}catch(_){}try{mod.FS.unlink(masterPath)}catch(_){}
  postMessage({type:'complete',bytes,masterBytes,frame:result,width:a.width,height:a.height,validCount:counts,markersEncountered,unexcludedMarkers,fileName:names.data,masterFileName:names.master,metadataNote:masterComparison.length?'Master comparison: '+masterComparison.join('; ')+'.':''},[bytes.buffer,masterBytes.buffer,result.buffer,counts.buffer]);
 }finally{if(out)try{out.close()}catch(_){}if(master)try{master.close()}catch(_){}closeMounts();}
}
if(typeof self!=='undefined')self.onmessage=async e=>{let m=e.data||{};try{if(m.type==='inspect')await inspect(m);else if(m.type==='run')await run(m);else throw Error('Unknown processing request.')}catch(err){postMessage({type:'error',message:err.message||String(err)});try{closeMounts()}catch(_){}}};
