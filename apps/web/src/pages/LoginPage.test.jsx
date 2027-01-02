import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthContext, loginErrorMessage } from "../auth/AuthContext.jsx";
import { AppRoutes } from "../App.jsx";

vi.mock("./MapPage.jsx", () => ({ default: () => <p>map</p> }));
vi.mock("./CamerasPage.jsx", () => ({ default: () => <p>cameras</p> }));
vi.mock("./IntersectionPage.jsx", () => ({ default: () => <p>detail</p> }));
vi.mock("./GreenLimitsPage.jsx", () => ({ default: () => <p>limits</p> }));
vi.mock("./SignalAuditPage.jsx", () => ({ default: () => <p>signals</p> }));
vi.mock("./SettingsPage.jsx", () => ({ default: () => <p>settings</p> }));
vi.mock("./ReportsPage.jsx", () => ({ default: () => <p>reports</p> }));
vi.mock("./AlertsPage.jsx", () => ({ default: () => <p>alerts</p> }));
vi.mock("../emergency/EmergencyAlerts.jsx", () => ({ default: () => null }));

function renderWith(auth, path = "/login") {
  const value = { user: null, profile: null, loading: false, error: null, signIn: vi.fn(), signOut: vi.fn(),
    resetPassword: vi.fn(), getToken: vi.fn(), ...auth };
  render(<AuthContext.Provider value={value}><MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter></AuthContext.Provider>);
  return value;
}

const fill = (email, password) => {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
};

test("submits trimmed email and password to Firebase sign-in", async () => {
  const auth = renderWith({});
  fill("  operator01@tos.test ", "secret123");
  await waitFor(() => expect(auth.signIn).toHaveBeenCalledWith("operator01@tos.test", "secret123"));
});

test("shows 'Invalid credentials' for a wrong password (TID2)", async () => {
  renderWith({ signIn: vi.fn().mockRejectedValue({ code: "auth/invalid-credential" }) });
  fill("operator01@tos.test", "wrong");
  expect(await screen.findByRole("alert")).toHaveTextContent("Invalid credentials");
});

test("shows 'Account disabled' for a disabled account (TID5)", async () => {
  renderWith({ signIn: vi.fn().mockRejectedValue({ code: "auth/user-disabled" }) });
  fill("disabled01@tos.test", "secret123");
  expect(await screen.findByRole("alert")).toHaveTextContent("Account disabled");
});

test("redirects unauthenticated users from the dashboard to the login page", () => {
  renderWith({}, "/");
  expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
});

test("shows the signed-in user's name and server-verified role", () => {
  renderWith({ user: { uid: "op1" }, profile: { uid: "op1", displayName: "Operator 01", role: "OPERATOR" } }, "/");
  expect(screen.getByText("Operator 01")).toBeTruthy();
  expect(screen.getByText("OPERATOR")).toBeTruthy();       // role badge in the header
});

test("password reset message does not reveal whether the email exists", async () => {
  renderWith({ resetPassword: vi.fn().mockRejectedValue({ code: "auth/user-not-found" }) });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "nobody@tos.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
  expect(await screen.findByRole("status")).toHaveTextContent("If the account exists");
});

test("maps unknown codes to a generic message", () => {
  expect(loginErrorMessage("something")).toBe("Sign-in failed. Please try again.");
});
