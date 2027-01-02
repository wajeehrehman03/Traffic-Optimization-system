import { securityHeaders } from "../vite.config.js";

test("vite preview sends the production security headers from customHttp.yml (KAN-206)", () => {
  const h = securityHeaders();
  expect(h["Content-Security-Policy"]).toMatch(/^default-src 'self';.*frame-ancestors 'none'/);
  expect(h["X-Frame-Options"]).toBe("DENY");
  expect(h["Strict-Transport-Security"]).toBe("max-age=63072000; includeSubDomains");
  expect(Object.keys(h)).toHaveLength(6);
});
