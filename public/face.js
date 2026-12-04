'use strict';

async function makeFaceTracker(video) {
  const file = await fetch('/vendor/facefinder');
  if (!file.ok) throw new Error('Модель слежения недоступна.');
  const detect = pico.unpack_cascade(new Uint8Array(await file.arrayBuffer()));
  const capture = document.createElement('canvas');
  const context = capture.getContext('2d', { willReadFrequently: true });
  let gray = new Uint8Array(0);
  return () => {
    if (video.readyState < 2) return null;
    const width = 240;
    const height = Math.round(width * video.videoHeight / video.videoWidth);
    if (capture.width !== width || capture.height !== height) {
      capture.width = width;
      capture.height = height;
      gray = new Uint8Array(width * height);
    }
    context.drawImage(video, 0, 0, width, height);
    const rgba = context.getImageData(0, 0, width, height).data;
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = (rgba[p] * 2 + rgba[p + 1] * 7 + rgba[p + 2]) / 10;
    }
    const faces = pico.cluster_detections(pico.run_cascade({
      pixels: gray, ncols: width, nrows: height, ldim: width,
    }, detect, { minsize: 40, maxsize: Math.min(width, height), shiftfactor: 0.1, scalefactor: 1.15 }), 0.2);
    const face = faces.reduce((best, item) => item[3] > (best?.[3] ?? 8) ? item : best, null);
    return face ? { x: (0.5 - face[1] / width) * 3, y: (face[0] / height - 0.5) * 3 } : null;
  };
}
