const MAX_FULL_WIDTH = 1400;
const MAX_THUMB_WIDTH = 420;

export function supportsLiveCamera() {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

export async function startCameraStream(videoEl, facingMode = 'environment') {
  if (!supportsLiveCamera()) {
    throw new Error('Live camera preview is unavailable in this browser context.');
  }

  const constraints = {
    audio: false,
    video: {
      facingMode: { ideal: facingMode },
      width: { ideal: 1920 },
      height: { ideal: 1080 }
    }
  };

  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  videoEl.srcObject = stream;
  await videoEl.play();

  const [track] = stream.getVideoTracks();
  let hasTorch = false;
  if (track && typeof track.getCapabilities === 'function') {
    const caps = track.getCapabilities();
    hasTorch = Boolean(caps && caps.torch);
  }

  return { stream, track, hasTorch };
}

export function stopCameraStream(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

export async function setTorchEnabled(track, enabled) {
  if (!track || typeof track.applyConstraints !== 'function') return false;
  try {
    await track.applyConstraints({ advanced: [{ torch: enabled }] });
    return true;
  } catch {
    return false;
  }
}

function encodeCanvasPair(sourceCanvas) {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  const fullScale = Math.min(1, MAX_FULL_WIDTH / srcW);
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = Math.max(1, Math.round(srcW * fullScale));
  fullCanvas.height = Math.max(1, Math.round(srcH * fullScale));
  const fullCtx = fullCanvas.getContext('2d');
  fullCtx.drawImage(sourceCanvas, 0, 0, fullCanvas.width, fullCanvas.height);

  const thumbScale = Math.min(1, MAX_THUMB_WIDTH / srcW);
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(srcW * thumbScale));
  thumbCanvas.height = Math.max(1, Math.round(srcH * thumbScale));
  const thumbCtx = thumbCanvas.getContext('2d');
  thumbCtx.drawImage(sourceCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);

  return {
    fullImage: fullCanvas.toDataURL('image/jpeg', 0.88),
    thumbImage: thumbCanvas.toDataURL('image/jpeg', 0.78)
  };
}

/**
 * Captures the video frame, cropping to the visible card guide frame while
 * accounting for object-fit: cover scaling on the <video> element.
 */
export function captureFrameFromVideo(videoEl, guideEl) {
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  if (!vw || !vh) {
    throw new Error('Camera video is not ready yet.');
  }

  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;

  if (guideEl) {
    const vRect = videoEl.getBoundingClientRect();
    const gRect = guideEl.getBoundingClientRect();

    if (vRect.width > 0 && vRect.height > 0 && gRect.width > 0 && gRect.height > 0) {
      const scale = Math.max(vRect.width / vw, vRect.height / vh);
      const renderedW = vw * scale;
      const renderedH = vh * scale;
      const offsetX = (vRect.width - renderedW) / 2;
      const offsetY = (vRect.height - renderedH) / 2;

      const relLeft = gRect.left - vRect.left - offsetX;
      const relTop = gRect.top - vRect.top - offsetY;

      sx = Math.max(0, Math.round(relLeft / scale));
      sy = Math.max(0, Math.round(relTop / scale));
      sw = Math.min(vw - sx, Math.round(gRect.width / scale));
      sh = Math.min(vh - sy, Math.round(gRect.height / scale));
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, sw);
  canvas.height = Math.max(1, sh);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  return encodeCanvasPair(canvas);
}

export async function processImageFile(file) {
  if (!file) throw new Error('No image selected.');

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return encodeCanvasPair(canvas);
    } catch {
      // Fall through to Image loader
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not read the selected image.'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return encodeCanvasPair(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function rotateDataUrl90(dataUrl) {
  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not rotate image.'));
    image.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalHeight || img.height;
  canvas.height = img.naturalWidth || img.width;
  const ctx = canvas.getContext('2d');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);

  return encodeCanvasPair(canvas);
}
