/**
 * pdf.js's worker with one change. Chrome decodes a photo or a scan to a video frame, and one that goes from a worker to the page stays
 * in memory until the phone is nearly out of it: 9 to 35 MB for every page that was read. An image bitmap is gone when it is closed.
 */
import "pdfjs-dist/legacy/build/pdf.worker.min.mjs";

if (typeof ImageDecoder !== "undefined") {
  const decode = ImageDecoder.prototype.decode;
  ImageDecoder.prototype.decode = async function (options) {
    const { image: frame, complete } = await decode.call(this, options);
    const image = await createImageBitmap(frame);
    frame.close();
    return { image: image as unknown as VideoFrame, complete };
  };
}
