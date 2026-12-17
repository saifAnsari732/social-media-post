export function instagramImageFix(mime,{ width,height,bytes } = {}) {
  if (!mime?.startsWith("image/")) return null;
  const ratio = width > 0 && height > 0 ? width/height : null;
  if (ratio !== null && ratio < 0.8) return { widthUnits:4,heightUnits:5 };
  if (ratio !== null && ratio > 1.91) return { widthUnits:19,heightUnits:10 };
  if (mime !== "image/jpeg" || bytes > 8_000_000) return { widthUnits:0,heightUnits:0 };
  return null;
}

export function cropImageGeometry(width,height,{ widthUnits,heightUnits },position = 50) {
  if (![width,height].every(value=>Number.isSafeInteger(value) && value > 0) ||
      ![[0,0],[4,5],[19,10]].some(([w,h])=>w === widthUnits && h === heightUnits)) return null;
  const scale = widthUnits ? Math.floor(Math.min(width/widthUnits,height/heightUnits)) : null;
  if (scale === 0) return null;
  const sourceWidth = scale ? scale*widthUnits : width;
  const sourceHeight = scale ? scale*heightUnits : height;
  const fraction = Number.isFinite(position) ? Math.min(100,Math.max(0,position))/100 : 0.5;
  const ceiling = Math.min(1,1440/sourceWidth,1800/sourceHeight);
  const outputUnits = scale ? Math.floor(scale*ceiling) : null;
  if (outputUnits === 0) return null;
  return {
    x:Math.round((width-sourceWidth)*fraction),y:Math.round((height-sourceHeight)*fraction),sourceWidth,sourceHeight,
    width:outputUnits ? outputUnits*widthUnits : Math.max(1,Math.floor(sourceWidth*ceiling)),
    height:outputUnits ? outputUnits*heightUnits : Math.max(1,Math.floor(sourceHeight*ceiling))
  };
}
