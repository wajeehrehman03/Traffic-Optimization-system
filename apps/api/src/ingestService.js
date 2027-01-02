// Applies one validated ingest envelope to the traffic store (S1-5 uplink). Shared by the HTTP route (camera
// workers) and the simulation engine (KAN-196), so simulated traffic takes exactly the same path as real traffic.
export async function processIngest(traffic, b) {
  const meta = { workerId: b.workerId, bootId: b.bootId || "default" };

  const result = { ok: true, seq: b.seq, stateDuplicate: false, snapshotsApplied: 0, unknownCameras: [],
    previewsWritten: 0, signalsApplied: 0, emergenciesCreated: 0, anomaliesWritten: 0, commands: [] };
  // Signal changes first: they drive the live countdown (SC-02) and the audit log (SC-04).
  for (const e of b.signals || []) {
    const applied = e.type === "EXTEND" ? await traffic.extendGreen(e)
      : e.type === "MODE_CHANGE" ? await traffic.applyModeChange(e, meta) : await traffic.applySignal(e, meta);
    if (!applied.duplicate) result.signalsApplied += 1;
  }
  for (const e of b.emergencies || []) {
    if (!(await traffic.createEmergency(e, meta)).duplicate) result.emergenciesCreated += 1;
  }
  for (const a of b.anomalies || []) {
    if ((await traffic.upsertAnomaly(a, meta)).written) result.anomaliesWritten += 1;
  }
  for (const u of b.emergencyUpdates || []) await traffic.updateEmergencyStatus(u);
  for (const c of b.commandResults || []) await traffic.recordCommandResult(c);
  result.commands = await traffic.takeCommands(b.intersectionIds);
  if (b.state) result.stateDuplicate = (await traffic.applyState(b.state, meta)).duplicate;
  for (const s of b.snapshots || []) {
    if (!(await traffic.applySnapshot(s, meta)).duplicate) result.snapshotsApplied += 1;
  }
  for (const c of b.cameras || []) {
    if (!(await traffic.updateCameraStatus(c))) result.unknownCameras.push(c.id);
  }
  // Preview frames are written only for cameras someone is currently watching (VD-04).
  const watched = await traffic.previewCameras();
  for (const p of b.previews || []) {
    if (watched.includes(p.cameraId)) {
      await traffic.writePreview(p);
      result.previewsWritten += 1;
    }
  }
  result.previewCameras = watched;
  if (b.wantConfig) {
    result.cameras = await traffic.listCameras();
    result.intersections = await traffic.listIntersectionLimits();
    result.settings = await traffic.getSettings();
  }
  return result;
}
