/**
 * Extracts evenly spaced filmstrip thumbnails from a local video URL
 * using a dedicated offscreen <video> element so live playback is never interrupted.
 */
export async function extractVideoThumbnails(
  videoUrl: string,
  durationSec: number,
  frameCount = 12,
): Promise<string[]> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.src = videoUrl;
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';

    const thumbs: string[] = [];
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 45;
    const ctx = canvas.getContext('2d');

    let index = 0;
    let settled = false;
    const safeDur = Math.max(0.5, durationSec);

    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeAttribute('src');
      video.load();
      resolve(thumbs);
    };

    const captureNext = () => {
      if (settled || index >= frameCount) {
        finish();
        return;
      }
      const targetTime = Math.min(safeDur - 0.05, (index / Math.max(1, frameCount - 1)) * safeDur);
      video.currentTime = Math.max(0, targetTime);
    };

    video.onloadeddata = () => {
      // Defer slightly so active viewport decode takes priority
      window.setTimeout(captureNext, 24);
    };

    video.onseeked = () => {
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        try {
          thumbs.push(canvas.toDataURL('image/jpeg', 0.55));
        } catch {
          // Ignore tainted canvas
        }
      }
      index += 1;
      // Yield between seeks to avoid freezing playback/UI main thread
      window.setTimeout(captureNext, 16);
    };

    video.onerror = finish;
    window.setTimeout(finish, 8000);
  });
}
