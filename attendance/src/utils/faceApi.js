// Thin wrapper around face-api.js (@vladmandic/face-api). The library and its
// model weights (~7 MB, served from /models/face-api) are only loaded when a
// face screen is opened, so the rest of the app stays light.

const MODEL_URL = `${import.meta.env.BASE_URL || "/"}models/face-api`.replace(/\/{2,}/g, "/");

export const DESCRIPTOR_LENGTH = 128;
export const ENROLL_SAMPLE_COUNT = 3;
// Must be at least as strict as the server (FACE_MATCH_THRESHOLD, default 0.5);
// used only to catch inconsistent enrollment samples before submitting.
export const CLIENT_SAMPLE_CONSISTENCY = 0.55;

let loaderPromise = null;

export class FaceCaptureError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const loadFaceApi = () => {
  if (!loaderPromise) {
    loaderPromise = (async () => {
      const faceapi = await import("@vladmandic/face-api");
      await faceapi.tf.ready();
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
      ]);
      return faceapi;
    })().catch((error) => {
      loaderPromise = null;
      throw error;
    });
  }

  return loaderPromise;
};

const detectorOptions = (faceapi, inputSize = 416) => new faceapi.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.5 });

const isVideoReady = (video) => video && video.readyState >= 2 && video.videoWidth > 0;

/** Cheap detection (no descriptor) for live on-screen guidance. */
export const quickDetect = async (video) => {
  if (!isVideoReady(video)) return { count: 0 };
  const faceapi = await loadFaceApi();
  const detections = await faceapi.detectAllFaces(video, detectorOptions(faceapi, 224));
  const main = detections[0];

  return {
    count: detections.length,
    score: main?.score || 0,
    box: main ? {
      x: main.box.x / video.videoWidth,
      y: main.box.y / video.videoHeight,
      width: main.box.width / video.videoWidth,
      height: main.box.height / video.videoHeight
    } : null
  };
};

const snapshotOf = (video) => {
  const canvas = document.createElement("canvas");
  const width = 240;
  canvas.width = width;
  canvas.height = Math.round((video.videoHeight / video.videoWidth) * width) || 180;
  const context = canvas.getContext("2d");
  // Mirror so the thumbnail matches the selfie preview.
  context.translate(canvas.width, 0);
  context.scale(-1, 1);
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8);
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Captures a face descriptor from the camera. Collects a few good frames and
 * averages them for a more stable result. Throws FaceCaptureError when no
 * single, clear face is visible.
 */
export const captureFaceDescriptor = async (video, { frames = 3, timeoutMs = 4500 } = {}) => {
  if (!isVideoReady(video)) {
    throw new FaceCaptureError("CAMERA_NOT_READY", "Camera is not ready yet.");
  }

  const faceapi = await loadFaceApi();
  const startedAt = Date.now();
  const descriptors = [];
  let snapshot = null;
  let lastProblem = new FaceCaptureError("NO_FACE", "No face detected. Center your face in the frame.");

  while (descriptors.length < frames && Date.now() - startedAt < timeoutMs) {
    const results = await faceapi
      .detectAllFaces(video, detectorOptions(faceapi))
      .withFaceLandmarks()
      .withFaceDescriptors();

    if (results.length > 1) {
      lastProblem = new FaceCaptureError("MULTIPLE_FACES", "More than one face detected. Only one person should be in the frame.");
      descriptors.length = 0;
    } else if (results.length === 1) {
      const [result] = results;
      const relativeWidth = result.detection.box.width / video.videoWidth;

      if (relativeWidth < 0.18) {
        lastProblem = new FaceCaptureError("TOO_FAR", "Move closer to the camera.");
      } else if (result.detection.score < 0.6) {
        lastProblem = new FaceCaptureError("LOW_QUALITY", "Face is not clear. Improve the lighting and look at the camera.");
      } else {
        descriptors.push(Array.from(result.descriptor));
        if (!snapshot) snapshot = snapshotOf(video);
      }
    }

    if (descriptors.length < frames) await wait(120);
  }

  if (descriptors.length === 0) {
    throw lastProblem;
  }

  const descriptor = Array.from({ length: DESCRIPTOR_LENGTH }, (_, index) => (
    descriptors.reduce((sum, item) => sum + item[index], 0) / descriptors.length
  ));

  return { descriptor, snapshot };
};

export const euclideanDistance = (left, right) => Math.sqrt(left.reduce((sum, value, index) => sum + (value - right[index]) ** 2, 0));

/** Friendly text for getUserMedia failures. */
export const describeCameraError = (error) => {
  if (!window.isSecureContext) {
    return "The camera only works over HTTPS or on localhost. Open the system using a secure address.";
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return "This browser does not support camera access. Try the latest Chrome, Edge, Firefox or Safari.";
  }
  switch (error?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera permission was denied. Allow camera access in your browser settings, then try again.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No camera was found on this device.";
    case "NotReadableError":
      return "The camera is being used by another application. Close it and try again.";
    default:
      return error?.message || "Unable to start the camera.";
  }
};
