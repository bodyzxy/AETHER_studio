/**
 * Extracts evenly spaced filmstrip thumbnails from a local video URL
 * using a dedicated offscreen <video> element so live playback is never interrupted.
 */
export async function extractVideoThumbnails(
  videoUrl: string,
  durationSec: number,
  frameCount = 16,
): Promise<string[]> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.src = videoUrl;
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';

    const thumbs: string[] = [];
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 54;
    const ctx = canvas.getContext('2d');

    let index = 0;
    const safeDur = Math.max(0.5, durationSec);

    const captureNext = () => {
      if (index >= frameCount) {
        video.src = '';
        resolve(thumbs);
        return;
      }
      const targetTime = Math.min(safeDur - 0.05, (index / Math.max(1, frameCount - 1)) * safeDur);
      video.currentTime = Math.max(0, targetTime);
    };

    video.onloadeddata = () => {
      captureNext();
    };

    video.onseeked = () => {
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        try {
          thumbs.push(canvas.toDataURL('image/jpeg', 0.6));
        } catch {
          // Ignore tainted canvas
        }
      }
      index += 1;
      captureNext();
    };

    video.onerror = () => {
      resolve(thumbs);
    };
  });
}
