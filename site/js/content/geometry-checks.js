// Shared with the checkpoint judges. Positions are in the selected world's units.
export const separation = (pose, x, y) => Math.hypot(pose.x - x, pose.y - y);
