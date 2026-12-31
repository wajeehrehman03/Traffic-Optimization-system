import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { UsersView, validateNewUser } from "./UsersPage.jsx";

vi.mock("../firebase.js", () => ({ db: {}, auth: {} }));

const users = [
  { uid: "a1", email: "admin@tos.test", displayName: "Admin", role: "ADMIN", active: true },
  { uid: "o1", email: "op@tos.test", displayName: "Operator", role: "OPERATOR", active: true },
  { uid: "x1", email: "old@tos.test", displayName: "Old", role: "REPORTER", active: false },
];
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

test("client validation mirrors the API", () => {
  expect(validateNewUser({ email: "bad", password: "longenough", role: "ADMIN" })).toBe("invalid_email");
  expect(validateNewUser({ email: "a@b.co", password: "short", role: "ADMIN" })).toBe("weak_password");
  expect(validateNewUser({ email: "a@b.co", password: "longenough", role: "ROOT" })).toBe("invalid_role");
  expect(validateNewUser({ email: " a@b.co ", password: "longenough", role: "REPORTER" })).toBeNull();
});

test("lists users with role, status; own account and disabled users cannot be changed", () => {
  render(<UsersView users={users} me="a1" />);
  const rows = within(screen.getByLabelText("Users")).getAllByRole("row").slice(1);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent("Admin (you)");
  expect(screen.getByLabelText("Role of admin@tos.test")).toBeDisabled();
  expect(within(rows[0]).getByRole("button", { name: "Disable" })).toBeDisabled();
  expect(rows[2]).toHaveTextContent("Disabled");
  expect(screen.getByLabelText("Role of old@tos.test")).toBeDisabled();
  expect(screen.getByLabelText("Role of op@tos.test")).toBeEnabled();
});

test("invalid form is rejected before calling the API; valid form creates the user", async () => {
  const onCreate = vi.fn().mockResolvedValue({});
  render(<UsersView users={users} me="a1" onCreate={onCreate} />);
  fill("Email", "nope");
  fill("Temporary password", "longenough1");
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Enter a valid email address.");
  expect(onCreate).not.toHaveBeenCalled();
  fill("Email", "new@tos.test");
  fill("Display name", "New Reporter");
  fill("Role", "REPORTER");
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith({ email: "new@tos.test", displayName: "New Reporter", password: "longenough1", role: "REPORTER" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Created new@tos.test as REPORTER.");
  expect(screen.getByLabelText("Email")).toHaveValue("");
});

test("role change, sign-out and disable call the API; API errors are explained", async () => {
  const onRole = vi.fn().mockResolvedValue({});
  const onRevoke = vi.fn().mockResolvedValue({});
  const onDisable = vi.fn().mockRejectedValue(Object.assign(new Error("x"), { code: "cannot_modify_self" }));
  render(<UsersView users={users} me="a1" onRole={onRole} onRevoke={onRevoke} onDisable={onDisable} />);
  fireEvent.change(screen.getByLabelText("Role of op@tos.test"), { target: { value: "REPORTER" } });
  await waitFor(() => expect(onRole).toHaveBeenCalledWith("o1", "REPORTER"));
  const row = within(screen.getByLabelText("Users")).getAllByRole("row")[2];
  fireEvent.click(within(row).getByRole("button", { name: "Sign out everywhere" }));
  await waitFor(() => expect(onRevoke).toHaveBeenCalledWith("o1"));
  fireEvent.click(within(row).getByRole("button", { name: "Disable" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("You cannot change or disable your own account.");
});
