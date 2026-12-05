// All detector data remain in the browser worker; only decoder modules are fetched.
let f, h5wasm, installPlugins, mod;
// The viewer converts frames to float64, so retain the integer marker for the
// original typed data separately. Float images have no integer maximum marker.
function integerMaximum(v){switch(Object.prototype.toString.call(v)){case '[object Uint8Array]':case '[object Uint8ClampedArray]':return 255;case '[object Int8Array]':return 127;case '[object Uint16Array]':return 65535;case '[object Int16Array]':return 32767;case '[object Uint32Array]':return 4294967295;case '[object Int32Array]':return 2147483647;case '[object BigUint64Array]':return Number(18446744073709551615n);case '[object BigInt64Array]':return Number(9223372036854775807n);default:return null}}
async function initReader() {
  if (mod) return;
  try {
    const [h5, plugins] = await Promise.all([
      import('https://cdn.jsdelivr.net/npm/h5wasm@0.10.3/dist/esm/hdf5_hl.js'),
      import('https://cdn.jsdelivr.net/npm/h5wasm-plugins@0.3.0/index.mjs')
    ]);
    h5wasm = h5.default;
    installPlugins = plugins.install_plugins;
  } catch (err) {
    throw new Error('Could not download the HDF5 decoder. Check your internet connection or whether your network blocks jsDelivr. '+(err.message || String(err)));
  }
  mod = await h5wasm.ready;
  await installPlugins(mod, ['bshuf']);
  const pluginPath=mod.get_plugin_search_paths()[0]+'/libH5Zbshuf.so';
  const bytes=mod.FS.readFile(pluginPath);
  if (bytes.length < 4 || bytes[0]!==0 || bytes[1]!==97 || bytes[2]!==115 || bytes[3]!==109) {
    throw new Error('The Bitshuffle decoder did not download correctly. Check access to jsDelivr and reload the site.');
  }
}
onmessage = async e => {
 let stage = e.data.type === 'open' ? 'Initialising the HDF5 reader' : 'Reading the frame';
 try {
  if(e.data.type==='open') {
   const {dataFile, masterFile} = e.data;
   await initReader();
   stage = 'Opening the selected files';
   mod.FS.mkdir('/input');
   const files = masterFile ? [dataFile, masterFile] : [dataFile];
   mod.FS.mount(mod.FS.filesystems.WORKERFS,{files},'/input');
   let metadata = {supplied: !!masterFile, beamX:null, beamY:null, maskFound:false, badMask:null, maskWidth:null, maskHeight:null, maskError:null, saturationValue:null, error:null};
   if(masterFile){
    let master;
    try {
     master = new h5wasm.File('/input/'+masterFile.name,'r');
     const readNumber = path => { try {const v=master.get(path)?.value; const x=typeof v==='number'?v:v?.[0]; return x != null && Number.isFinite(Number(x)) ? Number(x) : null;} catch (_) { return null;} };
     // Preserve values and their declared HDF5 units verbatim. Missing units are unknown.
     const readQuantity = paths => {
      for (const path of paths) {
       try {
        const d=master.get(path); if(!d) continue;
        const value=d.value; const scalar=typeof value==='number'?value:value?.[0];
        if(scalar==null || !Number.isFinite(Number(scalar))) continue;
        let unit=d.attrs?.units?.value ?? d.attrs?.unit?.value ?? null;
        if(Array.isArray(unit)) unit=unit[0] ?? null;
        if(typeof unit!=='string') unit=null;
        return {value:Number(scalar),unit,path};
       } catch (_) {}
      }
      return null;
     };
     metadata.quantities={
       pixelX:readQuantity(['/entry/instrument/detector/x_pixel_size']),
       pixelY:readQuantity(['/entry/instrument/detector/y_pixel_size']),
       countTime:readQuantity(['/entry/instrument/detector/count_time']),
       frameTime:readQuantity(['/entry/instrument/detector/frame_time']),
       distance:readQuantity(['/entry/instrument/detector/detector_distance']),
       wavelength:readQuantity(['/entry/instrument/beam/incident_wavelength','/entry/sample/beam/incident_wavelength'])
     };
     metadata.beamX=readNumber('/entry/instrument/detector/beam_center_x');
     metadata.beamY=readNumber('/entry/instrument/detector/beam_center_y');
     for (const path of ['/entry/instrument/detector/saturation_value','/entry/instrument/detector/detectorSpecific/saturation_value']) {
      const v=readNumber(path); if(v!==null){metadata.saturationValue=v; break;}
     }
     for(const p of ['/entry/instrument/detector/pixel_mask','/entry/instrument/detector/detectorSpecific/pixel_mask']) {
      try {
       const d=master.get(p); if(!d || !d.shape || d.shape.length!==2) continue;
       metadata.maskFound=true;
       const data=d.value; const count=d.shape[0]*d.shape[1];
       if(!data || data.length!==count) throw new Error('Detector mask has an unsupported format.');
       metadata.badMask=Uint8Array.from(data, value=>value!==0 ? 1 : 0);
       metadata.maskHeight=d.shape[0]; metadata.maskWidth=d.shape[1]; metadata.maskError=null; break;
      } catch(error) { metadata.maskError=error.message || String(error); }
     }
    } catch(error) { metadata.error=error.message || String(error); }
    finally { if(master) master.close(); }
   }
   stage = 'Opening the data file';
   f=new h5wasm.File('/input/'+dataFile.name,'r');
   stage = 'Finding image datasets in the data file';
   const group=f.get('/entry/data');
   if(!group || typeof group.keys!=='function') throw new Error('No /entry/data group found. Select the detector data file, not a master file.');
   const datasets=[];
   for(const key of group.keys()) { try {let d=group.get(key);if(d&&d.shape&&(d.shape.length===2||d.shape.length===3))datasets.push({path:'/entry/data/'+key,shape:d.shape});}catch(_){} }
   if(!datasets.length) throw new Error('No 2D or 3D image dataset found under /entry/data.');
   const transfer=metadata.badMask ? [metadata.badMask.buffer] : [];
   postMessage({type:'opened',filename:dataFile.name,datasets,metadata}, transfer);
  } else if(e.data.type==='frame') {
   if(!f) throw new Error('No data file is open.');
   const d=f.get(e.data.path), shape=d.shape;
   const v=shape.length===2?d.value:d.slice([[e.data.index,e.data.index+1],[],[]]);
   if(!v || typeof v.length!=='number' || v.length!==shape[shape.length-1]*shape[shape.length-2]) throw new Error('The frame could not be decoded. The file compression or layout may be unsupported.');
   const data=Float64Array.from(v),integerMax=integerMaximum(v);postMessage({type:'frame',requestId:e.data.requestId,index:e.data.index,path:e.data.path,width:shape.at(-1),height:shape.at(-2),data,integerMaximum:integerMax},[data.buffer]);
  }
 } catch(err) {postMessage({type:'error',requestId:e.data.type==='frame'?e.data.requestId:null,message:stage+': '+(err.message||String(err))});}
};
