export function buildCommand(forward, backward, left, right, speed, lights) {
    const cmd = new Uint8Array(16);
    cmd[1] = 0x43;                  // always
    cmd[2] = 0x54;                  // always
    cmd[3] = 0x4c;                  // always
    if(forward) cmd[4] = 1;         // forward
    if(backward) cmd[5] = 1;        // backward
    if(left) cmd[6] = 1;            // left
    if(right) cmd[7] = 1;           // right
    cmd[8] = lights ? 0 : 1;        // lights (инвертировано под вашу QCAR)
    cmd[9] = Math.max(0, Math.min(100, Math.round(speed)));   // 0..100
    return cmd;
}
