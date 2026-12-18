// Runs once before the test suite. Enables jest-dom's extra matchers
// (toBeInTheDocument, toHaveTextContent, etc.) for any component tests,
// and gives every test file access to jsdom's window/localStorage/document.
import "@testing-library/jest-dom";
import { beforeEach } from "vitest";


// Hide the React Router v6 "future flag" notices so the test output stays clean.
const originalWarn = console.warn;
console.warn = (...args) => {
  if (typeof args[0] === "string" && args[0].includes("React Router Future Flag Warning")) return;
  originalWarn(...args);
};
// Each test starts signed out: sessions are per tab (sessionStorage), see lib/session.js.
beforeEach(() => { try { sessionStorage.clear(); localStorage.removeItem("smarthack_last_session"); } catch { /* no DOM */ } });
