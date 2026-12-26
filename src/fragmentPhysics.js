import * as THREE from 'three';

// A fragment's local bounding box transformed into an oriented world-space box.
// The game keeps the cuttable parent unscaled, so quaternion + scale is sufficient.
export function getOBB(mesh) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const bounds = mesh.geometry.boundingBox;
  mesh.updateMatrixWorld(true);
  const center = bounds.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
  const localHalf = bounds.getSize(new THREE.Vector3()).multiplyScalar(.5);
  const rotation = mesh.getWorldQuaternion(new THREE.Quaternion());
  const scale = mesh.getWorldScale(new THREE.Vector3());
  const axes = [
    new THREE.Vector3(1, 0, 0).applyQuaternion(rotation).normalize(),
    new THREE.Vector3(0, 1, 0).applyQuaternion(rotation).normalize(),
    new THREE.Vector3(0, 0, 1).applyQuaternion(rotation).normalize()
  ];
  const half = new THREE.Vector3(
    localHalf.x * Math.abs(scale.x),
    localHalf.y * Math.abs(scale.y),
    localHalf.z * Math.abs(scale.z)
  );
  return { center, axes, half };
}

export function projectedRadius(box, axis) {
  return Math.abs(axis.dot(box.axes[0])) * box.half.x
    + Math.abs(axis.dot(box.axes[1])) * box.half.y
    + Math.abs(axis.dot(box.axes[2])) * box.half.z;
}

// Full 15-axis separating-axis test for two oriented boxes.
// Returns the minimum-penetration contact normal, or null when separated.
export function intersectOBB(a, b) {
  const delta = b.center.clone().sub(a.center);
  const axes = [...a.axes, ...b.axes];
  for (const axisA of a.axes) {
    for (const axisB of b.axes) {
      const cross = new THREE.Vector3().crossVectors(axisA, axisB);
      if (cross.lengthSq() > 1e-10) axes.push(cross.normalize());
    }
  }
  let minDepth = Infinity;
  let minAxis = null;
  for (const rawAxis of axes) {
    const axis = rawAxis.clone().normalize();
    const distance = Math.abs(delta.dot(axis));
    const overlap = projectedRadius(a, axis) + projectedRadius(b, axis) - distance;
    if (overlap <= 0) return null;
    if (overlap < minDepth) {
      minDepth = overlap;
      minAxis = axis;
    }
  }
  if (delta.dot(minAxis) < 0) minAxis.negate();
  return { normal: minAxis, depth: minDepth };
}
