// Metadata helpers. Stored values are not calibrated or converted.
window.FrameMetadata = {
  quantity(q) {
    if (!q || !Number.isFinite(q.value)) return 'Not available';
    return `${Number(q.value).toPrecision(6).replace(/\.?0+$/, '')}${q.unit ? ' ' + q.unit : ' (unit not provided)'}`;
  },
  // Count matching categories independently: one pixel may match several.
  stats(pixels, mask, settings={}) {
    let total=0, valid=0, zero=0, masked=0;
    const counts={negative:0,hot:0,saturated:0,range:0,bad:0,nonfinite:0};
    for(let i=0;i<pixels.length;i++) {
      const v=pixels[i], finite=Number.isFinite(v);
      if(finite&&v===0) zero++;
      if(mask && mask[i]) masked++; else if(finite){total+=v;valid++;}
      if(!finite) counts.nonfinite++;
      if(finite&&!settings.exempt?.[i]&&settings.negative&&v<0) counts.negative++;
      if(finite&&!settings.exempt?.[i]&&settings.hotOn&&v>=settings.hot) counts.hot++;
      if(finite&&settings.saturatedOn&&v>=settings.saturated) counts.saturated++;
      if(finite&&!settings.exempt?.[i]&&settings.rangeOn&&v>=settings.lower&&v<=settings.upper) counts.range++;
      if(settings.badOn&&settings.badMask && settings.badMask[i]) counts.bad++;
    }
    return {total,valid,zero,masked,counts};
  }
};
