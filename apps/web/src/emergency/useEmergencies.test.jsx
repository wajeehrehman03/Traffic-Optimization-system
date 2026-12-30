import { act, renderHook } from "@testing-library/react";

const calls = {};
vi.mock("../firebase.js", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db, name) => name,
  where: (f, op, v) => ({ f, op, v }),
  orderBy: (f, d) => ({ orderBy: f, d }),
  limit: (n) => ({ limit: n }),
  query: (c, ...parts) => ({ c, parts }),
  onSnapshot: (q, next, fail) => { calls.q = q; calls.next = next; calls.fail = fail; return () => { calls.unsub = true; }; },
}));

const { useEmergencies, describeEmergency, OPEN_STATUSES } = await import("./useEmergencies.js");

test("listens to open emergencies, newest first", () => {
  const { result, unmount } = renderHook(() => useEmergencies());
  expect(calls.q.c).toBe("emergencyEvents");
  expect(calls.q.parts[0]).toEqual({ f: "status", op: "in", v: OPEN_STATUSES });
  expect(calls.q.parts[1]).toEqual({ orderBy: "createdAt", d: "desc" });
  act(() => calls.next({ docs: [{ id: "e1", data: () => ({ status: "PENDING_ROUTE" }) }] }));
  expect(result.current.events).toEqual([{ id: "e1", status: "PENDING_ROUTE" }]);
  act(() => calls.fail({ code: "permission-denied" }));
  expect(result.current.error).toBe("permission-denied");
  unmount();
  expect(calls.unsub).toBe(true);
});

test("reminds after 20 s without a route and reports how long a corridor has been active", () => {
  const now = 1_000_000;
  expect(describeEmergency({ status: "PENDING_ROUTE", createdAt: now - 12_000 }, now)).toMatchObject({ waitingS: 12, remind: false });
  expect(describeEmergency({ status: "PENDING_ROUTE", createdAt: { toMillis: () => now - 21_000 } }, now).remind).toBe(true);
  expect(describeEmergency({ status: "ACTIVE", activatedAt: now - 45_000 }, now)).toMatchObject({ activeForS: 45, remind: false });
});
