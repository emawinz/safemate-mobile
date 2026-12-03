import FaceDetection from '@react-native-ml-kit/face-detection';
import { toByteArray } from 'base64-js';
import { FlipType, ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import jpeg from 'jpeg-js';
import { loadTensorflowModel, TensorflowModel } from 'react-native-fast-tflite';

// ---------- Settings (we'll tune these after testing) ----------
const SIMILARITY_LOW = 0.2; // this similarity or lower = 0%
const SIMILARITY_HIGH = 0.5; // this similarity or higher = 100%
const INPUT_RANGE: '0to1' | 'minus1to1' = '0to1'; // pixel range the model expects
const GRAYSCALE = true; // black and white, reduces IC colour tint
const FACE_SIZE = 112; // MobileFaceNet input size

let modelPromise: Promise<TensorflowModel> | null = null;

function getModel() {
  if (!modelPromise) {
    modelPromise = loadTensorflowModel(require('./models/mobilefacenet.tflite'), []);
  }
  return modelPromise;
}

type Point = { x: number; y: number };

// Find the biggest face and its eye positions
async function findFace(uri: string) {
  const faces = await FaceDetection.detect(uri, { performanceMode: 'accurate', landmarkMode: 'all' });
  if (faces.length === 0) throw new Error('No face found in photo');
  const face: any = faces.reduce((a, b) =>
    a.frame.width * a.frame.height >= b.frame.width * b.frame.height ? a : b
  );

  const original = await ImageManipulator.manipulate(uri).renderAsync();

  const eyeA: Point | undefined = face.landmarks?.leftEye?.position;
  const eyeB: Point | undefined = face.landmarks?.rightEye?.position;

  return { frame: face.frame, eyeA, eyeB, imgW: original.width, imgH: original.height };
}

// Straighten the face using the eyes, crop it the standard way (112x112)
// Returns both the normal and the mirrored face
async function alignFace(uri: string) {
  const { frame, eyeA, eyeB, imgW, imgH } = await findFace(uri);

  let centerX: number;
  let centerY: number;
  let side: number;
  let angle = 0;

  if (eyeA && eyeB) {
    const left = eyeA.x < eyeB.x ? eyeA : eyeB;
    const right = eyeA.x < eyeB.x ? eyeB : eyeA;
    const eyeDist = Math.hypot(right.x - left.x, right.y - left.y);
    angle = (Math.atan2(right.y - left.y, right.x - left.x) * 180) / Math.PI;

    // Standard face template: eyes ~46% from the top, eye distance ~31% of the width
    side = eyeDist * 3.2;
    centerX = (left.x + right.x) / 2;
    centerY = (left.y + right.y) / 2 + side * 0.04;
  } else {
    side = Math.max(frame.width, frame.height);
    centerX = frame.left + frame.width / 2;
    centerY = frame.top + frame.height / 2;
  }

  // 1) Bigger square around the face (room to rotate), face kept in the centre
  let big = side * 1.5;
  big = Math.min(big, 2 * centerX, 2 * centerY, 2 * (imgW - centerX), 2 * (imgH - centerY));
  side = Math.min(side, big);

  const step1 = ImageManipulator.manipulate(uri);
  step1.crop({
    originX: Math.round(centerX - big / 2),
    originY: Math.round(centerY - big / 2),
    width: Math.round(big),
    height: Math.round(big),
  });
  // 2) Rotate so the eyes are level
  if (Math.abs(angle) > 1) step1.rotate(-angle);
  const rotated = await step1.renderAsync();
  const rotatedFile = await rotated.saveAsync({ format: SaveFormat.PNG });

  // 3) Final face from the middle, resized to 112x112
  const makeFace = async (mirror: boolean) => {
    const step2 = ImageManipulator.manipulate(rotatedFile.uri);
    step2.crop({
      originX: Math.round((rotated.width - side) / 2),
      originY: Math.round((rotated.height - side) / 2),
      width: Math.round(side),
      height: Math.round(side),
    });
    step2.resize({ width: FACE_SIZE, height: FACE_SIZE });
    if (mirror) step2.flip(FlipType.Horizontal);
    const image = await step2.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, base64: true, compress: 1 });
    if (!saved.base64) throw new Error('Could not read face image');
    return { base64: saved.base64, uri: saved.uri };
  };

  return { normal: await makeFace(false), mirrored: await makeFace(true) };
}

// Turn a face image into model input: [1, 3, 112, 112] (channels first)
function toInput(base64: string) {
  const decoded = jpeg.decode(toByteArray(base64), { useTArray: true });
  const size = FACE_SIZE;
  const area = size * size;
  const pixels = new Float32Array(area * 3);
  const norm = (v: number) => (INPUT_RANGE === '0to1' ? v / 255 : (v - 127.5) / 127.5);

  for (let p = 0; p < area; p++) {
    let r = decoded.data[p * 4];
    let g = decoded.data[p * 4 + 1];
    let b = decoded.data[p * 4 + 2];
    if (GRAYSCALE) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = g = b = gray;
    }
    pixels[p] = norm(r); // red channel
    pixels[area + p] = norm(g); // green channel
    pixels[2 * area + p] = norm(b); // blue channel
  }
  return pixels;
}

function normalize(v: Float32Array) {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  return v.map((x) => x / n);
}

// The model takes 2 faces at once (img1, img2) and returns 2 fingerprints of 128 numbers
async function runPair(model: TensorflowModel, faceA: string, faceB: string) {
  const inputA = toInput(faceA);
  const inputB = toInput(faceB);
  const outputs = await model.run([inputA.buffer as ArrayBuffer, inputB.buffer as ArrayBuffer]);
  // Copy the result, because the model reuses the same memory on the next run
  const all = new Float32Array(outputs[0] as ArrayBuffer).slice();
  const half = all.length / 2; // 128
  return [normalize(all.slice(0, half)), normalize(all.slice(half))];
}

function dot(a: Float32Array, b: Float32Array) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

// Compare the ID photo with the selfie, returns a 0-100 score
export async function compareFaces(idUri: string, selfieUri: string) {
  const model = await getModel();
  const id = await alignFace(idUri);
  const selfie = await alignFace(selfieUri);

  // Normal faces together, then mirrored faces together
  const [idN, selfieN] = await runPair(model, id.normal.base64, selfie.normal.base64);
  const [idM, selfieM] = await runPair(model, id.mirrored.base64, selfie.mirrored.base64);

  // Face fingerprint = average of normal + mirrored
  const combine = (a: Float32Array, b: Float32Array) => {
    const c = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) c[i] = (a[i] + b[i]) / 2;
    return normalize(c);
  };
  const idEmb = combine(idN, idM);
  const selfieEmb = combine(selfieN, selfieM);

  const similarity = dot(idEmb, selfieEmb); // cosine similarity (both normalised)
  const ratio = (similarity - SIMILARITY_LOW) / (SIMILARITY_HIGH - SIMILARITY_LOW);
  const score = Math.round(Math.min(1, Math.max(0, ratio)) * 10000) / 100;

  console.log('Face similarity:', similarity.toFixed(3), '| Match score:', score + '%');
  return { similarity, score, idFaceUri: id.normal.uri, selfieFaceUri: selfie.normal.uri };
}