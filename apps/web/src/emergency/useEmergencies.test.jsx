import { act, renderHook } from "@testing-library/react";

const calls = {};
vi.mock("../data.js", () => ({
  newest: (f) => (a, b) => b[f] - a[f],
  watch: (model, opts, next, fail) => { Object.assign(calls, { model, opts, next, fail }); return () => { calls.unsub = true; }; },
}));

const { useEmergencies, describeEmergency, OPEN_STATUSES } = await import("./useEmergencies.js");

test("listens to open emergencies, newest first", () => {
  const { result, unmount } = renderHook(() => useEmergencies());
  expect(calls.model).toBe("EmergencyEvent");
  // Filtered in the browser: a released event must leave the list, which a server-side filter would never send.
  expect(OPEN_STATUSES.map((status) => calls.opts.where({ status }))).toEqual([true, true, true]);
  expect(calls.opts.where({ status: "RELEASED" })).toBe(false);
  expect(calls.opts.limit).toBe(20);
  expect([{ createdAt: 1 }, { createdAt: 3 }].sort(calls.opts.sort)[0].createdAt).toBe(3);      // newest first
  act(() => calls.next([{ id: "e1", status: "PENDING_ROUTE" }]));
  expect(result.current.events).toEqual([{ id: "e1", status: "PENDING_ROUTE" }]);
  act(() => calls.fail("Unauthorized"));
  expect(result.current.error).toBe("Unauthorized");
  unmount();
  expect(calls.unsub).toBe(true);
});

test("reminds after 20 s without a route and reports how long a corridor has been active", () => {
  const now = 1_000_000;
  expect(describeEmergency({ status: "PENDING_ROUTE", createdAt: now - 12_000 }, now)).toMatchObject({ waitingS: 12, remind: false });
  expect(describeEmergency({ status: "PENDING_ROUTE", createdAt: { toMillis: () => now - 21_000 } }, now).remind).toBe(true);
  expect(describeEmergency({ status: "ACTIVE", activatedAt: now - 45_000 }, now)).toMatchObject({ activeForS: 45, remind: false });
});
